import type * as vscode from 'vscode';

export type ExportRawHtmlMode = 'sanitize' | 'escape';
export type ExportTheme = 'light' | 'dark' | 'auto';
export type PlantUmlFitMode = 'fit' | 'actual' | 'stretch';

export interface PreviewWebviewConfig {
  maxSvgSize: number;
  defaultTheme: string;
  autoDarkMode: boolean;
  /** CSS max-height for the inline diagram viewport (empty = unlimited). */
  maxHeight: string;
}

export interface PlantUmlSettings extends PreviewWebviewConfig {
  enabled: boolean;
  fenceLanguages: string[];
  enableLocalIncludes: boolean;
  includeMaxDepth: number;
  fitMode: PlantUmlFitMode;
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

export interface CompatibilitySettings {
  /** Adds MPE-compatible classes to the built-in preview content container. */
  mpeDom: boolean;
}

export interface MarkdownPreviewKitConfig {
  plantuml: PlantUmlSettings;
  github: GithubMarkdownSettings;
  export: ExportSettings;
  compat: CompatibilitySettings;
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
    fenceLanguages: ['plantuml', 'puml'],
    maxSvgSize: 8192,
    defaultTheme: '',
    autoDarkMode: true,
    maxHeight: '',
    enableLocalIncludes: true,
    includeMaxDepth: 8,
    fitMode: 'actual',
  },
  github: {
    alerts: true,
    taskLists: true,
    footnotes: true,
    emoji: true,
  },
  export: {
    rawHtml: 'sanitize',
    maxWidth: '',
    theme: 'light',
  },
  compat: {
    mpeDom: true,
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
  github?: Partial<Record<string, unknown>>;
  export?: Partial<Record<string, unknown>>;
  compat?: Partial<Record<string, unknown>>;
}): MarkdownPreviewKitConfig {
  const p = raw.plantuml ?? {};
  const g = raw.github ?? {};
  const e = raw.export ?? {};
  const c = raw.compat ?? {};

  const rawLangs = Array.isArray(p.fenceLanguages) ? p.fenceLanguages : [];
  const fenceLanguages = rawLangs
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 0);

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

  return {
    plantuml: {
      enabled: readBool(p.enabled, DEFAULT_CONFIG.plantuml.enabled),
      fenceLanguages:
        fenceLanguages.length > 0
          ? [...new Set(fenceLanguages)]
          : DEFAULT_CONFIG.plantuml.fenceLanguages,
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
    github: {
      alerts: readBool(g.alerts, DEFAULT_CONFIG.github.alerts),
      taskLists: readBool(g.taskLists, DEFAULT_CONFIG.github.taskLists),
      footnotes: readBool(g.footnotes, DEFAULT_CONFIG.github.footnotes),
      emoji: readBool(g.emoji, DEFAULT_CONFIG.github.emoji),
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
    compat: {
      mpeDom: readBool(c.mpeDom, DEFAULT_CONFIG.compat.mpeDom),
    },
  };
}

/**
 * Reads `markdownPreviewKit.*` configuration from VS Code for an optional resource scope.
 */
export function getMarkdownPreviewKitConfig(
  vscodeApi: typeof vscode,
  scope?: vscode.ConfigurationScope,
): MarkdownPreviewKitConfig {
  const cfg = vscodeApi.workspace.getConfiguration('markdownPreviewKit', scope);
  return normalizeMarkdownPreviewKitConfig({
    plantuml: {
      enabled: cfg.get('plantuml.enabled'),
      fenceLanguages: cfg.get('plantuml.fenceLanguages'),
      maxSvgSize: cfg.get('plantuml.maxSvgSize'),
      defaultTheme: cfg.get('plantuml.defaultTheme'),
      autoDarkMode: cfg.get('plantuml.autoDarkMode'),
      maxHeight: cfg.get('plantuml.maxHeight'),
      enableLocalIncludes: cfg.get('plantuml.enableLocalIncludes'),
      includeMaxDepth: cfg.get('plantuml.includeMaxDepth'),
      fitMode: cfg.get('plantuml.fitMode'),
    },
    github: {
      alerts: cfg.get('github.alerts'),
      taskLists: cfg.get('github.taskLists'),
      footnotes: cfg.get('github.footnotes'),
      emoji: cfg.get('github.emoji'),
    },
    export: {
      rawHtml: cfg.get('export.rawHtml'),
      maxWidth: cfg.get('export.maxWidth'),
      theme: cfg.get('export.theme'),
    },
    compat: {
      mpeDom: cfg.get('compat.mpeDom'),
    },
  });
}

function readPositiveNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

/**
 * Reads VS Code's standard `markdown.preview.*` and `markdown.styles` settings
 * so preview and export share typography and Markdown-it options.
 */
export function getMarkdownPreviewSettings(
  vscodeApi: typeof vscode,
  scope?: vscode.ConfigurationScope,
): MarkdownPreviewSettings {
  const cfg = vscodeApi.workspace.getConfiguration('markdown', scope);
  const rawStyles = cfg.get<unknown>('styles');
  const styles = Array.isArray(rawStyles)
    ? rawStyles.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];

  return {
    breaks: readBool(cfg.get('preview.breaks'), DEFAULT_MARKDOWN_PREVIEW_SETTINGS.breaks),
    linkify: readBool(cfg.get('preview.linkify'), DEFAULT_MARKDOWN_PREVIEW_SETTINGS.linkify),
    typographer: readBool(
      cfg.get('preview.typographer'),
      DEFAULT_MARKDOWN_PREVIEW_SETTINGS.typographer,
    ),
    fontFamily:
      typeof cfg.get('preview.fontFamily') === 'string' &&
      (cfg.get('preview.fontFamily') as string).trim().length > 0
        ? (cfg.get('preview.fontFamily') as string).trim()
        : DEFAULT_MARKDOWN_PREVIEW_SETTINGS.fontFamily,
    fontSize: readPositiveNumber(
      cfg.get('preview.fontSize'),
      DEFAULT_MARKDOWN_PREVIEW_SETTINGS.fontSize,
    ),
    lineHeight: readPositiveNumber(
      cfg.get('preview.lineHeight'),
      DEFAULT_MARKDOWN_PREVIEW_SETTINGS.lineHeight,
    ),
    frontMatter: readEnum(
      cfg.get('preview.frontMatter'),
      ['hide', 'codeBlock', 'table'] as const,
      DEFAULT_MARKDOWN_PREVIEW_SETTINGS.frontMatter,
    ),
    styles,
  };
}
