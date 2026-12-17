import { describe, expect, it } from 'vitest';
import {
  buildMermaidStandalonePreviewHtml,
  isMermaidDocument,
  MERMAID_LANGUAGE_ID,
} from '../src/host/features/mermaid/standalonePreview';

describe('mermaidStandalonePreview', () => {
  it('recognizes standalone Mermaid documents by languageId or extension', () => {
    expect(isMermaidDocument({ languageId: MERMAID_LANGUAGE_ID, fileName: 'untitled:1' })).toBe(true);
    expect(isMermaidDocument({ languageId: 'plaintext', fileName: 'flow.mmd' })).toBe(true);
    expect(isMermaidDocument({ languageId: 'plaintext', fileName: 'flow.mermaid' })).toBe(true);
    expect(isMermaidDocument({ languageId: 'markdown', fileName: 'README.md' })).toBe(false);
    expect(isMermaidDocument({ languageId: 'typescript', fileName: 'index.ts' })).toBe(false);
  });

  it('builds Strict-CSP HTML with the Mermaid engine and preview script', () => {
    const html = buildMermaidStandalonePreviewHtml({
      title: 'Preview <script>evil</script>.mmd',
      cspSource: 'vscode-webview://test',
      previewCssUri: 'vscode-webview://test/dist/preview.css',
      mermaidJsUri: 'vscode-webview://test/dist/mermaid.js',
      mermaidPreviewJsUri: 'vscode-webview://test/dist/mermaidPreview.js',
      nonce: 'abc123nonce==',
      block: {
        sourceBase64: 'Z3JhcGggVEQ7IEEtLT5COw==',
        configBase64: 'eyJsaWdodE1vZGVUaGVtZSI6ImZvcmVzdCJ9',
        fitMode: 'fit',
      },
    });

    expect(html).toContain('data-mpk-mode="mermaid-standalone"');
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("script-src 'nonce-abc123nonce=='");
    expect(html).not.toContain('unsafe-eval');
    expect(html).toContain('Preview &lt;script&gt;evil&lt;/script&gt;.mmd');
    expect(html).toContain('id="mpk-mermaid-standalone-root"');
    expect(html).toContain('data-diagram-kind="mermaid"');
    expect(html).toContain('data-fit="fit"');
    expect(html).toContain('src="vscode-webview://test/dist/mermaid.js"');
    expect(html).toContain('src="vscode-webview://test/dist/mermaidPreview.js"');
  });
});
