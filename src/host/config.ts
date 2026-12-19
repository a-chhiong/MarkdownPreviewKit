import type * as vscode from 'vscode';
import {
  DEFAULT_MARKDOWN_PREVIEW_SETTINGS,
  normalizeMarkdownPreviewKitConfig,
  type MarkdownPreviewKitConfig,
  type MarkdownPreviewSettings,
} from '../shared/config';

export * from '../shared/config';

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

function readPositiveNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback;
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
      maxSvgSize: cfg.get('plantuml.maxSvgSize'),
      defaultTheme: cfg.get('plantuml.defaultTheme'),
      autoDarkMode: cfg.get('plantuml.autoDarkMode'),
      maxHeight: cfg.get('plantuml.maxHeight'),
      enableLocalIncludes: cfg.get('plantuml.enableLocalIncludes'),
      includeMaxDepth: cfg.get('plantuml.includeMaxDepth'),
      fitMode: cfg.get('plantuml.fitMode'),
    },
    mermaid: {
      enabled: cfg.get('mermaid.enabled'),
      lightModeTheme: cfg.get('mermaid.lightModeTheme'),
      darkModeTheme: cfg.get('mermaid.darkModeTheme'),
      fitMode: cfg.get('mermaid.fitMode'),
      enableLocalIncludes: cfg.get('mermaid.enableLocalIncludes'),
      includeMaxDepth: cfg.get('mermaid.includeMaxDepth'),
    },
    github: {
      alerts: cfg.get('github.alerts'),
      taskLists: cfg.get('github.taskLists'),
      footnotes: cfg.get('github.footnotes'),
      emoji: cfg.get('github.emoji'),
    },
    table: {
      style: cfg.get('table.style'),
    },
    export: {
      rawHtml: cfg.get('export.rawHtml'),
      maxWidth: cfg.get('export.maxWidth'),
      theme: cfg.get('export.theme'),
    },
  });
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
