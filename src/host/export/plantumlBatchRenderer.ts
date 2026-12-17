import * as crypto from 'node:crypto';
import * as path from 'node:path';
import type * as vscode from 'vscode';
import {
  encodeUtf8Base64,
  type PlantUmlBlockPayload,
} from '../features/plantuml/markdownPlugin';
import type { MermaidTheme } from '../../shared/mermaid/theme';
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
  readonly payload: Record<string, unknown>;
  readonly includePlantUml: boolean;
  readonly includeMermaid: boolean;
}

export interface PlantUmlBatchRenderOptions {
  readonly timeoutMs?: number;
  readonly cancellationToken?: vscode.CancellationToken;
  readonly themeMode?: 'light' | 'dark';
  /** Mermaid theme from the `markdownPreviewKit.mermaid.*` settings. */
  readonly mermaidTheme?: MermaidTheme;
}

export interface CombinedRenderOptions extends PlantUmlBatchRenderOptions {
  /** Optional rendered body HTML to sanitize in the same worker pass. */
  readonly html?: string;
}

export interface CombinedRenderResult {
  readonly plantuml: RenderedPlantUmlBlock[];
  readonly mermaid: RenderedPlantUmlBlock[];
  readonly html?: string;
  readonly styles?: readonly string[];
  readonly warnings?: readonly string[];
  readonly error?: string;
}

export interface ExportWorkerHtmlOptions {
  readonly title: string;
  readonly cspSource: string;
  /** Dedicated export worker bundle (`dist/exportWorker.js`). */
  readonly exportWorkerJsUri: string;
  /** PlantUML engine bundle (`dist/plantuml.js`), loaded only when needed. */
  readonly plantumlJsUri?: string;
  /** Mermaid engine bundle (`dist/mermaid.js`), loaded only when needed. */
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
 * Minimal Strict-CSP shell for the offscreen export worker. Engine bundles are
 * loaded conditionally (PlantUML only for PlantUML exports, Mermaid only for
 * Mermaid exports) before the dedicated export worker bundle. Text measurement
 * and sanitization stay 1:1 with live rendering.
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

  const engineScripts = [
    options.plantumlJsUri
      ? `<script nonce="${escapeHtml(options.nonce)}" src="${escapeHtml(options.plantumlJsUri)}"></script>`
      : '',
    options.mermaidJsUri
      ? `<script nonce="${escapeHtml(options.nonce)}" src="${escapeHtml(options.mermaidJsUri)}"></script>`
      : '',
  ]
    .filter((tag) => tag.length > 0)
    .map((tag) => `\n  ${tag}`)
    .join('');

