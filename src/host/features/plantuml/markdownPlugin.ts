import * as path from 'node:path';
import type { MarkdownIt } from 'markdown-it';
import type * as vscode from 'vscode';
import type { PlantUmlSettings, PreviewWebviewConfig } from '../../../shared/config';
import { EMPTY_INCLUDES, type IncludesPayload } from '../../../shared/includes/includesPayload';
import { resolveLocalIncludes } from './includeResolver';

/**
 * Fenced code block language identifiers rendered as PlantUML diagrams.
 * These are the de facto standard PlantUML fence languages.
 */
export const PLANTUML_FENCE_LANGUAGES = ['plantuml', 'puml'] as const;

export function isPlantUmlFenceLanguage(lang: string): boolean {
  return (PLANTUML_FENCE_LANGUAGES as readonly string[]).includes(lang);
}

export interface MarkdownEnvLike {
  currentDocument?: vscode.Uri | { scheme?: string; fsPath?: string; toString(): string };
}

export interface PlantUmlBlockPayload {
  source: string;
  includes: IncludesPayload;
  config: PreviewWebviewConfig;
}

export interface PlantUmlPluginDeps {
  getSettings: (docUri?: vscode.Uri) => PlantUmlSettings;
  getAllowedRoot?: (docUri: vscode.Uri) => string | undefined;
  onDocumentIncludes?: (docUri: string, watchedPaths: string[]) => void;
  /**
   * Optional custom placeholder renderer. When provided (e.g. by the HTML exporter),
   * the fence rule reports the decoded block payload instead of emitting the preview
   * placeholder markup.
   */
  renderBlock?: (block: PlantUmlBlockPayload) => string;
}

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
 * Registers the PlantUML fence rule and per-render include watcher aggregation on markdown-it.
 */
export function applyPlantUmlPlugin(md: MarkdownIt, deps: PlantUmlPluginDeps): MarkdownIt {
  const defaultFence = md.renderer.rules.fence;
  const originalRender = md.renderer.render;
  const activeWatchedByEnv = new WeakMap<object, Set<string>>();
  let activeSettings: PlantUmlSettings | undefined;

  md.renderer.render = function renderWithWatchSync(tokens, options, env) {
    const envObj = env && typeof env === 'object' ? (env as MarkdownEnvLike) : undefined;
    const docUri = envObj ? envObj.currentDocument : undefined;
    const isFileDoc = isFileDocumentUri(docUri);
    const previousSettings = activeSettings;

    // Resolve settings once per render pass instead of once per fence. The
    // fence rule still gates on the language, but configuration is now a
    // single VS Code configuration read even for many PlantUML blocks.
    activeSettings = deps.getSettings(isFileDoc ? docUri : undefined);

    if (envObj && isFileDoc) {
      activeWatchedByEnv.set(envObj, new Set<string>());
    }

    try {
      return originalRender.call(this, tokens, options, env);
    } finally {
      activeSettings = previousSettings;
      if (envObj && isFileDoc && deps.onDocumentIncludes) {
        const watched = activeWatchedByEnv.get(envObj);
        activeWatchedByEnv.delete(envObj);
        deps.onDocumentIncludes(docUri.toString(), watched ? [...watched] : []);
      }
    }
  };

  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    if (!token) {
      return '';
    }

    const lang = token.info.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    const envObj = env && typeof env === 'object' ? (env as MarkdownEnvLike) : undefined;
    const docUri =
      envObj && isFileDocumentUri(envObj.currentDocument)
        ? envObj.currentDocument
        : undefined;

    const settings = activeSettings ?? deps.getSettings(docUri);
    if (!settings.enabled || !lang || !isPlantUmlFenceLanguage(lang)) {
      if (defaultFence) {
        return defaultFence(tokens, idx, options, env, self);
      }
      return self.renderToken(tokens, idx, options);
    }

    let includesPayload: IncludesPayload = EMPTY_INCLUDES;
    if (settings.enableLocalIncludes && docUri) {
      const allowedRoot = deps.getAllowedRoot?.(docUri) ?? path.dirname(docUri.fsPath);
      const resolved = resolveLocalIncludes(token.content, docUri.fsPath, allowedRoot, {
        maxDepth: settings.includeMaxDepth,
      });
      includesPayload = resolved.payload;

      if (envObj) {
        const watched = activeWatchedByEnv.get(envObj);
        if (watched) {
          for (const watchedPath of resolved.watchedPaths) {
            watched.add(watchedPath);
          }
        }
      }
    }

    const webviewConfig: PreviewWebviewConfig = {
      maxSvgSize: settings.maxSvgSize,
      defaultTheme: settings.defaultTheme,
      autoDarkMode: settings.autoDarkMode,
      maxHeight: settings.maxHeight,
    };

    if (deps.renderBlock) {
      return deps.renderBlock({
        source: token.content,
        includes: includesPayload,
        config: webviewConfig,
      });
    }

    const rawDataLine =
      token.attrGet('data-line') ?? (token.map && token.map.length > 0 ? token.map[0] : null);
    const lineAttr =
      rawDataLine !== null ? ` data-line="${escapeHtmlAttr(String(rawDataLine))}"` : '';

    return (
      `<div class="puml-preview plantuml puml code-line" dir="auto"${lineAttr}` +
      ` data-fit="${escapeHtmlAttr(settings.fitMode)}"` +
      ` data-source="${encodeUtf8Base64(token.content)}"` +
      ` data-includes="${encodeUtf8Base64(JSON.stringify(includesPayload))}"` +
      ` data-max-height="${escapeHtmlAttr(webviewConfig.maxHeight)}"` +
      ` data-config="${encodeUtf8Base64(JSON.stringify(webviewConfig))}">` +
      `Rendering PlantUML…</div>\n`
    );
  };

  return md;
}
