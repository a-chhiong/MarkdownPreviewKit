/**
 * Entry point for the dedicated export-worker webview bundle (`dist/exportWorker.js`).
 *
 * Engine bundles (`plantuml.js` / `mermaid.js`) are loaded conditionally by the
 * export worker HTML only when the document needs them.
 */
import type { PlantUmlRenderToStringFn } from '../preview/renderQueue';
import { initExportWorker } from './exportWorker';

function unavailablePlantUmlRender(
  _lines: string[],
  _onSuccess: (svg: string) => void,
  onError: (message: string) => void,
): void {
  onError('PlantUML renderer is unavailable.');
}

const candidate = (globalThis as { __mpkPlantUmlRender?: unknown }).__mpkPlantUmlRender;
const renderToString =
  typeof candidate === 'function'
    ? (candidate as PlantUmlRenderToStringFn)
    : unavailablePlantUmlRender;

initExportWorker(renderToString);
