import MarkdownIt from 'markdown-it';
import type { GithubMarkdownSettings, PlantUmlSettings } from '../config';
import { applyGithubMarkdownPlugin } from '../github/markdownPlugin';
import {
  applyPlantUmlPlugin,
  type PlantUmlBlockPayload,
} from '../plantuml/markdownPlugin';
import {
  CDN_INIT_SCRIPT,
  CDN_SCRIPTS,
  CDN_STYLESHEETS,
  EXPORT_BASE_CSS,
  OFFLINE_GITHUB_MARKDOWN_CSS,
} from './htmlStyles';
import type { ExportImageResolver } from './localImageInliner';

export type HtmlExportMode = 'offline' | 'cdn';

export interface ExportDocumentInfo {
  readonly scheme: string;
  readonly fsPath: string;
  readonly uriString: string;
}

export interface ExportMarkdownOptions {
  readonly mode: HtmlExportMode;
  readonly markdown: string;
  readonly document: ExportDocumentInfo;
  readonly allowedRoot?: string;
  readonly plantuml: PlantUmlSettings;
  readonly github: GithubMarkdownSettings;
  /**
   * Exported documents intentionally escape raw HTML by default so an exported
   * `.html` file cannot become a script sink. Generated Markdown renderer
   * output (alerts, task lists, inline SVGs) is unaffected.
   */
  readonly allowRawHtml?: boolean;
  /**
   * Resolves local image sources to `data:` URIs so the exported document does
   * not depend on sibling files. Returning `undefined` keeps the source as-is.
   */
  readonly inlineImage?: ExportImageResolver;
}

export interface ExportMarkdownPlan {
  readonly html: string;
  readonly blocks: readonly PlantUmlBlockPayload[];
  readonly mermaidBlocks: readonly string[];
  readonly imageWarnings: readonly string[];
}

export interface RenderedPlantUmlBlock {
  readonly svg?: string;
  readonly error?: string;
}

export interface BuildExportHtmlOptions {
  readonly mode: HtmlExportMode;
  readonly title: string;
  readonly bodyHtml: string;
  readonly previewCss: string;
  readonly nonce?: string;
}

const PLACEHOLDER_RE =
  /<div class="mpk-puml-export" data-mpk-puml-index="(\d+)">Rendering PlantUML…<\/div>\n?/g;
const MERMAID_PLACEHOLDER_RE =
  /<div class="mpk-mermaid-export" data-mpk-mermaid-index="(\d+)">Rendering Mermaid…<\/div>\n?/g;
const SVG_ROOT_RE = /^\s*(?:<\?xml[^>]*>\s*)?<svg(?:\s|>)/i;

/**
 * Escapes text for use in HTML text nodes and double-quoted attributes.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Escapes a value for a double-quoted attribute. Single quotes are intentionally
 * preserved so CSP directives stay human-readable in the generated markup.
 */
function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Renders Markdown with the same GitHub extras and PlantUML fence handling as
 * the live preview, while collecting each diagram block for batch rendering.
 */
export function renderMarkdownForExport(options: ExportMarkdownOptions): ExportMarkdownPlan {
  const blocks: PlantUmlBlockPayload[] = [];
  const mermaidBlocks: string[] = [];
  const imageWarnings: string[] = [];
  const md = new MarkdownIt({
    html: options.allowRawHtml === true,
    linkify: true,
    breaks: false,
  });

  applyGithubMarkdownPlugin(md, {
    getSettings: () => options.github,
  });

  applyPlantUmlPlugin(md, {
    getSettings: () => options.plantuml,
    getAllowedRoot: () => options.allowedRoot,
    renderBlock: (block) => {
      const index = blocks.length;
      blocks.push(block);
      return `<div class="mpk-puml-export" data-mpk-puml-index="${index}">Rendering PlantUML…</div>\n`;
    },
  });

  if (options.inlineImage) {
    const inlineImage = options.inlineImage;
    const defaultImage = md.renderer.rules.image;
    md.renderer.rules.image = (tokens, idx, mdOptions, env, self) => {
      const token = tokens[idx];
      const src = token?.attrGet('src');
      if (token && typeof src === 'string' && src) {
        const resolution = inlineImage(src);
        if (resolution?.dataUri) {
          token.attrSet('src', resolution.dataUri);
        } else if (resolution?.warning) {
          imageWarnings.push(resolution.warning);
        }
      }
      if (defaultImage) {
        return defaultImage(tokens, idx, mdOptions, env, self);
      }
      return self.renderToken(tokens, idx, mdOptions);
    };
  }

  const plantUmlFence = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, idx, mdOptions, env, self) => {
    const token = tokens[idx];
    if (token) {
      const lang = token.info.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
      if (lang === 'mermaid') {
        const index = mermaidBlocks.length;
        mermaidBlocks.push(token.content);
        return `<div class="mpk-mermaid-export" data-mpk-mermaid-index="${index}">Rendering Mermaid…</div>\n`;
      }
    }
    if (plantUmlFence) {
      return plantUmlFence(tokens, idx, mdOptions, env, self);
    }
    return token ? self.renderToken(tokens, idx, mdOptions) : '';
  };

  const currentDocument = {
    scheme: options.document.scheme,
    fsPath: options.document.fsPath,
    toString: () => options.document.uriString,
  };
  const html = md.render(options.markdown, { currentDocument });
  return { html, blocks, mermaidBlocks, imageWarnings };
}

interface MarkdownTokenLike {
  readonly type: string;
  attrGet(name: string): string | number | null;
  readonly children?: readonly MarkdownTokenLike[] | null;
}

/**
 * Collects every source referenced by standard Markdown image syntax. Remote
 * sources can then be downloaded once before the export document is rendered.
 */
