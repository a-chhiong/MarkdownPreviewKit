import type { ResolvedMermaidTheme } from './theme';

/**
 * Builds the Mermaid initialization config shared by the inline preview,
 * standalone `.mmd` preview, and HTML export worker.
 *
 * Mirrors VS Code's built-in Mermaid renderer presentation (`classic` look,
 * `dagre` layouts) while rendering labels as SVG text for safe sanitization.
 */
export function buildMermaidInitializeConfig(
  resolved: ResolvedMermaidTheme,
): Record<string, unknown> {
  return {
    startOnLoad: false,
    securityLevel: 'strict',
    theme: resolved.theme,
    themeVariables: resolved.themeVariables,
    look: 'classic',
    layout: 'dagre',
    htmlLabels: false,
    flowchart: {
      layout: 'dagre',
      htmlLabels: false,
      useMaxWidth: true,
    },
    class: { layout: 'dagre' },
    state: { layout: 'dagre' },
    er: { layout: 'dagre' },
    requirement: { layout: 'dagre' },
    usecase: { layout: 'dagre' },
    agentflow: { layout: 'dagre' },
    // Keep deterministic export/preview markup stable across re-renders.
    gantt: {
      htmlLabels: false,
      useWidth: 900,
      useMaxWidth: true,
    },
    deterministicIds: true,
    deterministicIDSeed: 'markdown-preview-kit',
  };
}
