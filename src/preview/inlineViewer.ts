/**
 * Interactive chrome for inline PlantUML diagrams in the Markdown preview.
 *
 * Adds a hover toolbar (zoom, reset, copy, export), Alt/Ctrl + wheel zoom,
 * drag-to-pan when zoomed, and a bottom-right resize handle. The chrome lives
 * inside the diagram's Shadow DOM so it cannot leak styles into the preview.
 */

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
const ZOOM_STEP = 1.25;
const RESIZE_MIN_HEIGHT = 80;

interface ViewerState {
  readonly host: HTMLElement;
  readonly viewer: HTMLDivElement;
  readonly toolbar: HTMLDivElement;
  readonly viewport: HTMLDivElement;
  readonly stage: HTMLDivElement;
  readonly zoomLabel: HTMLSpanElement;
  readonly resizeHandle: HTMLDivElement;
  zoom: number;
  baseWidth: number | null;
  manualHeight: boolean;
  panning: boolean;
  panPointerId: number | null;
  panX: number;
  panY: number;
  resizing: boolean;
  resizePointerId: number | null;
  resizeStartY: number;
  resizeStartHeight: number;
}

const viewerStates = new WeakMap<HTMLElement, ViewerState>();

const SHADOW_STYLES = `
:host {
  display: block;
  margin: 1em 0;
  font-style: normal;
  color: var(--vscode-foreground, inherit);
}
.puml-viewer {
  position: relative;
}
.puml-toolbar {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 4px;
  background: var(--vscode-editorWidget-background, rgba(127, 127, 127, 0.12));
  border: 1px solid var(--vscode-editorWidget-border, transparent);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.16);
  opacity: 0;
  transition: opacity 120ms ease;
}
.puml-viewer:hover .puml-toolbar,
.puml-viewer:focus-within .puml-toolbar {
  opacity: 1;
}
.puml-tool {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--vscode-foreground, inherit);
  font: inherit;
  font-size: 11px;
  line-height: 1;
  padding: 3px 5px;
  border-radius: 3px;
  cursor: pointer;
}
.puml-tool:hover {
  background: var(--vscode-toolbar-hoverBackground, rgba(127, 127, 127, 0.2));
}
.puml-tool:focus-visible {
  outline: 1px solid var(--vscode-focusBorder, #007fd4);
  outline-offset: 1px;
}
.puml-zoom {
  min-width: 3.2em;
  text-align: center;
  font-size: 11px;
  color: var(--vscode-descriptionForeground, inherit);
  user-select: none;
}
.puml-viewport {
  overflow: auto;
}
.puml-viewport.is-zoomed {
  cursor: grab;
}
.puml-viewport.is-panning {
  cursor: grabbing;
  user-select: none;
}
.puml-stage {
  display: flex;
  justify-content: flex-start;
  align-items: flex-start;
}
.puml-stage svg {
  display: block;
  max-width: 100%;
  height: auto;
}
.puml-resize-handle {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 14px;
  height: 14px;
  cursor: ns-resize;
  opacity: 0;
  transition: opacity 120ms ease;
}
.puml-resize-handle::after {
  content: '';
  position: absolute;
  right: 2px;
  bottom: 2px;
  width: 0;
  height: 0;
  border-left: 8px solid transparent;
  border-bottom: 8px solid var(--vscode-descriptionForeground, #888);
  opacity: 0.7;
}
.puml-viewer:hover .puml-resize-handle,
.puml-viewer:focus-within .puml-resize-handle {
  opacity: 1;
}
.puml-error {
  margin: 0;
  padding: 0.75rem 1rem;
  border-radius: 4px;
  border: 1px solid var(--vscode-inputValidation-errorBorder, #be1100);
  background: var(--vscode-inputValidation-errorBackground, rgba(190, 17, 0, 0.12));
  color: var(--vscode-editorError-foreground, #f14c4c);
  font-family: var(--vscode-editor-font-family, ui-monospace, SFMono-Regular, monospace);
  font-size: 0.875rem;
  line-height: 1.45;
  white-space: pre-wrap;
  word-break: break-word;
  width: 100%;
  box-sizing: border-box;
}
`;

