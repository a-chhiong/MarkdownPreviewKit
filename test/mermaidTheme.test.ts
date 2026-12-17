// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeMarkdownPreviewKitConfig } from '../src/shared/config';
import { resolveMermaidThemeForExport } from '../src/webview/mermaid/theme';
import {
  DEFAULT_MERMAID_PREVIEW_SETTINGS,
  normalizeMermaidPreviewSettings,
  resolveMermaidThemeForMode,
} from '../src/shared/mermaid/theme';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.className = '';
  document.body.innerHTML = '';
});

describe('mermaid preview settings', () => {
  it('normalizes invalid values to the vscode-derived theme defaults', () => {
    expect(DEFAULT_MERMAID_PREVIEW_SETTINGS).toEqual({
      lightModeTheme: 'vscode',
      darkModeTheme: 'vscode',
    });
    expect(
      normalizeMermaidPreviewSettings({
        lightModeTheme: 'forest',
        darkModeTheme: 'neo',
      }),
    ).toEqual({ lightModeTheme: 'forest', darkModeTheme: 'vscode' });
    expect(normalizeMermaidPreviewSettings({})).toEqual(DEFAULT_MERMAID_PREVIEW_SETTINGS);
  });

  it('resolves the theme for light and dark preview mode', () => {
    const settings = { lightModeTheme: 'default', darkModeTheme: 'dark' } as const;
    expect(resolveMermaidThemeForMode(settings, 'light')).toBe('default');
    expect(resolveMermaidThemeForMode(settings, 'dark')).toBe('dark');
  });

  it('normalizes Mermaid settings from markdownPreviewKit configuration', () => {
    const config = normalizeMarkdownPreviewKitConfig({
      mermaid: {
        enabled: false,
        lightModeTheme: 'neutral',
        darkModeTheme: 'forest',
        fitMode: 'stretch',
        enableLocalIncludes: false,
        includeMaxDepth: 99,
      },
    });
    expect(config.mermaid).toEqual({
      enabled: false,
      lightModeTheme: 'neutral',
      darkModeTheme: 'forest',
      fitMode: 'stretch',
      enableLocalIncludes: false,
      includeMaxDepth: 20,
    });

    const defaults = normalizeMarkdownPreviewKitConfig({});
    expect(defaults.mermaid).toEqual({
      enabled: true,
      lightModeTheme: 'vscode',
      darkModeTheme: 'vscode',
      fitMode: 'actual',
      enableLocalIncludes: true,
      includeMaxDepth: 10,
    });
  });
});

describe('resolveMermaidThemeForExport', () => {
  it('passes built-in Mermaid themes through unchanged', () => {
    document.body.className = 'vscode-light';
    expect(resolveMermaidThemeForExport('forest', 'dark', document)).toEqual({
      theme: 'forest',
      themeVariables: {},
    });
    expect(resolveMermaidThemeForExport('neutral', 'light', document)).toEqual({
      theme: 'neutral',
      themeVariables: {},
    });
  });

  it('falls back to default/dark for the vscode theme when mode or variables are unavailable', () => {
    document.body.className = 'vscode-light';
    expect(resolveMermaidThemeForExport('vscode', 'dark', document)).toEqual({
      theme: 'dark',
      themeVariables: {},
    });
    expect(resolveMermaidThemeForExport('vscode', 'light', document)).toEqual({
      theme: 'default',
      themeVariables: {},
    });
  });

  it('derives a base theme from VS Code color variables when the export mode matches', () => {
    document.body.className = 'vscode-dark';
    const rgbByVar: Record<string, string> = {
      '--vscode-editor-background': 'rgb(30, 30, 30)',
      '--vscode-editor-foreground': 'rgb(212, 212, 212)',
      '--vscode-editorWidget-background': 'rgb(37, 37, 38)',
      '--vscode-charts-blue': 'rgb(0, 120, 215)',
      '--vscode-charts-green': 'rgb(137, 209, 133)',
    };
    const cssVariables: Record<string, string> = {
      '--vscode-editor-background': '#1e1e1e',
      '--vscode-editor-foreground': '#d4d4d4',
      '--vscode-editorWidget-background': '#252526',
      '--vscode-charts-blue': '#0078d7',
      '--vscode-charts-green': '#89d185',
      '--vscode-font-family': 'Segoe UI',
      '--vscode-font-size': '13px',
    };
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
      if (el === document.documentElement) {
        return {
          getPropertyValue: (name: string) => cssVariables[name] ?? '',
        } as CSSStyleDeclaration;
      }
      const match = /var\((--[^)]+)\)/.exec((el as HTMLElement).style.color);
      return {
        color: match?.[1] ? (rgbByVar[match[1]] ?? '') : '',
      } as CSSStyleDeclaration;
    });

    const resolved = resolveMermaidThemeForExport('vscode', 'dark', document);
    expect(resolved.theme).toBe('base');
    expect(resolved.themeVariables).toMatchObject({
      darkMode: true,
      background: '#1e1e1e',
      textColor: '#d4d4d4',
      lineColor: '#d4d4d4',
      primaryColor: '#252526',
      mainBkg: '#252526',
      pie1: '#0078d7',
      pie2: '#89d185',
      cScale0: '#0078d7',
      cScale1: '#89d185',
      fontFamily: 'Segoe UI',
      fontSize: '13px',
    });
  });
});
