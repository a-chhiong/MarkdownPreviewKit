import type { MarkdownIt } from 'markdown-it';

/**
 * Mirrors VS Code's Markdown preview heading slugifier:
 * trim, lowercase, remove emoji, and replace whitespace with `-`.
 * Punctuation and CJK characters are intentionally preserved.
 */
export function vscodeSlugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '')
    .replace(/\s/g, '-');
}

/**
 * Adds stable `id` attributes to exported headings. The built-in preview
 * already supplies IDs, so this plugin is applied only to the export renderer.
 */
export function applyHeadingAnchorsPlugin(md: MarkdownIt): MarkdownIt {
  md.core.ruler.push('mpk_heading_anchors', (state) => {
    const used = new Map<string, number>();

    for (let i = 0; i < state.tokens.length; i += 1) {
      const token = state.tokens[i];
      if (!token || token.type !== 'heading_open') {
        continue;
      }

      const existing = token.attrGet('id');
      if (typeof existing === 'string' && existing.length > 0) {
        used.set(existing, (used.get(existing) ?? 0) + 1);
        continue;
      }

      const inline = state.tokens[i + 1];
      if (!inline || inline.type !== 'inline') {
        continue;
      }

      const slug = vscodeSlugify(inline.content);
      if (slug.length === 0) {
        continue;
      }

      const seen = used.get(slug) ?? 0;
      const id = seen === 0 ? slug : `${slug}-${seen}`;
      used.set(slug, seen + 1);
      token.attrSet('id', id);
    }
  });

  return md;
}
