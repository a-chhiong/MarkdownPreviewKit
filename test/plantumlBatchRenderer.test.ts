import * as path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { PlantUmlBlockPayload } from '../src/host/features/plantuml/markdownPlugin';
import {
  buildExportWorkerHtml,
  getDefaultExportUri,
  PlantUmlBatchRenderer,
} from '../src/host/export/plantumlBatchRenderer';

const BLOCK: PlantUmlBlockPayload = {
  source: '@startuml\nAlice -> Bob\n@enduml',
  includes: { rootBase: '/__ws__/', files: {} },
  config: { maxSvgSize: 8192, defaultTheme: '', autoDarkMode: true, maxHeight: '' },
};

const SAFE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';

interface MockOptions {
  readonly results?: unknown;
  readonly renderAll?: {
    readonly plantuml?: unknown;
    readonly mermaid?: unknown;
    readonly html?: string;
    readonly styles?: string[];
  };
  readonly autoReady?: boolean;
  readonly autoRespond?: boolean;
}

function createMockVscode(options: MockOptions = {}) {
  const autoReady = options.autoReady ?? true;
  const autoRespond = options.autoRespond ?? true;
  let messageListener: ((msg: unknown) => void) | undefined;
  let disposeListener: (() => void) | undefined;
  let disposeSubscriptionActive = false;
  let panelDisposed = false;
  let panelHtml = '';
  const postedMessages: unknown[] = [];

  const webview = {
    cspSource: 'vscode-webview://test',
    asWebviewUri: (uri: { fsPath: string }) => ({
      toString: () => `vscode-webview://test${uri.fsPath.replace(/\\/g, '/')}`,
    }),
    postMessage: vi.fn(async (message: unknown) => {
      postedMessages.push(message);
      const type =
        message && typeof message === 'object'
          ? (message as { type?: unknown }).type
          : undefined;
      if (
        autoRespond &&
        (type === 'renderBatch' || type === 'renderMermaidBatch' || type === 'renderAll')
      ) {
        queueMicrotask(() => {
          const requestId = (message as { requestId?: unknown }).requestId;
          if (type === 'renderAll') {
            messageListener?.({
              type: 'renderAllResult',
              requestId,
              plantuml: options.renderAll?.plantuml ?? options.results ?? [{ svg: SAFE_SVG }],
              mermaid: options.renderAll?.mermaid ?? options.results ?? [{ svg: SAFE_SVG }],
              html: options.renderAll?.html,
              styles: options.renderAll?.styles,
            });
            return;
          }
          messageListener?.({
            type: type === 'renderMermaidBatch' ? 'renderMermaidBatchResult' : 'renderBatchResult',
            requestId,
            results: options.results ?? [{ svg: SAFE_SVG }],
          });
        });
      }
      return true;
    }),
    onDidReceiveMessage: (cb: (msg: unknown) => void) => {
      messageListener = cb;
      return {
        dispose: () => {
          messageListener = undefined;
        },
      };
    },
    get html(): string {
      return panelHtml;
    },
    set html(value: string) {
      panelHtml = value;
      if (autoReady) {
        queueMicrotask(() => messageListener?.({ type: 'exportWorkerReady' }));
      }
    },
  };

  const panel = {
    iconPath: undefined as unknown,
    webview,
    onDidDispose: (cb: () => void) => {
      disposeListener = cb;
      disposeSubscriptionActive = true;
      return {
        dispose: () => {
          disposeSubscriptionActive = false;
        },
      };
    },
    dispose: () => {
      panelDisposed = true;
      if (disposeSubscriptionActive) {
        disposeListener?.();
      }
    },
  };

  const vscodeApi = {
    ViewColumn: { Beside: -2 },
    Uri: {
      joinPath: (base: { fsPath: string }, ...segments: string[]) => ({
        fsPath: [base.fsPath, ...segments].join('\\'),
        toString: () => `file:///${[base.fsPath, ...segments].join('/')}`,
      }),
    },
    window: {
      createWebviewPanel: vi.fn(() => panel),
    },
  };

  return {
    vscodeApi: vscodeApi as unknown as typeof import('vscode'),
    panel,
    postedMessages,
    isDisposed: () => panelDisposed,
    workerHtml: () => panelHtml,
    panelCount: () => (vscodeApi.window.createWebviewPanel as ReturnType<typeof vi.fn>).mock
      .calls.length,
  };
}

