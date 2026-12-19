import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type * as vscode from 'vscode';
import { getMarkdownPreviewKitConfig, getMarkdownPreviewSettings } from '../config';
import type {
  ExportRawHtmlMode,
  ExportTheme,
  MarkdownPreviewSettings,
} from '../../shared/config';
import { expandMermaidIncludes, type MermaidIncludeResult } from '../features/mermaid/includeResolver';
import { isPathInsideRoot } from '../features/plantuml/includeResolver';
import { resolveMermaidThemeForMode } from '../../shared/mermaid/theme';
import { sanitizeCssText } from '../../shared/sanitization/cssSafety';
import {
  buildExportHtml,
  collectImageSources,
  renderMarkdownForExport,
  replaceMermaidPlaceholders,
  replacePlantUmlPlaceholders,
  type ExportMarkdownPlan,
  type ExportUserStyle,
  type HtmlExportMode,
} from './htmlDocumentBuilder';
import { getMarkdownPreviewTabInput, isUriLike } from './exportTarget';
import { createLocalImageInliner, type ExportImageResolution } from './localImageInliner';
import {
  getDefaultExportUri,
  PlantUmlBatchRenderer,
  type CombinedRenderResult,
} from './plantumlBatchRenderer';
import { fetchRemoteImages, isRemoteImageSource } from './remoteImageFetcher';

export const EXPORT_HTML_COMMAND = 'markdownPreviewKit.markdown.exportHtml';
export const EXPORT_HTML_OFFLINE_COMMAND = 'markdownPreviewKit.markdown.exportHtmlOffline';
export const EXPORT_HTML_CDN_COMMAND = 'markdownPreviewKit.markdown.exportHtmlCdn';

const MAX_USER_CSS_BYTES = 512 * 1024;
const previewCssCache = new Map<string, string>();

interface ExportModeItem extends vscode.QuickPickItem {
  readonly mode: HtmlExportMode;
}

