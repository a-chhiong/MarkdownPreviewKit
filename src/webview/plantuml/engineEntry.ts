/**
 * Entry point for the dedicated PlantUML engine bundle (`dist/plantuml.js`).
 *
 * Exposes the offline TeaVM + Graphviz renderer on `globalThis` so the
 * Markdown preview, standalone `.puml` preview, and HTML export worker can
 * share one engine without bundling it into preview runtime scripts.
 */
import * as VizModule from '@internal/viz-global-nowasm';
import '@plantuml/core/themes.js';
import '@plantuml/core/openiconic.js';
import '@plantuml/core/emoji.js';
import { renderToString } from '@plantuml/core/plantuml.js';
import type { PlantUmlRenderToStringFn } from '../preview/renderQueue';

interface PlantUmlGlobals {
  PLANTUML_VIZ?: unknown;
  PLANTUML_STDLIB?: Record<string, unknown>;
  PLANTUML_STDLIB_LOADER?: (
    url: string,
    ok: () => void,
    err: (reason: string) => void,
  ) => boolean | void;
  __mpkPlantUmlRender?: PlantUmlRenderToStringFn;
}

const Viz =
  typeof VizModule.instance === 'function'
    ? VizModule
    : VizModule.default;

const globals = globalThis as unknown as PlantUmlGlobals;
globals.PLANTUML_VIZ = Viz;

// Prevent PlantUML from injecting dynamic <script> tags under VS Code's Strict CSP.
globals.PLANTUML_STDLIB_LOADER = (url, ok, err) => {
  const match = /^([a-z0-9_.-]+)\.min\.js$/i.exec(url);
  if (match && match[1] && globals.PLANTUML_STDLIB && globals.PLANTUML_STDLIB[match[1]]) {
    ok();
    return;
  }
  err(`Offline stdlib pack is not bundled: ${url}`);
};

globals.__mpkPlantUmlRender = renderToString as unknown as PlantUmlRenderToStringFn;
