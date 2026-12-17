import type { MarkdownIt } from 'markdown-it';

const appliedRenderers = new WeakSet<MarkdownIt>();

/**
 * Wraps rendered Markdown tables in an accessible local-scroll container.
 * Narrow tables still stretch to the content column; wide tables keep their
 * natural width and scroll inside the frame.
 */
export function applyTableWrapperPlugin(md: MarkdownIt): MarkdownIt {
  if (appliedRenderers.has(md)) {
    return md;
  }
  appliedRenderers.add(md);

  const defaultTableOpen = md.renderer.rules.table_open;
  const defaultTableClose = md.renderer.rules.table_close;

  md.renderer.rules.table_open = (tokens, idx, options, env, self) => {
    let columns = 0;
    for (let i = idx + 1; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (!token || token.type === 'tr_close' || token.type === 'thead_close') {
        break;
      }
      if (token.type === 'th_open' || token.type === 'td_open') {
        columns += 1;
      }
    }

    const wide = columns > 4 ? ' mpk-table-wide' : '';
    const tableOpen = defaultTableOpen
      ? defaultTableOpen(tokens, idx, options, env, self)
      : self.renderToken(tokens, idx, options);

    return (
      `<div class="mpk-table-frame${wide}" data-mpk-table>\n` +
      `<div class="mpk-table-scroll" role="region" aria-label="Table" tabindex="0">\n` +
      tableOpen
    );
  };

  md.renderer.rules.table_close = (tokens, idx, options, env, self) => {
    const tableClose = defaultTableClose
      ? defaultTableClose(tokens, idx, options, env, self)
      : self.renderToken(tokens, idx, options);
    return `${tableClose}\n</div>\n</div>\n`;
  };

  return md;
}
