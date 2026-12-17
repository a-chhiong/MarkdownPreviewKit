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
    card.setAttribute('data-fit', block.fitMode ?? 'actual');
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
    if (event.data.type !== 'updateDiagram') {
      return;
    }
    const rawBlocks = event.data.blocks;
    if (!Array.isArray(rawBlocks)) {
      return;
    }
    const root = document.getElementById('mpk-mermaid-standalone-root');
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
