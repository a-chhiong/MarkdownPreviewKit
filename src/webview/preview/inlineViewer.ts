/**
 * Interactive chrome for inline PlantUML diagrams in the Markdown preview.
 *
 * Adds a hover toolbar (zoom, fit, copy, export), Alt/Ctrl + wheel zoom, and
 * drag-to-pan when zoomed. The chrome lives inside the diagram's Shadow DOM so
 * it cannot leak styles into the preview.
 */

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
const ZOOM_STEP = 1.25;
const SVG_NS = 'http://www.w3.org/2000/svg';

const TOOL_ICONS: Record<string, string> = {
  'zoom-out': 'M6.5 2.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm3 7 3.5 3.5M4.5 6.5h4',
  'zoom-in': 'M6.5 2.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm3 7 3.5 3.5M4.5 6.5h4M6.5 4.5v4',
  reset: 'M3 8a5 5 0 1 0 1.6-3.7M3 3v2.8h2.8',
  fit: 'M2 8h12M4.5 5.5 2 8l2.5 2.5M11.5 5.5 14 8l-2.5 2.5',
  actual: 'M2.5 2.5h11v11h-11zM5.5 6.5h1.5v3M9 6.5h1.5v3',
  copy: 'M5 5V2.5h8.5V11H11M2.5 5H11v8.5H2.5z',
  export: 'M8 2v8M5 7l3 3 3-3M3 12.5h10',
};

interface ViewerState {
  readonly host: HTMLElement;
  readonly viewer: HTMLDivElement;
  readonly toolbar: HTMLDivElement;
  readonly viewport: HTMLDivElement;
  readonly stage: HTMLDivElement;
  readonly zoomLabel: HTMLSpanElement;
  zoom: number;
  baseWidth: number | null;
  panning: boolean;
  panPointerId: number | null;
  panX: number;
  panY: number;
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
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 2px;
  max-width: calc(100% - 12px);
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
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border-radius: 3px;
  cursor: pointer;
}
.puml-tool svg {
  display: block;
  width: 14px;
  height: 14px;
}
.puml-tool:hover {
  background: var(--vscode-toolbar-hoverBackground, rgba(127, 127, 127, 0.2));
}
.puml-tool[aria-pressed="true"] {
  background: var(--vscode-toolbar-activeBackground, rgba(127, 127, 127, 0.24));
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
:host([data-fit="fit"]) .puml-stage,
:host([data-fit="actual"]) .puml-stage {
  justify-content: center;
}
:host([data-fit="fit"]) .puml-stage svg {
  width: 100%;
  max-width: 100%;
}
:host([data-fit="actual"]) .puml-stage svg {
  width: auto;
  max-width: 100%;
}
:host([data-fit="stretch"]) .puml-stage svg {
  width: 100%;
  max-width: none;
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

function createToolIcon(doc: Document, pathData: string): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.4');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');

  const path = doc.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', pathData);
  svg.appendChild(path);
  return svg;
}

function createToolButton(
  doc: Document,
  action: string,
  title: string,
  pressed?: boolean,
): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'puml-tool';
  button.setAttribute('data-action', action);
  button.setAttribute('title', title);
  button.setAttribute('aria-label', title);
  if (pressed !== undefined) {
    button.setAttribute('aria-pressed', String(pressed));
  }
  button.appendChild(createToolIcon(doc, TOOL_ICONS[action] ?? ''));
  return button;
}

interface DiagramKindInfo {
  readonly label: string;
  readonly exportFileName: string;
}

function getDiagramKindInfo(host: HTMLElement): DiagramKindInfo {
  const kind = host.dataset.diagramKind;
  if (kind === 'mermaid' || host.classList.contains('mermaid-preview')) {
    return { label: 'Mermaid', exportFileName: 'mermaid-diagram.svg' };
  }
  return { label: 'PlantUML', exportFileName: 'plantuml-diagram.svg' };
}

function createViewer(host: HTMLElement, shadow: ShadowRoot, doc: Document): ViewerState {
  const kind = getDiagramKindInfo(host);
  const viewer = doc.createElement('div');
  viewer.className = 'puml-viewer';

  const toolbar = doc.createElement('div');
  toolbar.className = 'puml-toolbar';
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', `${kind.label} diagram controls`);

  const zoomLabel = doc.createElement('span');
  zoomLabel.className = 'puml-zoom';
  zoomLabel.setAttribute('aria-live', 'polite');
  zoomLabel.textContent = '100%';

  const fitMode = host.dataset.fit ?? 'actual';
  if (!host.dataset.fit) {
    host.dataset.fit = fitMode;
  }

  toolbar.append(
    createToolButton(doc, 'zoom-out', 'Zoom out'),
    zoomLabel,
    createToolButton(doc, 'zoom-in', 'Zoom in'),
    createToolButton(doc, 'reset', 'Reset zoom'),
    createToolButton(doc, 'fit', 'Fit width', fitMode === 'fit'),
    createToolButton(doc, 'actual', 'Actual size', fitMode === 'actual'),
    createToolButton(doc, 'copy', `Copy ${kind.label} source`),
    createToolButton(doc, 'export', 'Export SVG'),
  );

  const viewport = doc.createElement('div');
  viewport.className = 'puml-viewport';

  const stage = doc.createElement('div');
  stage.className = 'puml-stage';
  viewport.appendChild(stage);

  viewer.append(toolbar, viewport);
  shadow.appendChild(viewer);

  const state: ViewerState = {
    host,
    viewer,
    toolbar,
    viewport,
    stage,
    zoomLabel,
    zoom: 1,
    baseWidth: null,
    panning: false,
    panPointerId: null,
    panX: 0,
    panY: 0,
  };

  wireViewerEvents(state);
  return state;
}

function wireViewerEvents(state: ViewerState): void {
  const { host, toolbar, viewport } = state;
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
    } else if (action === 'fit') {
      applyFitMode(host, 'fit');
    } else if (action === 'actual') {
      applyFitMode(host, 'actual');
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

function updateFitButtons(state: ViewerState): void {
  const mode = state.host.dataset.fit ?? 'fit';
  for (const button of state.toolbar.querySelectorAll<HTMLButtonElement>(
    'button[data-action="fit"], button[data-action="actual"]',
  )) {
    button.setAttribute(
      'aria-pressed',
      String(button.getAttribute('data-action') === mode),
    );
  }
}

function applyFitMode(host: HTMLElement, mode: 'fit' | 'actual'): void {
  host.dataset.fit = mode;
  const state = viewerStates.get(host);
  if (!state) {
    return;
  }

  const svg = state.stage.querySelector<SVGSVGElement>('svg');
  if (svg) {
    svg.style.removeProperty('width');
    svg.style.removeProperty('max-width');
    svg.style.removeProperty('height');
  }
  state.zoom = 1;
  state.baseWidth = null;
  state.zoomLabel.textContent = '100%';
  state.viewport.classList.remove('is-zoomed');
  updateFitButtons(state);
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
  const originalTitle = button.getAttribute('title') ?? '';
  const originalLabel = button.getAttribute('aria-label') ?? '';
  button.setAttribute('title', text);
  button.setAttribute('aria-label', text);
  setTimeout(() => {
    button.setAttribute('title', originalTitle);
    button.setAttribute('aria-label', originalLabel);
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
    anchor.download = getDiagramKindInfo(host).exportFileName;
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

  updateFitButtons(state);

  const maxHeight = host.getAttribute('data-max-height') ?? '';
  state.viewport.style.maxHeight = maxHeight;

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
