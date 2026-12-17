import { describe, expect, it } from 'vitest';
import {
  getMarkdownPreviewTabInput,
  isUriLike,
  MARKDOWN_PREVIEW_VIEW_TYPES,
} from '../src/host/export/exportTarget';

describe('getMarkdownPreviewTabInput', () => {
  it('recognizes the custom-editor preview and keeps its resource URI', () => {
    const uri = { scheme: 'file', fsPath: 'C:\\notes.md' };
    expect(
      getMarkdownPreviewTabInput({ viewType: 'vscode.markdown.preview.editor', uri }),
    ).toEqual({ viewType: 'vscode.markdown.preview.editor', uri });
  });

  it('recognizes the rich Markdown editor', () => {
    const uri = { scheme: 'file', fsPath: 'C:\\notes.md' };
    expect(
      getMarkdownPreviewTabInput({ viewType: 'vscode.markdown.editor', uri }),
    ).toEqual({ viewType: 'vscode.markdown.editor', uri });
  });

  it('recognizes the webview preview without a resource URI', () => {
    expect(getMarkdownPreviewTabInput({ viewType: 'markdown.preview' })).toEqual({
      viewType: 'markdown.preview',
    });
  });

  it('ignores plain text editor tabs', () => {
    expect(getMarkdownPreviewTabInput({ uri: { scheme: 'file' } })).toBeUndefined();
  });

  it('ignores other webviews and custom editors', () => {
    expect(
      getMarkdownPreviewTabInput({ viewType: 'markdownPreviewKit.plantumlPreview' }),
    ).toBeUndefined();
    expect(
      getMarkdownPreviewTabInput({ viewType: 'vscode.markdown.preview.editor.other' }),
    ).toBeUndefined();
  });

  it('handles non-object inputs', () => {
    for (const input of [undefined, null, 'markdown.preview', 42, true]) {
      expect(getMarkdownPreviewTabInput(input)).toBeUndefined();
    }
  });

  it('exposes the built-in Markdown editor and preview view types', () => {
    expect(MARKDOWN_PREVIEW_VIEW_TYPES).toEqual([
      'vscode.markdown.preview.editor',
      'vscode.markdown.editor',
      'markdown.preview',
    ]);
  });
});

describe('isUriLike', () => {
  it('accepts objects with a string scheme', () => {
    expect(isUriLike({ scheme: 'file', fsPath: '/a.md' })).toBe(true);
    expect(isUriLike({ scheme: 'vscode-webview' })).toBe(true);
  });

  it('rejects other values', () => {
    for (const value of [undefined, null, 'file:///a.md', 1, {}, { scheme: 7 }]) {
      expect(isUriLike(value)).toBe(false);
    }
  });
});