let sharedStyleSheet: CSSStyleSheet | null | undefined;

function getSharedStyleSheet(): CSSStyleSheet | null {
  if (sharedStyleSheet !== undefined) {
    return sharedStyleSheet;
  }
  try {
    if (
      typeof CSSStyleSheet === 'function' &&
      'replaceSync' in CSSStyleSheet.prototype
    ) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(SHADOW_STYLES);
      sharedStyleSheet = sheet;
      return sheet;
    }
  } catch {
    // Fall back to a per-root <style> element.
  }
  sharedStyleSheet = null;
  return null;
}

function ensureStyle(shadow: ShadowRoot, doc: Document): void {
  const sheet = getSharedStyleSheet();
  if (sheet && 'adoptedStyleSheets' in shadow) {
    if (!shadow.adoptedStyleSheets.includes(sheet)) {
      shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet];
    }
    return;
  }
  if (!shadow.querySelector('style[data-mpk-viewer-style="1"]')) {
    const styleEl = doc.createElement('style');
    styleEl.setAttribute('data-mpk-viewer-style', '1');
    styleEl.textContent = SHADOW_STYLES;
    shadow.prepend(styleEl);
  }
}

function isStandalone(doc: Document): boolean {
  return (
    doc.documentElement.dataset.mpkMode === 'standalone' ||
    doc.body?.dataset.mpkMode === 'standalone'
  );
}

function createToolButton(
  doc: Document,
  action: string,
  label: string,
  title: string,
): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'puml-tool';
  button.setAttribute('data-action', action);
  button.setAttribute('title', title);
  button.setAttribute('aria-label', title);
  button.textContent = label;
  return button;
}

function createViewer(host: HTMLElement, shadow: ShadowRoot, doc: Document): ViewerState {
  const viewer = doc.createElement('div');
  viewer.className = 'puml-viewer';

  const toolbar = doc.createElement('div');
  toolbar.className = 'puml-toolbar';
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', 'PlantUML diagram controls');

  const zoomLabel = doc.createElement('span');
  zoomLabel.className = 'puml-zoom';
  zoomLabel.setAttribute('aria-live', 'polite');
  zoomLabel.textContent = '100%';

  toolbar.append(
    createToolButton(doc, 'zoom-out', '−', 'Zoom out'),
    zoomLabel,
    createToolButton(doc, 'zoom-in', '+', 'Zoom in'),
    createToolButton(doc, 'reset', 'Reset', 'Reset zoom'),
    createToolButton(doc, 'copy', 'Copy', 'Copy PlantUML source'),
    createToolButton(doc, 'export', 'SVG', 'Export SVG'),
  );

  const viewport = doc.createElement('div');
  viewport.className = 'puml-viewport';

  const stage = doc.createElement('div');
  stage.className = 'puml-stage';
  viewport.appendChild(stage);

  const resizeHandle = doc.createElement('div');
  resizeHandle.className = 'puml-resize-handle';
  resizeHandle.setAttribute('title', 'Drag to resize');
  resizeHandle.setAttribute('aria-hidden', 'true');

  viewer.append(toolbar, viewport, resizeHandle);
  shadow.appendChild(viewer);

  const state: ViewerState = {
    host,
    viewer,
    toolbar,
    viewport,
    stage,
    zoomLabel,
    resizeHandle,
    zoom: 1,
    baseWidth: null,
    manualHeight: false,
    panning: false,
    panPointerId: null,
    panX: 0,
    panY: 0,
    resizing: false,
    resizePointerId: null,
    resizeStartY: 0,
    resizeStartHeight: 0,
  };

  wireViewerEvents(state);
  return state;
}

