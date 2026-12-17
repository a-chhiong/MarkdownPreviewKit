/**
 * Entry point for the dedicated Mermaid engine bundle (`dist/mermaid.js`).
 *
 * Exposes the bundled Mermaid instance on `globalThis` so the Markdown preview
 * hydrator, standalone `.mmd` preview, and HTML export worker can all reuse the
 * same engine without bundling it into the preview runtime scripts.
 */
import mermaid from 'mermaid';

interface MermaidGlobal {
  __mpkMermaid?: typeof mermaid;
}

(globalThis as MermaidGlobal).__mpkMermaid = mermaid;
