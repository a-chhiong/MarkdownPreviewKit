/**
 * Self-contained styles for exported HTML documents.
 *
 * Offline exports must never reference the network, so the GitHub-flavoured
 * Markdown styling below is inlined and uses `prefers-color-scheme` for
 * Light/Dark support. CDN exports reference pinned, SRI-verified assets from
 * jsDelivr while still inlining every PlantUML `<svg>`.
 */

export interface CdnStylesheet {
  readonly href: string;
  readonly integrity: string;
  readonly media?: string;
}

export interface CdnScript {
  readonly src: string;
  readonly integrity: string;
}

export const CDN_STYLESHEETS: readonly CdnStylesheet[] = [
  {
    href: 'https://cdn.jsdelivr.net/npm/github-markdown-css@5.9.0/github-markdown.min.css',
    integrity: 'sha384-mYBW/AGDT6JhlmN0DlBZPH4430+HhjMvn1xOSmsXnjSDn+zfyMwb3xCym6H5ICgn',
  },
  {
    href: 'https://cdn.jsdelivr.net/npm/highlight.js@11.12.0/styles/github.min.css',
    integrity: 'sha384-eFTL69TLRZTkNfYZOLM+G04821K1qZao/4QLJbet1pP4tcF+fdXq/9CdqAbWRl/L',
    media: '(prefers-color-scheme: light)',
  },
  {
    href: 'https://cdn.jsdelivr.net/npm/highlight.js@11.12.0/styles/github-dark.min.css',
    integrity: 'sha384-wH75j6z1lH97ZOpMOInqhgKzFkAInZPPSPlZpYKYTOqsaizPvhQZmAtLcPKXpLyH',
    media: '(prefers-color-scheme: dark)',
  },
  {
    href: 'https://cdn.jsdelivr.net/npm/katex@0.19.1/dist/katex.min.css',
    integrity: 'sha384-WwGtaC6ywCHxA5cstpj/3+xIZvTez8dq2IcBQaXRkenHZ7FVVq1ZROtURwfbtTlG',
  },
];

export const CDN_SCRIPTS: readonly CdnScript[] = [
  {
    src: 'https://cdn.jsdelivr.net/gh/highlightjs/cdn-release@11.12.0/build/highlight.min.js',
    integrity: 'sha384-wjfDDhOPPdjtva8vWBhWeVprSpmxisEu5aYT3q1JyACqXpdKpo3PWZTMVq24MBix',
  },
  {
    src: 'https://cdn.jsdelivr.net/npm/katex@0.19.1/dist/katex.min.js',
    integrity: 'sha384-a1WQdjRj162i159OYq041X6I4K8NenkrI09LlPmiHg0YOb7CR+wJOraXwK9abpnE',
  },
  {
    src: 'https://cdn.jsdelivr.net/npm/katex@0.19.1/dist/contrib/auto-render.min.js',
    integrity: 'sha384-bjyGPfbij8/NDKJhSGZNP/khQVgtHUE5exjm4Ydllo42FwIgYsdLO2lXGmRBf5Mz',
  },
];

/**
 * Small, CSP-safe initializer for the optional CDN runtimes. Every feature is
 * guarded so the document still degrades to readable static markup offline.
 */
export const CDN_INIT_SCRIPT = `(function () {
  'use strict';
  try {
    if (window.hljs && typeof window.hljs.highlightAll === 'function') {
      window.hljs.highlightAll();
    }
  } catch (err) { /* Static code blocks remain readable. */ }
  try {
    if (typeof window.renderMathInElement === 'function') {
      window.renderMathInElement(document.body, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '\\\\[', right: '\\\\]', display: true },
          { left: '$', right: '$', display: false },
          { left: '\\\\(', right: '\\\\)', display: false }
        ],
        throwOnError: false,
        ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code', 'option']
      });
    }
  } catch (err) { /* Math delimiters remain visible as text. */ }
})();`;

