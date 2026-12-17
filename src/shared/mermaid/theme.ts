/**
 * Mermaid theme names supported by VS Code's built-in Mermaid preview
 * (`markdown-mermaid.lightModeTheme` / `markdown-mermaid.darkModeTheme`).
 * `vscode` is a derived `base` theme whose variables come from the active
 * VS Code color theme.
 */
export const MERMAID_THEME_VALUES = [
  'vscode',
  'base',
  'forest',
  'dark',
  'default',
  'neutral',
] as const;

export type MermaidTheme = (typeof MERMAID_THEME_VALUES)[number];
export type MermaidBuiltinTheme = Exclude<MermaidTheme, 'vscode'>;

export const DEFAULT_MERMAID_LIGHT_THEME: MermaidTheme = 'vscode';
export const DEFAULT_MERMAID_DARK_THEME: MermaidTheme = 'vscode';

export interface MermaidPreviewSettings {
  readonly lightModeTheme: MermaidTheme;
  readonly darkModeTheme: MermaidTheme;
}

export interface ResolvedMermaidTheme {
  readonly theme: MermaidBuiltinTheme;
  readonly themeVariables: Record<string, string | boolean>;
}

export const DEFAULT_MERMAID_PREVIEW_SETTINGS: MermaidPreviewSettings = {
  lightModeTheme: DEFAULT_MERMAID_LIGHT_THEME,
  darkModeTheme: DEFAULT_MERMAID_DARK_THEME,
};

export function isMermaidTheme(value: unknown): value is MermaidTheme {
  return (
    typeof value === 'string' &&
    (MERMAID_THEME_VALUES as readonly string[]).includes(value)
  );
}

export function normalizeMermaidTheme(
  value: unknown,
  fallback: MermaidTheme,
): MermaidTheme {
  return isMermaidTheme(value) ? value : fallback;
}

export function normalizeMermaidPreviewSettings(raw: {
  lightModeTheme?: unknown;
  darkModeTheme?: unknown;
}): MermaidPreviewSettings {
  return {
    lightModeTheme: normalizeMermaidTheme(
      raw.lightModeTheme,
      DEFAULT_MERMAID_PREVIEW_SETTINGS.lightModeTheme,
    ),
    darkModeTheme: normalizeMermaidTheme(
      raw.darkModeTheme,
      DEFAULT_MERMAID_PREVIEW_SETTINGS.darkModeTheme,
    ),
  };
}

/**
 * Picks the preview Mermaid theme for a light or dark color mode, mirroring
 * VS Code's built-in Mermaid preview behavior.
 */
export function resolveMermaidThemeForMode(
  settings: MermaidPreviewSettings,
  mode: 'light' | 'dark',
): MermaidTheme {
  return mode === 'dark' ? settings.darkModeTheme : settings.lightModeTheme;
}

/**
 * Fallback Mermaid theme for export when no explicit theme was supplied and
 * for `vscode` themes that cannot be derived from the active webview.
 */
export function resolveFallbackMermaidTheme(mode: 'light' | 'dark'): MermaidBuiltinTheme {
  return mode === 'dark' ? 'dark' : 'default';
}
