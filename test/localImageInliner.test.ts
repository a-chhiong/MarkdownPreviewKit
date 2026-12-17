import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/shared/config';
import { renderMarkdownForExport } from '../src/host/export/htmlDocumentBuilder';
import { createLocalImageInliner } from '../src/host/export/localImageInliner';

const PNG_BYTES = Buffer.from('89504e470d0a1a0a', 'hex');
const PNG_DATA_URI = `data:image/png;base64,${PNG_BYTES.toString('base64')}`;

describe('createLocalImageInliner', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mpk-img-'));
    tempDirs.push(dir);
    return dir;
  }

  function makeTree(): string {
    const dir = makeTempDir();
    fs.mkdirSync(path.join(dir, 'img'));
    fs.writeFileSync(path.join(dir, 'img', 'pic.png'), PNG_BYTES);
    fs.writeFileSync(path.join(dir, 'README.md'), '# doc');
    return dir;
  }

  it('embeds a relative image as a data URI', () => {
    const dir = makeTree();
    const resolve = createLocalImageInliner({
      documentPath: path.join(dir, 'README.md'),
      workspaceRoot: dir,
    });

    expect(resolve('img/pic.png')).toEqual({ dataUri: PNG_DATA_URI });
  });

  it('handles ./ prefixes, absolute paths, and file: URLs', () => {
    const dir = makeTree();
    const absolute = path.join(dir, 'img', 'pic.png');
    const resolve = createLocalImageInliner({
      documentPath: path.join(dir, 'README.md'),
      workspaceRoot: dir,
    });

    expect(resolve('./img/pic.png')).toEqual({ dataUri: PNG_DATA_URI });
    expect(resolve(absolute)).toEqual({ dataUri: PNG_DATA_URI });
    expect(resolve(pathToFileURL(absolute).href)).toEqual({ dataUri: PNG_DATA_URI });
  });

  it('leaves data: URIs and remote URLs untouched', () => {
    const dir = makeTree();
    const resolve = createLocalImageInliner({
      documentPath: path.join(dir, 'README.md'),
      workspaceRoot: dir,
    });

    expect(resolve('data:image/png;base64,AAAA')).toBeUndefined();
    expect(resolve('https://example.com/x.png')).toBeUndefined();
    expect(resolve('http://example.com/x.png')).toBeUndefined();
  });

  it('warns for unsupported types, missing files, and non-files', () => {
    const dir = makeTree();
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'hello');
    fs.mkdirSync(path.join(dir, 'folder.png'));
    const resolve = createLocalImageInliner({
      documentPath: path.join(dir, 'README.md'),
      workspaceRoot: dir,
    });

    expect(resolve('notes.txt')?.warning).toContain('unsupported image type');
    expect(resolve('missing.png')?.warning).toContain('could not be read');
    expect(resolve('folder.png')?.warning).toContain('not a file');
  });

  it('rejects images outside the workspace root', () => {
    const dir = makeTree();
    const outside = makeTempDir();
    fs.writeFileSync(path.join(outside, 'secret.png'), PNG_BYTES);
    const resolve = createLocalImageInliner({
      documentPath: path.join(dir, 'README.md'),
      workspaceRoot: dir,
    });

    expect(resolve(path.join(outside, 'secret.png'))?.warning).toContain(
      'outside the workspace',
    );
  });

  it('enforces the per-image limit', () => {
    const dir = makeTree();
    const resolve = createLocalImageInliner({
      documentPath: path.join(dir, 'README.md'),
      workspaceRoot: dir,
      maxImageBytes: 4,
    });

    expect(resolve('img/pic.png')?.warning).toContain('per-image limit');
  });

  it('enforces the total embedding budget', () => {
    const dir = makeTree();
    fs.writeFileSync(path.join(dir, 'img', 'second.png'), PNG_BYTES);
    const resolve = createLocalImageInliner({
      documentPath: path.join(dir, 'README.md'),
      workspaceRoot: dir,
      maxTotalBytes: 10,
    });

    expect(resolve('img/pic.png')?.dataUri).toBe(PNG_DATA_URI);
    expect(resolve('img/second.png')?.warning).toContain('total embedding budget');
  });

  it('reads each unique image only once', () => {
    const dir = makeTree();
    let reads = 0;
    const resolve = createLocalImageInliner({
      documentPath: path.join(dir, 'README.md'),
      workspaceRoot: dir,
      readFile: () => {
        reads += 1;
        return PNG_BYTES;
      },
    });

    expect(resolve('img/pic.png')?.dataUri).toBe(PNG_DATA_URI);
    expect(resolve('./img/pic.png')?.dataUri).toBe(PNG_DATA_URI);
    expect(reads).toBe(1);
  });
});

describe('renderMarkdownForExport image inlining', () => {
  const document = {
    scheme: 'file',
    fsPath: path.join(os.tmpdir(), 'README.md'),
    uriString: 'file:///README.md',
  };

  it('rewrites embedded images and collects warnings for skipped ones', () => {
    const plan = renderMarkdownForExport({
      mode: 'offline',
      markdown: [
        '![local](img/pic.png)',
        '',
        '![remote](https://example.com/x.png)',
        '',
        '![missing](missing.png)',
      ].join('\n'),
      document,
      plantuml: DEFAULT_CONFIG.plantuml,
      github: DEFAULT_CONFIG.github,
      inlineImage: (src) => {
        if (src === 'img/pic.png') {
          return { dataUri: PNG_DATA_URI };
        }
        if (src === 'missing.png') {
          return { warning: 'Skipped "missing.png": the file could not be read.' };
        }
        return undefined;
      },
    });

    expect(plan.html).toContain(`src="${PNG_DATA_URI}"`);
    expect(plan.html).toContain('src="https://example.com/x.png"');
    expect(plan.html).toContain('src="missing.png"');
    expect(plan.imageWarnings).toEqual([
      'Skipped "missing.png": the file could not be read.',
    ]);
  });

  it('preserves alt text and titles on inlined images', () => {
    const plan = renderMarkdownForExport({
      mode: 'offline',
      markdown: '![A diagram](img/pic.png "Caption")',
      document,
      plantuml: DEFAULT_CONFIG.plantuml,
      github: DEFAULT_CONFIG.github,
      inlineImage: () => ({ dataUri: PNG_DATA_URI }),
    });

    expect(plan.html).toContain(`alt="A diagram"`);
    expect(plan.html).toContain(`title="Caption"`);
  });

  it('reports no warnings when no resolver is provided', () => {
    const plan = renderMarkdownForExport({
      mode: 'offline',
      markdown: '![local](img/pic.png)',
      document,
      plantuml: DEFAULT_CONFIG.plantuml,
      github: DEFAULT_CONFIG.github,
    });

    expect(plan.html).toContain('src="img/pic.png"');
    expect(plan.imageWarnings).toEqual([]);
  });
});
