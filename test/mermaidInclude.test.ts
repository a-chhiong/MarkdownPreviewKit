import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import MarkdownIt from 'markdown-it';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { expandMermaidIncludes, expandMermaidSourceIncludes } from '../src/host/features/mermaid/includeResolver';
import { applyMermaidPlugin } from '../src/host/features/mermaid/markdownPlugin';

describe('expandMermaidIncludes', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mpk-mermaid-'));
    tempDirs.push(dir);
    return dir;
  }

  it('expands a local !include inside a mermaid fence', () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'sample.mmd'), 'graph TD; A-->B;');
    const docPath = path.join(dir, 'README.md');
    fs.writeFileSync(docPath, '# doc');

    const result = expandMermaidIncludes(
      ['```mermaid', '!include ./sample.mmd', '```'].join('\n'),
      { documentPath: docPath, allowedRoot: dir },
    );

    expect(result.markdown).toContain('graph TD; A-->B;');
    expect(result.markdown).not.toContain('!include');
    expect(result.includedPaths).toEqual([fs.realpathSync(path.join(dir, 'sample.mmd'))]);
    expect(result.warnings).toEqual([]);
  });

  it('leaves non-mermaid fences untouched', () => {
    const dir = makeTempDir();
    const docPath = path.join(dir, 'README.md');
    const markdown = ['```plantuml', '!include ./shared.puml', '```'].join('\n');

    const result = expandMermaidIncludes(markdown, { documentPath: docPath, allowedRoot: dir });

    expect(result.markdown).toBe(markdown);
    expect(result.includedPaths).toEqual([]);
  });

  it('resolves nested includes relative to the including file', () => {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, 'diagrams'));
    fs.writeFileSync(path.join(dir, 'diagrams', 'inner.mmd'), 'A-->B;');
    fs.writeFileSync(
      path.join(dir, 'diagrams', 'outer.mmd'),
      ['graph TD;', '!include ./inner.mmd'].join('\n'),
    );
    const docPath = path.join(dir, 'README.md');

    const result = expandMermaidIncludes(
      ['```mermaid', '!include ./diagrams/outer.mmd', '```'].join('\n'),
      { documentPath: docPath, allowedRoot: dir },
    );

    expect(result.markdown).toContain('graph TD;');
    expect(result.markdown).toContain('A-->B;');
    expect(result.includedPaths).toHaveLength(2);
  });

  it('reports missing and out-of-workspace includes without breaking the diagram', () => {
    const dir = makeTempDir();
    const outside = makeTempDir();
    fs.writeFileSync(path.join(outside, 'secret.mmd'), 'graph TD; X-->Y;');
    const docPath = path.join(dir, 'README.md');

    const result = expandMermaidIncludes(
      [
        '```mermaid',
        '!include ./missing.mmd',
        `!include ${path.join(outside, 'secret.mmd')}`,
        '```',
      ].join('\n'),
      { documentPath: docPath, allowedRoot: dir },
    );

    expect(result.markdown).toContain('%% !include skipped');
    expect(result.markdown).not.toContain('X-->Y;');
    expect(result.warnings.some((warning) => warning.includes('could not be read'))).toBe(true);
    expect(result.warnings.some((warning) => warning.includes('outside the workspace'))).toBe(
      true,
    );
  });

  it('detects circular includes', () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, 'a.mmd'), '!include ./b.mmd');
    fs.writeFileSync(path.join(dir, 'b.mmd'), '!include ./a.mmd');
    const docPath = path.join(dir, 'README.md');

    const result = expandMermaidIncludes(
      ['```mermaid', '!include ./a.mmd', '```'].join('\n'),
      { documentPath: docPath, allowedRoot: dir },
    );

    expect(result.warnings.some((warning) => warning.includes('circular include'))).toBe(true);
  });

  it('returns the original markdown when there is nothing to expand', () => {
    const dir = makeTempDir();
    const docPath = path.join(dir, 'README.md');
    const markdown = ['# Title', '', '```mermaid', 'graph TD; A-->B;', '```'].join('\n');

    const result = expandMermaidIncludes(markdown, { documentPath: docPath, allowedRoot: dir });

    expect(result.markdown).toBe(markdown);
    expect(result.includedPaths).toEqual([]);
    expect(result.warnings).toEqual([]);
  });
});

