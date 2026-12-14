import type { MarkdownIt } from 'markdown-it';

/**
 * Renders fenced `diff` blocks with line-level classes so exported HTML keeps
 * the red/green add/remove treatment used by the Markdown preview.
 */
export function applyDiffPlugin(md: MarkdownIt): MarkdownIt {
  const defaultFence = md.renderer.rules.fence;

  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    if (!token) {
      return '';
    }

    const lang = token.info.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    if (lang !== 'diff') {
      if (defaultFence) {
        return defaultFence(tokens, idx, options, env, self);
      }
      return self.renderToken(tokens, idx, options);
    }

    const lines = token.content.replace(/\r?\n$/, '').split(/\r?\n/);
    const rendered = lines
      .map((line) => {
        const kind = line.startsWith('+')
          ? 'mpk-diff-add'
          : line.startsWith('-')
            ? 'mpk-diff-del'
            : line.startsWith('@@')
              ? 'mpk-diff-hunk'
              : 'mpk-diff-context';
        return `<span class="${kind}">${md.utils.escapeHtml(line)}</span>`;
      })
      .join('\n');

    return `<pre class="mpk-diff"><code class="language-diff">${rendered}\n</code></pre>\n`;
  };

  return md;
}