function wireViewerEvents(state: ViewerState): void {
  const { host, toolbar, viewport, resizeHandle } = state;
  const doc = host.ownerDocument;

  toolbar.addEventListener('click', (event) => {
    const target = event.target;
    if (!target || typeof (target as Element).closest !== 'function') {
      return;
    }
    const button = (target as Element).closest('button[data-action]');
    if (!button) {
      return;
    }
    const action = button.getAttribute('data-action');
    if (action === 'zoom-in') {
      applyZoom(host, state.zoom * ZOOM_STEP);
    } else if (action === 'zoom-out') {
      applyZoom(host, state.zoom / ZOOM_STEP);
    } else if (action === 'reset') {
      applyZoom(host, 1);
    } else if (action === 'copy') {
      void copySource(host, button as HTMLButtonElement);
    } else if (action === 'export') {
      exportSvg(host, button as HTMLButtonElement);
    }
  });

  viewport.addEventListener(
    'wheel',
    (event) => {
      if (!event.altKey && !event.ctrlKey) {
        return;
      }
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
      applyZoom(host, state.zoom * factor);
    },
    { passive: false },
  );

  viewport.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || state.zoom <= 1) {
      return;
    }
    state.panning = true;
    state.panPointerId = event.pointerId;
    state.panX = event.clientX;
    state.panY = event.clientY;
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('is-panning');
    event.preventDefault();
  });

  viewport.addEventListener('pointermove', (event) => {
    if (!state.panning || event.pointerId !== state.panPointerId) {
      return;
    }
    viewport.scrollLeft -= event.clientX - state.panX;
    viewport.scrollTop -= event.clientY - state.panY;
    state.panX = event.clientX;
    state.panY = event.clientY;
  });

  const endPan = (event: PointerEvent): void => {
    if (event.pointerId !== state.panPointerId) {
      return;
    }
    state.panning = false;
    state.panPointerId = null;
    viewport.classList.remove('is-panning');
  };
  viewport.addEventListener('pointerup', endPan);
  viewport.addEventListener('pointercancel', endPan);

  resizeHandle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) {
      return;
    }
    state.resizing = true;
    state.resizePointerId = event.pointerId;
    state.resizeStartY = event.clientY;
    state.resizeStartHeight = viewport.clientHeight || RESIZE_MIN_HEIGHT;
    state.manualHeight = true;
    resizeHandle.setPointerCapture(event.pointerId);
    event.preventDefault();
  });

  resizeHandle.addEventListener('pointermove', (event) => {
    if (!state.resizing || event.pointerId !== state.resizePointerId) {
      return;
    }
    const next = Math.max(
      RESIZE_MIN_HEIGHT,
      state.resizeStartHeight + (event.clientY - state.resizeStartY),
    );
    viewport.style.height = `${Math.round(next)}px`;
  });

  const endResize = (event: PointerEvent): void => {
    if (event.pointerId !== state.resizePointerId) {
      return;
    }
    state.resizing = false;
    state.resizePointerId = null;
  };
  resizeHandle.addEventListener('pointerup', endResize);
  resizeHandle.addEventListener('pointercancel', endResize);

  doc.defaultView?.addEventListener('resize', () => {
    if (state.zoom > 1) {
      state.baseWidth = null;
      applyZoom(host, state.zoom);
    }
  });
}

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

function applyZoom(host: HTMLElement, nextZoom: number): void {
  const state = viewerStates.get(host);
  if (!state) {
    return;
  }
  const svg = state.stage.querySelector<SVGSVGElement>('svg');
  if (!svg) {
    return;
  }

  const zoom = clampZoom(nextZoom);
  state.zoom = zoom;

  if (Math.abs(zoom - 1) < 0.001) {
    svg.style.removeProperty('width');
    svg.style.removeProperty('max-width');
    svg.style.removeProperty('height');
    state.baseWidth = null;
  } else {
    if (state.baseWidth === null) {
      const measured = svg.getBoundingClientRect().width;
      const viewBoxWidth = svg.viewBox?.baseVal?.width ?? 0;
      state.baseWidth = measured > 0 ? measured : viewBoxWidth > 0 ? viewBoxWidth : 800;
    }
    svg.style.maxWidth = 'none';
    svg.style.width = `${Math.max(1, Math.round(state.baseWidth * zoom))}px`;
    svg.style.height = 'auto';
  }

  state.zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
  state.viewport.classList.toggle('is-zoomed', zoom > 1.001);
}

