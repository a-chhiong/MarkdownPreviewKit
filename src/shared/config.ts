import {
  normalizeMermaidTheme,
  type MermaidPreviewSettings,
} from './mermaid/theme';

export type { MermaidPreviewSettings, MermaidTheme } from './mermaid/theme';
export type ExportRawHtmlMode = 'sanitize' | 'escape';
export type ExportTheme = 'light' | 'dark' | 'auto';
export type PlantUmlFitMode = 'fit' | 'actual' | 'stretch';

export const TABLE_STYLES = ['unified', 'github', 'striped', 'bordered', 'minimal'] as const;
export type TableStyle = (typeof TABLE_STYLES)[number];
export const DEFAULT_TABLE_STYLE: TableStyle = 'unified';

export interface TableSettings {
  style: TableStyle;
}

export function normalizeTableStyle(
  value: unknown,
  fallback: TableStyle = DEFAULT_TABLE_STYLE,
): TableStyle {
  return typeof value === 'string' && (TABLE_STYLES as readonly string[]).includes(value)
    ? (value as TableStyle)
    : fallback;
}

export interface PreviewWebviewConfig {
  maxSvgSize: number;
  defaultTheme: string;
  autoDarkMode: boolean;
  /** CSS max-height for the inline diagram viewport (empty = unlimited). */
  maxHeight: string;
}

export interface PlantUmlSettings extends PreviewWebviewConfig {
  enabled: boolean;
  enableLocalIncludes: boolean;
  includeMaxDepth: number;
  fitMode: PlantUmlFitMode;
}

export interface MermaidSettings extends MermaidPreviewSettings {
  enabled: boolean;
  fitMode: PlantUmlFitMode;
  enableLocalIncludes: boolean;
  includeMaxDepth: number;
}

export interface GithubMarkdownSettings {
  alerts: boolean;
  taskLists: boolean;
  footnotes: boolean;
  emoji: boolean;
}

export interface ExportSettings {
  rawHtml: ExportRawHtmlMode;
  /** Empty means the built-in fluid default (1680px). */
  maxWidth: string;
  theme: ExportTheme;
}

export interface MarkdownPreviewKitConfig {
  plantuml: PlantUmlSettings;
  mermaid: MermaidSettings;
  github: GithubMarkdownSettings;
  table: TableSettings;
  export: ExportSettings;
}

export interface MarkdownPreviewSettings {
  breaks: boolean;
  linkify: boolean;
  typographer: boolean;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  frontMatter: 'hide' | 'codeBlock' | 'table';
  styles: string[];
}

export const DEFAULT_FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "Segoe WPC", "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji"';

export const DEFAULT_MARKDOWN_PREVIEW_SETTINGS: MarkdownPreviewSettings = {
  breaks: true,
  linkify: true,
  typographer: false,
  fontFamily: DEFAULT_FONT_FAMILY,
  fontSize: 14,
  lineHeight: 1.5,
  frontMatter: 'hide',
  styles: [],
};

export const DEFAULT_CONFIG: MarkdownPreviewKitConfig = {
  plantuml: {
    enabled: true,
    maxSvgSize: 8192,
    defaultTheme: '',
    autoDarkMode: true,
    maxHeight: '',
    enableLocalIncludes: true,
    includeMaxDepth: 8,
    fitMode: 'actual',
  },
  mermaid: {
    enabled: true,
    lightModeTheme: 'vscode',
    darkModeTheme: 'vscode',
    fitMode: 'actual',
    enableLocalIncludes: true,
    includeMaxDepth: 10,
  },
  github: {
    alerts: true,
    taskLists: true,
    footnotes: true,
    emoji: true,
  },
  table: {
    style: DEFAULT_TABLE_STYLE,
  },
  export: {
    rawHtml: 'sanitize',
    maxWidth: '',
    theme: 'light',
  },
};

const MAX_WIDTH_RE = /^(?:none|\d+(?:\.\d+)?(?:px|rem|em|vw|vh|%|ch))$/i;

function readBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function readEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function normalizeMaxWidth(value: unknown): string {
  if (typeof value !== 'string') {
    return DEFAULT_CONFIG.export.maxWidth;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return '';
  }
  return MAX_WIDTH_RE.test(trimmed) ? trimmed : DEFAULT_CONFIG.export.maxWidth;
}

/**
 * Normalizes raw extension settings into bounded, validated config defaults.
 */
