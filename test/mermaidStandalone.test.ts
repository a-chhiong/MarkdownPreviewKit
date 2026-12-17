import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { IncludeWatcherManager } from '../src/host/features/plantuml/includeWatcher';
import {
  buildMermaidStandalonePreviewHtml,
  isMermaidDocument,
  MERMAID_LANGUAGE_ID,
  MERMAID_STANDALONE_PREVIEW_VIEW_TYPE,
  MermaidStandalonePreviewManager,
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
      },
    });

    expect(html).toContain('data-mpk-mode="standalone"');
    expect(html).not.toContain('data-mpk-mode="mermaid-standalone"');
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("script-src 'nonce-abc123nonce=='");
    expect(html).not.toContain('unsafe-eval');
    expect(html).toContain('Preview &lt;script&gt;evil&lt;/script&gt;.mmd');
    expect(html).toContain('id="mpk-mermaid-standalone-root"');
    expect(html).toContain('data-diagram-kind="mermaid"');
    expect(html).not.toContain('data-fit=');
    expect(html).toContain('src="vscode-webview://test/dist/mermaid.js"');
    expect(html).toContain('src="vscode-webview://test/dist/mermaidPreview.js"');
  });

  it('uses the same editor-title zoom/export controls and plain standalone stage as PlantUML', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-standalone-'));
    try {
      const docPath = path.join(dir, 'diagram.mmd');
      const doc = {
        uri: {
          scheme: 'file',
          fsPath: docPath,
          toString: () => `file://${docPath}`,
        },
        fileName: docPath,
        languageId: 'mermaid',
        getText: () => 'graph TD; A-->B;',
      };

      let messageListener: ((msg: unknown) => void) | undefined;
      const postMessage = vi.fn().mockResolvedValue(true);
      const panel = {
        title: '',
        iconPath: undefined as unknown,
        webview: {
          html: '',
          cspSource: 'vscode-webview://mock',
          asWebviewUri: (uri: { fsPath: string }) => ({
            toString: () => `vscode-webview://mock${uri.fsPath}`,
          }),
          postMessage,
          onDidReceiveMessage: (cb: (msg: unknown) => void) => {
            messageListener = cb;
            return { dispose: vi.fn() };
          },
        },
        onDidDispose: () => ({ dispose: vi.fn() }),
        reveal: vi.fn(),
        dispose: vi.fn(),
      };

      const writeFile = vi.fn().mockResolvedValue(undefined);
      const showSaveDialog = vi.fn().mockResolvedValue({
        scheme: 'file',
        fsPath: path.join(dir, 'diagram.svg'),
      });
      const createWebviewPanel = vi.fn().mockReturnValue(panel);
      const mockVscode = {
        ViewColumn: { One: 1, Beside: -2 },
        Uri: {
          file: (fsPath: string) => ({ scheme: 'file', fsPath, toString: () => `file://${fsPath}` }),
          joinPath: (base: { fsPath: string }, ...segs: string[]) => ({
            scheme: 'file',
            fsPath: path.join(base.fsPath, ...segs),
            toString: () => `file://${path.join(base.fsPath, ...segs)}`,
          }),
        },
        workspace: {
          textDocuments: [doc],
          getWorkspaceFolder: () => ({ uri: { fsPath: dir } }),
          getConfiguration: () => ({ get: () => undefined }),
          fs: { writeFile },
        },
        window: {
          createWebviewPanel,
          showSaveDialog,
          showInformationMessage: vi.fn(),
          showQuickPick: vi.fn(),
          visibleTextEditors: [],
        },
      };

      const watcherManager = new IncludeWatcherManager(() => ({ dispose: vi.fn() }), vi.fn());
      const manager = new MermaidStandalonePreviewManager(
        mockVscode as unknown as typeof import('vscode'),
        { fsPath: dir } as unknown as import('vscode').Uri,
        watcherManager,
      );

      await manager.showPreview(doc as unknown as import('vscode').TextDocument, -2);
      expect(createWebviewPanel).toHaveBeenCalledWith(
        MERMAID_STANDALONE_PREVIEW_VIEW_TYPE,
        'Preview diagram.mmd',
        { viewColumn: -2, preserveFocus: true },
        expect.objectContaining({ enableScripts: true, retainContextWhenHidden: true }),
      );
      expect(panel.webview.html).toContain('data-mpk-mode="standalone"');
      expect(panel.webview.html).toContain('mermaid.js');
      expect(panel.webview.html).toContain('mermaidPreview.js');
      expect(panel.webview.html).not.toContain('plantuml.js');

      await manager.zoomIn();
      await manager.zoomOut();
      await manager.resetZoom();
      expect(postMessage).toHaveBeenCalledWith({ type: 'zoom', action: 'in' });
      expect(postMessage).toHaveBeenCalledWith({ type: 'zoom', action: 'out' });
      expect(postMessage).toHaveBeenCalledWith({ type: 'zoom', action: 'reset' });

      await manager.requestExportSvg();
      expect(postMessage).toHaveBeenCalledWith({ type: 'requestExportSvg' });
      messageListener?.({ type: 'exportSvgResult', svgs: ['<svg>mermaid</svg>'] });
      await vi.waitFor(() => expect(writeFile).toHaveBeenCalledTimes(1));
      expect(Buffer.from(writeFile.mock.calls[0]![1]).toString('utf8')).toBe(
        '<svg>mermaid</svg>',
      );

      manager.dispose();
      expect(watcherManager.activeWatcherCount).toBe(0);
      watcherManager.dispose();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
