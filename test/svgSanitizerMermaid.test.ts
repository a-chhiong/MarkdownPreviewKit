import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { parseAndSanitizeSvg } from '../src/webview/preview/svgSanitizer';

const MERMAID_STYLE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" id="mpk-mermaid-test" viewBox="0 0 120 40">' +
  '<style>#mpk-mermaid-test .node rect { fill: #ECECFF; stroke: #9370DB; }</style>' +
  '<defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="8" refY="4">' +
  '<path d="M0,0 L8,4 L0,8 Z"/></marker></defs>' +
  '<g class="node"><rect x="0" y="0" width="60" height="30"/>' +
  '<text x="8" y="20">Start</text></g>' +
  '<path d="M60,15 L100,15" marker-end="url(#arrow)"/>' +
  '</svg>';

describe('parseAndSanitizeSvg with Mermaid output', () => {
  it('keeps Mermaid styles, markers, shapes, and text', () => {
    const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
    const sanitized = parseAndSanitizeSvg(MERMAID_STYLE_SVG, dom.window.document);
    const serialized = new dom.window.XMLSerializer().serializeToString(sanitized);

    expect(serialized).toContain('<style>');
    expect(serialized).toContain('url(#arrow)');
    expect(serialized).toContain('<marker');
    expect(serialized).toContain('<rect');
    expect(serialized).toContain('<text');
  });

  it('strips active content and unsafe URLs', () => {
    const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
    const sanitized = parseAndSanitizeSvg(
      '<svg xmlns="http://www.w3.org/2000/svg">' +
        '<script>alert(1)</script>' +
        '<foreignObject><div>x</div></foreignObject>' +
        '<a href="javascript:alert(1)"><text>link</text></a>' +
        '<rect onclick="alert(1)" width="10" height="10"/>' +
        '</svg>',
      dom.window.document,
    );
    const serialized = new dom.window.XMLSerializer().serializeToString(sanitized);

    expect(serialized).not.toContain('<script');
    expect(serialized).not.toContain('foreignObject');
    expect(serialized).not.toContain('javascript:');
    expect(serialized).not.toContain('onclick');
  });
});