export function normalizeMarkdownPreviewKitConfig(raw: {
  plantuml?: Partial<Record<string, unknown>>;
  mermaid?: Partial<Record<string, unknown>>;
  github?: Partial<Record<string, unknown>>;
  table?: Partial<Record<string, unknown>>;
  export?: Partial<Record<string, unknown>>;
}): MarkdownPreviewKitConfig {
  const p = raw.plantuml ?? {};
  const m = raw.mermaid ?? {};
  const g = raw.github ?? {};
  const t = raw.table ?? {};
  const e = raw.export ?? {};

  const rawMaxSvg = p.maxSvgSize;
  const maxSvgSize =
    typeof rawMaxSvg === 'number' && Number.isFinite(rawMaxSvg) && rawMaxSvg >= 0
      ? Math.floor(rawMaxSvg)
      : DEFAULT_CONFIG.plantuml.maxSvgSize;

  const defaultTheme =
    typeof p.defaultTheme === 'string' ? p.defaultTheme.trim() : DEFAULT_CONFIG.plantuml.defaultTheme;

  const maxHeight =
    typeof p.maxHeight === 'string' ? p.maxHeight.trim() : DEFAULT_CONFIG.plantuml.maxHeight;

  const rawDepth = p.includeMaxDepth;
  const includeMaxDepth =
    typeof rawDepth === 'number' && Number.isFinite(rawDepth)
      ? Math.min(20, Math.max(1, Math.floor(rawDepth)))
      : DEFAULT_CONFIG.plantuml.includeMaxDepth;

  const rawMermaidDepth = m.includeMaxDepth;
  const mermaidIncludeMaxDepth =
    typeof rawMermaidDepth === 'number' && Number.isFinite(rawMermaidDepth)
      ? Math.min(20, Math.max(1, Math.floor(rawMermaidDepth)))
      : DEFAULT_CONFIG.mermaid.includeMaxDepth;

  return {
    plantuml: {
      enabled: readBool(p.enabled, DEFAULT_CONFIG.plantuml.enabled),
      maxSvgSize,
      defaultTheme,
      autoDarkMode: readBool(p.autoDarkMode, DEFAULT_CONFIG.plantuml.autoDarkMode),
      maxHeight,
      enableLocalIncludes: readBool(
        p.enableLocalIncludes,
        DEFAULT_CONFIG.plantuml.enableLocalIncludes,
      ),
      includeMaxDepth,
      fitMode: readEnum(
        p.fitMode,
        ['fit', 'actual', 'stretch'] as const,
        DEFAULT_CONFIG.plantuml.fitMode,
      ),
    },
    mermaid: {
      enabled: readBool(m.enabled, DEFAULT_CONFIG.mermaid.enabled),
      lightModeTheme: normalizeMermaidTheme(
        m.lightModeTheme,
        DEFAULT_CONFIG.mermaid.lightModeTheme,
      ),
      darkModeTheme: normalizeMermaidTheme(
        m.darkModeTheme,
        DEFAULT_CONFIG.mermaid.darkModeTheme,
      ),
      fitMode: readEnum(
        m.fitMode,
        ['fit', 'actual', 'stretch'] as const,
        DEFAULT_CONFIG.mermaid.fitMode,
      ),
      enableLocalIncludes: readBool(
        m.enableLocalIncludes,
        DEFAULT_CONFIG.mermaid.enableLocalIncludes,
      ),
      includeMaxDepth: mermaidIncludeMaxDepth,
    },
    github: {
      alerts: readBool(g.alerts, DEFAULT_CONFIG.github.alerts),
      taskLists: readBool(g.taskLists, DEFAULT_CONFIG.github.taskLists),
      footnotes: readBool(g.footnotes, DEFAULT_CONFIG.github.footnotes),
      emoji: readBool(g.emoji, DEFAULT_CONFIG.github.emoji),
    },
    table: {
      style: normalizeTableStyle(t.style, DEFAULT_CONFIG.table.style),
    },
    export: {
      rawHtml: readEnum(
        e.rawHtml,
        ['sanitize', 'escape'] as const,
        DEFAULT_CONFIG.export.rawHtml,
      ),
      maxWidth: normalizeMaxWidth(e.maxWidth),
      theme: readEnum(
        e.theme,
        ['light', 'dark', 'auto'] as const,
        DEFAULT_CONFIG.export.theme,
      ),
    },
  };
}
