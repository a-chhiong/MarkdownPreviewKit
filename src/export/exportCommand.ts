import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type * as vscode from 'vscode';
import { getMarkdownPreviewKitConfig } from '../config';
import { expandMermaidIncludes, type MermaidIncludeResult } from '../mermaid/includeResolver';
import {
  buildExportHtml,
  collectImageSources,
  renderMarkdownForExport,
  replaceMermaidPlaceholders,
  replacePlantUmlPlaceholders,
  type HtmlExportMode,
  type RenderedPlantUmlBlock,
} from './htmlDocumentBuilder';
import { getMarkdownPreviewTabInput, isUriLike } from './exportTarget';
import { createLocalImageInliner, type ExportImageResolution } from './localImageInliner';
import { getDefaultExportUri, PlantUmlBatchRenderer } from './plantumlBatchRenderer';
import { fetchRemoteImages, isRemoteImageSource } from './remoteImageFetcher';

export const EXPORT_HTML_COMMAND = 'markdownPreviewKit.markdown.exportHtml';
export const EXPORT_HTML_OFFLINE_COMMAND = 'markdownPreviewKit.markdown.exportHtmlOffline';
export const EXPORT_HTML_CDN_COMMAND = 'markdownPreviewKit.markdown.exportHtmlCdn';

interface ExportModeItem extends vscode.QuickPickItem {
  readonly mode: HtmlExportMode;
}

const EXPORT_MODE_ITEMS: readonly ExportModeItem[] = [
  {
    label: '$(file-code) Offline (self-contained)',
    description: 'Recommended',
    detail:
      'Inlines the stylesheet, PlantUML SVGs, and local/remote images. The exported file needs no network.',
    mode: 'offline',
  },
  {
    label: '$(globe) CDN Hosted',
    description: 'Requires internet',
    detail:
      'Loads pinned, SRI-verified CDN assets for math, Mermaid, and syntax highlighting. Images are embedded.',
    mode: 'cdn',
  },
];

const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown', '.mdown', '.mkd', '.mdwn']);

export interface HtmlExportDeps {
  readonly vscode: typeof vscode;
  readonly extensionUri: vscode.Uri;
}

function isMarkdownDocument(
  doc: Pick<vscode.TextDocument, 'languageId' | 'fileName'>,
): boolean {
  if (doc.languageId === 'markdown') {
    return true;
  }
  return MARKDOWN_EXTENSIONS.has(path.extname(doc.fileName).toLowerCase());
}

type OpenDocumentResult =
  | { readonly status: 'markdown'; readonly doc: vscode.TextDocument }
  | { readonly status: 'not-markdown' }
  | { readonly status: 'unreadable' };

async function openMarkdownDocument(
  vscodeApi: typeof vscode,
  uri: vscode.Uri,
): Promise<OpenDocumentResult> {
  try {
    const doc = await vscodeApi.workspace.openTextDocument(uri);
    return isMarkdownDocument(doc)
      ? { status: 'markdown', doc }
      : { status: 'not-markdown' };
  } catch {
    return { status: 'unreadable' };
  }
}

async function resolveMarkdownDocument(
  vscodeApi: typeof vscode,
  resourceUri?: vscode.Uri,
  fallbackUri?: vscode.Uri,
): Promise<vscode.TextDocument | undefined> {
  // The editor-title buttons pass the owning tab's resource URI. Treat that as
  // authoritative: a real document that is not Markdown must never fall through
  // to some other Markdown file the user is not looking at.
  if (resourceUri) {
    const result = await openMarkdownDocument(vscodeApi, resourceUri);
    if (result.status === 'markdown') {
      return result.doc;
    }
    if (result.status === 'not-markdown') {
      void vscodeApi.window.showInformationMessage('Select a Markdown file to export as HTML.');
      return undefined;
    }
    // Unreadable URIs (for example a webview resource) are not document hints;
    // continue with the active-editor / preview resolution below.
  }

  const activeDoc = vscodeApi.window.activeTextEditor?.document;
  if (activeDoc && isMarkdownDocument(activeDoc)) {
    return activeDoc;
  }

  // The built-in Markdown preview is a custom editor or webview panel, so there
  // is usually no active text editor. Only trust the active tab when it is that
  // preview; a focused non-Markdown editor should not export a background file.
  const previewTab = getMarkdownPreviewTabInput(
    vscodeApi.window.tabGroups?.activeTabGroup?.activeTab?.input,
  );
  if (previewTab) {
    if (isUriLike(previewTab.uri)) {
      const result = await openMarkdownDocument(vscodeApi, previewTab.uri as vscode.Uri);
      if (result.status === 'markdown') {
        return result.doc;
      }
    }

    // Webview previews have no resource URI. Fall back to a visible source
    // editor, then to the last focused Markdown editor.
    const visibleDoc = vscodeApi.window.visibleTextEditors
      .map((editor) => editor.document)
      .find(isMarkdownDocument);
    if (visibleDoc) {
      return visibleDoc;
    }

    if (fallbackUri) {
      const result = await openMarkdownDocument(vscodeApi, fallbackUri);
      if (result.status === 'markdown') {
        return result.doc;
      }
    }
  }

  void vscodeApi.window.showInformationMessage('Open a Markdown file to export it as HTML.');
  return undefined;
}