describe('expandMermaidSourceIncludes', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('expands !include directives in standalone .mmd sources', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mpk-mermaid-source-'));
    tempDirs.push(dir);
    fs.writeFileSync(path.join(dir, 'part.mmd'), 'A-->B;');
    const documentPath = path.join(dir, 'diagram.mmd');

    const result = expandMermaidSourceIncludes(
      ['graph TD;', '!include ./part.mmd'].join('\n'),
      { documentPath, allowedRoot: dir },
    );

    expect(result.markdown).toContain('graph TD;');
    expect(result.markdown).toContain('A-->B;');
    expect(result.includedPaths).toEqual([fs.realpathSync(path.join(dir, 'part.mmd'))]);
  });
});

describe('applyMermaidPlugin', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('expands includes during markdown-it parsing and reports watched paths', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mpk-mermaid-plugin-'));
    tempDirs.push(dir);
    fs.writeFileSync(path.join(dir, 'sample.mmd'), 'graph TD; A-->B;');
    const documentUri = {
      scheme: 'file',
      fsPath: path.join(dir, 'README.md'),
      toString: () => 'file:///README.md',
    };

    const md = new MarkdownIt();
    const watched: string[] = [];
    applyMermaidPlugin(md, {
      getSettings: () => DEFAULT_CONFIG.mermaid,
      getAllowedRoot: () => dir,
      onDocumentIncludes: (_docUri: string, paths: string[]) => {
        watched.push(...paths);
      },
    });

    const tokens = md.parse(
      ['```mermaid', '!include ./sample.mmd', '```'].join('\n'),
      { currentDocument: documentUri },
    );
    const fence = tokens.find((token) => token.type === 'fence');

    expect(fence?.content).toContain('graph TD; A-->B;');
    expect(fence?.content).not.toContain('!include');
    expect(watched).toEqual([fs.realpathSync(path.join(dir, 'sample.mmd'))]);
  });

  it('renders mermaid fences as MPK preview placeholders with theme config', () => {
    const md = new MarkdownIt();
    applyMermaidPlugin(md, {
      getSettings: () => ({
        ...DEFAULT_CONFIG.mermaid,
        lightModeTheme: 'forest',
        darkModeTheme: 'dark',
        fitMode: 'fit',
      }),
    });

    const html = md.render('```mermaid\ngraph TD; A-->B;\n```');
    expect(html).toContain('class="mermaid-preview mpk-diagram-card code-line"');
    expect(html).toContain('data-diagram-kind="mermaid"');
    expect(html).toContain('data-fit="fit"');
    expect(html).toContain('Rendering Mermaid…');
    expect(html).not.toContain('<div class="mermaid">');

    const configMatch = /data-config="([^"]+)"/.exec(html);
    expect(configMatch).not.toBeNull();
    const config = JSON.parse(Buffer.from(configMatch![1]!, 'base64').toString('utf8'));
    expect(config).toEqual({ lightModeTheme: 'forest', darkModeTheme: 'dark' });
  });

  it('falls back to a plain code fence when Mermaid rendering is disabled', () => {
    const md = new MarkdownIt();
    applyMermaidPlugin(md, {
      getSettings: () => ({ ...DEFAULT_CONFIG.mermaid, enabled: false }),
    });

    const html = md.render('```mermaid\ngraph TD; A-->B;\n```');
    expect(html).toContain('<pre><code class="language-mermaid">graph TD; A--&gt;B;');
    expect(html).not.toContain('mermaid-preview');
  });
});