describe('PlantUmlBatchRenderer', () => {
  it('waits for worker readiness, posts base64 blocks, and disposes the panel', async () => {
    const mock = createMockVscode({ results: [{ svg: SAFE_SVG }] });
    const renderer = new PlantUmlBatchRenderer(mock.vscodeApi, {
      fsPath: 'C:\\extension',
    } as import('vscode').Uri);

    const results = await renderer.render([BLOCK]);

    expect(results).toEqual([{ svg: SAFE_SVG }]);
    const batchMessage = mock.postedMessages.find(
      (message) =>
        Boolean(message) &&
        typeof message === 'object' &&
        (message as { type?: unknown }).type === 'renderBatch',
    ) as {
      blocks?: Array<{ sourceBase64?: string; includesBase64?: string; configBase64?: string }>;
      themeMode?: string;
    };
    expect(batchMessage.themeMode).toBe('light');
    expect(batchMessage.blocks).toHaveLength(1);
    expect(Buffer.from(batchMessage.blocks![0]!.sourceBase64!, 'base64').toString('utf8')).toBe(
      BLOCK.source,
    );
    expect(mock.isDisposed()).toBe(true);
  });

  it('renders Mermaid blocks through the same worker', async () => {
    const mock = createMockVscode({ results: [{ svg: SAFE_SVG }] });
    const renderer = new PlantUmlBatchRenderer(mock.vscodeApi, {
      fsPath: 'C:\\extension',
    } as import('vscode').Uri);

    const results = await renderer.renderMermaid(['graph TD; A-->B;'], {
      mermaidTheme: 'forest',
    });

    expect(results).toEqual([{ svg: SAFE_SVG }]);
    const batchMessage = mock.postedMessages.find(
      (message) =>
        Boolean(message) &&
        typeof message === 'object' &&
        (message as { type?: unknown }).type === 'renderMermaidBatch',
    ) as {
      blocks?: Array<{ sourceBase64?: string }>;
      themeMode?: string;
      mermaidTheme?: string;
    };
    expect(batchMessage.themeMode).toBe('light');
    expect(batchMessage.mermaidTheme).toBe('forest');
    expect(
      Buffer.from(batchMessage.blocks![0]!.sourceBase64!, 'base64').toString('utf8'),
    ).toBe('graph TD; A-->B;');
    expect(mock.workerHtml()).toContain('/dist/exportWorker.js');
    expect(mock.workerHtml()).toContain('/dist/mermaid.js');
    expect(mock.workerHtml()).not.toContain('/dist/plantuml.js');
    expect(mock.isDisposed()).toBe(true);
  });

  it('renders PlantUML, Mermaid, and HTML in one worker panel', async () => {
    const mock = createMockVscode({
      renderAll: {
        plantuml: [{ svg: SAFE_SVG }],
        mermaid: [{ svg: SAFE_SVG }],
        html: '<div class="if-summary-table">safe</div>',
        styles: ['.markdown-preview { max-width: 1200px; }'],
      },
    });
    const renderer = new PlantUmlBatchRenderer(mock.vscodeApi, {
      fsPath: 'C:\\extension',
    } as import('vscode').Uri);

    const result = await renderer.renderAll(
      [BLOCK],
      ['graph TD; A-->B;'],
      { html: '<script>bad</script><div>body</div>' },
    );

    expect(result.plantuml).toEqual([{ svg: SAFE_SVG }]);
    expect(result.mermaid).toEqual([{ svg: SAFE_SVG }]);
    expect(result.html).toContain('if-summary-table');
    expect(result.styles).toEqual(['.markdown-preview { max-width: 1200px; }']);
    expect(mock.panelCount()).toBe(1);
    expect(mock.workerHtml()).toContain('/dist/plantuml.js');
    expect(mock.workerHtml()).toContain('/dist/mermaid.js');
    expect(mock.workerHtml()).toContain('/dist/exportWorker.js');

    const batchMessage = mock.postedMessages.find(
      (message) =>
        Boolean(message) &&
        typeof message === 'object' &&
        (message as { type?: unknown }).type === 'renderAll',
    ) as { blocks?: unknown[]; mermaidBlocks?: unknown[]; html?: string };
    expect(batchMessage.blocks).toHaveLength(1);
    expect(batchMessage.mermaidBlocks).toHaveLength(1);
    expect(batchMessage.html).toContain('<script>bad</script>');
    expect(mock.isDisposed()).toBe(true);
  });

  it('omits the Mermaid bundle for PlantUML-only exports', async () => {
    const mock = createMockVscode({
      renderAll: {
        plantuml: [{ svg: SAFE_SVG }],
        mermaid: [],
      },
    });
    const renderer = new PlantUmlBatchRenderer(mock.vscodeApi, {
      fsPath: 'C:\\extension',
    } as import('vscode').Uri);

    const result = await renderer.renderAll([BLOCK], []);
    expect(result.plantuml).toEqual([{ svg: SAFE_SVG }]);
    expect(mock.workerHtml()).toContain('/dist/plantuml.js');
    expect(mock.workerHtml()).toContain('/dist/exportWorker.js');
    expect(mock.workerHtml()).not.toContain('/dist/mermaid.js');
  });

  it('rejects when the worker reports an invalid result payload', async () => {
    const mock = createMockVscode({ results: [] });
    const renderer = new PlantUmlBatchRenderer(mock.vscodeApi, {
      fsPath: 'C:\\extension',
    } as import('vscode').Uri);

    await expect(renderer.render([BLOCK])).rejects.toThrow(
      'Export worker returned an invalid render result payload.',
    );
    expect(mock.isDisposed()).toBe(true);
  });

  it('rejects immediately when the cancellation token is already cancelled', async () => {
    const mock = createMockVscode();
    const renderer = new PlantUmlBatchRenderer(mock.vscodeApi, {
      fsPath: 'C:\\extension',
    } as import('vscode').Uri);
    const cancellationToken = {
      isCancellationRequested: true,
      onCancellationRequested: () => ({ dispose: () => undefined }),
    };

    await expect(
      renderer.render([BLOCK], {
        cancellationToken: cancellationToken as unknown as import('vscode').CancellationToken,
      }),
    ).rejects.toMatchObject({ name: 'CancellationError' });
    expect(mock.vscodeApi.window.createWebviewPanel).not.toHaveBeenCalled();
  });

  it('defaults the export path next to the Markdown document', () => {
    const vscodeApi = {
      Uri: {
        joinPath: (base: { path: string }, ...segments: string[]) => ({
          path: path.posix.normalize(path.posix.join(base.path, ...segments)),
        }),
      },
    };
    const documentUri = {
      scheme: 'file',
      path: '/d:/repo/examples/showcase.md',
    };

    const result = getDefaultExportUri(
      vscodeApi as unknown as typeof import('vscode'),
      documentUri as unknown as import('vscode').Uri,
    );

    expect(result.path).toBe('/d:/repo/examples/showcase.html');
  });

  it('builds a worker shell with a nonce-based strict CSP and conditional engine scripts', () => {
    const html = buildExportWorkerHtml({
      title: 'Worker',
      cspSource: 'vscode-webview://test',
      exportWorkerJsUri: 'vscode-webview://test/dist/exportWorker.js',
      plantumlJsUri: 'vscode-webview://test/dist/plantuml.js',
      mermaidJsUri: 'vscode-webview://test/dist/mermaid.js',
      nonce: 'abc123',
    });
    expect(html).toContain("script-src 'nonce-abc123'");
    expect(html).toContain('src="vscode-webview://test/dist/plantuml.js"');
    expect(html).toContain('src="vscode-webview://test/dist/mermaid.js"');
    expect(html).toContain('src="vscode-webview://test/dist/exportWorker.js"');
    expect(html.indexOf('/dist/plantuml.js')).toBeLessThan(html.indexOf('/dist/exportWorker.js'));
    expect(html.indexOf('/dist/mermaid.js')).toBeLessThan(html.indexOf('/dist/exportWorker.js'));
    expect(html).not.toContain('unsafe-eval');
  });
});