export function collectImageSources(markdown: string): string[] {
  const sources = new Set<string>();
  const walk = (tokens: readonly MarkdownTokenLike[]): void => {
    for (const token of tokens) {
      if (token.type === 'image') {
        const src = token.attrGet('src');
        if (typeof src === 'string' && src) {
          sources.add(src);
        }
      }
      if (token.children) {
        walk(token.children);
      }
    }
  };
  walk(new MarkdownIt().parse(markdown, {}));
  return [...sources];
}

/**
 * Replaces collected PlantUML placeholders with sanitized inline SVG markup.
 * Error messages are always escaped via `textContent`-equivalent escaping.
 */
export function replacePlantUmlPlaceholders(
  html: string,
  rendered: readonly RenderedPlantUmlBlock[],
): string {
  return html.replace(PLACEHOLDER_RE, (_match, rawIndex: string) => {
    const index = Number.parseInt(rawIndex, 10);
    const result = Number.isInteger(index) ? rendered[index] : undefined;
    if (!result) {
      return renderPlantUmlError('PlantUML diagram was not rendered.');
    }
    if (result.error !== undefined) {
      return renderPlantUmlError(result.error);
    }
    if (!result.svg || !SVG_ROOT_RE.test(result.svg)) {
      return renderPlantUmlError('PlantUML renderer returned invalid SVG markup.');
    }
    return `<figure class="mpk-plantuml" aria-label="PlantUML diagram">${result.svg}</figure>\n`;
  });
}

function renderPlantUmlError(message: string): string {
  return (
    `<div class="mpk-puml-error" role="alert">` +
    `<p>PlantUML render error</p>` +
    `<pre>${escapeHtml(message)}</pre>` +
    `</div>\n`
  );
}

/**
 * Replaces collected Mermaid placeholders with sanitized inline SVG markup.
 * Error messages are always escaped via `textContent`-equivalent escaping.
 */
export function replaceMermaidPlaceholders(
  html: string,
  rendered: readonly RenderedPlantUmlBlock[],
): string {
  return html.replace(MERMAID_PLACEHOLDER_RE, (_match, rawIndex: string) => {
    const index = Number.parseInt(rawIndex, 10);
    const result = Number.isInteger(index) ? rendered[index] : undefined;
    if (!result) {
      return renderMermaidError('Mermaid diagram was not rendered.');
    }
    if (result.error !== undefined) {
      return renderMermaidError(result.error);
    }
    if (!result.svg || !SVG_ROOT_RE.test(result.svg)) {
      return renderMermaidError('Mermaid renderer returned invalid SVG markup.');
    }
    return `<figure class="mpk-mermaid" aria-label="Mermaid diagram">${result.svg}</figure>\n`;
  });
}

function renderMermaidError(message: string): string {
  return (
    `<div class="mpk-mermaid-error" role="alert">` +
    `<p>Mermaid render error</p>` +
    `<pre>${escapeHtml(message)}</pre>` +
    `</div>\n`
  );
}

function buildCsp(mode: HtmlExportMode, nonce: string): string {
  const directives = [
    "default-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ];
  if (mode === 'offline') {
    directives.push(
      'img-src data:',
      "style-src 'unsafe-inline'",
      'font-src data:',
      "script-src 'none'",
    );
  } else {
    directives.push(
      'img-src data: https:',
      "style-src 'unsafe-inline' https://cdn.jsdelivr.net",
      'font-src https://cdn.jsdelivr.net data:',
      `script-src 'nonce-${nonce}' https://cdn.jsdelivr.net`,
    );
  }
  return directives.join('; ');
}

function renderCdnStylesheets(): string {
  return CDN_STYLESHEETS.map((sheet) => {
    const media = sheet.media ? ` media="${escapeAttribute(sheet.media)}"` : '';
    return (
      `<link rel="stylesheet" href="${escapeAttribute(sheet.href)}"` +
      ` integrity="${escapeAttribute(sheet.integrity)}"` +
      ` crossorigin="anonymous"${media}>`
    );
  }).join('\n  ');
}

function renderCdnScripts(): string {
  return CDN_SCRIPTS.map(
    (script) =>
      `<script src="${escapeAttribute(script.src)}"` +
      ` integrity="${escapeAttribute(script.integrity)}"` +
      ` crossorigin="anonymous"></script>`,
  ).join('\n  ');
}

/**
 * Assembles the final standalone HTML document for either fully offline or
 * pinned/SRI-verified CDN-hosted viewing. PlantUML diagrams are always inline.
 */
export function buildExportHtml(options: BuildExportHtmlOptions): string {
  const title = escapeHtml(options.title);
  const nonce = options.nonce ?? 'markdown-preview-kit-export';
  const csp = escapeAttribute(buildCsp(options.mode, nonce));
  const isCdn = options.mode === 'cdn';

  const cdnLinks = isCdn ? `${renderCdnStylesheets()}\n  ` : '';
  const githubCss = isCdn ? '' : `${OFFLINE_GITHUB_MARKDOWN_CSS}\n`;
  const cdnScripts = isCdn
    ? `\n  ${renderCdnScripts()}\n  <script nonce="${escapeHtml(nonce)}">${CDN_INIT_SCRIPT}</script>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="generator" content="Markdown Preview Kit">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <title>${title}</title>
  ${cdnLinks}<style>
${options.previewCss}
  </style>
  <style>
${githubCss}${EXPORT_BASE_CSS}
  </style>
</head>
<body>
  <main class="mpk-export-page">
    <article class="markdown-body">
${options.bodyHtml}
    </article>
  </main>
  <footer class="mpk-export-footer">Generated by Markdown Preview Kit</footer>${cdnScripts}
</body>
</html>`;
}
