import * as fs from 'node:fs';
import * as path from 'node:path';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '..');

function installTextMeasurementPolyfills(window: JSDOM['window']): void {
  const origCreateElement = window.document.createElement.bind(window.document);
  window.document.createElement = ((tag: string, options?: ElementCreationOptions) => {
    const el = origCreateElement(tag, options);
    if (tag.toLowerCase() === 'canvas') {
      (el as unknown as { getContext: () => unknown }).getContext = () => ({
        font: '',
        measureText: (txt: string) => ({ width: String(txt).length * 7 }),
      });
    }
    return el;
  }) as typeof window.document.createElement;

  const origCreateElementNS = window.document.createElementNS.bind(window.document);
  window.document.createElementNS = ((ns: string | null, tag: string) => {
    const el = origCreateElementNS(ns, tag);
    const svgEl = el as unknown as {
      getBBox?: () => { x: number; y: number; width: number; height: number };
    };
    if (!svgEl.getBBox) {
      svgEl.getBBox = () => ({
        x: 0,
        y: 0,
        width: (el.textContent ?? '').length * 7,
        height: 14,
      });
    }
    return el;
  }) as typeof window.document.createElementNS;

  // jsdom's XMLSerializer emits duplicate xmlns attributes for imported SVGs.
  const origSerialize = window.XMLSerializer.prototype.serializeToString;
  window.XMLSerializer.prototype.serializeToString = function (node: Node): string {
    return origSerialize
      .call(this, node)
      .replace(
        /(<svg\b[^>]*?)\s+xmlns="http:\/\/www\.w3\.org\/2000\/svg"\s+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g,
        '$1 xmlns="http://www.w3.org/2000/svg"',
      );
  };
}

function encodeBase64(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64');
}

interface PostedMessage {
  type?: string;
  requestId?: string;
  results?: Array<{ svg?: string; error?: string }>;
  mermaid?: Array<{ svg?: string; error?: string }>;
  html?: string;
  styles?: string[];
}

