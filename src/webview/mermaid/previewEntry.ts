import { applyPreviewDocumentContract } from '../preview/documentContract';
import {
  createMermaidHydrator,
  getMermaidEngine,
  type MermaidHydrator,
} from './hydrator';

interface MermaidBlockMessage {
  readonly sourceBase64: string;
  readonly configBase64: string;
  readonly fitMode?: string;
}

interface VsCodeWebviewApi {
  postMessage(message: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeWebviewApi;

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.25;
const STANDALONE_ROOT_ID = 'mpk-mermaid-standalone-root';

let standaloneZoom = 1;
let vscodeApi: VsCodeWebviewApi | undefined;

function getVsCodeApi(): VsCodeWebviewApi | undefined {
  if (vscodeApi) {
    return vscodeApi;
  }
  if (typeof acquireVsCodeApi !== 'function') {
    return undefined;
  }
  try {
    vscodeApi = acquireVsCodeApi();
  } catch {
    vscodeApi = undefined;
  }
  return vscodeApi;
}

function applyStandaloneZoom(nextZoom: number): void {
  standaloneZoom = Math.min(
    MAX_ZOOM,
    Math.max(MIN_ZOOM, Math.round(nextZoom * 100) / 100),
  );
  const root = document.getElementById(STANDALONE_ROOT_ID);
  if (root) {
    root.style.setProperty('zoom', String(standaloneZoom));
  }
}

function collectRenderedSvgs(root: ParentNode): string[] {
  const ownerDoc = root.ownerDocument ?? (root as Document);
  const SerializerCtor = ownerDoc.defaultView?.XMLSerializer ?? XMLSerializer;
  const serializer = new SerializerCtor();
  const svgs: string[] = [];
  for (const card of root.querySelectorAll<HTMLElement>('.mermaid-preview')) {
    const svg = card.shadowRoot?.querySelector('.puml-stage svg');
    if (svg) {
      svgs.push(serializer.serializeToString(svg));
    }
  }
  return svgs;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object');
}

function isMermaidBlockMessage(value: unknown): value is MermaidBlockMessage {
  return (
    isRecord(value) &&
    typeof value.sourceBase64 === 'string' &&
    typeof value.configBase64 === 'string'
  );
}

function waitForMermaidEngine(timeoutMs: number = 5_000): Promise<void> {
  if (getMermaidEngine()) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (getMermaidEngine() || Date.now() - started >= timeoutMs) {
        clearInterval(timer);
        resolve();
      }
    }, 20);
  });
}

function syncMermaidCards(
  root: HTMLElement,
  blocks: readonly MermaidBlockMessage[],
  doc: Document,
): void {
  const existing = [...root.querySelectorAll<HTMLElement>('.mermaid-preview')];
  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index]!;
    let card = existing[index];
    if (!card) {
      card = doc.createElement('div');
      card.className = 'mermaid-preview mpk-diagram-card';
      card.setAttribute('dir', 'auto');
      card.setAttribute('data-diagram-kind', 'mermaid');
      card.textContent = 'Rendering Mermaid…';
      root.appendChild(card);
    }
    card.setAttribute('data-source', block.sourceBase64);
    card.setAttribute('data-config', block.configBase64);
    if (block.fitMode) {
      card.setAttribute('data-fit', block.fitMode);
    } else {
      card.removeAttribute('data-fit');
    }
  }
  for (let index = blocks.length; index < existing.length; index += 1) {
    existing[index]?.remove();
  }
}

let hydrator: MermaidHydrator | undefined;

function scheduleHydrate(): void {
  if (!hydrator || !getMermaidEngine()) {
    return;
  }
  const view = document.defaultView;
  const run = (): void => {
    hydrator?.hydrateAll();
  };
  if (view && typeof view.requestAnimationFrame === 'function') {
    view.requestAnimationFrame(run);
  } else {
    setTimeout(run, 0);
  }
}

function observeThemeAndContent(): void {
  const body = document.body;
  if (!body) {
    return;
  }
  const ObserverCtor =
    body.ownerDocument.defaultView?.MutationObserver ?? MutationObserver;
  const observer = new ObserverCtor(() => {
    scheduleHydrate();
  });
  observer.observe(body, {
    attributes: true,
    attributeFilter: [
      'class',
      'data-vscode-theme-id',
      'data-vscode-theme-kind',
      'data-mpk-mode',
    ],
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['style', 'data-mpk-mode', 'data-mpk-theme'],
  });

  window.addEventListener('vscode.markdown.updateContent', () => {
    applyPreviewDocumentContract(document);
    scheduleHydrate();
  });
}

function boot(): void {
  const mode = document.documentElement.dataset.mpkMode ?? document.body?.dataset.mpkMode;
  if (mode === 'export') {
    return;
  }

  applyPreviewDocumentContract(document);
  hydrator = createMermaidHydrator(document);
  observeThemeAndContent();

  window.addEventListener('message', (event: MessageEvent) => {
    if (!event.isTrusted || !isRecord(event.data)) {
      return;
    }
    const data = event.data;
    if (data.type === 'zoom') {
      if (data.action === 'in') {
        applyStandaloneZoom(standaloneZoom + ZOOM_STEP);
      } else if (data.action === 'out') {
        applyStandaloneZoom(standaloneZoom - ZOOM_STEP);
      } else if (data.action === 'reset') {
        applyStandaloneZoom(1);
      }
      return;
    }
    if (data.type === 'requestExportSvg') {
      const root = document.getElementById(STANDALONE_ROOT_ID);
      const api = getVsCodeApi();
      if (!root || !api) {
        return;
      }
      api.postMessage({ type: 'exportSvgResult', svgs: collectRenderedSvgs(root) });
      return;
    }
    if (data.type !== 'updateDiagram') {
      return;
    }
    const rawBlocks = data.blocks;
    if (!Array.isArray(rawBlocks)) {
      return;
    }
    const root = document.getElementById(STANDALONE_ROOT_ID);
    if (!root) {
      return;
    }
    const validBlocks = rawBlocks.filter(isMermaidBlockMessage);
    syncMermaidCards(root, validBlocks, document);
    scheduleHydrate();
  });

  void waitForMermaidEngine().then(() => {
    hydrator?.hydrateAll();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
