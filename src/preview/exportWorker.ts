import { sanitizeAuthorHtml } from '../shared/htmlSanitizer';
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
import { isMermaidTheme, type MermaidTheme } from '../shared/mermaidTheme';
import { resolveMermaidThemeForExport } from './mermaidTheme';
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

function parseMermaidTheme(value: unknown, themeMode: ThemeMode): MermaidTheme {
  if (isMermaidTheme(value)) {
    return value;
  }
  return themeMode === 'dark' ? 'dark' : 'default';
}

/**
 * Initializes the dedicated export-worker mode of the preview bundle.
 *
 * The Extension Host creates a short-lived offscreen WebviewPanel, waits for
 * `exportWorkerReady`, then sends one combined batch of PlantUML/Mermaid blocks
 * plus an optional HTML fragment to sanitize. Each diagram is rendered through
 * the same serialized `RenderQueue` and SVG sanitizer used by the live preview.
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

  async function renderPlantUmlBlocks(
    blocks: readonly ExportBlockMessage[],
    requestId: string,
    themeMode: ThemeMode,
  ): Promise<ExportBlockResult[]> {
    const results: ExportBlockResult[] = [];
    const dedup = new Map<string, ExportBlockResult>();

    for (let index = 0; index < blocks.length; index += 1) {
      const block = blocks[index];
      if (!block) {
        results.push({ error: 'Missing PlantUML block payload.' });
        continue;
      }

      const cacheKey = `${block.sourceBase64}\u0000${block.includesBase64}\u0000${block.configBase64}`;
      const cached = dedup.get(cacheKey);
      if (cached) {
        results.push(cached);
        continue;
      }

      const result = await renderBlock(block, index, requestId, themeMode);
      dedup.set(cacheKey, result);
      results.push(result);
    }

    return results;
  }

  async function renderMermaidBlocks(
    blocks: readonly MermaidBlockMessage[],
    requestId: string,
    themeMode: ThemeMode,
    mermaidTheme: MermaidTheme,
  ): Promise<ExportBlockResult[]> {
    if (blocks.length === 0) {
      return [];
    }

    const mermaid = getMermaidModule();
    if (!mermaid) {
      return blocks.map(() => ({ error: 'Mermaid renderer is unavailable.' }));
    }

    try {
      const resolvedTheme = resolveMermaidThemeForExport(
        mermaidTheme,
        themeMode,
        rootDoc,
      );
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        // Mirror the Mermaid theme chosen for the Markdown preview.
        theme: resolvedTheme.theme,
        themeVariables: resolvedTheme.themeVariables,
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
      return blocks.map(() => ({ error: `Mermaid initialization failed: ${message}` }));
    }

    const results: ExportBlockResult[] = [];
    const dedup = new Map<string, ExportBlockResult>();

    for (let index = 0; index < blocks.length; index += 1) {
      const block = blocks[index];
      if (!block) {
        results.push({ error: 'Missing Mermaid block payload.' });
        continue;
      }

      const cached = dedup.get(block.sourceBase64);
      if (cached) {
        results.push(cached);
        continue;
      }

      try {
        const source = decodeUtf8Base64(block.sourceBase64);
        const rendered = await mermaid.render(`mpk-mermaid-${requestId}-${index}`, source);
        const sanitized = parseAndSanitizeSvg(rendered.svg, rootDoc);
        const result = { svg: getXmlSerializer(rootDoc).serializeToString(sanitized) };
        dedup.set(block.sourceBase64, result);
        results.push(result);
      } catch (err) {
        const result = { error: err instanceof Error ? err.message : String(err) };
        dedup.set(block.sourceBase64, result);
        results.push(result);
      }
    }

    return results;
  }

  async function renderAll(
    requestId: string,
    blocks: readonly ExportBlockMessage[],
    mermaidBlocks: readonly MermaidBlockMessage[],
    html: string | undefined,
    themeMode: ThemeMode,
    mermaidTheme: MermaidTheme,
  ): Promise<void> {
    let sanitizedHtml: string | undefined;
    let styles: string[] | undefined;
    let warnings: string[] | undefined;
    let sanitizeError: string | undefined;

    if (typeof html === 'string') {
      try {
        const sanitized = sanitizeAuthorHtml(html, rootDoc);
        sanitizedHtml = sanitized.html;
        styles = [...sanitized.styles];
        warnings = [...sanitized.warnings];
      } catch (err) {
        sanitizeError = err instanceof Error ? err.message : String(err);
      }
    }

    const plantumlResults = await renderPlantUmlBlocks(blocks, requestId, themeMode);
    const mermaidResults = await renderMermaidBlocks(
      mermaidBlocks,
      requestId,
      themeMode,
      mermaidTheme,
    );

    postMessage({
      type: 'renderAllResult',
      requestId,
      plantuml: plantumlResults,
      mermaid: mermaidResults,
      html: sanitizedHtml,
      styles,
      warnings,
      ...(sanitizeError ? { error: sanitizeError } : {}),
    });
  }

  function resolveRequestId(value: unknown): string {
    return typeof value === 'string' && value.length > 0
      ? value
      : `export-${++batchCounter}`;
  }

  rootDoc.defaultView?.addEventListener('message', (event: MessageEvent) => {
    if (!event.isTrusted || !isRecord(event.data)) {
      return;
    }

    if (event.data.type === 'renderBatch') {
      const requestId = resolveRequestId(event.data.requestId);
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
      void renderPlantUmlBlocks(blocks, requestId, themeMode).then((results) => {
        postMessage({ type: 'renderBatchResult', requestId, results });
      });
      return;
    }

    if (event.data.type === 'renderMermaidBatch') {
      const requestId = resolveRequestId(event.data.requestId);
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
      const themeMode: ThemeMode = event.data.themeMode === 'dark' ? 'dark' : 'light';
      const mermaidTheme = parseMermaidTheme(event.data.mermaidTheme, themeMode);
      void renderMermaidBlocks(blocks, requestId, themeMode, mermaidTheme).then((results) => {
        postMessage({ type: 'renderMermaidBatchResult', requestId, results });
      });
      return;
    }

    if (event.data.type === 'renderAll') {
      const requestId = resolveRequestId(event.data.requestId);
      const rawBlocks = event.data.blocks;
      const rawMermaidBlocks = event.data.mermaidBlocks;
      if (!Array.isArray(rawBlocks) || !Array.isArray(rawMermaidBlocks)) {
        postMessage({
          type: 'renderAllResult',
          requestId,
          plantuml: [],
          mermaid: [],
          error: 'Invalid export payload.',
        });
        return;
      }
      const blocks = rawBlocks.filter(isBlockMessage);
      const mermaidBlocks = rawMermaidBlocks.filter(isMermaidBlockMessage);
      if (
        blocks.length !== rawBlocks.length ||
        mermaidBlocks.length !== rawMermaidBlocks.length
      ) {
        postMessage({
          type: 'renderAllResult',
          requestId,
          plantuml: [],
          mermaid: [],
          error: 'Invalid export payload.',
        });
        return;
      }
      const html = typeof event.data.html === 'string' ? event.data.html : undefined;
      const themeMode: ThemeMode = event.data.themeMode === 'dark' ? 'dark' : 'light';
      const mermaidTheme = parseMermaidTheme(event.data.mermaidTheme, themeMode);
      void renderAll(requestId, blocks, mermaidBlocks, html, themeMode, mermaidTheme);
    }
  });

  postMessage({ type: 'exportWorkerReady' });
}
