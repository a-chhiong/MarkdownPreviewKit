import MarkdownIt from 'markdown-it';
import { describe, expect, it } from 'vitest';
import {
  applyHeadingAnchorsPlugin,
  vscodeSlugify,
} from '../src/shared/markdown/headingAnchors';

describe('heading anchors', () => {
  it('matches VS Code slugification for CJK and punctuation', () => {
    expect(vscodeSlugify('IF 回覆總覽')).toBe('if-回覆總覽');
    expect(vscodeSlugify('IF-01｜整體架構')).toBe('if-01｜整體架構');
    expect(vscodeSlugify('  Hello   World  ')).toBe('hello---world');
  });

  it('removes emoji and variation selectors', () => {
    expect(vscodeSlugify('Launch 🚀 now')).toBe('launch--now');
    expect(vscodeSlugify('Heart ❤️')).toBe('heart-');
  });

  it('adds IDs to headings and suffixes duplicates', () => {
    const md = new MarkdownIt();
    applyHeadingAnchorsPlugin(md);

    const html = md.render([
      '# IF 回覆總覽',
      '## Same heading',
      '## Same heading',
      '### Same heading',
    ].join('\n'));

    expect(html).toContain('<h1 id="if-回覆總覽">');
    expect(html).toContain('<h2 id="same-heading">');
    expect(html).toContain('<h2 id="same-heading-1">');
    expect(html).toContain('<h3 id="same-heading-2">');
  });

  it('preserves an explicit heading ID', () => {
    const md = new MarkdownIt({ html: true });
    applyHeadingAnchorsPlugin(md);

    const html = md.render('<h2 id="custom-anchor">Custom</h2>');
    expect(html).toContain('id="custom-anchor"');
    expect(html).not.toContain('id="custom"');
  });
});
