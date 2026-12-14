import * as VizModule from '@internal/viz-global-nowasm';
import '@plantuml/core/themes.js';
import '@plantuml/core/openiconic.js';
import '@plantuml/core/emoji.js';
import { renderToString } from '@plantuml/core/plantuml.js';
import { applyPreviewDocumentContract } from './documentContract';
import { initExportWorker } from './exportWorker';
import { createHydrator, type Hydrator } from './hydrator';
import { initStandalonePreview } from './standalone';
import { observeThemeChanges } from './themeObserver';

interface PlantUmlGlobals {
  PLANTUML_VIZ?: unknown;
  PLANTUML_STDLIB?: Record<string, unknown>;
  PLANTUML_STDLIB_LOADER?: (
    url: string,
    ok: () => void,
    err: (reason: string) => void,
  ) => boolean | void;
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

let hydrator: Hydrator | undefined;

function boot(): void {
  if (document.documentElement.dataset.mpkMode === 'export') {
    // Short-lived export worker: do not construct the preview hydrator,
    // standalone viewer, or theme observer.
    initExportWorker(renderToString);
    return;
  }

  hydrator = createHydrator(renderToString);
  applyPreviewDocumentContract(document);
  initStandalonePreview(hydrator);
  hydrator.hydrateAll();
  observeThemeChanges(() => {
    hydrator?.hydrateAll();
  });
}

window.addEventListener('vscode.markdown.updateContent', () => {
  applyPreviewDocumentContract(document);
  hydrator?.hydrateAll();
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
