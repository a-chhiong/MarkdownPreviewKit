import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IncludeWatcherManager } from '../src/host/features/plantuml/includeWatcher';
import {
  buildStandalonePreviewHtml,
  extractPlantUmlBlocks,
  isPlantUmlDocument,
  PlantUmlStandalonePreviewManager,
  STANDALONE_PREVIEW_VIEW_TYPE,
} from '../src/host/features/plantuml/standalonePreview';
import { collectRenderedSvgs, syncDiagramCards } from '../src/webview/preview/standalone';

describe('standalonePreview', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.useRealTimers();
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puml-standalone-'));
    tempDirs.push(dir);
    return dir;
  }

  it('recognizes standalone PlantUML documents by languageId or extension', () => {
    expect(isPlantUmlDocument({ languageId: 'plantuml', fileName: 'untitled:1' })).toBe(true);
    expect(isPlantUmlDocument({ languageId: 'plaintext', fileName: 'arch.puml' })).toBe(true);
    expect(isPlantUmlDocument({ languageId: 'plaintext', fileName: 'arch.plantuml' })).toBe(true);
    expect(isPlantUmlDocument({ languageId: 'plaintext', fileName: 'arch.wsd' })).toBe(true);
    expect(isPlantUmlDocument({ languageId: 'plaintext', fileName: 'arch.pu' })).toBe(true);
    expect(isPlantUmlDocument({ languageId: 'plaintext', fileName: 'arch.iuml' })).toBe(true);
    expect(isPlantUmlDocument({ languageId: 'markdown', fileName: 'README.md' })).toBe(false);
    expect(isPlantUmlDocument({ languageId: 'typescript', fileName: 'index.ts' })).toBe(false);
  });

  it('extracts multiple @start/@end blocks while ignoring commented tags', () => {
    const src = [
      "' @startuml ignored-line-comment",
      "/'",
      '@startuml ignored-block-comment',
      "'/",
      '@startuml First',
      'Alice -> Bob : 1',
      '@enduml',
      '',
      '@startmindmap',
      '* Root',
      '** Leaf',
      '@endmindmap',
    ].join('\n');

    expect(extractPlantUmlBlocks(src)).toEqual([
      '@startuml First\nAlice -> Bob : 1\n@enduml',
      '@startmindmap\n* Root\n** Leaf\n@endmindmap',
    ]);

    expect(extractPlantUmlBlocks('Alice -> Bob : bare')).toEqual(['Alice -> Bob : bare']);
  });

  it('builds Strict-CSP HTML with nonce, escaped titles, and standalone root', () => {
    const html = buildStandalonePreviewHtml({
      title: 'Preview <script>evil</script>.puml',
      cspSource: 'vscode-webview://test',
      previewCssUri: 'vscode-webview://test/dist/preview.css',
      plantumlJsUri: 'vscode-webview://test/dist/plantuml.js',
      plantumlPreviewJsUri: 'vscode-webview://test/dist/plantumlPreview.js',
      nonce: 'abc123nonce==',
      blocks: [
        {
          sourceBase64: 'QHN0YXJ0dW1s',
          includesBase64: 'e30=',
          configBase64: 'e30=',
        },
      ],
    });

    expect(html).toContain('data-mpk-mode="standalone"');
    expect(html).not.toContain('mpk-toolbar');
    expect(html).toContain(
      "default-src 'none'; img-src vscode-webview://test data:; style-src vscode-webview://test 'unsafe-inline'; font-src vscode-webview://test; script-src 'nonce-abc123nonce=='; object-src 'none'; base-uri 'none'",
    );
    expect(html).not.toContain('unsafe-eval');
    expect(html).not.toContain('wasm-unsafe-eval');
    expect(html).toContain('&lt;script&gt;evil&lt;/script&gt;.puml');
    expect(html).toContain('<script nonce="abc123nonce==" src="vscode-webview://test/dist/plantuml.js"></script>');
    expect(html).toContain('<script nonce="abc123nonce==" src="vscode-webview://test/dist/plantumlPreview.js"></script>');
  });

  it('syncs diagram cards in place and collects sanitized Shadow DOM SVGs', () => {
    const dom = new JSDOM(
      '<!DOCTYPE html><html><body><main id="root"></main></body></html>',
    );
    const doc = dom.window.document;
    const root = doc.getElementById('root')!;

    syncDiagramCards(
      root,
      [
        { sourceBase64: 's1', includesBase64: 'i1', configBase64: 'c1' },
        { sourceBase64: 's2', includesBase64: 'i2', configBase64: 'c2' },
      ],
      doc,
    );
    const firstCards = [...root.querySelectorAll('.puml-preview')];
    expect(firstCards).toHaveLength(2);
    expect(firstCards[0]?.getAttribute('data-source')).toBe('s1');

    // Reuses existing DOM nodes when block count stays same and shrinks cleanly.
    syncDiagramCards(
      root,
      [{ sourceBase64: 's1-updated', includesBase64: 'i1', configBase64: 'c1' }],
      doc,
    );
    const updatedCards = [...root.querySelectorAll('.puml-preview')];
    expect(updatedCards).toHaveLength(1);
    expect(updatedCards[0]).toBe(firstCards[0]);
    expect(updatedCards[0]?.getAttribute('data-source')).toBe('s1-updated');

    // Attach Shadow DOM SVG and verify collectRenderedSvgs extraction.
    const shadow = updatedCards[0]!.attachShadow({ mode: 'open' });
    const stage = doc.createElement('div');
    stage.className = 'puml-stage';
    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 10 10');
    stage.appendChild(svg);
    shadow.appendChild(stage);

    const exported = collectRenderedSvgs(root);
    expect(exported).toHaveLength(1);
    expect(exported[0]).toContain('<svg');
    expect(exported[0]).toContain('viewBox="0 0 10 10"');
  });

  it('opens a strict WebviewPanel, updates on edits, exports SVG, and cleans watchers on dispose', async () => {
    vi.useFakeTimers();
    const root = makeTempDir();
    const dir = path.join(root, 'spec', '貴賓室人流APP');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'shared.puml'), 'participant Shared', 'utf8');
    const mainPumlPath = path.join(dir, 'diagram.puml');
    let sourceText = '@startuml\n!include ./shared.puml\nAlice -> Shared\n@enduml';

    const docUri = {
      scheme: 'file',
      fsPath: mainPumlPath,
      toString: () => `file://${mainPumlPath}`,
    };
    const doc = {
      uri: docUri,
      fileName: mainPumlPath,
      languageId: 'plantuml',
      getText: () => sourceText,
    };

    let disposeListener: (() => void) | undefined;
    let messageListener: ((msg: unknown) => void) | undefined;
    const postMessage = vi.fn().mockResolvedValue(true);
    const panelDispose = vi.fn(() => disposeListener?.());
    const reveal = vi.fn();

    const mockPanel = {
      title: '',
      iconPath: undefined as unknown,
      webview: {
        html: '',
        cspSource: 'vscode-webview://mock',
        asWebviewUri: (uri: { fsPath: string }) => ({ toString: () => `vscode-webview://mock${uri.fsPath}` }),
        postMessage,
        onDidReceiveMessage: (cb: (msg: unknown) => void) => {
          messageListener = cb;
          return { dispose: vi.fn() };
        },
      },
      onDidDispose: (cb: () => void) => {
        disposeListener = cb;
        return { dispose: vi.fn() };
      },
      reveal,
      dispose: panelDispose,
    };

    const showSaveDialog = vi.fn().mockResolvedValue({
      scheme: 'file',
      fsPath: path.join(dir, 'diagram.svg'),
    });
    const writeFile = vi.fn().mockResolvedValue(undefined);
    const createWebviewPanel = vi.fn().mockReturnValue(mockPanel);

    const mockVscode = {
      ViewColumn: { One: 1, Beside: -2 },
      Uri: {
        file: (fsPath: string) => ({ scheme: 'file', fsPath, toString: () => `file://${fsPath}` }),
        joinPath: (base: { fsPath: string }, ...segs: string[]) => ({
          scheme: 'file',
          fsPath: path.join(base.fsPath, ...segs),
          toString: () => `file://${path.join(base.fsPath, ...segs)}`,
        }),
      },
      workspace: {
        textDocuments: [doc],
        getWorkspaceFolder: () => ({ uri: { fsPath: root } }),
        getConfiguration: () => ({ get: () => undefined }),
        fs: { writeFile },
      },
      window: {
        createWebviewPanel,
        showSaveDialog,
        showInformationMessage: vi.fn(),
        showQuickPick: vi.fn(),
        visibleTextEditors: [],
      },
    };

    const watcherManager = new IncludeWatcherManager(
      () => ({ dispose: vi.fn() }),
      vi.fn(),
    );

    const manager = new PlantUmlStandalonePreviewManager(
      mockVscode as unknown as typeof import('vscode'),
      { fsPath: root } as unknown as import('vscode').Uri,
      watcherManager,
    );

    await manager.showPreview(doc as unknown as import('vscode').TextDocument, -2);
    expect(createWebviewPanel).toHaveBeenCalledWith(
      STANDALONE_PREVIEW_VIEW_TYPE,
      'Preview diagram.puml',
      { viewColumn: -2, preserveFocus: true },
      expect.objectContaining({
        enableScripts: true,
        retainContextWhenHidden: true,
      }),
    );
    expect(mockPanel.webview.html).toContain('data-mpk-mode="standalone"');
    expect(mockPanel.webview.html).toContain('plantuml.js');
    expect(mockPanel.webview.html).toContain('plantumlPreview.js');
    expect(mockPanel.webview.html).not.toContain('mermaid.js');

    const includesAttr = /data-includes="([^"]+)"/.exec(mockPanel.webview.html)?.[1];
    expect(includesAttr).toBeDefined();
    const includesPayload = JSON.parse(
      Buffer.from(includesAttr!, 'base64').toString('utf8'),
    ) as { rootBase: string; files: Record<string, string> };
    expect(includesPayload.rootBase).toBe('/__ws__/spec/貴賓室人流APP/');
    expect(Object.keys(includesPayload.files)).toEqual([
      '/__ws__/spec/貴賓室人流APP/shared.puml',
    ]);
    expect(watcherManager.activeWatcherCount).toBe(1);

    // Debounced live edit update.
    sourceText = '@startuml\n!include ./shared.puml\nAlice -> Bob\n@enduml';
    manager.handleDocumentChanged(doc as unknown as import('vscode').TextDocument);
    await vi.advanceTimersByTimeAsync(260);
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'updateDiagram',
        blocks: expect.any(Array),
      }),
    );

    // Zoom commands forward native editor-title zoom actions to webview.
    await manager.zoomIn();
    await manager.zoomOut();
    await manager.resetZoom();
    expect(postMessage).toHaveBeenCalledWith({ type: 'zoom', action: 'in' });
    expect(postMessage).toHaveBeenCalledWith({ type: 'zoom', action: 'out' });
    expect(postMessage).toHaveBeenCalledWith({ type: 'zoom', action: 'reset' });

    // Export SVG flow.
    await manager.requestExportSvg();
    expect(postMessage).toHaveBeenCalledWith({ type: 'requestExportSvg' });
    messageListener?.({ type: 'exportSvgResult', svgs: ['<svg>ok</svg>'] });
    await vi.waitFor(() => expect(writeFile).toHaveBeenCalledTimes(1));
    expect(Buffer.from(writeFile.mock.calls[0]![1]).toString('utf8')).toBe('<svg>ok</svg>');

    manager.dispose();
    expect(watcherManager.activeWatcherCount).toBe(0);
    watcherManager.dispose();
  });

  it('ships valid PlantUML and Mermaid language configurations and TextMate grammars', () => {
    const repoRoot = path.resolve(__dirname, '..');
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
      contributes?: {
        languages?: Array<{ id?: string; configuration?: string }>;
        grammars?: Array<{ language?: string; scopeName?: string; path?: string; injectTo?: string[] }>;
      };
    };

    const langConfig = JSON.parse(
      fs.readFileSync(
        path.join(repoRoot, 'languages', 'plantuml', 'language-configuration.json'),
        'utf8',
      ),
    ) as { comments?: { lineComment?: string }; folding?: { markers?: { start?: string; end?: string } } };
    expect(langConfig.comments?.lineComment).toBe("'");
    expect(new RegExp(langConfig.folding!.markers!.start!)).toBeInstanceOf(RegExp);

    const mermaidLanguage = pkg.contributes?.languages?.find((lang) => lang.id === 'mermaid');
    expect(mermaidLanguage?.configuration).toBe(
      './languages/mermaid/language-configuration.json',
    );
    const mermaidLangConfig = JSON.parse(
      fs.readFileSync(
        path.join(repoRoot, 'languages', 'mermaid', 'language-configuration.json'),
        'utf8',
      ),
    ) as { comments?: { lineComment?: string } };
    expect(mermaidLangConfig.comments?.lineComment).toBe('%%');

    const grammars = pkg.contributes?.grammars ?? [];
    expect(grammars).toHaveLength(4);
    for (const grammar of grammars) {
      const fullPath = path.join(repoRoot, grammar.path!);
      expect(fs.existsSync(fullPath)).toBe(true);
      const raw = fs.readFileSync(fullPath, 'utf8');
      if (fullPath.endsWith('.json')) {
        const parsed = JSON.parse(raw) as { scopeName?: string };
        expect(parsed.scopeName).toBe(grammar.scopeName);
      } else {
        // Vendored XML plist grammar (jebbs/vscode-plantuml, MIT) declares its scope in plist form.
        expect(raw).toMatch(
          new RegExp(`<key>scopeName</key>\\s*<string>${grammar.scopeName!.replace('.', '\\.')}</string>`),
        );
      }
    }

    const markdownInjection = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'syntaxes', 'markdown-plantuml.tmLanguage.json'), 'utf8'),
    ) as { repository: { 'plantuml-code-block': { patterns: Array<{ patterns: Array<{ include: string }> }> } } };
    const includes = markdownInjection.repository['plantuml-code-block'].patterns.flatMap((p) =>
      p.patterns.map((x) => x.include),
    );
    expect(includes).toContain('source.wsd');

    const mermaidInjection = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'syntaxes', 'markdown-mermaid.tmLanguage.json'), 'utf8'),
    ) as { injectionSelector?: string; patterns: Array<{ include: string }> };
    expect(mermaidInjection.injectionSelector).toBe('L:text.html.markdown');
    expect(mermaidInjection.patterns.map((p) => p.include)).toContain('#mermaid-code-block');

    const notices = fs.readFileSync(path.join(repoRoot, 'THIRD_PARTY_NOTICES.md'), 'utf8');
    expect(notices).toContain('Copyright (c) 2016 jebbs');
    expect(notices).toContain('Copyright (c) 2009-2024, Arnaud Roques');
    expect(notices).toContain('Copyright (c) 2014-2018 Michael Daines');
    expect(notices).toContain('Copyright (c) 2018 Brian Pruitt-Goddard');
  });
});
