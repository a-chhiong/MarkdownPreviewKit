/**
 * Pure helpers for deciding which document an export command targets.
 *
 * These deliberately avoid importing the runtime `vscode` module so they can be
 * unit-tested and reused outside the extension host.
 */

/** View types used by VS Code's built-in Markdown preview. */
export const MARKDOWN_PREVIEW_VIEW_TYPES: readonly string[] = [
  // Custom editor (current VS Code).
  'vscode.markdown.preview.editor',
  // Rich Markdown editor (source + formatting UI).
  'vscode.markdown.editor',
  // Webview panel (older VS Code / webview-based preview).
  'markdown.preview',
];

export interface MarkdownPreviewTab {
  readonly viewType: string;
  /**
   * The previewed resource. Present for custom editors (`TabInputCustom`);
   * absent for plain webview panels (`TabInputWebview`).
   */
  readonly uri?: unknown;
}

/**
 * Returns the preview details when `input` is a tab input for VS Code's
 * built-in Markdown preview, otherwise `undefined`.
 *
 * Only preview tabs are recognized: plain text editor tabs are intentionally
 * ignored so a focused non-Markdown editor never causes a background Markdown
 * file to be exported.
 */
export function getMarkdownPreviewTabInput(input: unknown): MarkdownPreviewTab | undefined {
  if (!input || typeof input !== 'object' || !('viewType' in input)) {
    return undefined;
  }
  const viewType = (input as { viewType?: unknown }).viewType;
  if (typeof viewType !== 'string' || !MARKDOWN_PREVIEW_VIEW_TYPES.includes(viewType)) {
    return undefined;
  }
  const uri = 'uri' in input ? (input as { uri?: unknown }).uri : undefined;
  return { viewType, uri };
}

/** Structural check for a VS Code `Uri` without importing the runtime module. */
export function isUriLike(value: unknown): value is { scheme: string } {
  return (
    !!value &&
    typeof value === 'object' &&
    typeof (value as { scheme?: unknown }).scheme === 'string'
  );
}
