import { applyPreviewDocumentContract } from '../preview/documentContract';
import { createHydrator, type Hydrator } from '../preview/hydrator';
import type { PlantUmlRenderToStringFn } from '../preview/renderQueue';
import { initStandalonePreview } from '../preview/standalone';
import { observeThemeChanges } from '../preview/themeObserver';

function getPlantUmlRender(): PlantUmlRenderToStringFn | undefined {
  const candidate = (globalThis as { __mpkPlantUmlRender?: unknown }).__mpkPlantUmlRender;
  return typeof candidate === 'function'
    ? (candidate as PlantUmlRenderToStringFn)
    : undefined;
}

function waitForPlantUmlEngine(timeoutMs: number = 5_000): Promise<void> {
  if (getPlantUmlRender()) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (getPlantUmlRender() || Date.now() - started >= timeoutMs) {
        clearInterval(timer);
        resolve();
      }
    }, 20);
  });
}

function unavailableRender(
  _lines: string[],
  _onSuccess: (svg: string) => void,
  onError: (message: string) => void,
): void {
  onError('PlantUML renderer is unavailable.');
}

let hydrator: Hydrator | undefined;

function boot(): void {
  applyPreviewDocumentContract(document);
  void waitForPlantUmlEngine().then(() => {
    hydrator = createHydrator(getPlantUmlRender() ?? unavailableRender);
    initStandalonePreview(hydrator);
    hydrator.hydrateAll();
    observeThemeChanges(() => {
      hydrator?.hydrateAll();
    });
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
