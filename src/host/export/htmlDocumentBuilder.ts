import MarkdownIt from 'markdown-it';
import type { Token } from 'markdown-it';
import {
  DEFAULT_CONFIG,
  type ExportRawHtmlMode,
  type ExportTheme,
  type GithubMarkdownSettings,
  type MarkdownPreviewSettings,
  type MermaidSettings,
  type PlantUmlFitMode,
  type PlantUmlSettings,
  type TableSettings,
} from '../../shared/config';
import { sanitizeCssText } from '../../shared/sanitization/cssSafety';
import { createSharedMarkdownRenderer } from '../markdown/renderer';
import type { PlantUmlBlockPayload } from '../features/plantuml/markdownPlugin';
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
  readonly mermaid?: MermaidSettings;
  readonly github: GithubMarkdownSettings;
  readonly table?: TableSettings;
  /** Markdown-it options and typography shared with the live preview. */
  readonly preview?: MarkdownPreviewSettings;
  /**
   * `sanitize` renders author HTML and relies on the export worker to remove
   * active content; `escape` keeps the historical safe-by-default behavior.
   */
  readonly rawHtml?: ExportRawHtmlMode;
  /** Legacy alias used by tests and older callers. */
  readonly allowRawHtml?: boolean;
  readonly headingAnchors?: boolean;
  readonly tableWrappers?: boolean;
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
  readonly hasRawHtml: boolean;
}

export interface RenderedPlantUmlBlock {
  readonly svg?: string;
  readonly error?: string;
}

export interface ExportUserStyle {
  readonly source: string;
  readonly css: string;
}

export interface BuildExportHtmlOptions {
  readonly mode: HtmlExportMode;
  readonly title: string;
  readonly bodyHtml: string;
  readonly previewCss: string;
  readonly nonce?: string;
  /** Author `<style>` blocks, already sanitized and hoisted out of the body. */
  readonly authorStyles?: readonly string[];
  /** Sanitized `markdown.styles` entries. */
  readonly userStyles?: readonly ExportUserStyle[];
  readonly maxWidth?: string;
  readonly fontFamily?: string;
  readonly fontSize?: number | string;
  readonly lineHeight?: number | string;
  readonly theme?: ExportTheme;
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

function sanitizeCssValue(value: string): string {
  return value.replace(/[<>{};]/g, '').trim();
}

function hasHtmlToken(tokens: readonly Token[]): boolean {
  return tokens.some(
    (token) =>
      token.type === 'html_block' ||
      (token.children ?? []).some((child) => child.type === 'html_inline'),
  );
}

function splitFrontMatter(markdown: string): {
  readonly frontMatter: string | null;
  readonly body: string;
} {
  const match = /^(?:\uFEFF)?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown);
  if (!match) {
    return { frontMatter: null, body: markdown };
  }
  return {
    frontMatter: match[1] ?? '',
    body: markdown.slice(match[0].length),
  };
}

function renderFrontMatterTable(frontMatter: string): string {
  const rows = frontMatter.split(/\r?\n/).map((line) => {
    const colon = line.indexOf(':');
    if (colon < 0) {
      return [line.trim(), ''] as const;
    }
    return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()] as const;
  });
  const escapeCell = (value: string): string => value.replace(/\|/g, '\\|');
  return [
    '| Key | Value |',
    '| :--- | :--- |',
    ...rows.map(([key, value]) => `| ${escapeCell(key)} | ${escapeCell(value)} |`),
    '',
  ].join('\n');
}

function renderFrontMatter(
  frontMatter: string,
  mode: MarkdownPreviewSettings['frontMatter'],
): string {
  if (mode === 'hide') {
    return '';
  }
  if (mode === 'codeBlock') {
    return `\`\`\`yaml\n${frontMatter}\n\`\`\`\n\n`;
  }
  return `${renderFrontMatterTable(frontMatter)}\n`;
}

/**
 * Renders Markdown with the same shared pipeline and PlantUML fence handling
 * as the live preview, while collecting each diagram block for batch rendering.
 */
