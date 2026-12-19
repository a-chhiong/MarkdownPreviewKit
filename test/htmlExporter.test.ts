import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, DEFAULT_MARKDOWN_PREVIEW_SETTINGS } from '../src/shared/config';
import {
  buildExportHtml,
  renderMarkdownForExport,
  replaceMermaidPlaceholders,
  replacePlantUmlPlaceholders,
} from '../src/host/export/htmlDocumentBuilder';
import {
  CDN_INIT_SCRIPT,
  CDN_SCRIPTS,
  CDN_STYLESHEETS,
} from '../src/host/export/htmlStyles';
import { buildExportWorkerHtml } from '../src/host/export/plantumlBatchRenderer';

const REPO_ROOT = path.resolve(__dirname, '..');
const PREVIEW_CSS = fs.readFileSync(
  path.join(REPO_ROOT, 'src', 'webview', 'preview', 'preview.css'),
  'utf8',
);

const SAFE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40" role="img">' +
  '<title>Sequence diagram</title>' +
  '<rect width="120" height="40" fill="currentColor" opacity="0.1"/>' +
  '<text x="8" y="24">Alice -&gt; Bob</text>' +
  '</svg>';

describe('htmlExporter', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mpk-export-'));
    tempDirs.push(dir);
    return dir;
  }

  function makeDocInfo(dir: string) {
    const docPath = path.join(dir, 'README.md');
    return {
      scheme: 'file',
      fsPath: docPath,
      uriString: `file://${docPath.replace(/\\/g, '/')}`,
    };
  }

  function makeMarkdown(): string {
    return [
      '# Export Showcase <script>alert("title")</script>',
      '',
      '> [!NOTE]',
      '> Offline alert with **bold** text.',
      '',
      '- [x] Finished task',
      '- [ ] Open task',
      '',
      'Launch :rocket: and keep [^1] intact.',
      '',
      '[^1]: Footnote body.',
      '',
      '```plantuml',
      '@startuml',
      '!include ./shared.puml',
      'Alice -> Bob : Hello',
      '@enduml',
      '```',
      '',
      '```typescript',
      'const answer = 42;',
      '```',
    ].join('\n');
  }

  it('builds a fully offline document with inline SVG and GitHub Markdown extras', () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'shared.puml'), 'participant Shared', 'utf8');

    const plan = renderMarkdownForExport({
      mode: 'offline',
      markdown: makeMarkdown(),
      document: makeDocInfo(dir),
      allowedRoot: dir,
      plantuml: DEFAULT_CONFIG.plantuml,
      github: DEFAULT_CONFIG.github,
    });

    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0]?.source).toContain('!include ./shared.puml');
    expect(Object.keys(plan.blocks[0]?.includes.files ?? {})).toEqual([
      '/__ws__/shared.puml',
    ]);

    const bodyHtml = replacePlantUmlPlaceholders(plan.html, [{ svg: SAFE_SVG }]);
    expect(bodyHtml).toContain('<figure class="mpk-plantuml plantuml puml"');
    expect(bodyHtml).toContain('<svg');
    expect(bodyHtml).not.toContain('mpk-puml-export');

    const html = buildExportHtml({
      mode: 'offline',
      title: 'My <script>Export</script>',
      bodyHtml,
      previewCss: PREVIEW_CSS,
    });

    // Title is escaped and raw Markdown HTML is escaped by default.
    expect(html).toContain('<title>My &lt;script&gt;Export&lt;/script&gt;</title>');
    expect(html).toContain('&lt;script&gt;alert(&quot;title&quot;)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert("title")</script>');

    // GitHub extras are present.
    expect(html).toContain('class="markdown-alert markdown-alert-note"');
    expect(html).toContain('task-list-item-checkbox');
    expect(html).toContain('class="footnote-ref"');
    expect(html).toContain('<section class="footnotes">');
    expect(html).toContain('🚀');

    // Inline SVG and the extension preview stylesheet are embedded.
    expect(html).toContain('<svg');
    expect(html).toContain('.puml-preview');
    expect(html).toContain('.markdown-body');

    // Strict offline CSP and zero CDN stylesheet/script references.
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("script-src 'none'");
    expect(html).not.toContain('cdn.jsdelivr.net');
    expect(html).not.toMatch(/<script\b[^>]*\bsrc="https?:/i);
    expect(html).not.toMatch(/<link\b[^>]*\bhref="https?:/i);
  });

  it('builds a CDN document with pinned SRI assets and inline PlantUML SVG', () => {
    const dir = makeTempDir();
    const markdown = [
      '# CDN Export',
      '',
      'Inline math $E = mc^2$ and a Mermaid diagram:',
      '',
      '```mermaid',
      'graph TD; A-->B;',
      '```',
      '',
      '```plantuml',
      '@startuml',
      'Alice -> Bob',
      '@enduml',
      '```',
    ].join('\n');

    const plan = renderMarkdownForExport({
      mode: 'cdn',
      markdown,
      document: makeDocInfo(dir),
      allowedRoot: dir,
      plantuml: DEFAULT_CONFIG.plantuml,
      github: DEFAULT_CONFIG.github,
    });
    expect(plan.blocks).toHaveLength(1);
    expect(plan.mermaidBlocks).toHaveLength(1);
    expect(plan.mermaidBlocks[0]).toContain('graph TD; A-->B;');
    expect(plan.html).toContain('data-mpk-mermaid-index="0"');

    const bodyHtml = replaceMermaidPlaceholders(
      replacePlantUmlPlaceholders(plan.html, [{ svg: SAFE_SVG }]),
      [{ svg: SAFE_SVG }],
    );
    const html = buildExportHtml({
      mode: 'cdn',
      title: 'CDN Export',
      bodyHtml,
      previewCss: PREVIEW_CSS,
      nonce: 'test-nonce-123',
    });

    const externalTags = [
      ...html.matchAll(/<(?:link|script)\b[^>]*(?:href|src)="(https:\/\/[^"]+)"[^>]*>/g),
    ];
    expect(externalTags).toHaveLength(CDN_STYLESHEETS.length + CDN_SCRIPTS.length);
    for (const [tag, url] of externalTags) {
      expect(url).toMatch(/^https:\/\/cdn\.jsdelivr\.net\//);
      expect(tag).toContain('integrity="sha384-');
      expect(tag).toContain('crossorigin="anonymous"');
    }

    expect(html).toContain('<script nonce="test-nonce-123">');
    expect(html).toContain("script-src 'nonce-test-nonce-123' https://cdn.jsdelivr.net");
    expect(html).toContain('<svg');
    expect(html).toContain('<figure class="mpk-mermaid mermaid"');
    expect(html).not.toContain('mermaid.min.js');
    expect(html).not.toContain('plantuml.server');
    expect(html).not.toContain('localhost');

    // KaTeX delimiter literals must survive both the TS template literal and
    // the generated inline <script>.
    expect(CDN_INIT_SCRIPT).toContain("left: '\\\\[', right: '\\\\]'");
    expect(CDN_INIT_SCRIPT).toContain("left: '\\\\(', right: '\\\\)'");
  });

  it('replaces Mermaid placeholders and escapes render errors', () => {
    const plan = renderMarkdownForExport({
      mode: 'offline',
      markdown: '```mermaid\ngraph TD; A-->B;\n```',
      document: makeDocInfo(makeTempDir()),
      plantuml: DEFAULT_CONFIG.plantuml,
      github: DEFAULT_CONFIG.github,
    });
    expect(plan.mermaidBlocks).toHaveLength(1);

    const ok = replaceMermaidPlaceholders(plan.html, [{ svg: SAFE_SVG }]);
    expect(ok).toContain('<figure class="mpk-mermaid mermaid"');
    expect(ok).toContain('<svg');

    const withError = replaceMermaidPlaceholders(plan.html, [
      { error: '<script>alert("mermaid")</script>' },
    ]);
    expect(withError).toContain('&lt;script&gt;alert(&quot;mermaid&quot;)&lt;/script&gt;');
    expect(withError).not.toContain('<script>alert("mermaid")</script>');

    const invalid = replaceMermaidPlaceholders(plan.html, [{ svg: '<div>not svg</div>' }]);
    expect(invalid).toContain('invalid SVG markup');

    const missing = replaceMermaidPlaceholders(plan.html, []);
    expect(missing).toContain('Mermaid diagram was not rendered.');
  });

  it('escapes diagram errors and rejects non-SVG renderer output', () => {
    const plan = renderMarkdownForExport({
      mode: 'offline',
      markdown: '```plantuml\nAlice -> Bob\n```',
      document: { scheme: 'untitled', fsPath: '', uriString: 'untitled:Untitled-1' },
      plantuml: DEFAULT_CONFIG.plantuml,
      github: DEFAULT_CONFIG.github,
    });
    expect(plan.blocks).toHaveLength(1);

    const withError = replacePlantUmlPlaceholders(plan.html, [
      { error: '<script>alert("diagram")</script>' },
    ]);
    expect(withError).toContain('&lt;script&gt;alert(&quot;diagram&quot;)&lt;/script&gt;');
    expect(withError).not.toContain('<script>alert("diagram")</script>');

    const withInvalidSvg = replacePlantUmlPlaceholders(plan.html, [
      { svg: '<div>not an svg</div>' },
    ]);
    expect(withInvalidSvg).toContain('PlantUML renderer returned invalid SVG markup.');

    const withMissingResult = replacePlantUmlPlaceholders(plan.html, []);
    expect(withMissingResult).toContain('PlantUML diagram was not rendered.');
  });

  it('can opt in to raw Markdown HTML for trusted authoring workflows', () => {
    const options = {
      mode: 'offline' as const,
      markdown: '# Trusted <kbd>Ctrl</kbd> markup',
      document: { scheme: 'untitled', fsPath: '', uriString: 'untitled:Untitled-1' },
      plantuml: DEFAULT_CONFIG.plantuml,
      github: DEFAULT_CONFIG.github,
    };

    const escaped = renderMarkdownForExport(options);
    expect(escaped.html).toContain('&lt;kbd&gt;Ctrl&lt;/kbd&gt;');
    expect(escaped.html).not.toContain('<kbd>Ctrl</kbd>');

    const allowed = renderMarkdownForExport({ ...options, allowRawHtml: true });
    expect(allowed.html).toContain('<kbd>Ctrl</kbd>');
  });

  it('honors markdown.preview.breaks for soft line breaks in blockquotes', () => {
    const options = {
      mode: 'offline' as const,
      markdown: '> 測試\n> 在測試',
      document: { scheme: 'untitled', fsPath: '', uriString: 'untitled:Untitled-1' },
      plantuml: DEFAULT_CONFIG.plantuml,
      github: DEFAULT_CONFIG.github,
    };

    const hardBreaks = renderMarkdownForExport({
      ...options,
      preview: { ...DEFAULT_MARKDOWN_PREVIEW_SETTINGS, breaks: true },
    });
    expect(hardBreaks.html).toContain('測試<br>');
    expect(hardBreaks.html).toContain('在測試');

    const softBreaks = renderMarkdownForExport({
      ...options,
      preview: { ...DEFAULT_MARKDOWN_PREVIEW_SETTINGS, breaks: false },
    });
    expect(softBreaks.html).not.toContain('<br>');
  });

  it('honors markdown.preview.frontMatter modes', () => {
    const options = {
      mode: 'offline' as const,
      markdown: '---\ntitle: Test\nowner: Me\n---\n\n# Body',
      document: { scheme: 'untitled', fsPath: '', uriString: 'untitled:Untitled-1' },
      plantuml: DEFAULT_CONFIG.plantuml,
      github: DEFAULT_CONFIG.github,
    };

    const hidden = renderMarkdownForExport({
      ...options,
      preview: { ...DEFAULT_MARKDOWN_PREVIEW_SETTINGS, frontMatter: 'hide' },
    });
    expect(hidden.html).not.toContain('title: Test');
    expect(hidden.html).toContain('<h1 id="body">');

    const code = renderMarkdownForExport({
      ...options,
      preview: { ...DEFAULT_MARKDOWN_PREVIEW_SETTINGS, frontMatter: 'codeBlock' },
    });
    expect(code.html).toContain('<code class="language-yaml">title: Test');

    const table = renderMarkdownForExport({
      ...options,
      preview: { ...DEFAULT_MARKDOWN_PREVIEW_SETTINGS, frontMatter: 'table' },
    });
    expect(table.html).toContain('<th style="text-align:left">Key</th>');
    expect(table.html).toContain('<td style="text-align:left">title</td>');
    expect(table.html).toContain('<td style="text-align:left">Test</td>');
  });

  it('uses the MPE-compatible export DOM and hoists author CSS', () => {
    const html = buildExportHtml({
      mode: 'offline',
      title: 'DOM contract',
      bodyHtml: '<p>Body</p>',
      previewCss: '',
      authorStyles: ['.markdown-preview { max-width: 1200px; }'],
      userStyles: [{ source: 'custom.css', css: '.custom { color: red; }' }],
      maxWidth: 'none',
      fontFamily: 'Georgia, serif',
      fontSize: 18,
      lineHeight: 1.7,
      theme: 'light',
    });

    expect(html).toContain('<body for="html-export" data-mpk-mode="export">');
    expect(html).toContain(
      '<article class="markdown-body markdown-preview crossnote">',
    );
    expect(html).toContain('<html lang="en" data-mpk-theme="light">');
    expect(html).toContain('--mpk-content-max-width: none;');
    expect(html).toContain('--mpk-font-family: Georgia, serif;');
    expect(html).toContain('--mpk-font-size: 18px;');
    expect(html).toContain('--mpk-line-height: 1.7;');
    expect(html).toContain('data-mpk-source="markdown.styles:custom.css"');
    expect(html).toContain('data-mpk-source="author:1"');
    expect(html).toContain('.markdown-preview { max-width: 1200px; }');
    expect(html.indexOf('data-mpk-source="author:1"')).toBeGreaterThan(
      html.indexOf('data-mpk-source="markdown.styles:custom.css"'),
    );
  });

  it('renders export heading anchors, table wrappers, and raw HTML', () => {
    const plan = renderMarkdownForExport({
      mode: 'offline',
      markdown: [
        '## IF 回覆總覽',
        '',
        '<div class="if-summary-table">',
        '',
        '| A | B | C | D | E |',
        '| :-- | :-- | :-- | :-- | :-- |',
        '| 1 | 2 | 3 | 4 | 5 |',
        '',
        '</div>',
      ].join('\n'),
      document: makeDocInfo(makeTempDir()),
      plantuml: DEFAULT_CONFIG.plantuml,
      github: DEFAULT_CONFIG.github,
      rawHtml: 'sanitize',
    });

    expect(plan.hasRawHtml).toBe(true);
    expect(plan.html).toContain('<h2 id="if-回覆總覽">');
    expect(plan.html).toContain('class="if-summary-table"');
    expect(plan.html).toContain('class="mpk-table-frame mpk-table-wide"');
  });

  it('bakes the configured table style into exported markup and styles', () => {
    const plan = renderMarkdownForExport({
      mode: 'offline',
      markdown: '| A | B |\n| :-- | :-- |\n| 1 | 2 |',
      document: makeDocInfo(makeTempDir()),
      plantuml: DEFAULT_CONFIG.plantuml,
      github: DEFAULT_CONFIG.github,
      table: { style: 'github' },
    });

    expect(plan.html).toContain(
      '<div class="mpk-table-frame mpk-table-style-github" data-mpk-table data-mpk-table-style="github">',
    );

    const html = buildExportHtml({
      mode: 'offline',
      title: 'Table Style',
      bodyHtml: plan.html,
      previewCss: PREVIEW_CSS,
      theme: 'dark',
    });
    expect(html).toContain('mpk-table-style-github');
    expect(html).toContain('.mpk-table-frame.mpk-table-style-github');
    expect(html).toContain('--mpk-table-stripe-bg: #151b23;');
  });

  it('builds a strict-CSP export worker shell', () => {
    const html = buildExportWorkerHtml({
      title: 'Export <Worker>',
      cspSource: 'vscode-webview://test',
      exportWorkerJsUri: 'vscode-webview://test/dist/exportWorker.js',
      nonce: 'worker-nonce',
    });

    expect(html).toContain('data-mpk-mode="export"');
    expect(html).toContain("script-src 'nonce-worker-nonce'");
    expect(html).not.toContain('unsafe-eval');
    expect(html).not.toContain('wasm-unsafe-eval');
    expect(html).toContain('&lt;Worker&gt;');
    expect(html).toContain('MPK: Preparing HTML export');
    expect(html).toContain('This tab closes automatically');
  });
});
