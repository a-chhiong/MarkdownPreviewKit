// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { sanitizeAuthorHtml } from '../src/webview/shared/sanitization/htmlSanitizer';

describe('author HTML sanitizer', () => {
  it('preserves MPE-style wrappers, anchors, tables, and safe CSS', () => {
    const result = sanitizeAuthorHtml(`
      <style>
        .markdown-preview .if-summary-table table { width: 100%; }
        .markdown-preview .puml svg { width: 100%; }
        html { scroll-behavior: smooth; }
      </style>
      <div class="if-summary-table" id="summary">
        <a id="if-01"></a>
        <table><thead><tr><th>IF</th></tr></thead><tbody><tr><td><a href="#if-01">Jump</a></td></tr></tbody></table>
      </div>
    `);

    expect(result.styles).toHaveLength(1);
    expect(result.styles[0]).toContain('.markdown-preview .puml svg');
    expect(result.html).not.toContain('<style');
    expect(result.html).toContain('class="if-summary-table"');
    expect(result.html).toContain('id="if-01"');
    expect(result.html).toContain('<table>');
    expect(result.html).toContain('href="#if-01"');
    expect(result.warnings).toEqual([]);
  });

  it('removes scripts, event handlers, javascript URLs, iframes, and unsafe CSS', () => {
    const result = sanitizeAuthorHtml(`
      <script>alert(1)</script>
      <iframe srcdoc="<script>alert(2)</script>"></iframe>
      <img src="x" onerror="alert(3)">
      <a href="javascript:alert(4)" onclick="alert(5)">bad</a>
      <div style="background:url(https://evil.example/x.png)">unsafe style</div>
      <style>@import url(https://evil.example/x.css);</style>
    `);

    expect(result.html).not.toContain('<script');
    expect(result.html).not.toContain('<iframe');
    expect(result.html).not.toContain('onerror');
    expect(result.html).not.toContain('onclick');
    expect(result.html).not.toContain('javascript:');
    expect(result.html).not.toContain('evil.example');
    expect(result.styles).toEqual([]);
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('keeps task-list checkboxes and removes other form controls', () => {
    const result = sanitizeAuthorHtml(`
      <input type="checkbox" checked>
      <input type="text" value="secret">
      <button>Click</button>
      <select><option>One</option></select>
    `);

    expect(result.html).toContain('type="checkbox"');
    expect(result.html).toContain('checked');
    expect(result.html).not.toContain('type="text"');
    expect(result.html).not.toContain('<button');
    expect(result.html).not.toContain('<select');
  });

  it('unwraps unsupported wrappers without dropping their text', () => {
    const result = sanitizeAuthorHtml('<custom-tag><strong>Keep me</strong></custom-tag>');

    expect(result.html).toContain('<strong>Keep me</strong>');
    expect(result.html).not.toContain('custom-tag');
    expect(result.warnings.some((warning) => warning.includes('custom-tag'))).toBe(true);
  });

  it('sanitizes inline SVG instead of trusting it', () => {
    const result = sanitizeAuthorHtml(`
      <svg onload="alert(1)" viewBox="0 0 10 10">
        <script>alert(2)</script>
        <foreignObject><body xmlns="http://www.w3.org/1999/xhtml">x</body></foreignObject>
        <a href="javascript:alert(3)"><text>bad</text></a>
        <rect width="10" height="10"/>
      </svg>
    `);

    expect(result.html).toContain('<svg');
    expect(result.html).not.toContain('onload');
    expect(result.html).not.toContain('<script');
    expect(result.html).not.toContain('foreignObject');
    expect(result.html).not.toContain('javascript:');
    expect(result.html).toContain('<rect');
  });
});
