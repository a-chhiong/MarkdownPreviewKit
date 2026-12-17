import MarkdownIt from 'markdown-it';
import { describe, expect, it } from 'vitest';
import { applyDiffPlugin } from '../src/shared/markdown/diffPlugin';

describe('diff fence plugin', () => {
  it('marks added, removed, hunk, and context lines', () => {
    const md = new MarkdownIt();
    applyDiffPlugin(md);

    const html = md.render(
      ['```diff', '- old', '+ new', '@@ -1 +1 @@', ' unchanged', '```'].join('\n'),
    );

    expect(html).toContain('<pre class="mpk-diff">');
    expect(html).toContain('<span class="mpk-diff-del">- old</span>');
    expect(html).toContain('<span class="mpk-diff-add">+ new</span>');
    expect(html).toContain('<span class="mpk-diff-hunk">@@ -1 +1 @@</span>');
    expect(html).toContain('<span class="mpk-diff-context"> unchanged</span>');
    expect(html).not.toContain('</span>\n');
  });

  it('escapes HTML in diff lines', () => {
    const md = new MarkdownIt();
    applyDiffPlugin(md);

    const html = md.render('```diff\n+ <script>alert(1)</script>\n```');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
  });

  it('leaves non-diff fences to the previous renderer', () => {
    const md = new MarkdownIt();
    applyDiffPlugin(md);

    const html = md.render('```typescript\nconst x = 1;\n```');
    expect(html).toContain('<code class="language-typescript">');
  });
});
