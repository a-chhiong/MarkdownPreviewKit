import { buildMermaidInitializeConfig } from '../../shared/mermaid/renderConfig';
import {
  DEFAULT_MERMAID_PREVIEW_SETTINGS,
  normalizeMermaidPreviewSettings,
  resolveMermaidThemeForMode,
  type MermaidPreviewSettings,
} from '../../shared/mermaid/theme';
import { resolveMermaidThemeConfig } from './theme';
import {
  mountErrorCard,
  mountSanitizedSvg,
  preserveStageHeight,
} from '../preview/svgSanitizer';
import { getThemeMode, type ThemeMode } from '../preview/themeObserver';

export interface MermaidEngine {
  initialize(config: Record<string, unknown>): void;
  render(id: string, text: string): Promise<{ svg: string }>;
}

export function getMermaidEngine(): MermaidEngine | undefined {
  const candidate = (globalThis as { __mpkMermaid?: unknown }).__mpkMermaid;
  if (!candidate || typeof candidate !== 'object') {
    return undefined;
  }
  const engine = candidate as Partial<MermaidEngine>;
  if (typeof engine.initialize !== 'function' || typeof engine.render !== 'function') {
    return undefined;
  }
  return engine as MermaidEngine;
}

interface MermaidElementState {
  renderedKey: string | null;
  latestKey: string | null;
  lastHeightPx: number | null;
}

export interface MermaidHydrator {
  hydrateAll(): void;
  whenIdle(): Promise<void>;
}

const utf8Decoder = new TextDecoder('utf-8');

function decodeUtf8Base64(b64: string): string {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return utf8Decoder.decode(bytes);
}

function parseConfigPayload(rawAttr: string | null): MermaidPreviewSettings {
  if (!rawAttr) {
    return DEFAULT_MERMAID_PREVIEW_SETTINGS;
  }
  const parsed = JSON.parse(decodeUtf8Base64(rawAttr)) as Partial<MermaidPreviewSettings>;
  return normalizeMermaidPreviewSettings({
    lightModeTheme: parsed.lightModeTheme,
    darkModeTheme: parsed.darkModeTheme,
  });
}

function computeRenderKey(material: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < material.length; i += 1) {
    const code = material.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}-${material.length.toString(16)}`;
}

/**
 * Hydrates MPK-owned `.mermaid-preview` hosts in the Markdown preview and
 * standalone `.mmd` preview webviews using the bundled Mermaid engine.
 */
export function createMermaidHydrator(rootDoc: Document = document): MermaidHydrator {
  const states = new WeakMap<HTMLElement, MermaidElementState>();
  let renderCounter = 0;
  let queue: Promise<void> = Promise.resolve();

  function getState(el: HTMLElement): MermaidElementState {
    let state = states.get(el);
    if (!state) {
      state = { renderedKey: null, latestKey: null, lastHeightPx: null };
      states.set(el, state);
    }
    return state;
  }

  function hydrateElement(el: HTMLElement, themeMode: ThemeMode): void {
    const encodedSource = el.getAttribute('data-source');
    if (encodedSource === null) {
      return;
    }
    const encodedConfig = el.getAttribute('data-config');

    let source: string;
    let config: MermaidPreviewSettings;
    try {
      source = decodeUtf8Base64(encodedSource);
      config = parseConfigPayload(encodedConfig);
    } catch (err) {
      const state = getState(el);
      state.renderedKey = null;
      mountErrorCard(
        el,
        err instanceof Error ? err.message : String(err),
        'Mermaid render error',
      );
      return;
    }

    const selectedTheme = resolveMermaidThemeForMode(config, themeMode);
    const resolved = resolveMermaidThemeConfig(selectedTheme, themeMode, rootDoc);
    const targetKey = computeRenderKey(
      [
        themeMode,
        selectedTheme,
        JSON.stringify(resolved.themeVariables),
        source,
      ].join('\u0000'),
    );

    const state = getState(el);
    if (state.renderedKey === targetKey) {
      return;
    }
    if (state.latestKey === targetKey) {
      return;
    }
    state.latestKey = targetKey;
    preserveStageHeight(el, state.lastHeightPx);

    queue = queue
      .then(async () => {
        if (!el.isConnected || state.latestKey !== targetKey) {
          return;
        }

        const engine = getMermaidEngine();
        if (!engine) {
          state.renderedKey = null;
          mountErrorCard(el, 'Mermaid renderer is unavailable.', 'Mermaid render error');
          return;
        }

        const id = `mpk-mermaid-${++renderCounter}`;
        try {
          engine.initialize(buildMermaidInitializeConfig(resolved));
          const rendered = await engine.render(id, source);
          if (!el.isConnected || state.latestKey !== targetKey) {
            return;
          }
          const measured = mountSanitizedSvg(el, rendered.svg);
          state.renderedKey = targetKey;
          if (measured !== null) {
            state.lastHeightPx = measured;
          }
        } catch (err) {
          if (!el.isConnected || state.latestKey !== targetKey) {
            return;
          }
          state.renderedKey = null;
          mountErrorCard(
            el,
            err instanceof Error ? err.message : String(err),
            'Mermaid render error',
          );
        } finally {
          rootDoc.getElementById(id)?.remove();
        }
      })
      .catch(() => undefined);
  }

  return {
    hydrateAll(): void {
      const themeMode = getThemeMode(rootDoc.body);
      const elements = rootDoc.querySelectorAll<HTMLElement>('.mermaid-preview');
      for (const el of elements) {
        hydrateElement(el, themeMode);
      }
    },
    whenIdle(): Promise<void> {
      return queue;
    },
  };
}
