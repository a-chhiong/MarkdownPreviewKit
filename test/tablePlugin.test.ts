import * as fs from 'node:fs';
import * as path from 'node:path';
import MarkdownIt from 'markdown-it';
import { describe, expect, it } from 'vitest';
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
});