/**
 * Page shell, PlantUML figure cards, error cards, and Mermaid containers.
 * Deliberately contains no `url(...)` or remote references.
 */
export const EXPORT_BASE_CSS = `
:root {
  color-scheme: light;
  --mpk-page-bg: #ffffff;
  --mpk-page-fg: #1f2328;
  --mpk-muted: #59636e;
  --mpk-border: #d1d9e0;
  --mpk-table-border: rgba(0, 0, 0, 0.18);
  --mpk-table-head-bg: #f6f8fa;
  --mpk-table-stripe-bg: #f6f8fa;
  --mpk-code-bg: #f3f3f3;
  --mpk-link: #0969da;
  --mpk-content-max-width: 1680px;
  --mpk-page-pad-inline: clamp(0.25rem, 5vw - 2rem, 4rem);
  --mpk-font-family: -apple-system, BlinkMacSystemFont, "Segoe WPC", "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji";
  --mpk-font-size: 14px;
  --mpk-line-height: 1.5;
}

:root[data-mpk-theme="dark"] {
  color-scheme: dark;
  --mpk-page-bg: #0d1117;
  --mpk-page-fg: #e6edf3;
  --mpk-muted: #9198a1;
  --mpk-border: #3d444d;
  --mpk-table-border: rgba(255, 255, 255, 0.18);
  --mpk-table-head-bg: #151b23;
  --mpk-table-stripe-bg: #151b23;
  --mpk-code-bg: #2b2b2b;
  --mpk-link: #4493f8;
}

:root[data-mpk-theme="auto"] {
  color-scheme: light dark;
}

@media (prefers-color-scheme: dark) {
  :root[data-mpk-theme="auto"] {
    --mpk-page-bg: #0d1117;
    --mpk-page-fg: #e6edf3;
    --mpk-muted: #9198a1;
    --mpk-border: #3d444d;
    --mpk-table-border: rgba(255, 255, 255, 0.18);
    --mpk-table-head-bg: #151b23;
    --mpk-table-stripe-bg: #151b23;
    --mpk-code-bg: #2b2b2b;
    --mpk-link: #4493f8;
  }
}

* { box-sizing: border-box; }

html {
  -webkit-text-size-adjust: 100%;
  scroll-behavior: smooth;
}

body {
  margin: 0;
  padding: 0;
  background: var(--mpk-page-bg);
  color: var(--mpk-page-fg);
  font-family: var(--mpk-font-family);
  font-size: var(--mpk-font-size);
  font-weight: 400;
  line-height: var(--mpk-line-height);
}

.mpk-export-page {
  width: 100%;
  padding-block: 14px clamp(2rem, 3vw, 3rem);
}

/*
 * Keep the content width independent from the page gutters. The article owns
 * the padding, so author CSS that sets width: 100% plus its own padding still
 * spans the full page like an MPE export, while the default layout reaches the
 * full 1680px content width at 1920px.
 */
.mpk-export-page > .markdown-body {
  max-width: calc(var(--mpk-content-max-width) + var(--mpk-page-pad-inline) + var(--mpk-page-pad-inline));
  margin-inline: auto;
  padding-block: 0;
  padding-inline:
    max(var(--mpk-page-pad-inline), env(safe-area-inset-left, 0px))
    max(var(--mpk-page-pad-inline), env(safe-area-inset-right, 0px));
  background: transparent;
}

[id] {
  scroll-margin-top: 1.5rem;
}

.mpk-plantuml,
.mpk-mermaid {
  display: block;
  margin: 1em 0;
  padding: 0;
  overflow-x: auto;
  border: 0;
  border-radius: 0;
  background: transparent;
  text-align: center;
}

/* Match the inline preview's Mermaid diagram card. */
.mpk-mermaid {
  padding: 0.75rem;
  border: 1px solid var(--mpk-border);
  border-radius: 6px;
  background: var(--mpk-page-bg);
}

.mpk-plantuml svg,
.mpk-mermaid svg {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 0 auto;
}

.mpk-plantuml[data-fit="fit"] svg,
.mpk-mermaid[data-fit="fit"] svg {
  width: 100%;
  max-width: 100%;
}

.mpk-plantuml[data-fit="actual"] svg,
.mpk-mermaid[data-fit="actual"] svg {
  width: auto;
  max-width: 100%;
}

.mpk-plantuml[data-fit="stretch"] svg,
.mpk-mermaid[data-fit="stretch"] svg {
  width: 100%;
  max-width: none;
}

@media print {
  .mpk-plantuml,
  .mpk-mermaid {
    break-inside: avoid;
    max-height: none;
  }
}

.mpk-puml-error {
  margin: 1.25em 0;
  padding: 0.75rem 1rem;
  border: 1px solid #cf222e;
  border-radius: 6px;
  background: #ffebe9;
  color: #82071e;
}

@media (prefers-color-scheme: dark) {
  .mpk-puml-error {
    border-color: #f85149;
    background: #2d1214;
    color: #ff7b72;
  }
}

.mpk-puml-error p {
  margin: 0 0 0.5rem;
  font-weight: 600;
}

.mpk-puml-error pre {
  margin: 0;
  padding: 0;
  overflow-x: auto;
  border: 0;
  background: transparent;
  color: inherit;
  font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
  font-size: 0.85rem;
  white-space: pre-wrap;
  word-break: break-word;
}

.mpk-mermaid-error {
  margin: 1.25em 0;
  padding: 0.75rem 1rem;
  border: 1px solid #be1100;
  border-radius: 6px;
  background: rgba(190, 17, 0, 0.08);
  color: #b31d28;
}

.mpk-mermaid-error p {
  margin: 0 0 0.5rem;
  font-weight: 600;
}

.mpk-mermaid-error pre {
  margin: 0;
  padding: 0;
  overflow-x: auto;
  border: 0;
  background: transparent;
  color: inherit;
  font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
  font-size: 0.85rem;
  white-space: pre-wrap;
  word-break: break-word;
}

/* Deliberately redundant with preview.css so exports remain readable if the
   extension stylesheet is ever missing from a packaged build. */
.markdown-alert { margin: 1em 0; }
.markdown-alert-title { display: flex; align-items: center; gap: 0.5em; font-weight: 600; }
.markdown-alert-icon { flex-shrink: 0; fill: currentColor; }

@media (prefers-color-scheme: dark) {
  .markdown-alert-note { --mpk-alert-accent: #4493f8; --mpk-alert-bg: rgba(68, 147, 248, 0.1); }
  .markdown-alert-tip { --mpk-alert-accent: #3fb950; --mpk-alert-bg: rgba(63, 185, 80, 0.1); }
  .markdown-alert-important { --mpk-alert-accent: #ab7df8; --mpk-alert-bg: rgba(171, 125, 248, 0.1); }
  .markdown-alert-warning { --mpk-alert-accent: #d29922; --mpk-alert-bg: rgba(210, 153, 34, 0.1); }
  .markdown-alert-caution { --mpk-alert-accent: #f85149; --mpk-alert-bg: rgba(248, 81, 73, 0.1); }
}

ul.task-list-container { list-style: none; padding-left: 1.5em; }
ol.task-list-container { list-style: decimal; }
.task-list-item-checkbox { vertical-align: middle; }
.footnotes { font-size: 0.9em; color: var(--mpk-muted); }
.footnotes-sep { border: 0; border-top: 1px solid var(--mpk-border); margin: 1.75em 0 1em; }
.footnote-backref { text-decoration: none; margin-left: 0.25em; }

/* Responsive Markdown tables */
.mpk-table-frame {
  --mpk-table-cell-padding: 5px 10px;
  --mpk-table-cell-border: 0;
  --mpk-table-cell-bg: transparent;
  --mpk-table-cell-overlay: transparent;
  --mpk-table-header-border-bottom: 1px solid var(--mpk-table-border);
  --mpk-table-header-weight: 600;
  --mpk-table-header-bg: transparent;
  --mpk-table-header-overlay: transparent;
  --mpk-table-sticky-bg: var(--mpk-page-bg, var(--vscode-editor-background, #ffffff));
  --mpk-table-row-border-top: 1px solid var(--mpk-table-border);
  --mpk-table-min-width: 100%;
  --mpk-table-font-variant: normal;
  position: relative;
  max-width: 100%;
  margin: 0 0 0.7em;
}

.mpk-table-scroll {
  max-width: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  overscroll-behavior-inline: contain;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
  scrollbar-color: transparent transparent;
  border: 0;
  border-radius: 0;
  background: transparent;
}

.mpk-table-scroll::-webkit-scrollbar {
  width: 0;
  height: 0;
}

.mpk-table-wide .mpk-table-scroll {
  scrollbar-width: thin;
}

.mpk-table-wide .mpk-table-scroll::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

.mpk-table-wide .mpk-table-scroll::-webkit-scrollbar-track {
  background: transparent;
}

.mpk-table-wide .mpk-table-scroll::-webkit-scrollbar-button {
  display: none;
}

.mpk-table-wide .mpk-table-scroll::-webkit-scrollbar-thumb {
  background: transparent;
  border-radius: 4px;
}

.mpk-table-wide:hover .mpk-table-scroll,
.mpk-table-wide:focus-within .mpk-table-scroll {
  scrollbar-color: var(--mpk-border) transparent;
}

.mpk-table-wide:hover .mpk-table-scroll::-webkit-scrollbar-thumb,
.mpk-table-wide:focus-within .mpk-table-scroll::-webkit-scrollbar-thumb {
  background: var(--mpk-border);
}

.mpk-table-scroll:focus-visible {
  outline: 2px solid var(--mpk-link);
  outline-offset: 2px;
}

.mpk-table-scroll > table {
  display: table;
  width: max-content;
  min-width: var(--mpk-table-min-width, 100%);
  max-width: none;
  margin: 0;
  border-collapse: collapse;
  border-spacing: 0;
  font-variant-numeric: var(--mpk-table-font-variant, normal);
}

.mpk-table-scroll > table tr,
.mpk-table-scroll > table > tbody > tr:nth-child(n) {
  border: 0;
  background-color: transparent;
}

.mpk-table-scroll > table th,
.mpk-table-scroll > table td {
  padding: var(--mpk-table-cell-padding, 5px 10px);
  border: var(--mpk-table-cell-border, 0);
  background-color: var(--mpk-table-cell-bg);
  background-image: linear-gradient(var(--mpk-table-cell-overlay), var(--mpk-table-cell-overlay));
  vertical-align: top;
}

.mpk-table-scroll > table th {
  text-align: left;
  font-weight: var(--mpk-table-header-weight, 600);
  background-color: var(--mpk-table-header-bg);
  background-image: linear-gradient(var(--mpk-table-header-overlay), var(--mpk-table-header-overlay));
  border-bottom: var(--mpk-table-header-border-bottom, 1px solid var(--mpk-table-border));
}

.mpk-table-scroll > table > tbody > tr + tr > td {
  border-top: var(--mpk-table-row-border-top, 1px solid var(--mpk-table-border));
}

/* Table style presets */
.mpk-table-frame.mpk-table-style-github {
  --mpk-table-cell-padding: 6px 13px;
  --mpk-table-cell-border: 1px solid var(--mpk-table-border);
  --mpk-table-cell-bg: var(--mpk-page-bg, var(--vscode-editor-background, #ffffff));
  --mpk-table-header-bg: var(--mpk-page-bg, var(--vscode-editor-background, #ffffff));
  --mpk-table-min-width: 0;
  --mpk-table-font-variant: tabular-nums;
}

.mpk-table-frame.mpk-table-style-github .mpk-table-scroll > table > tbody > tr:nth-child(2n) {
  --mpk-table-cell-overlay: var(--mpk-table-stripe-bg);
}

.mpk-table-frame.mpk-table-style-striped {
  --mpk-table-cell-padding: 6px 12px;
  --mpk-table-cell-border: 0;
  --mpk-table-cell-bg: var(--mpk-page-bg, var(--vscode-editor-background, #ffffff));
  --mpk-table-header-bg: var(--mpk-page-bg, var(--vscode-editor-background, #ffffff));
  --mpk-table-header-overlay: var(--mpk-table-head-bg);
  --mpk-table-row-border-top: 0;
}

.mpk-table-frame.mpk-table-style-striped .mpk-table-scroll > table > tbody > tr:nth-child(2n) {
  --mpk-table-cell-overlay: var(--mpk-table-stripe-bg);
}

.mpk-table-frame.mpk-table-style-bordered {
  --mpk-table-cell-padding: 6px 12px;
  --mpk-table-cell-border: 1px solid var(--mpk-table-border);
  --mpk-table-header-bg: var(--mpk-page-bg, var(--vscode-editor-background, #ffffff));
  --mpk-table-header-overlay: var(--mpk-table-head-bg);
}

.mpk-table-frame.mpk-table-style-minimal {
  --mpk-table-cell-padding: 4px 10px;
  --mpk-table-cell-border: 0;
  --mpk-table-row-border-top: 0;
  --mpk-table-header-border-bottom: 2px solid var(--mpk-table-border);
}

.mpk-table-wide .mpk-table-scroll > table > thead > tr > th:first-child {
  position: sticky;
  left: 0;
  z-index: 1;
  background-color: var(--mpk-table-sticky-bg);
  background-image: linear-gradient(var(--mpk-table-header-overlay), var(--mpk-table-header-overlay));
  box-shadow: 1px 0 0 var(--mpk-border);
}

.mpk-table-wide .mpk-table-scroll > table > tbody > tr > td:first-child {
  position: sticky;
  left: 0;
  z-index: 1;
  background-color: var(--mpk-table-sticky-bg);
  background-image: linear-gradient(var(--mpk-table-cell-overlay), var(--mpk-table-cell-overlay));
  box-shadow: 1px 0 0 var(--mpk-border);
}

@media (max-width: 640px) {
  .mpk-table-scroll > table th,
  .mpk-table-scroll > table td {
    padding: 0.4rem 0.55rem;
  }
}

@media print {
  .mpk-export-page > .markdown-body {
    max-width: none;
    padding-inline: 0;
  }

  .mpk-table-frame,
  .mpk-table-scroll {
    overflow: visible;
    border: 0;
    box-shadow: none;
  }

  .mpk-table-scroll > table {
    width: 100%;
    min-width: 0;
  }

  .mpk-table-wide .mpk-table-scroll > table > thead > tr > th:first-child,
  .mpk-table-wide .mpk-table-scroll > table > tbody > tr > td:first-child {
    position: static;
    box-shadow: none;
  }

  thead { display: table-header-group; }
  tr { break-inside: avoid; }
  @page { margin: 12mm; }
}

@media (max-width: 767px) {
  .mpk-export-page {
    padding-block: 1rem 2rem;
  }
}
`.trim();

