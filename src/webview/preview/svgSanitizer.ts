import { parseAndSanitizeSvg } from '../shared/sanitization/svgSanitizerCore';
import { ensureViewerStage, refreshViewer } from './inlineViewer';

export { parseAndSanitizeSvg } from '../shared/sanitization/svgSanitizerCore';

/**
 * Preserves rendered stage height inside ShadowRoot across re-renders so morphdom
 * updates on the host element never collapse height or cause scroll-sync jumps.
 */
export function preserveStageHeight(host: HTMLElement, heightPx: number | null): void {
  if (heightPx === null || !Number.isFinite(heightPx) || heightPx <= 0) {
    return;
  }
  const stage = ensureViewerStage(host);
  stage.style.minHeight = `${Math.round(heightPx)}px`;
}

/**
 * Sanitizes and mounts an SVG inside the host element's open ShadowRoot.
 * Returns the measured stage height in pixels (if measurable).
 */
export function mountSanitizedSvg(host: HTMLElement, svgString: string): number | null {
  const doc = host.ownerDocument;
  const svgEl = parseAndSanitizeSvg(svgString, doc);
  const stage = ensureViewerStage(host);
  stage.style.minHeight = '';
  stage.replaceChildren(svgEl);
  refreshViewer(host);

  const rect = stage.getBoundingClientRect();
  return rect.height > 0 ? rect.height : null;
}

/**
 * Mounts an accessible, textContent-escaped error card inside the element's ShadowRoot.
 */
export function mountErrorCard(
  host: HTMLElement,
  message: string,
  label: string = 'PlantUML render error',
): void {
  const doc = host.ownerDocument;
  const stage = ensureViewerStage(host);
  stage.style.minHeight = '';

  const pre = doc.createElement('pre');
  pre.className = 'puml-error';
  pre.setAttribute('role', 'alert');
  pre.textContent = `${label}:\n${message}`;
  stage.replaceChildren(pre);
}
