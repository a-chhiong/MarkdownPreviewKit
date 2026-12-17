import type {
  MermaidBuiltinTheme,
  MermaidTheme,
  ResolvedMermaidTheme,
} from '../../shared/mermaid/theme';
import { resolveFallbackMermaidTheme } from '../../shared/mermaid/theme';
import { getThemeMode, type ThemeMode } from '../preview/themeObserver';

export type { ResolvedMermaidTheme } from '../../shared/mermaid/theme';

const COLOR_VAR_MAPPINGS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['background', ['--vscode-editor-background']],
  [
    'textColor',
    ['--vscode-charts-foreground', '--vscode-editor-foreground', '--vscode-foreground'],
  ],
  [
    'lineColor',
    [
      '--vscode-chart-line',
      '--vscode-charts-lines',
      '--vscode-editor-foreground',
      '--vscode-foreground',
    ],
  ],
  ['primaryColor', ['--vscode-editorWidget-background']],
  [
    'primaryTextColor',
    ['--vscode-charts-foreground', '--vscode-editor-foreground', '--vscode-foreground'],
  ],
  [
    'primaryBorderColor',
    ['--vscode-chart-line', '--vscode-editorWidget-border', '--vscode-focusBorder'],
  ],
  ['mainBkg', ['--vscode-editorWidget-background']],
  [
    'nodeBorder',
    ['--vscode-chart-line', '--vscode-editorWidget-border', '--vscode-focusBorder'],
  ],
  ['secondaryColor', ['--vscode-input-background', '--vscode-editorWidget-background']],
  ['secondaryTextColor', ['--vscode-input-foreground', '--vscode-foreground']],
  [
    'secondaryBorderColor',
    ['--vscode-input-border', '--vscode-editorWidget-border'],
  ],
  ['tertiaryColor', ['--vscode-textBlockQuote-background', '--vscode-input-background']],
  ['tertiaryTextColor', ['--vscode-foreground']],
  [
    'tertiaryBorderColor',
    ['--vscode-textBlockQuote-border', '--vscode-editorWidget-border'],
  ],
  ['clusterBkg', ['--vscode-editor-background']],
  ['clusterBorder', ['--vscode-chart-guide', '--vscode-editorWidget-border']],
  [
    'noteBkgColor',
    ['--vscode-textBlockQuote-background', '--vscode-editorWidget-background'],
  ],
  ['noteTextColor', ['--vscode-foreground']],
  [
    'noteBorderColor',
    ['--vscode-textBlockQuote-border', '--vscode-editorWidget-border'],
  ],
  [
    'errorBkgColor',
    ['--vscode-inputValidation-errorBackground', '--vscode-editorError-background'],
  ],
  ['errorTextColor', ['--vscode-editorError-foreground', '--vscode-foreground']],
  [
    'titleColor',
    ['--vscode-charts-foreground', '--vscode-editor-foreground', '--vscode-foreground'],
  ],
  ['edgeLabelBackground', ['--vscode-editor-background']],
];

const CHART_COLOR_VARS = [
  '--vscode-charts-blue',
  '--vscode-charts-green',
  '--vscode-charts-orange',
  '--vscode-charts-red',
  '--vscode-charts-purple',
  '--vscode-charts-yellow',
] as const;

function readCssVariable(doc: Document, name: string): string {
  const view = doc.defaultView;
  if (!view) {
    return '';
  }
  return view.getComputedStyle(doc.documentElement).getPropertyValue(name).trim();
}