function decodeSource(host: HTMLElement): string | null {
  const raw = host.getAttribute('data-source');
  if (!raw) {
    return null;
  }
  try {
    const binary = atob(raw);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return null;
  }
}

function flashButton(button: HTMLButtonElement, text: string): void {
  const original = button.textContent ?? '';
  button.textContent = text;
  setTimeout(() => {
    button.textContent = original;
  }, 1200);
}

async function copySource(host: HTMLElement, button: HTMLButtonElement): Promise<void> {
  const text = decodeSource(host);
  if (!text) {
    return;
  }
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      flashButton(button, 'Copied');
      return;
    }
  } catch {
    // Fall through to the legacy path.
  }
  const doc = host.ownerDocument;
  const textarea = doc.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  doc.body.appendChild(textarea);
  textarea.select();
  try {
    doc.execCommand('copy');
    flashButton(button, 'Copied');
  } catch {
    // Clipboard access is unavailable in this webview.
  }
  textarea.remove();
}

function exportSvg(host: HTMLElement, button: HTMLButtonElement): void {
  const state = viewerStates.get(host);
  const svg = state?.stage.querySelector<SVGSVGElement>('svg');
  if (!svg) {
    return;
  }
  try {
    const doc = host.ownerDocument;
    const SerializerCtor = doc.defaultView?.XMLSerializer ?? XMLSerializer;
    const markup = new SerializerCtor().serializeToString(svg);
    const blob = new Blob([markup], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const anchor = doc.createElement('a');
    anchor.href = url;
    anchor.download = 'plantuml-diagram.svg';
    anchor.rel = 'noopener';
    doc.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    flashButton(button, 'Saved');
  } catch {
    // Downloads may be blocked by the webview host.
  }
}

/**
 * Returns the stage element for a diagram host, creating the interactive
 * viewer chrome on first use. Standalone previews keep the original plain stage
 * because they already expose zoom/export controls in the editor title bar.
 */
export function ensureViewerStage(host: HTMLElement): HTMLDivElement {
  const doc = host.ownerDocument;
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  ensureStyle(shadow, doc);

  if (isStandalone(doc)) {
    let stage = shadow.querySelector<HTMLDivElement>('.puml-stage');
    if (!stage) {
      stage = doc.createElement('div');
      stage.className = 'puml-stage';
      shadow.appendChild(stage);
    }
    return stage;
  }

  let state = viewerStates.get(host);
  if (!state) {
    state = createViewer(host, shadow, doc);
    viewerStates.set(host, state);
  }
  return state.stage;
}

/**
 * Re-applies the configured max-height and zoom after a new SVG is mounted.
 */
export function refreshViewer(host: HTMLElement): void {
  const state = viewerStates.get(host);
  if (!state) {
    return;
  }

  if (!state.manualHeight) {
    const maxHeight = host.getAttribute('data-max-height') ?? '';
    state.viewport.style.maxHeight = maxHeight;
  }

  const zoom = state.zoom;
  state.baseWidth = null;
  if (zoom > 1.001) {
    const view = host.ownerDocument.defaultView;
    const apply = (): void => applyZoom(host, zoom);
    if (view && typeof view.requestAnimationFrame === 'function') {
      view.requestAnimationFrame(apply);
    } else {
      apply();
    }
  } else {
    state.zoomLabel.textContent = '100%';
    state.viewport.classList.remove('is-zoomed');
  }
}