function resolveAllowedRoot(
  vscodeApi: typeof vscode,
  documentUri: vscode.Uri,
): string | undefined {
  if (documentUri.scheme !== 'file' || documentUri.fsPath.length === 0) {
    return undefined;
  }
  const folder = vscodeApi.workspace.getWorkspaceFolder(documentUri);
  return folder?.uri.fsPath ?? path.dirname(documentUri.fsPath);
}

function readPreviewCss(extensionUri: vscode.Uri): string {
  if (extensionUri.scheme !== 'file') {
    return '';
  }
  try {
    return fs.readFileSync(path.join(extensionUri.fsPath, 'dist', 'preview.css'), 'utf8');
  } catch {
    return '';
  }
}

function getDocumentTitle(doc: vscode.TextDocument): string {
  const base = path.basename(doc.fileName || doc.uri.fsPath || 'Markdown Export');
  const withoutExtension = base.replace(/\.[^.]+$/, '').trim();
  return withoutExtension.length > 0 ? withoutExtension : 'Markdown Export';
}

function isCancellationError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'CancellationError' || err.name === 'Canceled')
  );
}

function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function exportMarkdownHtml(
  mode: HtmlExportMode,
  deps: HtmlExportDeps,
  batchRenderer: PlantUmlBatchRenderer,
  resourceUri?: vscode.Uri,
  fallbackUri?: vscode.Uri,
): Promise<void> {
  const { vscode: vscodeApi } = deps;
  const doc = await resolveMarkdownDocument(vscodeApi, resourceUri, fallbackUri);
  if (!doc) {
    return;
  }

  const config = getMarkdownPreviewKitConfig(vscodeApi, doc.uri);
  const sourceMarkdown = doc.getText();
  const mermaidIncludes: MermaidIncludeResult =
    doc.uri.scheme === 'file'
      ? expandMermaidIncludes(sourceMarkdown, {
          documentPath: doc.uri.fsPath,
          allowedRoot: resolveAllowedRoot(vscodeApi, doc.uri),
        })
      : { markdown: sourceMarkdown, includedPaths: [], warnings: [] };
  const markdown = mermaidIncludes.markdown;
  const localImage =
    doc.uri.scheme === 'file'
      ? createLocalImageInliner({
          documentPath: doc.uri.fsPath,
          workspaceRoot: vscodeApi.workspace.getWorkspaceFolder(doc.uri)?.uri.fsPath,
        })
      : undefined;

  const remoteSources = collectImageSources(markdown).filter(isRemoteImageSource);
  let remoteImages: ReadonlyMap<string, ExportImageResolution> = new Map();
  if (remoteSources.length > 0) {
    remoteImages = await vscodeApi.window.withProgress(
      {
        location: vscodeApi.ProgressLocation.Notification,
        title: 'Embedding remote images',
        cancellable: true,
      },
      async (_progress, token) => {
        const controller = new AbortController();
        const subscription = token.onCancellationRequested(() => controller.abort());
        try {
          return await fetchRemoteImages(remoteSources, { signal: controller.signal });
        } finally {
          subscription.dispose();
        }
      },
    );
  }

  const inlineImage = (src: string): ExportImageResolution | undefined =>
    remoteImages.get(src) ?? localImage?.(src);

  const plan = renderMarkdownForExport({
    mode,
    markdown,
    document: {
      scheme: doc.uri.scheme,
      fsPath: doc.uri.fsPath,
      uriString: doc.uri.toString(),
    },
    allowedRoot: resolveAllowedRoot(vscodeApi, doc.uri),
    plantuml: config.plantuml,
    github: config.github,
    inlineImage,
  });

  let rendered: RenderedPlantUmlBlock[] = [];
  if (plan.blocks.length > 0) {
    try {
      rendered = await vscodeApi.window.withProgress(
        {
          location: vscodeApi.ProgressLocation.Notification,
          title:
            mode === 'offline'
              ? 'Exporting Markdown HTML (Offline)'
              : 'Exporting Markdown HTML (CDN Hosted)',
          cancellable: true,
        },
        async (_progress, token) =>
          batchRenderer.render(plan.blocks, {
            cancellationToken: token,
            themeMode: 'light',
          }),
      );
    } catch (err) {
      if (isCancellationError(err)) {
        return;
      }
      const message = getErrorMessage(err);
      void vscodeApi.window.showWarningMessage(
        `PlantUML batch rendering failed; exporting with error cards instead. ${message}`,
      );
      rendered = plan.blocks.map(() => ({ error: message }));
    }
  }

  let mermaidRendered: RenderedPlantUmlBlock[] = [];
  if (plan.mermaidBlocks.length > 0) {
    try {
      mermaidRendered = await vscodeApi.window.withProgress(
        {
          location: vscodeApi.ProgressLocation.Notification,
          title: 'Rendering Mermaid diagrams',
          cancellable: true,
        },
        async (_progress, token) =>
          batchRenderer.renderMermaid(plan.mermaidBlocks, {
            cancellationToken: token,
            themeMode: 'light',
          }),
      );
    } catch (err) {
      if (isCancellationError(err)) {
        return;
      }
      const message = getErrorMessage(err);
      void vscodeApi.window.showWarningMessage(
        `Mermaid batch rendering failed; exporting with error cards instead. ${message}`,
      );
      mermaidRendered = plan.mermaidBlocks.map(() => ({ error: message }));
    }
  }

  const bodyHtml = replaceMermaidPlaceholders(
    replacePlantUmlPlaceholders(plan.html, rendered),
    mermaidRendered,
  );
  const html = buildExportHtml({
    mode,
    title: getDocumentTitle(doc),
    bodyHtml,
    previewCss: readPreviewCss(deps.extensionUri),
    nonce: crypto.randomBytes(16).toString('base64'),
  });

  const defaultUri =
    doc.uri.scheme === 'file' || doc.uri.scheme === 'vscode-remote'
      ? getDefaultExportUri(vscodeApi, doc.uri)
      : undefined;

  const targetUri = await vscodeApi.window.showSaveDialog({
    defaultUri,
    filters: { 'HTML Document': ['html', 'htm'] },
    saveLabel: mode === 'offline' ? 'Export Offline HTML' : 'Export CDN HTML',
  });
  if (!targetUri) {
    return;
  }

  try {
    await vscodeApi.workspace.fs.writeFile(targetUri, Buffer.from(html, 'utf8'));
  } catch (err) {
    void vscodeApi.window.showErrorMessage(
      `Failed to write exported HTML: ${getErrorMessage(err)}`,
    );
    return;
  }

  const exportWarnings = [...mermaidIncludes.warnings, ...plan.imageWarnings];
  if (exportWarnings.length > 0) {
    const shown = exportWarnings.slice(0, 3).join(' ');
    const more = exportWarnings.length > 3 ? ` (+${exportWarnings.length - 3} more)` : '';
    void vscodeApi.window.showWarningMessage(
      `Exported HTML, but ${exportWarnings.length} item(s) need attention. ${shown}${more}`,
    );
  }

  void vscodeApi.window.showInformationMessage(
    `Exported Markdown HTML to ${path.basename(targetUri.fsPath)}.`,
  );
}

