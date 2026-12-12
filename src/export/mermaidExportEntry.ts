/**
 * Entry point for the export-only Mermaid bundle (`dist/mermaidExport.js`).
 *
 * Mermaid is kept out of `preview.js` so the live Markdown preview does not pay
 * its bundle cost; only the short-lived export worker loads this script.
 */
import mermaid from 'mermaid';

interface MermaidGlobal {
  __mpkMermaid?: typeof mermaid;
}

(globalThis as MermaidGlobal).__mpkMermaid = mermaid;
