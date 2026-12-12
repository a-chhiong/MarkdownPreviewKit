import * as crypto from 'node:crypto';
import * as path from 'node:path';
import type * as vscode from 'vscode';
import {
  encodeUtf8Base64,
  type PlantUmlBlockPayload,
} from '../plantuml/markdownPlugin';
import type { RenderedPlantUmlBlock } from './htmlDocumentBuilder';

export const EXPORT_WORKER_VIEW_TYPE = 'markdownPreviewKit.exportWorker';
export const DEFAULT_EXPORT_RENDER_TIMEOUT_MS = 180_000;

interface ExportWorkerBlock {
  readonly sourceBase64: string;
  readonly includesBase64: string;
  readonly configBase64: string;
}

interface ExportWorkerResult {
  readonly svg?: unknown;
  readonly error?: unknown;
}

interface WorkerRequest {
  readonly type: string;
  readonly resultType: string;
  readonly expectedCount: number;
  readonly payload: Record<string, unknown>;
}

export interface PlantUmlBatchRenderOptions {
  readonly timeoutMs?: number;
  readonly cancellationToken?: vscode.CancellationToken;
  readonly themeMode?: 'light' | 'dark';
}

export interface ExportWorkerHtmlOptions {
  readonly title: string;
  readonly cspSource: string;
  readonly previewJsUri: string;
  /** Export-only Mermaid bundle loaded before `preview.js`. */
  readonly mermaidJsUri?: string;
  readonly nonce: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Minimal Strict-CSP shell for the offscreen export worker. It loads the same
 * bundled preview engine used by the Markdown preview so text measurement and
 * sanitization stay 1:1 with live rendering. The export-only Mermaid bundle is
 * loaded first and exposes itself on `globalThis`.
 */
export function buildExportWorkerHtml(options: ExportWorkerHtmlOptions): string {
  const csp = [
    "default-src 'none'",
    "img-src data:",
    "style-src 'unsafe-inline'",
    `script-src 'nonce-${options.nonce}'`,
    'font-src data:',
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');

  const mermaidScript = options.mermaidJsUri
    ? `\n  <script nonce="${escapeHtml(options.nonce)}" src="${escapeHtml(options.mermaidJsUri)}"></script>`
    : '';

  return `<!DOCTYPE html>
<html lang="en" data-mpk-mode="export">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="${escapeAttribute(csp)}">
  <title>${escapeHtml(options.title)}</title>
</head>
<body data-mpk-mode="export">${mermaidScript}
  <script nonce="${escapeHtml(options.nonce)}" src="${escapeHtml(options.previewJsUri)}"></script>
</body>
</html>`;
}

function toWorkerBlock(block: PlantUmlBlockPayload): ExportWorkerBlock {
  return {
    sourceBase64: encodeUtf8Base64(block.source),
    includesBase64: encodeUtf8Base64(JSON.stringify(block.includes)),
    configBase64: encodeUtf8Base64(JSON.stringify(block.config)),
  };
}

function createCancellationError(): Error {
  const err = new Error('Markdown HTML export was cancelled.');
  err.name = 'CancellationError';
  return err;
}

function parseWorkerResults(
  rawResults: unknown,
  expectedCount: number,
): RenderedPlantUmlBlock[] | undefined {
  if (!Array.isArray(rawResults) || rawResults.length !== expectedCount) {
    return undefined;
  }
  return rawResults.map((raw) => {
    if (!raw || typeof raw !== 'object') {
      return { error: 'Diagram renderer returned an invalid result.' };
    }
    const result = raw as ExportWorkerResult;
    if (typeof result.svg === 'string' && result.svg.trim().length > 0) {
      return { svg: result.svg };
    }
    if (typeof result.error === 'string') {
      return { error: result.error };
    }
    return { error: 'Diagram renderer returned no output.' };
  });
}

/**
 * Renders every PlantUML/Mermaid block for an HTML export through a short-lived
 * offscreen WebviewPanel running `dist/preview.js` (plus `dist/mermaidExport.js`
 * for Mermaid).
 *
 * VS Code's Webview API has no truly hidden panel mode, so the panel is created
 * beside the active editor with `preserveFocus` and disposed as soon as the
 * batch resolves, fails, times out, or is cancelled.
 */
export class PlantUmlBatchRenderer {
  public constructor(
    private readonly vscodeApi: typeof vscode,
    private readonly extensionUri: vscode.Uri,
  ) {}

  public async render(
    blocks: readonly PlantUmlBlockPayload[],
    options: PlantUmlBatchRenderOptions = {},
  ): Promise<RenderedPlantUmlBlock[]> {
    return this.runWorker(
      {
        type: 'renderBatch',
        resultType: 'renderBatchResult',
        expectedCount: blocks.length,
        payload: { blocks: blocks.map(toWorkerBlock) },
      },
      options,
    );
  }

  public async renderMermaid(
    sources: readonly string[],
    options: PlantUmlBatchRenderOptions = {},
  ): Promise<RenderedPlantUmlBlock[]> {
    return this.runWorker(
      {
        type: 'renderMermaidBatch',
        resultType: 'renderMermaidBatchResult',
        expectedCount: sources.length,
        payload: {
          blocks: sources.map((source) => ({ sourceBase64: encodeUtf8Base64(source) })),
        },
      },
      options,
    );
  }

  private async runWorker(
    request: WorkerRequest,
    options: PlantUmlBatchRenderOptions,
  ): Promise<RenderedPlantUmlBlock[]> {
    if (request.expectedCount === 0) {
      return [];
    }
    if (options.cancellationToken?.isCancellationRequested) {
      throw createCancellationError();
    }

    const timeoutMs = Math.max(5_000, options.timeoutMs ?? DEFAULT_EXPORT_RENDER_TIMEOUT_MS);
    const distUri = this.vscodeApi.Uri.joinPath(this.extensionUri, 'dist');
    const previewJsUri = this.vscodeApi.Uri.joinPath(distUri, 'preview.js');
    const mermaidJsUri = this.vscodeApi.Uri.joinPath(distUri, 'mermaidExport.js');
    const nonce = crypto.randomBytes(16).toString('base64');
    const requestId = crypto.randomBytes(8).toString('hex');

    const panel = this.vscodeApi.window.createWebviewPanel(
      EXPORT_WORKER_VIEW_TYPE,
      'Exporting Markdown HTML',
      { viewColumn: this.vscodeApi.ViewColumn.Beside, preserveFocus: true },
      {
        enableScripts: true,
        retainContextWhenHidden: false,
        localResourceRoots: [distUri],
      },
    );
    panel.iconPath = this.vscodeApi.Uri.joinPath(this.extensionUri, 'assets', 'icon.png');

    try {
      return await new Promise<RenderedPlantUmlBlock[]>((resolve, reject) => {
        let settled = false;
        let batchPosted = false;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const disposables: vscode.Disposable[] = [];

        const finish = (outcome: RenderedPlantUmlBlock[] | Error): void => {
          if (settled) {
            return;
          }
          settled = true;
          if (timeout !== undefined) {
            clearTimeout(timeout);
          }
          for (const disposable of disposables.splice(0)) {
            disposable.dispose();
          }
          if (outcome instanceof Error) {
            reject(outcome);
          } else {
            resolve(outcome);
          }
        };

        timeout = setTimeout(() => {
          finish(
            new Error(
              `Timed out after ${Math.round(timeoutMs / 1000)}s while rendering diagrams for export.`,
            ),
          );
        }, timeoutMs);

        disposables.push(
          panel.webview.onDidReceiveMessage((rawMessage: unknown) => {
            if (!rawMessage || typeof rawMessage !== 'object') {
              return;
            }
            const message = rawMessage as {
              type?: unknown;
              requestId?: unknown;
              results?: unknown;
            };

            if (message.type === 'exportWorkerReady') {
              if (batchPosted) {
                return;
              }
              batchPosted = true;
              try {
                void Promise.resolve(
                  panel.webview.postMessage({
                    ...request.payload,
                    type: request.type,
                    requestId,
                    themeMode: options.themeMode ?? 'light',
                  }),
                ).catch((err: unknown) => {
                  finish(err instanceof Error ? err : new Error(String(err)));
                });
              } catch (err) {
                finish(err instanceof Error ? err : new Error(String(err)));
              }
              return;
            }

            if (message.type === request.resultType && message.requestId === requestId) {
              const results = parseWorkerResults(message.results, request.expectedCount);
              if (!results) {
                finish(new Error('Export worker returned an invalid render result payload.'));
                return;
              }
              finish(results);
            }
          }),
        );

        disposables.push(
          panel.onDidDispose(() => {
            finish(new Error('Export worker was closed before rendering completed.'));
          }),
        );

        const cancelSub = options.cancellationToken?.onCancellationRequested(() => {
          finish(createCancellationError());
        });
        if (cancelSub) {
          disposables.push(cancelSub);
        }

        // Assign after listeners are attached so a fast `exportWorkerReady`
        // message can never be missed.
        try {
          panel.webview.html = buildExportWorkerHtml({
            title: 'Markdown Preview Kit Export Worker',
            cspSource: panel.webview.cspSource,
            previewJsUri: panel.webview.asWebviewUri(previewJsUri).toString(),
            mermaidJsUri: panel.webview.asWebviewUri(mermaidJsUri).toString(),
            nonce,
          });
        } catch (err) {
          finish(err instanceof Error ? err : new Error(String(err)));
        }
      });
    } finally {
      panel.dispose();
    }
  }
}

/**
 * Suggested default HTML export URI next to the Markdown document.
 *
 * Uses URI joining instead of filesystem paths so remote workspaces keep their
 * scheme and authority.
 */
export function getDefaultExportUri(
  vscodeApi: typeof vscode,
  documentUri: vscode.Uri,
): vscode.Uri {
  const baseName = path.posix.parse(documentUri.path).name || 'export';
  return vscodeApi.Uri.joinPath(documentUri, '..', `${baseName}.html`);
}