export function renderMarkdownForExport(options: ExportMarkdownOptions): ExportMarkdownPlan {
  const blocks: PlantUmlBlockPayload[] = [];
  const mermaidBlocks: string[] = [];
  const imageWarnings: string[] = [];
  const rawHtmlMode: ExportRawHtmlMode =
    options.rawHtml ?? (options.allowRawHtml === true ? 'sanitize' : 'escape');
  const preview = options.preview;

  const mermaidSettings = options.mermaid ?? DEFAULT_CONFIG.mermaid;
  const tableSettings = options.table ?? DEFAULT_CONFIG.table;
  const md = createSharedMarkdownRenderer({
    html: rawHtmlMode === 'sanitize',
    linkify: preview?.linkify ?? true,
    breaks: preview?.breaks ?? false,
    typographer: preview?.typographer ?? false,
    getGithubSettings: () => options.github,
    getPlantUmlSettings: () => options.plantuml,
    getMermaidSettings: () => mermaidSettings,
    getTableSettings: () => tableSettings,
    getAllowedRoot: () => options.allowedRoot,
    headingAnchors: options.headingAnchors !== false,
    tableWrappers: options.tableWrappers !== false,
    mermaidIncludes: false,
    renderPlantUmlBlock: (block) => {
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
      if (lang === 'mermaid' && mermaidSettings.enabled) {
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
  const env = { currentDocument };
  const { frontMatter, body } = splitFrontMatter(options.markdown);
  const markdown =
    frontMatter === null
      ? options.markdown
      : `${renderFrontMatter(frontMatter, preview?.frontMatter ?? 'hide')}${body}`;
  const tokens = md.parse(markdown, env);
  const hasRawHtml = hasHtmlToken(tokens);
  const html = md.renderer.render(tokens, md.options, env);
  return { html, blocks, mermaidBlocks, imageWarnings, hasRawHtml };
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
  fitMode: PlantUmlFitMode = 'actual',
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
    return `<figure class="mpk-plantuml plantuml puml" data-fit="${fitMode}" aria-label="PlantUML diagram">${result.svg}</figure>\n`;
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
  fitMode: PlantUmlFitMode = 'fit',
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
    return `<figure class="mpk-mermaid mermaid" data-fit="${fitMode}" aria-label="Mermaid diagram">${result.svg}</figure>\n`;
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

function renderStyleTag(css: string, source: string): string {
  return `<style data-mpk-source="${escapeAttribute(source)}">\n${css}\n  </style>`;
}

function renderDocumentVariables(options: BuildExportHtmlOptions): string {
  const maxWidth =
    typeof options.maxWidth === 'string' && options.maxWidth.trim().length > 0
      ? sanitizeCssValue(options.maxWidth)
      : '1680px';
  const fontFamily =
    typeof options.fontFamily === 'string' && options.fontFamily.trim().length > 0
      ? sanitizeCssValue(options.fontFamily)
      : '-apple-system, BlinkMacSystemFont, "Segoe WPC", "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif';
  const fontSize =
    typeof options.fontSize === 'number'
      ? `${options.fontSize}px`
      : sanitizeCssValue(options.fontSize ?? '14px');
  const lineHeight =
    typeof options.lineHeight === 'number'
      ? String(options.lineHeight)
      : sanitizeCssValue(options.lineHeight ?? '1.5');

  return `:root {
  --mpk-content-max-width: ${maxWidth};
  --mpk-font-family: ${fontFamily};
  --mpk-font-size: ${fontSize};
  --mpk-line-height: ${lineHeight};
}`;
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
  const theme: ExportTheme = options.theme ?? 'light';
  const articleClasses = 'markdown-body markdown-preview crossnote';

  const cdnLinks = isCdn ? `${renderCdnStylesheets()}\n  ` : '';
  const githubCss = isCdn ? '' : `${OFFLINE_GITHUB_MARKDOWN_CSS}\n`;
  const cdnScripts = isCdn
    ? `\n  ${renderCdnScripts()}\n  <script nonce="${escapeHtml(nonce)}">${CDN_INIT_SCRIPT}</script>`
    : '';
  const userStyles = (options.userStyles ?? [])
    .map((style) => ({ ...style, sanitized: sanitizeCssText(style.css) }))
    .filter((style) => style.sanitized.safe && style.sanitized.css.length > 0)
    .map((style) =>
      renderStyleTag(style.sanitized.css, `markdown.styles:${style.source}`),
    )
    .join('\n  ');
  const authorStyles = (options.authorStyles ?? [])
    .map((css) => sanitizeCssText(css))
    .filter((style) => style.safe && style.css.length > 0)
    .map((style, index) => renderStyleTag(style.css, `author:${index + 1}`))
    .join('\n  ');

  return `<!DOCTYPE html>
<html lang="en" data-mpk-theme="${theme}">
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
  <style>
${renderDocumentVariables(options)}
  </style>
  ${userStyles ? `${userStyles}\n  ` : ''}${authorStyles}
</head>
<body for="html-export" data-mpk-mode="export">
  <main class="mpk-export-page">
    <article class="${articleClasses}">
${options.bodyHtml}
    </article>
  </main>${cdnScripts}
</body>
</html>`;
}
