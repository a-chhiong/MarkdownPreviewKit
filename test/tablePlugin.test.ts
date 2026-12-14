import MarkdownIt from 'markdown-it';
import { describe, expect, it } from 'vitest';
import { applyTableWrapperPlugin } from '../src/shared/tablePlugin';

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
});
