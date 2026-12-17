import type { MarkdownIt } from 'markdown-it';
import type * as vscode from 'vscode';
import type { MermaidSettings, PlantUmlFitMode } from '../../../shared/config';
import type { MermaidPreviewSettings } from '../../../shared/mermaid/theme';
import { expandMermaidIncludes } from './includeResolver';

export const MERMAID_FENCE_LANGUAGE = 'mermaid';

export interface MarkdownEnvLike {
  currentDocument?: vscode.Uri | { scheme?: string; fsPath?: string; toString(): string };
}

export interface MermaidBlockPayload {
  readonly source: string;
  readonly config: MermaidPreviewSettings;
  readonly fitMode: PlantUmlFitMode;
}

export interface MermaidPluginDeps {
  getSettings: (docUri?: vscode.Uri) => MermaidSettings;
  getAllowedRoot?: (docUri: vscode.Uri) => string | undefined;
  onDocumentIncludes?: (docUri: string, watchedPaths: string[]) => void;
  renderBlock?: (block: MermaidBlockPayload) => string;
  /** Set to false when the caller already expanded Mermaid includes. */
  includeDirectives?: boolean;
}

type ParseEnv = Parameters<MarkdownIt['parse']>[1];

export function encodeUtf8Base64(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64');
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function isFileDocumentUri(
  uri: MarkdownEnvLike['currentDocument'],
): uri is vscode.Uri {
  return Boolean(
    uri &&
      typeof uri.scheme === 'string' &&
      uri.scheme === 'file' &&
      typeof uri.fsPath === 'string' &&
      uri.fsPath.length > 0,
  );
}

/**
 * Registers MPK's Mermaid fence renderer and local `!include` expansion on
 * markdown-it. Mermaid fences are replaced with MPK-owned placeholders so the
 * preview, HTML export, and standalone `.mmd` preview all use the same
 * renderer and theme contract.
 */
export function applyMermaidPlugin(md: MarkdownIt, deps: MermaidPluginDeps): MarkdownIt {
  const defaultFence = md.renderer.rules.fence;
  const originalRender = md.renderer.render;
  let activeSettings: MermaidSettings | undefined;

  if (deps.includeDirectives !== false) {
    const originalParse = md.parse.bind(md);
    md.parse = ((src: string, env: ParseEnv) => {
      if (!src.includes('!include')) {
        return originalParse(src, env);
      }

      const docUri = (env as MarkdownEnvLike | undefined)?.currentDocument;
      if (!isFileDocumentUri(docUri)) {
        return originalParse(src, env);
      }

      const settings = deps.getSettings(docUri);
      if (!settings.enableLocalIncludes) {
        return originalParse(src, env);
      }

      const result = expandMermaidIncludes(src, {
        documentPath: docUri.fsPath,
        allowedRoot: deps.getAllowedRoot?.(docUri),
        maxDepth: settings.includeMaxDepth,
      });

      if (result.includedPaths.length > 0) {
        deps.onDocumentIncludes?.(docUri.toString(), [...result.includedPaths]);
      }

      return originalParse(result.markdown, env);
    }) as typeof md.parse;
  }

  md.renderer.render = function renderWithMermaidSettings(tokens, options, env) {
    const envObj = env && typeof env === 'object' ? (env as MarkdownEnvLike) : undefined;
    const docUri = envObj?.currentDocument;
    const previousSettings = activeSettings;
    activeSettings = deps.getSettings(isFileDocumentUri(docUri) ? docUri : undefined);
    try {
      return originalRender.call(this, tokens, options, env);
    } finally {
      activeSettings = previousSettings;
    }
  };

  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    if (!token) {
      return '';
    }

    const lang = token.info.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    if (lang !== MERMAID_FENCE_LANGUAGE) {
      if (defaultFence) {
        return defaultFence(tokens, idx, options, env, self);
      }
      return self.renderToken(tokens, idx, options);
    }

    const envObj = env && typeof env === 'object' ? (env as MarkdownEnvLike) : undefined;
    const docUri = isFileDocumentUri(envObj?.currentDocument)
      ? envObj.currentDocument
      : undefined;
    const settings = activeSettings ?? deps.getSettings(docUri);

    if (!settings.enabled) {
      const code = md.utils.escapeHtml(token.content);
      return `<pre><code class="language-${MERMAID_FENCE_LANGUAGE}">${code}</code></pre>\n`;
    }

    const config: MermaidPreviewSettings = {
      lightModeTheme: settings.lightModeTheme,
      darkModeTheme: settings.darkModeTheme,
    };
    const payload: MermaidBlockPayload = {
      source: token.content,
      config,
      fitMode: settings.fitMode,
    };

    if (deps.renderBlock) {
      return deps.renderBlock(payload);
    }

    const rawDataLine =
      token.attrGet('data-line') ?? (token.map && token.map.length > 0 ? token.map[0] : null);
    const lineAttr =
      rawDataLine !== null ? ` data-line="${escapeHtmlAttr(String(rawDataLine))}"` : '';

    return (
      `<div class="mermaid-preview mpk-diagram-card code-line" dir="auto"${lineAttr}` +
      ` data-diagram-kind="mermaid"` +
      ` data-fit="${escapeHtmlAttr(settings.fitMode)}"` +
      ` data-source="${encodeUtf8Base64(token.content)}"` +
      ` data-config="${encodeUtf8Base64(JSON.stringify(config))}">Rendering Mermaid…</div>\n`
    );
  };

  return md;
}
