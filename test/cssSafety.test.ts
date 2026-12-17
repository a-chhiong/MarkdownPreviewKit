import { describe, expect, it } from 'vitest';
import { hasUnsafeCss, sanitizeCssText } from '../src/shared/sanitization/cssSafety';

describe('CSS safety policy', () => {
  it('allows ordinary author CSS including scroll-behavior', () => {
    const css = '.markdown-preview { max-width: 1200px; } html { scroll-behavior: smooth; }';
    expect(hasUnsafeCss(css)).toBe(false);
    expect(sanitizeCssText(css)).toEqual({ css, safe: true });
  });

  it('strips comments before checking for external references', () => {
    expect(
      sanitizeCssText('/* url(https://evil.example/x) */ .x { color: red; }'),
    ).toEqual({ css: '.x { color: red; }', safe: true });
    expect(
      sanitizeCssText('/* </style><script>alert(1)</script> */ .x { color: red; }'),
    ).toEqual({ css: '.x { color: red; }', safe: true });
  });

  it('rejects imports, expression(), legacy behavior, and external URLs', () => {
    expect(sanitizeCssText('@import url(https://evil.example/x.css);').safe).toBe(false);
    expect(sanitizeCssText('.x { width: expression(alert(1)); }').safe).toBe(false);
    expect(sanitizeCssText('.x { behavior: url(#default#time2); }').safe).toBe(false);
    expect(sanitizeCssText('.x { background: url(https://evil.example/x.png); }').safe).toBe(
      false,
    );
    expect(sanitizeCssText('.x { background: url(#safe-fragment); }').safe).toBe(true);
  });
});
