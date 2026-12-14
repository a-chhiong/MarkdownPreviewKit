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
    configuration: { properties: Record<string, { default?: unknown }> };
  };
};

describe('editor title menus', () => {
  const titleMenus = packageJson.contributes.menus['editor/title'];

  it('shows preview toggle, not export, for Markdown source editors', () => {
    const sourceItems = titleMenus.filter(
      (item) =>
        item.command?.startsWith('markdownPreviewKit.markdown.') &&
        item.when?.includes('editorLangId'),
    );
    expect(sourceItems).toHaveLength(1);
    expect(sourceItems[0]?.command).toBe('markdownPreviewKit.markdown.togglePreview');
  });

  it('shows source toggle and export in preview contexts', () => {
    const previewItems = titleMenus.filter(
      (item) =>
        item.command?.startsWith('markdownPreviewKit.markdown.') &&
        item.when?.includes('activeWebviewPanelId'),
    );
    expect(previewItems.map((item) => item.command).sort()).toEqual([
      'markdownPreviewKit.markdown.exportHtml',
      'markdownPreviewKit.markdown.togglePreview',
    ]);
    expect(previewItems.every((item) => item.when?.includes('vscode.markdown.editor'))).toBe(
      true,
    );
  });

  it('contributes the toggle command and safe export defaults', () => {
    expect(
      packageJson.contributes.commands.some(
        (command) => command.command === 'markdownPreviewKit.markdown.togglePreview',
      ),
    ).toBe(true);
    const properties = packageJson.contributes.configuration.properties;
    expect(properties['markdownPreviewKit.export.rawHtml']?.default).toBe('sanitize');
    expect(properties['markdownPreviewKit.export.theme']?.default).toBe('light');
    expect(properties['markdownPreviewKit.plantuml.fitMode']?.default).toBe('fit');
  });
});