/**
 * Clean GitHub-flavoured Markdown stylesheet for fully offline exports.
 * Inspired by GitHub's primer-markdown output but written for this project so
 * it can be inlined without any external font, image, or stylesheet request.
 */
export const OFFLINE_GITHUB_MARKDOWN_CSS = `
.markdown-body {
  --mpk-body-fg: #1f2328;
  --mpk-body-bg: #ffffff;
  --mpk-body-muted: #59636e;
  --mpk-body-border: #d1d9e0;
  --mpk-body-border-muted: #d8dee4;
  --mpk-body-code-bg: #f3f3f3;
  --mpk-body-link: #0969da;
  color: var(--mpk-body-fg);
  background: var(--mpk-body-bg);
  font-family: var(--mpk-font-family, -apple-system, BlinkMacSystemFont, "Segoe WPC", "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji");
  font-size: var(--mpk-font-size, 14px);
  font-weight: 400;
  line-height: var(--mpk-line-height, 1.5);
  word-wrap: break-word;
}

:root[data-mpk-theme="dark"] .markdown-body {
  --mpk-body-fg: #e6edf3;
  --mpk-body-bg: #0d1117;
  --mpk-body-muted: #9198a1;
  --mpk-body-border: #3d444d;
  --mpk-body-border-muted: #30363d;
  --mpk-body-code-bg: #2b2b2b;
  --mpk-body-link: #4493f8;
}

@media (prefers-color-scheme: dark) {
  :root[data-mpk-theme="auto"] .markdown-body {
    --mpk-body-fg: #e6edf3;
    --mpk-body-bg: #0d1117;
    --mpk-body-muted: #9198a1;
    --mpk-body-border: #3d444d;
    --mpk-body-border-muted: #30363d;
    --mpk-body-code-bg: #2b2b2b;
    --mpk-body-link: #4493f8;
  }
}

.markdown-body a { color: var(--mpk-body-link); text-decoration: none; }
.markdown-body a:hover { text-decoration: underline; }
.markdown-body strong { font-weight: 600; }
.markdown-body small { font-size: 90%; }
.markdown-body sub, .markdown-body sup { font-size: 75%; line-height: 0; position: relative; vertical-align: baseline; }
.markdown-body sub { bottom: -0.25em; }
.markdown-body sup { top: -0.5em; }

.markdown-body > :first-child {
  margin-top: 0;
}

.markdown-body h1, .markdown-body h2, .markdown-body h3,
.markdown-body h4, .markdown-body h5, .markdown-body h6 {
  margin-top: 24px;
  margin-bottom: 16px;
  font-weight: 600;
  line-height: 1.25;
}

.markdown-body h1 { font-size: 2em; padding-bottom: 0.3em; border-bottom: 1px solid var(--mpk-body-border-muted); }
.markdown-body h2 { font-size: 1.5em; padding-bottom: 0.3em; border-bottom: 1px solid var(--mpk-body-border-muted); }
.markdown-body h3 { font-size: 1.25em; }
.markdown-body h4 { font-size: 1em; }
.markdown-body h5 { font-size: 0.875em; }
.markdown-body h6 { font-size: 0.85em; color: var(--mpk-body-muted); }

.markdown-body p, .markdown-body blockquote, .markdown-body ul,
.markdown-body ol, .markdown-body dl, .markdown-body table,
.markdown-body pre, .markdown-body details { margin-top: 0; margin-bottom: 16px; }

.markdown-body ul, .markdown-body ol { margin-bottom: 0.7em; }
.markdown-body table { margin-bottom: 0.7em; }

.markdown-body blockquote {
  margin: 0;
  padding: 0 16px 0 10px;
  color: inherit;
  border-left: 5px solid var(--mpk-link);
  border-radius: 2px;
  background: var(--mpk-code-bg);
}

.markdown-body ul, .markdown-body ol { padding-left: 2em; }
.markdown-body li + li { margin-top: 0.25em; }
.markdown-body li > p { margin-top: 1em; }
.markdown-body li > p:first-child { margin-top: 0; }

.markdown-body hr {
  height: 0.25em;
  margin: 1.5em 0;
  padding: 0;
  border: 0;
  background: var(--mpk-body-border);
}

.markdown-body table {
  border-spacing: 0;
  border-collapse: collapse;
}

.markdown-body .mpk-table-scroll > table {
  display: table;
  width: max-content;
  min-width: var(--mpk-table-min-width, 100%);
  max-width: none;
  margin: 0;
}

.markdown-body table th, .markdown-body table td {
  padding: 5px 10px;
  border: 0;
}

.markdown-body table th {
  text-align: left;
  border-bottom: 1px solid var(--mpk-table-border);
  font-weight: 600;
}

.markdown-body table > tbody > tr + tr > td {
  border-top: 1px solid var(--mpk-table-border);
}

.markdown-body img { max-width: 100%; box-sizing: content-box; }

.markdown-body code, .markdown-body tt {
  padding: 0.15em 0.35em;
  margin: 0;
  font-size: 1em;
  line-height: 1.3;
  white-space: break-spaces;
  background: var(--mpk-body-code-bg);
  border-radius: 3px;
  font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
}

.markdown-body pre {
  padding: 16px;
  overflow: auto;
  font-size: 1em;
  line-height: 1.357em;
  background: var(--mpk-body-code-bg);
  border: 1px solid var(--mpk-body-border);
  border-radius: 3px;
  word-wrap: normal;
}

.markdown-body pre code, .markdown-body pre tt {
  display: inline;
  max-width: auto;
  padding: 0;
  margin: 0;
  overflow: visible;
  line-height: inherit;
  word-wrap: normal;
  background: transparent;
  border: 0;
  white-space: pre;
}

.markdown-body kbd {
  display: inline-block;
  padding: 3px 5px;
  font: 11px ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
  line-height: 10px;
  color: var(--mpk-body-fg);
  vertical-align: middle;
  background: var(--mpk-body-code-bg);
  border: 1px solid var(--mpk-body-border);
  border-bottom-color: var(--mpk-body-border-muted);
  border-radius: 6px;
  box-shadow: inset 0 -1px 0 var(--mpk-body-border-muted);
}

.markdown-body details summary { cursor: pointer; }
.markdown-body details:not([open]) > *:not(summary) { display: none; }

.markdown-body ul.task-list-container { list-style: none; padding-left: 1.5em; }
.markdown-body ol.task-list-container { list-style: decimal; }
.markdown-body .task-list-item-checkbox { vertical-align: middle; }
.markdown-body ul.task-list-container > .task-list-item .task-list-item-checkbox {
  margin: 0 0.45em 0.15em -1.35em;
}
.markdown-body ol.task-list-container > .task-list-item .task-list-item-checkbox {
  margin: 0 0.4em 0.15em 0;
}

.markdown-body .footnotes { font-size: 0.9em; color: var(--mpk-body-muted); }
.markdown-body .footnotes-sep { border: 0; border-top: 1px solid var(--mpk-body-border-muted); margin: 1.75em 0 1em; }

.markdown-body .markdown-alert {
  padding: 0.55em 1em;
  margin: 1em 0;
  border-left: 0.25em solid var(--mpk-alert-accent, #0969da);
  border-radius: 0 4px 4px 0;
  background: var(--mpk-alert-bg, rgba(9, 105, 218, 0.06));
}

@media (prefers-color-scheme: dark) {
  .markdown-body .markdown-alert-note { --mpk-alert-accent: #4493f8; --mpk-alert-bg: rgba(68, 147, 248, 0.1); }
  .markdown-body .markdown-alert-tip { --mpk-alert-accent: #3fb950; --mpk-alert-bg: rgba(63, 185, 80, 0.1); }
  .markdown-body .markdown-alert-important { --mpk-alert-accent: #ab7df8; --mpk-alert-bg: rgba(171, 125, 248, 0.1); }
  .markdown-body .markdown-alert-warning { --mpk-alert-accent: #d29922; --mpk-alert-bg: rgba(210, 153, 34, 0.1); }
  .markdown-body .markdown-alert-caution { --mpk-alert-accent: #f85149; --mpk-alert-bg: rgba(248, 81, 73, 0.1); }
}

.markdown-body .markdown-alert > :first-child { margin-top: 0; }
.markdown-body .markdown-alert > :last-child { margin-bottom: 0; }
.markdown-body .markdown-alert-title { color: var(--mpk-alert-accent, #0969da); margin-bottom: 0.35em; }
.markdown-body .markdown-alert-icon { fill: currentColor; }
`.trim();
