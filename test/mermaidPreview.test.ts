// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMermaidHydrator } from '../src/webview/mermaid/hydrator';

function encodeBase64(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64');
}

interface FakeEngine {
  initialize: ReturnType<typeof vi.fn>;
  render: ReturnType<typeof vi.fn>;
}

function installFakeEngine(renderImpl?: (id: string, source: string) => Promise<{ svg: string }>): FakeEngine {
  const engine: FakeEngine = {
    initialize: vi.fn(),
    render: vi.fn(
      renderImpl ??
        (async (id: string) => ({
          svg:
            `<svg xmlns="http://www.w3.org/2000/svg" id="${id}" viewBox="0 0 10 10">` +
            '<script>alert(1)</script><rect width="10" height="10"/></svg>',
        })),
    ),
  };
  (globalThis as { __mpkMermaid?: unknown }).__mpkMermaid = engine;
  return engine;
}

function makeHost(config: Record<string, unknown>, source = 'graph TD; A-->B;'): HTMLElement {
  const host = document.createElement('div');
  host.className = 'mermaid-preview';
  host.setAttribute('data-source', encodeBase64(source));
  host.setAttribute('data-config', encodeBase64(JSON.stringify(config)));
  document.body.appendChild(host);
  return host;
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.className = '';
  document.body.innerHTML = '';
  delete (globalThis as { __mpkMermaid?: unknown }).__mpkMermaid;
});

describe('createMermaidHydrator', () => {
  it('renders Mermaid hosts with sanitized SVG and shared render config', async () => {
    document.body.className = 'vscode-light';
    const engine = installFakeEngine();
    const host = makeHost({ lightModeTheme: 'forest', darkModeTheme: 'dark' });
    const hydrator = createMermaidHydrator(document);

    hydrator.hydrateAll();
    await hydrator.whenIdle();

    expect(engine.initialize).toHaveBeenCalledTimes(1);
    const initialized = engine.initialize.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(initialized).toMatchObject({
      theme: 'forest',
      themeVariables: {},
      look: 'classic',
      layout: 'dagre',
      htmlLabels: false,
    });
    expect(engine.render).toHaveBeenCalledWith(
      expect.stringMatching(/^mpk-mermaid-\d+$/),
      'graph TD; A-->B;',
    );
    const svg = host.shadowRoot?.querySelector('.puml-stage svg');
    expect(svg).not.toBeNull();
    expect(host.shadowRoot?.querySelector('.puml-stage script')).toBeNull();
  });

  it('uses the dark-mode theme when VS Code switches modes', async () => {
    document.body.className = 'vscode-light';
    const engine = installFakeEngine();
    const host = makeHost({ lightModeTheme: 'forest', darkModeTheme: 'dark' });
    const hydrator = createMermaidHydrator(document);

    hydrator.hydrateAll();
    await hydrator.whenIdle();
    expect((engine.initialize.mock.calls[0]?.[0] as { theme?: string }).theme).toBe('forest');

    document.body.className = 'vscode-dark';
    hydrator.hydrateAll();
    await hydrator.whenIdle();

    expect(engine.render).toHaveBeenCalledTimes(2);
    expect((engine.initialize.mock.calls[1]?.[0] as { theme?: string }).theme).toBe('dark');
    expect(host.dataset.diagramKind).toBeUndefined();
  });

  it('mounts a Mermaid error card when rendering fails', async () => {
    document.body.className = 'vscode-light';
    installFakeEngine(async () => {
      throw new Error('Parse error on line 1');
    });
    const host = makeHost({ lightModeTheme: 'forest', darkModeTheme: 'dark' });
    const hydrator = createMermaidHydrator(document);

    hydrator.hydrateAll();
    await hydrator.whenIdle();

    const error = host.shadowRoot?.querySelector('.puml-error');
    expect(error?.textContent).toContain('Mermaid render error:');
    expect(error?.textContent).toContain('Parse error on line 1');
  });
});
