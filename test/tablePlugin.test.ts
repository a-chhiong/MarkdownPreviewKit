import * as fs from 'node:fs';
import * as path from 'node:path';
import MarkdownIt from 'markdown-it';
import { describe, expect, it } from 'vitest';
import { normalizeMarkdownPreviewKitConfig, type TableStyle } from '../src/shared/config';
import { applyTableWrapperPlugin } from '../src/shared/markdown/tablePlugin';

const REPO_ROOT = path.resolve(__dirname, '..');

describe('table wrapper plugin', () => {
  it('wraps narrow tables without the wide-table class', () => {
    const md = new MarkdownIt();
    applyTableWrapperPlugin(md);

    const html = md.render('| A | B |\n| :-- | :-- |\n| 1 | 2 |');
    expect(html).toContain('<div class="mpk-table-frame" data-mpk-table>');
    expect(html).toContain(
      '<div class="mpk-table-scroll" role="region" aria-label="Table" tabindex="0">',
    );
    expect(html).toContain('<table>');
    expect(html).not.toContain('mpk-table-wide');
    expect(html.match(/mpk-table-frame/g)).toHaveLength(1);
  });

  it('adds the wide-table class when there are more than four columns', () => {
    const md = new MarkdownIt();
    applyTableWrapperPlugin(md);

    const html = md.render(
      '| A | B | C | D | E |\n| :-- | :-- | :-- | :-- | :-- |\n| 1 | 2 | 3 | 4 | 5 |',
    );
    expect(html).toContain('class="mpk-table-frame mpk-table-wide"');
  });

  it('adds the selected style class and data hook without losing wide-table handling', () => {
    const md = new MarkdownIt();
    applyTableWrapperPlugin(md, { getStyle: () => 'github' });

    const narrow = md.render('| A | B |\n| :-- | :-- |\n| 1 | 2 |');
    expect(narrow).toContain(
      '<div class="mpk-table-frame mpk-table-style-github" data-mpk-table data-mpk-table-style="github">',
    );

    const html = md.render(
      '| A | B | C | D | E |\n| :-- | :-- | :-- | :-- | :-- |\n| 1 | 2 | 3 | 4 | 5 |',
    );
    expect(html).toContain(
      'class="mpk-table-frame mpk-table-style-github mpk-table-wide"',
    );
  });

  it('reads the table style per render so cached tokens follow setting changes', () => {
    let style: TableStyle = 'github';
    const md = new MarkdownIt();
    applyTableWrapperPlugin(md, { getStyle: () => style });

    const tokens = md.parse('| A | B |\n| :-- | :-- |\n| 1 | 2 |', {});
    const github = md.renderer.render(tokens, md.options, {});
    expect(github).toContain('mpk-table-style-github');

    style = 'striped';
    const striped = md.renderer.render(tokens, md.options, {});
    expect(striped).toContain('mpk-table-style-striped');
    expect(striped).not.toContain('mpk-table-style-github');

    style = 'unified';
    const unified = md.renderer.render(tokens, md.options, {});
    expect(unified).toContain('<div class="mpk-table-frame" data-mpk-table>');
    expect(unified).not.toContain('data-mpk-table-style');
  });

  it('resolves the style once per render from the current document env', () => {
    const seenSchemes: Array<string | undefined> = [];
    const md = new MarkdownIt();
    applyTableWrapperPlugin(md, {
      getStyle: (docUri) => {
        seenSchemes.push(docUri?.scheme);
        return docUri?.scheme === 'untitled' ? 'minimal' : 'bordered';
      },
    });

    const html = md.render(
      '| A | B |\n| :-- | :-- |\n| 1 | 2 |\n\n| C | D |\n| :-- | :-- |\n| 3 | 4 |',
      { currentDocument: { scheme: 'untitled' } },
    );
    expect(
      html.match(/class="mpk-table-frame mpk-table-style-minimal"/g),
    ).toHaveLength(2);
    expect(seenSchemes).toEqual(['untitled']);
  });

  it('normalizes table style settings with a unified fallback', () => {
    expect(normalizeMarkdownPreviewKitConfig({ table: { style: 'github' } }).table).toEqual({
      style: 'github',
    });
    expect(
      normalizeMarkdownPreviewKitConfig({ table: { style: 'does-not-exist' } }).table,
    ).toEqual({ style: 'unified' });
    expect(normalizeMarkdownPreviewKitConfig({}).table).toEqual({ style: 'unified' });
  });

  it('does not double-wrap when applied more than once', () => {
    const md = new MarkdownIt();
    applyTableWrapperPlugin(md);
    applyTableWrapperPlugin(md);

    const html = md.render('| A | B |\n| :-- | :-- |\n| 1 | 2 |');
    expect(html.match(/mpk-table-frame/g)).toHaveLength(1);
  });

  it('hides the table scrollbar until hover and has no edge shadows', () => {
    const stylesheets = [
      fs.readFileSync(path.join(REPO_ROOT, 'src', 'webview', 'preview', 'preview.css'), 'utf8'),
      fs.readFileSync(path.join(REPO_ROOT, 'src', 'host', 'export', 'htmlStyles.ts'), 'utf8'),
    ];

    for (const css of stylesheets) {
      expect(css).not.toContain('inset 18px');
      expect(css).toContain('scrollbar-width: none');
      expect(css).toContain('scrollbar-width: thin');
      expect(css).toContain('scrollbar-color: transparent transparent');
      expect(css).toContain('.mpk-table-wide:hover .mpk-table-scroll');
    }
  });

  it('ships every table style preset in both preview and export stylesheets', () => {
    const stylesheets = [
      fs.readFileSync(path.join(REPO_ROOT, 'src', 'webview', 'preview', 'preview.css'), 'utf8'),
      fs.readFileSync(path.join(REPO_ROOT, 'src', 'host', 'export', 'htmlStyles.ts'), 'utf8'),
    ];

    for (const css of stylesheets) {
      expect(css).toContain('--mpk-table-stripe-bg');
      expect(css).toContain('--mpk-table-head-bg');
      for (const style of ['github', 'striped', 'bordered', 'minimal']) {
        expect(css).toContain(`.mpk-table-frame.mpk-table-style-${style}`);
      }
      expect(css).toContain('font-variant-numeric: var(--mpk-table-font-variant, normal)');
      expect(css).toContain('tr:nth-child(2n)');
    }
  });
});
