/**
 * Shared CSS safety policy for author-provided styles and generated SVG
 * `<style>` blocks. Keep this module free of DOM and Node dependencies so both
 * the extension host and the export worker can import it.
 */

export const DANGEROUS_CSS_RE =
  /(@import\b|expression\s*\(|javascript:|vbscript:|-moz-binding|(?:^|[;{\s])behavior\s*:)/i;
export const CSS_EXTERNAL_URL_RE = /url\(\s*['"]?\s*(?!#)/i;

function stripCssComments(cssText: string): string {
  return cssText.replace(/\/\*[\s\S]*?\*\//g, '');
}

/**
 * Returns true when CSS contains an active or external reference that must not
 * be preserved in an exported document. Comments are removed first so a
 * commented-out `@import` does not drop an otherwise safe stylesheet, and a
 * commented URL cannot hide an external reference.
 */
export function hasUnsafeCss(cssText: string): boolean {
  const normalized = stripCssComments(cssText);
  return (
    DANGEROUS_CSS_RE.test(normalized) ||
    CSS_EXTERNAL_URL_RE.test(normalized) ||
    /<\/style/i.test(normalized)
  );
}

export interface CssSanitizeResult {
  readonly css: string;
  readonly safe: boolean;
}

/**
 * Accepts a stylesheet or inline declaration list only when the whole value is
 * safe. Comments are removed from the returned CSS so they cannot terminate the
 * surrounding `<style>` element. Dropping an entire author block is deliberate:
 * partial declaration rewriting is harder to audit and can still leave active
 * URL references.
 */
export function sanitizeCssText(cssText: string): CssSanitizeResult {
  const css = cssText.trim();
  if (css.length === 0) {
    return { css: '', safe: true };
  }
  if (hasUnsafeCss(css)) {
    return { css: '', safe: false };
  }
  return { css: stripCssComments(css).trim(), safe: true };
}