const EXPORT_MODE_ITEMS: readonly ExportModeItem[] = [
  {
    label: '$(file-code) Offline (self-contained)',
    description: 'Recommended',
    detail:
      'Inlines the stylesheet, PlantUML/Mermaid SVGs, and local/remote images. The exported file needs no network.',
    mode: 'offline',
  },
  {
    label: '$(globe) CDN Hosted',
    description: 'Requires internet',
    detail:
      'Loads pinned, SRI-verified CDN assets for math and syntax highlighting. Diagrams, author CSS, and images are embedded.',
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
  const key = extensionUri.fsPath;
  const cached = previewCssCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  try {
    const css = fs.readFileSync(
      path.join(extensionUri.fsPath, 'dist', 'preview.css'),
      'utf8',
    );
    previewCssCache.set(key, css);
    return css;
  } catch {
    previewCssCache.set(key, '');
    return '';
  }
}

function collectUserStyles(
  doc: vscode.TextDocument,
  allowedRoot: string | undefined,
  preview: MarkdownPreviewSettings,
): { styles: ExportUserStyle[]; warnings: string[] } {
  const styles: ExportUserStyle[] = [];
  const warnings: string[] = [];
  if (doc.uri.scheme !== 'file' || preview.styles.length === 0) {
    return { styles, warnings };
  }

  const root = allowedRoot ?? path.dirname(doc.uri.fsPath);
  let canonicalRoot: string;
  try {
    canonicalRoot = fs.realpathSync(root);
  } catch {
    canonicalRoot = path.resolve(root);
  }

  for (const rawEntry of preview.styles) {
    const entry = rawEntry.trim();
    if (entry.length === 0) {
      continue;
    }

    if (/^[a-z][a-z0-9+.-]*:/i.test(entry)) {
      warnings.push(
        /^https?:/i.test(entry)
          ? `Remote markdown.styles entry skipped for offline export: ${entry}`
          : `Unsupported markdown.styles entry skipped: ${entry}`,
      );
      continue;
    }

    const candidates = path.isAbsolute(entry)
      ? [entry]
      : [
          path.resolve(root, entry),
          path.resolve(path.dirname(doc.uri.fsPath), entry),
        ];
    let canonical: string | undefined;
    for (const candidate of candidates) {
      try {
        canonical = fs.realpathSync(candidate);
        break;
      } catch {
        // Try the next base directory.
      }
    }
    if (!canonical) {
      warnings.push(`markdown.styles file not found: ${entry}`);
      continue;
    }

    if (!isPathInsideRoot(canonicalRoot, canonical)) {
      warnings.push(`markdown.styles entry is outside the workspace: ${entry}`);
      continue;
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(canonical);
    } catch {
      warnings.push(`markdown.styles file could not be read: ${entry}`);
      continue;
    }
    if (!stat.isFile() || stat.size > MAX_USER_CSS_BYTES) {
      warnings.push(`markdown.styles entry skipped (not a file or larger than 512 KiB): ${entry}`);
      continue;
    }

    let css: string;
    try {
      css = fs.readFileSync(canonical, 'utf8');
    } catch {
      warnings.push(`markdown.styles file could not be read: ${entry}`);
      continue;
    }

    const sanitized = sanitizeCssText(css);
    if (!sanitized.safe) {
      warnings.push(`markdown.styles entry skipped because it contains unsafe CSS: ${entry}`);
      continue;
    }

    styles.push({ source: path.basename(canonical), css: sanitized.css });
  }

  return { styles, warnings };
}

function resolveExportTheme(
  vscodeApi: typeof vscode,
  theme: ExportTheme,
): 'light' | 'dark' {
  if (theme !== 'auto') {
    return theme;
  }
  const kind = vscodeApi.window.activeColorTheme?.kind;
  // ColorThemeKind.Dark = 2, HighContrast = 3.
  return kind === 2 || kind === 3 ? 'dark' : 'light';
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

  // Ask where to save before starting any expensive rendering. If the user
  // cancels, no export worker panel is ever created.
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

  const config = getMarkdownPreviewKitConfig(vscodeApi, doc.uri);
  const preview = getMarkdownPreviewSettings(vscodeApi, doc.uri);
  const allowedRoot = resolveAllowedRoot(vscodeApi, doc.uri);
  const sourceMarkdown = doc.getText();
  const mermaidIncludes: MermaidIncludeResult =
    doc.uri.scheme === 'file'
      ? expandMermaidIncludes(sourceMarkdown, {
          documentPath: doc.uri.fsPath,
          allowedRoot,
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

  const userStyles = collectUserStyles(doc, allowedRoot, preview);
  const exportTheme = resolveExportTheme(vscodeApi, config.export.theme);
  const mermaidTheme = resolveMermaidThemeForMode(config.mermaid, exportTheme);

  const renderPlan = (rawHtml: ExportRawHtmlMode): ExportMarkdownPlan =>
    renderMarkdownForExport({
      mode,
      markdown,
      document: {
        scheme: doc.uri.scheme,
        fsPath: doc.uri.fsPath,
        uriString: doc.uri.toString(),
      },
      allowedRoot,
      plantuml: config.plantuml,
      mermaid: config.mermaid,
      github: config.github,
      table: config.table,
      preview,
      rawHtml,
      inlineImage,
    });

  let plan = renderPlan(config.export.rawHtml);
  let sanitizeRequested = config.export.rawHtml === 'sanitize' && plan.hasRawHtml;
  const needsWorker =
    plan.blocks.length > 0 || plan.mermaidBlocks.length > 0 || sanitizeRequested;

  let combined: CombinedRenderResult | undefined;
  if (needsWorker) {
    try {
      combined = await vscodeApi.window.withProgress(
        {
          location: vscodeApi.ProgressLocation.Notification,
          title:
            mode === 'offline'
              ? 'Exporting Markdown HTML (Offline)'
              : 'Exporting Markdown HTML (CDN Hosted)',
          cancellable: true,
        },
        async (_progress, token) =>
          batchRenderer.renderAll(plan.blocks, plan.mermaidBlocks, {
            cancellationToken: token,
            themeMode: exportTheme,
            mermaidTheme,
            ...(sanitizeRequested ? { html: plan.html } : {}),
          }),
      );
    } catch (err) {
      if (isCancellationError(err)) {
        return;
      }
      const message = getErrorMessage(err);
      void vscodeApi.window.showWarningMessage(
        `Diagram rendering failed; exporting with error cards instead. ${message}`,
      );
      if (sanitizeRequested) {
        plan = renderPlan('escape');
        sanitizeRequested = false;
      }
      combined = {
        plantuml: plan.blocks.map(() => ({ error: message })),
        mermaid: plan.mermaidBlocks.map(() => ({ error: message })),
      };
    }
  }

  if (sanitizeRequested && combined?.html === undefined) {
    const message = combined?.error ?? 'Author HTML sanitization failed.';
    void vscodeApi.window.showWarningMessage(
      `Raw HTML could not be sanitized; exporting with HTML escaped instead. ${message}`,
    );
    plan = renderPlan('escape');
    sanitizeRequested = false;
  }

  const rendered = combined?.plantuml ?? [];
  const mermaidRendered = combined?.mermaid ?? [];
  const bodySource = combined?.html ?? plan.html;
  const bodyHtml = replaceMermaidPlaceholders(
    replacePlantUmlPlaceholders(bodySource, rendered, config.plantuml.fitMode),
    mermaidRendered,
    config.mermaid.fitMode,
  );
  const html = buildExportHtml({
    mode,
    title: getDocumentTitle(doc),
    bodyHtml,
    previewCss: readPreviewCss(deps.extensionUri),
    nonce: crypto.randomBytes(16).toString('base64'),
    authorStyles: combined?.styles,
    userStyles: userStyles.styles,
    maxWidth: config.export.maxWidth,
    fontFamily: preview.fontFamily,
    fontSize: preview.fontSize,
    lineHeight: preview.lineHeight,
    theme: exportTheme,
  });

  try {
    await vscodeApi.workspace.fs.writeFile(targetUri, Buffer.from(html, 'utf8'));
  } catch (err) {
    void vscodeApi.window.showErrorMessage(
      `Failed to write exported HTML: ${getErrorMessage(err)}`,
    );
    return;
  }

  const exportWarnings = [
    ...mermaidIncludes.warnings,
    ...plan.imageWarnings,
    ...userStyles.warnings,
    ...(combined?.warnings ?? []),
  ];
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