  return `<!DOCTYPE html>
<html lang="en" data-mpk-mode="export">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="${escapeAttribute(csp)}">
  <title>${escapeHtml(options.title)}</title>
  <style>
    :root { color-scheme: light dark; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
      background: var(--vscode-editor-background, #ffffff);
      color: var(--vscode-editor-foreground, #1f2328);
    }
    .mpk-export-worker-status {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      max-width: 28rem;
      padding: 2rem;
      text-align: center;
    }
    .mpk-export-worker-spinner {
      width: 28px;
      height: 28px;
      border: 3px solid rgba(127, 127, 127, 0.25);
      border-top-color: currentColor;
      border-radius: 50%;
      animation: mpk-spin 0.9s linear infinite;
    }
    .mpk-export-worker-title { font-size: 14px; font-weight: 600; }
    .mpk-export-worker-detail { font-size: 12px; line-height: 1.5; opacity: 0.75; }
    @keyframes mpk-spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) {
      .mpk-export-worker-spinner { animation: none; }
    }
  </style>
</head>
<body data-mpk-mode="export">
  <div class="mpk-export-worker-status" role="status" aria-live="polite">
    <div class="mpk-export-worker-spinner" aria-hidden="true"></div>
    <div class="mpk-export-worker-title">MPK: Preparing HTML export…</div>
    <div class="mpk-export-worker-detail">Rendering diagrams and preparing your file. This tab closes automatically.</div>
  </div>${engineScripts}
  <script nonce="${escapeHtml(options.nonce)}" src="${escapeHtml(options.exportWorkerJsUri)}"></script>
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

function parseCombinedResults(
  rawMessage: unknown,
  expectedPlantUml: number,
  expectedMermaid: number,
): CombinedRenderResult | undefined {
  if (!rawMessage || typeof rawMessage !== 'object') {
    return undefined;
  }
  const message = rawMessage as {
    plantuml?: unknown;
    mermaid?: unknown;
    html?: unknown;
    styles?: unknown;
    warnings?: unknown;
    error?: unknown;
  };
  const plantuml = parseWorkerResults(message.plantuml, expectedPlantUml);
  const mermaid = parseWorkerResults(message.mermaid, expectedMermaid);
  if (!plantuml || !mermaid) {
    return undefined;
  }
  const styles = Array.isArray(message.styles)
    ? message.styles.filter((item): item is string => typeof item === 'string')
    : undefined;
  const warnings = Array.isArray(message.warnings)
    ? message.warnings.filter((item): item is string => typeof item === 'string')
    : undefined;
  return {
    plantuml,
    mermaid,
    ...(typeof message.html === 'string' ? { html: message.html } : {}),
    ...(styles ? { styles } : {}),
    ...(warnings ? { warnings } : {}),
    ...(typeof message.error === 'string' ? { error: message.error } : {}),
  };
}

/**
 * Renders every PlantUML/Mermaid block for an HTML export through a short-lived
 * offscreen WebviewPanel running `dist/exportWorker.js` plus only the engine
 * bundles needed for the current document (`dist/plantuml.js` and/or
 * `dist/mermaid.js`).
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
    if (blocks.length === 0) {
      return [];
    }
    return this.runWorker(
      {
        type: 'renderBatch',
        resultType: 'renderBatchResult',
        includePlantUml: true,
        includeMermaid: false,
        payload: { blocks: blocks.map(toWorkerBlock) },
      },
      options,
      (message) =>
        parseWorkerResults(
          (message as { results?: unknown }).results,
          blocks.length,
        ),
    );
  }

  public async renderMermaid(
    sources: readonly string[],
    options: PlantUmlBatchRenderOptions = {},
  ): Promise<RenderedPlantUmlBlock[]> {
    if (sources.length === 0) {
      return [];
    }
    return this.runWorker(
      {
        type: 'renderMermaidBatch',
        resultType: 'renderMermaidBatchResult',
        includePlantUml: false,
        includeMermaid: true,
        payload: {
          blocks: sources.map((source) => ({ sourceBase64: encodeUtf8Base64(source) })),
        },
      },
      options,
      (message) =>
        parseWorkerResults(
          (message as { results?: unknown }).results,
          sources.length,
        ),
    );
  }

  /**
   * Renders PlantUML and Mermaid batches (and optionally sanitizes author HTML)
   * through a single short-lived worker panel.
   */
  public async renderAll(
    blocks: readonly PlantUmlBlockPayload[],
    mermaidSources: readonly string[],
    options: CombinedRenderOptions = {},
  ): Promise<CombinedRenderResult> {
    if (blocks.length === 0 && mermaidSources.length === 0 && options.html === undefined) {
      return { plantuml: [], mermaid: [] };
    }
    return this.runWorker(
      {
        type: 'renderAll',
        resultType: 'renderAllResult',
        includePlantUml: blocks.length > 0,
        includeMermaid: mermaidSources.length > 0,
        payload: {
          blocks: blocks.map(toWorkerBlock),
          mermaidBlocks: mermaidSources.map((source) => ({
            sourceBase64: encodeUtf8Base64(source),
          })),
          ...(options.html !== undefined ? { html: options.html } : {}),
        },
      },
      options,
      (message) =>
        parseCombinedResults(message, blocks.length, mermaidSources.length),
    );
  }

  private async runWorker<T>(
    request: WorkerRequest,
    options: PlantUmlBatchRenderOptions,
    parseResult: (message: unknown) => T | undefined,
  ): Promise<T> {
    if (options.cancellationToken?.isCancellationRequested) {
      throw createCancellationError();
    }

    const timeoutMs = Math.max(5_000, options.timeoutMs ?? DEFAULT_EXPORT_RENDER_TIMEOUT_MS);
    const distUri = this.vscodeApi.Uri.joinPath(this.extensionUri, 'dist');
    const exportWorkerJsUri = this.vscodeApi.Uri.joinPath(distUri, 'exportWorker.js');
    const plantumlJsUri = this.vscodeApi.Uri.joinPath(distUri, 'plantuml.js');
    const mermaidJsUri = this.vscodeApi.Uri.joinPath(distUri, 'mermaid.js');
    const nonce = crypto.randomBytes(16).toString('base64');
    const requestId = crypto.randomBytes(8).toString('hex');

    const panel = this.vscodeApi.window.createWebviewPanel(
      EXPORT_WORKER_VIEW_TYPE,
      'MPK: Preparing HTML Export…',
      { viewColumn: this.vscodeApi.ViewColumn.Beside, preserveFocus: true },
      {
        enableScripts: true,
        retainContextWhenHidden: false,
        localResourceRoots: [distUri],
      },
    );
    panel.iconPath = this.vscodeApi.Uri.joinPath(this.extensionUri, 'assets', 'icon.png');

    try {
      return await new Promise<T>((resolve, reject) => {
        let settled = false;
        let batchPosted = false;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const disposables: vscode.Disposable[] = [];

        const finish = (outcome: T | Error): void => {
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
                    ...(options.mermaidTheme
                      ? { mermaidTheme: options.mermaidTheme }
                      : {}),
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
              const result = parseResult(rawMessage);
              if (result === undefined) {
                finish(new Error('Export worker returned an invalid render result payload.'));
                return;
              }
              finish(result);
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
            title: 'MPK: Preparing HTML Export…',
            cspSource: panel.webview.cspSource,
            exportWorkerJsUri: panel.webview.asWebviewUri(exportWorkerJsUri).toString(),
            plantumlJsUri: request.includePlantUml
              ? panel.webview.asWebviewUri(plantumlJsUri).toString()
              : undefined,
            mermaidJsUri: request.includeMermaid
              ? panel.webview.asWebviewUri(mermaidJsUri).toString()
              : undefined,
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