function parseComputedColor(value: string): string | undefined {
  const match =
    /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(
      value.trim(),
    );
  if (!match) {
    return undefined;
  }
  const red = Number.parseInt(match[1] ?? '', 10);
  const green = Number.parseInt(match[2] ?? '', 10);
  const blue = Number.parseInt(match[3] ?? '', 10);
  if (![red, green, blue].every(Number.isFinite)) {
    return undefined;
  }
  const alphaRaw = match[4];
  const alpha =
    alphaRaw === undefined ? 255 : Math.round(Number.parseFloat(alphaRaw) * 255);
  if (!Number.isFinite(alpha)) {
    return undefined;
  }
  const hex = (channel: number): string =>
    Math.max(0, Math.min(255, channel)).toString(16).padStart(2, '0');
  return alpha < 255
    ? `#${hex(red)}${hex(green)}${hex(blue)}${hex(alpha)}`
    : `#${hex(red)}${hex(green)}${hex(blue)}`;
}

function resolveColorVariable(doc: Document, name: string): string | undefined {
  const view = doc.defaultView;
  const body = doc.body;
  if (!view || !body) {
    return undefined;
  }
  const probe = doc.createElement('span');
  probe.style.display = 'none';
  probe.style.color = `var(${name})`;
  body.appendChild(probe);
  try {
    return parseComputedColor(view.getComputedStyle(probe).color);
  } finally {
    probe.remove();
  }
}

function resolveFirstColor(doc: Document, names: readonly string[]): string | undefined {
  for (const name of names) {
    if (!readCssVariable(doc, name)) {
      continue;
    }
    const color = resolveColorVariable(doc, name);
    if (color) {
      return color;
    }
  }
  return undefined;
}

/**
 * Mirrors the `vscode` Mermaid theme derivation used by VS Code's built-in
 * Mermaid preview: a `base` theme whose variables are resolved from the
 * webview's VS Code color-theme CSS variables.
 */
export function deriveVsCodeMermaidThemeVariables(
  doc: Document,
  mode: ThemeMode,
): Record<string, string | boolean> {
  const variables: Record<string, string | boolean> = {
    darkMode: mode === 'dark',
  };

  for (const [key, candidates] of COLOR_VAR_MAPPINGS) {
    const color = resolveFirstColor(doc, candidates);
    if (color) {
      variables[key] = color;
    }
  }

  for (let index = 0; index < CHART_COLOR_VARS.length; index += 1) {
    const name = CHART_COLOR_VARS[index];
    if (!name) {
      continue;
    }
    const color = resolveFirstColor(doc, [name]);
    if (color) {
      variables[`pie${index + 1}`] = color;
      variables[`cScale${index}`] = color;
    }
  }

  const fontFamily = readCssVariable(doc, '--vscode-font-family');
  if (fontFamily) {
    variables.fontFamily = fontFamily;
  }
  const fontSize = readCssVariable(doc, '--vscode-font-size');
  if (fontSize) {
    variables.fontSize = fontSize;
  }

  return variables;
}

/**
 * Resolves a Mermaid theme setting to the configuration passed to
 * `mermaid.initialize()` in the export worker.
 *
 * Concrete Mermaid themes pass through unchanged. The `vscode` theme is
 * derived from the export worker webview's VS Code variables when the target
 * export mode matches the active VS Code color mode; otherwise it falls back
 * to Mermaid's `default` (light) or `dark` (dark) theme.
 */
export function resolveMermaidThemeConfig(
  theme: MermaidTheme,
  targetMode: ThemeMode,
  doc: Document,
): ResolvedMermaidTheme {
  if (theme !== 'vscode') {
    return { theme, themeVariables: {} };
  }

  const fallback: ResolvedMermaidTheme = {
    theme: resolveFallbackMermaidTheme(targetMode),
    themeVariables: {},
  };
  const body = doc.body;
  if (!body || getThemeMode(body) !== targetMode) {
    return fallback;
  }

  const themeVariables = deriveVsCodeMermaidThemeVariables(doc, targetMode);
  if (!themeVariables.background && !themeVariables.textColor) {
    return fallback;
  }
  return { theme: 'base', themeVariables };
}

/** Backwards-compatible alias for the export worker and existing tests. */
export const resolveMermaidThemeForExport = resolveMermaidThemeConfig;
