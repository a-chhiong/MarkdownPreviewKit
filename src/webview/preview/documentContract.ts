/**
 * Adds the MPE-compatible document hooks to the built-in preview. The content
 * container receives `.markdown-preview`/`.crossnote` so author CSS written for
 * MPE-style exports also applies live.
 */
export function applyPreviewDocumentContract(doc: Document): void {
  const mode = doc.documentElement.dataset.mpkMode;
  if (mode === 'export' || mode === 'standalone') {
    return;
  }

  if (doc.body) {
    doc.body.dataset.mpkMode = 'preview';
  }

  const content =
    doc.querySelector<HTMLElement>('.markdown-body') ??
    doc.querySelector<HTMLElement>('#preview');
  if (content) {
    content.classList.add('markdown-preview', 'crossnote');
  }
}
