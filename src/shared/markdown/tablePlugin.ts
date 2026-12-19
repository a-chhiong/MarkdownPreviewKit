import type { MarkdownIt } from 'markdown-it';
import { normalizeTableStyle, type TableStyle } from '../config';

const appliedRenderers = new WeakSet<MarkdownIt>();

/** Minimal document shape read from the Markdown-it render env. */
export interface TableDocumentRef {
  readonly scheme?: string;
}

export interface TablePluginOptions {
  /**
   * Resolves the table style once per render pass. The shared plugin stays
   * runtime-agnostic; the extension host and exporter adapt their settings.
   */
  getStyle?: (docUri?: TableDocumentRef) => TableStyle;
}

function getDocUri(env: unknown): TableDocumentRef | undefined {
  if (!env || typeof env !== 'object') {
    return undefined;
  }
  const candidate = (env as { currentDocument?: unknown }).currentDocument;
  if (
    candidate &&
    typeof candidate === 'object' &&
    typeof (candidate as { scheme?: unknown }).scheme === 'string'
  ) {
    return candidate as TableDocumentRef;
  }
  return undefined;
}

function getFrameClass(style: TableStyle, wide: boolean): string {
  const classes = ['mpk-table-frame'];
  if (style !== 'unified') {
    classes.push(`mpk-table-style-${style}`);
  }
  if (wide) {
    classes.push('mpk-table-wide');
  }
  return classes.join(' ');
}

/**
 * Wraps rendered Markdown tables in an accessible local-scroll container.
 * Narrow tables still stretch to the content column (except the content-sized
 * GitHub preset); wide tables keep their natural width and scroll inside the
 * frame. Non-default visual styles add an `mpk-table-style-*` class and
 * `data-mpk-table-style` hook for preview and export stylesheets.
 */
export function applyTableWrapperPlugin(
  md: MarkdownIt,
  options: TablePluginOptions = {},
): MarkdownIt {
  if (appliedRenderers.has(md)) {
    return md;
  }
  appliedRenderers.add(md);

  const defaultTableOpen = md.renderer.rules.table_open;
  const defaultTableClose = md.renderer.rules.table_close;

  let activeStyle: TableStyle = normalizeTableStyle(undefined);
  const originalRender = md.renderer.render;
  md.renderer.render = function renderWithTableStyle(tokens, renderOptions, env) {
    const previousStyle = activeStyle;
    const docUri = getDocUri(env);
    activeStyle = normalizeTableStyle(
      options.getStyle ? options.getStyle(docUri) : undefined,
    );
    try {
      return originalRender.call(this, tokens, renderOptions, env);
    } finally {
      activeStyle = previousStyle;
    }
  };

  md.renderer.rules.table_open = (tokens, idx, renderOptions, env, self) => {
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

    const style = activeStyle;
    const wide = columns > 4;
    const styleAttr =
      style === 'unified' ? '' : ` data-mpk-table-style="${style}"`;
    const tableOpen = defaultTableOpen
      ? defaultTableOpen(tokens, idx, renderOptions, env, self)
      : self.renderToken(tokens, idx, renderOptions);

    return (
      `<div class="${getFrameClass(style, wide)}" data-mpk-table${styleAttr}>\n` +
      `<div class="mpk-table-scroll" role="region" aria-label="Table" tabindex="0">\n` +
      tableOpen
    );
  };

  md.renderer.rules.table_close = (tokens, idx, renderOptions, env, self) => {
    const tableClose = defaultTableClose
      ? defaultTableClose(tokens, idx, renderOptions, env, self)
      : self.renderToken(tokens, idx, renderOptions);
    return `${tableClose}\n</div>\n</div>\n`;
  };

  return md;
}