/**
 * Registers the Markdown HTML export commands: a toolbar picker plus the two
 * direct offline/CDN commands.
 */
export function registerHtmlExportCommands(
  context: vscode.ExtensionContext,
  deps: HtmlExportDeps,
): void {
  const batchRenderer = new PlantUmlBatchRenderer(deps.vscode, deps.extensionUri);
  let lastMarkdownUri: vscode.Uri | undefined;

  const rememberMarkdownEditor = (editor: vscode.TextEditor | undefined): void => {
    if (editor && isMarkdownDocument(editor.document)) {
      lastMarkdownUri = editor.document.uri;
    }
  };
  rememberMarkdownEditor(deps.vscode.window.activeTextEditor);

  const runExport = async (mode: HtmlExportMode, resourceUri?: vscode.Uri): Promise<void> => {
    try {
      await exportMarkdownHtml(mode, deps, batchRenderer, resourceUri, lastMarkdownUri);
    } catch (err) {
      if (!isCancellationError(err)) {
        void deps.vscode.window.showErrorMessage(
          `Failed to export Markdown HTML: ${getErrorMessage(err)}`,
        );
      }
    }
  };

  const pickModeAndExport = async (resourceUri?: vscode.Uri): Promise<void> => {
    const picked = await deps.vscode.window.showQuickPick(EXPORT_MODE_ITEMS, {
      title: 'Export Markdown to HTML',
      placeHolder: 'Choose how to export the Markdown document',
    });
    if (!picked) {
      return;
    }
    await runExport(picked.mode, resourceUri);
  };

  context.subscriptions.push(
    deps.vscode.window.onDidChangeActiveTextEditor(rememberMarkdownEditor),
    deps.vscode.commands.registerCommand(EXPORT_HTML_COMMAND, pickModeAndExport),
    deps.vscode.commands.registerCommand(EXPORT_HTML_OFFLINE_COMMAND, (resourceUri?: vscode.Uri) =>
      runExport('offline', resourceUri),
    ),
    deps.vscode.commands.registerCommand(EXPORT_HTML_CDN_COMMAND, (resourceUri?: vscode.Uri) =>
      runExport('cdn', resourceUri),
    ),
  );
}
