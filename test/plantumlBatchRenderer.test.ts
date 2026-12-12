import * as path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { PlantUmlBlockPayload } from '../src/plantuml/markdownPlugin';
import {
  buildExportWorkerHtml,
  getDefaultExportUri,
  PlantUmlBatchRenderer,
} from '../src/export/plantumlBatchRenderer';

const BLOCK: PlantUmlBlockPayload = {
  source: '@startuml\nAlice -> Bob\n@enduml',
  includes: { rootBase: '/__ws__/', files: {} },
  config: { maxSvgSize: 8192, defaultTheme: '', autoDarkMode: true, maxHeight: '' },
};

const SAFE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';

interface MockOptions {
  readonly results?: unknown;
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
      if (autoRespond && (type === 'renderBatch' || type === 'renderMermaidBatch')) {
        queueMicrotask(() => {
          messageListener?.({
            type: type === 'renderMermaidBatch' ? 'renderMermaidBatchResult' : 'renderBatchResult',
            requestId: (message as { requestId?: unknown }).requestId,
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
      return '';
    },
    set html(_value: string) {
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

    const results = await renderer.renderMermaid(['graph TD; A-->B;']);

    expect(results).toEqual([{ svg: SAFE_SVG }]);
    const batchMessage = mock.postedMessages.find(
      (message) =>
        Boolean(message) &&
        typeof message === 'object' &&
        (message as { type?: unknown }).type === 'renderMermaidBatch',
    ) as { blocks?: Array<{ sourceBase64?: string }>; themeMode?: string };
    expect(batchMessage.themeMode).toBe('light');
    expect(
      Buffer.from(batchMessage.blocks![0]!.sourceBase64!, 'base64').toString('utf8'),
    ).toBe('graph TD; A-->B;');
    expect(mock.isDisposed()).toBe(true);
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

  it('builds a worker shell with a nonce-based strict CSP', () => {
    const html = buildExportWorkerHtml({
      title: 'Worker',
      cspSource: 'vscode-webview://test',
      previewJsUri: 'vscode-webview://test/dist/preview.js',
      mermaidJsUri: 'vscode-webview://test/dist/mermaidExport.js',
      nonce: 'abc123',
    });
    expect(html).toContain("script-src 'nonce-abc123'");
    expect(html).toContain('src="vscode-webview://test/dist/mermaidExport.js"');
    expect(html).not.toContain('unsafe-eval');
  });
});
