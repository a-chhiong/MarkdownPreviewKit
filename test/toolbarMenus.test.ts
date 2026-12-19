import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

interface MenuItem {
  command?: string;
  when?: string;
  group?: string;
}

const packageJson = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '..', 'package.json'), 'utf8'),
) as {
  contributes: {
    commands: Array<{ command: string }>;
    menus: { 'editor/title': MenuItem[] };
    configuration: {
      properties: Record<string, { default?: unknown; enum?: unknown[] }>;
    };
    configurationDefaults: Record<string, unknown>;
  };
};

describe('editor title menus', () => {
  const titleMenus = packageJson.contributes.menus['editor/title'];

  it('leaves Markdown source navigation to VS Code built-ins', () => {
    const sourceItems = titleMenus.filter(
      (item) =>
        item.command?.startsWith('markdownPreviewKit.markdown.') &&
        item.when?.includes('editorLangId'),
    );
    expect(sourceItems).toHaveLength(0);
  });

  it('adds only the export action in Markdown preview contexts', () => {
    const previewItems = titleMenus.filter(
      (item) =>
        item.command?.startsWith('markdownPreviewKit.markdown.') &&
        (item.when?.includes('activeWebviewPanelId ==') ||
          item.when?.includes('activeCustomEditorId ==')),
    );
    expect(previewItems.map((item) => item.command)).toEqual([
      'markdownPreviewKit.markdown.exportHtml',
    ]);
    expect(previewItems[0]?.when).toContain('vscode.markdown.editor');
  });

  it('does not reinvent Markdown navigation commands and keeps safe defaults', () => {
    const commands = packageJson.contributes.commands.map((command) => command.command);
    expect(commands).not.toContain('markdownPreviewKit.markdown.showPreview');
    expect(commands).not.toContain('markdownPreviewKit.markdown.showSource');
    expect(commands).toContain('markdownPreviewKit.markdown.exportHtml');
    const properties = packageJson.contributes.configuration.properties;
    expect(properties['markdownPreviewKit.export.rawHtml']?.default).toBe('sanitize');
    expect(properties['markdownPreviewKit.export.theme']?.default).toBe('light');
    expect(properties['markdownPreviewKit.plantuml.fitMode']?.default).toBe('actual');
    expect(properties['markdownPreviewKit.table.style']?.default).toBe('unified');
    expect(properties['markdownPreviewKit.table.style']?.enum).toEqual([
      'unified',
      'github',
      'striped',
      'bordered',
      'minimal',
    ]);
    expect(packageJson.contributes.configurationDefaults['markdown.preview.breaks']).toBe(
      true,
    );
  });
});
