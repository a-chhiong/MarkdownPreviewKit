import {
  decodeUtf8Base64,
  parseConfigPayload,
  parseIncludesPayload,
} from './hydrator';
import {
  RenderQueue,
  type IncludesPayload,
  type PlantUmlRenderToStringFn,
  type RenderOutcome,
} from './renderQueue';
import { parseAndSanitizeSvg } from './svgSanitizer';
import { resolveEffectiveRenderPlan, type ThemeMode } from './themeObserver';

interface VsCodeWebviewApi {
  postMessage(message: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeWebviewApi;

interface ExportBlockMessage {
  readonly sourceBase64: string;
  readonly includesBase64: string;
  readonly configBase64: string;
}

interface MermaidBlockMessage {
  readonly sourceBase64: string;
}

interface MermaidModule {
  initialize(config: Record<string, unknown>): void;
  render(id: string, text: string): Promise<{ svg: string }>;
}

export interface ExportBlockResult {
  readonly svg?: string;
  readonly error?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object');
}

function isBlockMessage(value: unknown): value is ExportBlockMessage {
  return (
    isRecord(value) &&
    typeof value.sourceBase64 === 'string' &&
    typeof value.includesBase64 === 'string' &&
    typeof value.configBase64 === 'string'
  );
}

function isMermaidBlockMessage(value: unknown): value is MermaidBlockMessage {
  return isRecord(value) && typeof value.sourceBase64 === 'string';
}

function getMermaidModule(): MermaidModule | undefined {
  const candidate = (globalThis as { __mpkMermaid?: unknown }).__mpkMermaid;
  if (!candidate || typeof candidate !== 'object') {
    return undefined;
  }
  const mermaid = candidate as Partial<MermaidModule>;
  if (
    typeof mermaid.initialize !== 'function' ||
    typeof mermaid.render !== 'function'
  ) {
    return undefined;
  }
  return mermaid as MermaidModule;
}

function getXmlSerializer(doc: Document): XMLSerializer {
  const SerializerCtor = doc.defaultView?.XMLSerializer ?? XMLSerializer;
  return new SerializerCtor();
}

/**
 * Initializes the dedicated export-worker mode of the preview bundle.
 *
 * The Extension Host creates a short-lived offscreen WebviewPanel, waits for
 * `exportWorkerReady`, then sends a batch of base64-encoded diagrams. Each
 * result is rendered through the same serialized `RenderQueue` and SVG
 * sanitizer used by the live preview, then serialized back as safe inline SVG.
 */
export function initExportWorker(
  renderToString: PlantUmlRenderToStringFn,
  rootDoc: Document = document,
): void {
  if (rootDoc.documentElement.dataset.mpkMode !== 'export') {
    return;
  }
  if (typeof acquireVsCodeApi !== 'function') {
    return;
  }

  const vscodeApi = acquireVsCodeApi();
  const queue = new RenderQueue(renderToString);
  const staging = rootDoc.createElement('div');
  staging.setAttribute('aria-hidden', 'true');
  staging.style.cssText =
    'position:fixed;left:-10000px;top:0;width:1024px;height:768px;overflow:hidden;opacity:0;pointer-events:none;';
  rootDoc.body.appendChild(staging);

  let batchCounter = 0;

  function postMessage(message: unknown): void {
    try {
      vscodeApi.postMessage(message);
    } catch {
      // The Extension Host may have disposed the panel while a render was in flight.
    }
  }

  function renderSingle(
    lines: string[],
    includes: IncludesPayload,
    options: { dark: boolean; maxSvgSize: number },
    jobKey: string,
  ): Promise<RenderOutcome> {
    return new Promise<RenderOutcome>((resolve) => {
      const host = rootDoc.createElement('div');
      staging.appendChild(host);
      queue.enqueue({
        el: host,
        key: jobKey,
        lines,
        options,
        includes,
        shouldSkip: () => false,
        onComplete: (outcome) => {
          host.remove();
          resolve(outcome);
        },
      });
    });
  }

  async function renderBlock(
    block: ExportBlockMessage,
    index: number,
    requestId: string,
    themeMode: ThemeMode,
  ): Promise<ExportBlockResult> {
    try {
      const source = decodeUtf8Base64(block.sourceBase64);
      const includes = parseIncludesPayload(block.includesBase64).payload;
      const config = parseConfigPayload(block.configBase64);
      const plan = resolveEffectiveRenderPlan(source, themeMode, config);
      const outcome = await renderSingle(
        plan.lines,
        includes,
        { dark: plan.dark, maxSvgSize: plan.maxSvgSize },
        `${requestId}:${index}`,
      );

      if (!outcome.ok) {
        return { error: outcome.error };
      }

      const sanitized = parseAndSanitizeSvg(outcome.svg, rootDoc);
      return { svg: getXmlSerializer(rootDoc).serializeToString(sanitized) };
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }

  async function renderBatch(
    requestId: string,
    blocks: readonly ExportBlockMessage[],
    themeMode: ThemeMode,
  ): Promise<void> {
    const results: ExportBlockResult[] = [];
    for (let index = 0; index < blocks.length; index += 1) {
      const block = blocks[index];
      if (!block) {
        results.push({ error: 'Missing PlantUML block payload.' });
        continue;
      }
      results.push(await renderBlock(block, index, requestId, themeMode));
    }
    postMessage({ type: 'renderBatchResult', requestId, results });
  }

  async function renderMermaidBatch(
    requestId: string,
    blocks: readonly MermaidBlockMessage[],
  ): Promise<void> {
    const mermaid = getMermaidModule();
    if (!mermaid) {
      postMessage({
        type: 'renderMermaidBatchResult',
        requestId,
        results: blocks.map(() => ({ error: 'Mermaid renderer is unavailable.' })),
      });
      return;
    }

    try {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        // Mermaid's stock default theme. Keep the export simple and
        // deterministic: no editor-theme derivation, no custom palette.
        theme: 'default',
        htmlLabels: false,
        flowchart: { htmlLabels: false, useMaxWidth: true },
        // The hidden export panel is narrow; give gantt charts a readable,
        // deterministic width instead of squeezing them into the panel.
        gantt: { htmlLabels: false, useWidth: 900, useMaxWidth: true },
        deterministicIds: true,
        deterministicIDSeed: 'markdown-preview-kit',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      postMessage({
        type: 'renderMermaidBatchResult',
        requestId,
        results: blocks.map(() => ({ error: `Mermaid initialization failed: ${message}` })),
      });
      return;
    }

    const results: ExportBlockResult[] = [];
    for (let index = 0; index < blocks.length; index += 1) {
      const block = blocks[index];
      if (!block) {
        results.push({ error: 'Missing Mermaid block payload.' });
        continue;
      }
      try {
        const source = decodeUtf8Base64(block.sourceBase64);
        const rendered = await mermaid.render(`mpk-mermaid-${requestId}-${index}`, source);
        const sanitized = parseAndSanitizeSvg(rendered.svg, rootDoc);
        results.push({ svg: getXmlSerializer(rootDoc).serializeToString(sanitized) });
      } catch (err) {
        results.push({ error: err instanceof Error ? err.message : String(err) });
      }
    }
    postMessage({ type: 'renderMermaidBatchResult', requestId, results });
  }

  rootDoc.defaultView?.addEventListener('message', (event: MessageEvent) => {
    if (!event.isTrusted || !isRecord(event.data)) {
      return;
    }

    if (event.data.type === 'renderBatch') {
      const requestId =
        typeof event.data.requestId === 'string' && event.data.requestId.length > 0
          ? event.data.requestId
          : `export-${++batchCounter}`;
      const rawBlocks = event.data.blocks;
      if (!Array.isArray(rawBlocks)) {
        postMessage({
          type: 'renderBatchResult',
          requestId,
          results: [{ error: 'Invalid export block payload.' }],
        });
        return;
      }
      const blocks = rawBlocks.filter(isBlockMessage);
      if (blocks.length !== rawBlocks.length) {
        postMessage({
          type: 'renderBatchResult',
          requestId,
          results: [{ error: 'Invalid export block payload.' }],
        });
        return;
      }
      const themeMode: ThemeMode = event.data.themeMode === 'dark' ? 'dark' : 'light';
      void renderBatch(requestId, blocks, themeMode);
      return;
    }

    if (event.data.type === 'renderMermaidBatch') {
      const requestId =
        typeof event.data.requestId === 'string' && event.data.requestId.length > 0
          ? event.data.requestId
          : `export-${++batchCounter}`;
      const rawBlocks = event.data.blocks;
      if (!Array.isArray(rawBlocks)) {
        postMessage({
          type: 'renderMermaidBatchResult',
          requestId,
          results: [{ error: 'Invalid Mermaid block payload.' }],
        });
        return;
      }
      const blocks = rawBlocks.filter(isMermaidBlockMessage);
      if (blocks.length !== rawBlocks.length) {
        postMessage({
          type: 'renderMermaidBatchResult',
          requestId,
          results: [{ error: 'Invalid Mermaid block payload.' }],
        });
        return;
      }
      void renderMermaidBatch(requestId, blocks);
    }
  });

  postMessage({ type: 'exportWorkerReady' });
}
