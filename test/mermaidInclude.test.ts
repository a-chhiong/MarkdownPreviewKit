import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import MarkdownIt from 'markdown-it';
import { afterEach, describe, expect, it } from 'vitest';
import { expandMermaidIncludes } from '../src/mermaid/includeResolver';
import { applyMermaidIncludePlugin } from '../src/mermaid/markdownPlugin';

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

describe('applyMermaidIncludePlugin', () => {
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
    applyMermaidIncludePlugin(md, {
      getAllowedRoot: () => dir,
      onDocumentIncludes: (_docUri, paths) => {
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
});
