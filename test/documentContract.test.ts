// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { applyPreviewDocumentContract } from '../src/webview/preview/documentContract';

describe('preview document contract', () => {
  it('adds MPE-compatible hooks to the preview content container', () => {
    document.body.innerHTML = '<div class="markdown-body"><p>Body</p></div>';
    delete document.body.dataset.mpkMode;
    delete document.documentElement.dataset.mpkMode;

    applyPreviewDocumentContract(document);

    expect(document.body.dataset.mpkMode).toBe('preview');
    expect(document.querySelector('.markdown-body')?.className).toBe(
      'markdown-body markdown-preview crossnote',
    );
  });

  it('uses #preview as a fallback container', () => {
    document.body.innerHTML = '<div id="preview"><p>Body</p></div>';
    delete document.body.dataset.mpkMode;

    applyPreviewDocumentContract(document);

    expect(document.querySelector('#preview')?.className).toBe(
      'markdown-preview crossnote',
    );
  });

  it('does not overwrite standalone or export modes', () => {
    document.documentElement.dataset.mpkMode = 'standalone';
    document.body.dataset.mpkMode = 'standalone';
    document.body.innerHTML = '<div class="markdown-body"></div>';

    applyPreviewDocumentContract(document);
    expect(document.body.dataset.mpkMode).toBe('standalone');
    expect(document.querySelector('.markdown-body')?.className).toBe('markdown-body');

    document.documentElement.dataset.mpkMode = 'export';
    document.body.dataset.mpkMode = 'export';
    applyPreviewDocumentContract(document);
    expect(document.body.dataset.mpkMode).toBe('export');
    expect(document.querySelector('.markdown-body')?.className).toBe('markdown-body');

    delete document.documentElement.dataset.mpkMode;
    delete document.body.dataset.mpkMode;
  });
});