describe('preview export worker (real dist/exportWorker.js)', () => {
  it('renders a batch with local includes and returns sanitized inline SVG', async () => {
    const plantumlBundlePath = path.join(REPO_ROOT, 'dist', 'plantuml.js');
    const workerBundlePath = path.join(REPO_ROOT, 'dist', 'exportWorker.js');
    expect(fs.existsSync(plantumlBundlePath)).toBe(true);
    expect(fs.existsSync(workerBundlePath)).toBe(true);
    const plantumlBundle = fs.readFileSync(plantumlBundlePath, 'utf8');
    const workerBundle = fs.readFileSync(workerBundlePath, 'utf8');

    const dom = new JSDOM(
      '<!doctype html><html data-mpk-mode="export"><body></body></html>',
      { url: 'http://localhost/', runScripts: 'outside-only' },
    );
    const { window } = dom;
    installTextMeasurementPolyfills(window);

    const posted: PostedMessage[] = [];
    (window as unknown as { acquireVsCodeApi: () => unknown }).acquireVsCodeApi = () => ({
      postMessage: (message: PostedMessage) => {
        posted.push(message);
      },
    });

    let messageListener: ((event: MessageEvent) => void) | undefined;
    const origAddEventListener = window.addEventListener.bind(window);
    (window as unknown as { addEventListener: typeof window.addEventListener }).addEventListener = ((
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) => {
      if (type === 'message' && typeof listener === 'function') {
        messageListener = listener as (event: MessageEvent) => void;
      }
      return origAddEventListener(type, listener, options);
    }) as typeof window.addEventListener;

    window.eval(plantumlBundle);
    window.eval(workerBundle);

    const readyDeadline = Date.now() + 5_000;
    while (Date.now() < readyDeadline && !posted.some((m) => m.type === 'exportWorkerReady')) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(posted.some((m) => m.type === 'exportWorkerReady')).toBe(true);
    expect(messageListener).toBeDefined();

    const source = [
      '@startuml',
      '!include ./shared.puml',
      'Alice -> Shared : Export test',
      '@enduml',
    ].join('\n');
    const cjkSource = [
      '@startuml',
      '!include ./puml/pax.puml',
      'Alice -> PAX : CJK export test',
      '@enduml',
    ].join('\n');

    messageListener!({
      isTrusted: true,
      data: {
        type: 'renderBatch',
        requestId: 'export-request-1',
        themeMode: 'light',
        blocks: [
          {
            sourceBase64: encodeBase64(source),
            includesBase64: encodeBase64(
              JSON.stringify({
                rootBase: '/__ws__/',
                files: { '/__ws__/shared.puml': 'participant Shared' },
              }),
            ),
            configBase64: encodeBase64(
              JSON.stringify({ maxSvgSize: 8192, defaultTheme: '', autoDarkMode: true }),
            ),
          },
          {
            sourceBase64: encodeBase64(cjkSource),
            includesBase64: encodeBase64(
              JSON.stringify({
                rootBase: '/__ws__/spec/貴賓室人流APP/',
                files: {
                  '/__ws__/spec/貴賓室人流APP/puml/pax.puml': 'participant PAX',
                },
              }),
            ),
            configBase64: encodeBase64(
              JSON.stringify({ maxSvgSize: 8192, defaultTheme: '', autoDarkMode: true }),
            ),
          },
        ],
      },
    } as MessageEvent);

    const resultDeadline = Date.now() + 25_000;
    let result: PostedMessage | undefined;
    while (Date.now() < resultDeadline) {
      result = posted.find(
        (m) => m.type === 'renderBatchResult' && m.requestId === 'export-request-1',
      );
      if (result) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    expect(result).toBeDefined();
    expect(result?.results).toHaveLength(2);
    const svg = result?.results?.[0]?.svg ?? '';
    expect(svg).toContain('<svg');
    expect(svg).not.toContain('<script');
    expect(svg).not.toContain('<foreignObject');
    expect(svg).toContain('Shared');

    const cjkSvg = result?.results?.[1]?.svg ?? '';
    expect(cjkSvg).toContain('<svg');
    expect(cjkSvg).not.toContain('<script');
    expect(cjkSvg).not.toContain('<foreignObject');
    expect(cjkSvg).toContain('PAX');

    // Combined mode sanitizes author HTML in the same worker pass.
    messageListener!({
      isTrusted: true,
      data: {
        type: 'renderAll',
        requestId: 'export-all-1',
        themeMode: 'light',
        blocks: [],
        mermaidBlocks: [],
        html: [
          '<style>.markdown-preview .puml svg { width: 100%; }</style>',
          '<script>alert(1)</script>',
          '<div class="if-summary-table"><a id="if-01"></a>safe</div>',
        ].join(''),
      },
    } as MessageEvent);

    const allDeadline = Date.now() + 10_000;
    let allResult: PostedMessage | undefined;
    while (Date.now() < allDeadline) {
      allResult = posted.find(
        (m) => m.type === 'renderAllResult' && m.requestId === 'export-all-1',
      );
      if (allResult) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    expect(allResult).toBeDefined();
    expect(allResult?.html).toContain('if-summary-table');
    expect(allResult?.html).toContain('id="if-01"');
    expect(allResult?.html).not.toContain('<script');
    expect(allResult?.styles).toHaveLength(1);
    expect(allResult?.styles?.[0]).toContain('.markdown-preview .puml svg');

    dom.window.close();
  }, 40_000);

  it('passes the configured Mermaid preview theme to mermaid.initialize', async () => {
    const workerBundlePath = path.join(REPO_ROOT, 'dist', 'exportWorker.js');
    const workerBundle = fs.readFileSync(workerBundlePath, 'utf8');

    const dom = new JSDOM(
      '<!doctype html><html data-mpk-mode="export"><body class="vscode-light"></body></html>',
      { url: 'http://localhost/', runScripts: 'outside-only' },
    );
    const { window } = dom;
    installTextMeasurementPolyfills(window);

    const posted: PostedMessage[] = [];
    (window as unknown as { acquireVsCodeApi: () => unknown }).acquireVsCodeApi = () => ({
      postMessage: (message: PostedMessage) => {
        posted.push(message);
      },
    });

    let messageListener: ((event: MessageEvent) => void) | undefined;
    const origAddEventListener = window.addEventListener.bind(window);
    (window as unknown as { addEventListener: typeof window.addEventListener }).addEventListener = ((
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ) => {
      if (type === 'message' && typeof listener === 'function') {
        messageListener = listener as (event: MessageEvent) => void;
      }
      return origAddEventListener(type, listener, options);
    }) as typeof window.addEventListener;

    const initialized: Array<Record<string, unknown>> = [];
    (window as unknown as { __mpkMermaid?: unknown }).__mpkMermaid = {
      initialize: (config: Record<string, unknown>) => {
        initialized.push(config);
      },
      render: async () => ({
        svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
      }),
    };

    window.eval(workerBundle);

    const readyDeadline = Date.now() + 5_000;
    while (Date.now() < readyDeadline && !posted.some((m) => m.type === 'exportWorkerReady')) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(posted.some((m) => m.type === 'exportWorkerReady')).toBe(true);
    expect(messageListener).toBeDefined();

    messageListener!({
      isTrusted: true,
      data: {
        type: 'renderMermaidBatch',
        requestId: 'mermaid-theme-1',
        themeMode: 'light',
        mermaidTheme: 'forest',
        blocks: [{ sourceBase64: encodeBase64('graph TD; A-->B;') }],
      },
    } as MessageEvent);

    const firstDeadline = Date.now() + 10_000;
    let firstResult: PostedMessage | undefined;
    while (Date.now() < firstDeadline) {
      firstResult = posted.find(
        (m) => m.type === 'renderMermaidBatchResult' && m.requestId === 'mermaid-theme-1',
      );
      if (firstResult) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(firstResult?.results?.[0]?.svg).toContain('<svg');
    expect(initialized[0]?.theme).toBe('forest');

    // The export worker webview is in light mode here, so a dark `vscode`
    // theme request cannot borrow its CSS variables and falls back to `dark`.
    messageListener!({
      isTrusted: true,
      data: {
        type: 'renderAll',
        requestId: 'mermaid-theme-2',
        themeMode: 'dark',
        mermaidTheme: 'vscode',
        blocks: [],
        mermaidBlocks: [{ sourceBase64: encodeBase64('graph TD; C-->D;') }],
      },
    } as MessageEvent);

    const secondDeadline = Date.now() + 10_000;
    let secondResult: PostedMessage | undefined;
    while (Date.now() < secondDeadline) {
      secondResult = posted.find(
        (m) => m.type === 'renderAllResult' && m.requestId === 'mermaid-theme-2',
      );
      if (secondResult) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(secondResult?.mermaid?.[0]?.svg).toContain('<svg');
    expect(initialized[1]?.theme).toBe('dark');

    dom.window.close();
  }, 40_000);
});
