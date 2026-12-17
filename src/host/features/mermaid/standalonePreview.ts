import * as crypto from 'node:crypto';
import * as path from 'node:path';
import type * as vscode from 'vscode';
import { getMarkdownPreviewKitConfig } from '../../config';
import type { IncludeWatcherManager } from '../plantuml/includeWatcher';
import type { MermaidPreviewSettings } from '../../../shared/mermaid/theme';
import { expandMermaidSourceIncludes } from './includeResolver';
import { encodeUtf8Base64 } from './markdownPlugin';

export const MERMAID_STANDALONE_PREVIEW_VIEW_TYPE = 'markdownPreviewKit.mermaidPreview';
export const MERMAID_LANGUAGE_ID = 'mermaid';

const MERMAID_EXTENSIONS = new Set(['.mmd', '.mermaid']);
const LIVE_UPDATE_DEBOUNCE_MS = 250;

export interface MermaidStandaloneBlockPayload {
  readonly sourceBase64: string;
  readonly configBase64: string;
}

export interface MermaidStandaloneHtmlOptions {
  readonly title: string;
  readonly cspSource: string;
  readonly previewCssUri: string;
  readonly mermaidJsUri: string;
  readonly mermaidPreviewJsUri: string;
  readonly nonce: string;
  readonly block: MermaidStandaloneBlockPayload;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isFileDocumentUri(uri: vscode.Uri): boolean {
  return uri.scheme === 'file' && uri.fsPath.length > 0;
}

export function isMermaidDocument(
  doc: Pick<vscode.TextDocument, 'languageId' | 'fileName'>,
): boolean {
  if (doc.languageId === MERMAID_LANGUAGE_ID) {
    return true;
  }
  const ext = path.extname(doc.fileName).toLowerCase();
  return MERMAID_EXTENSIONS.has(ext);
}

/**
 * Builds the Strict-CSP HTML shell for the standalone Mermaid WebviewPanel.
 */
export function buildMermaidStandalonePreviewHtml(
  options: MermaidStandaloneHtmlOptions,
): string {
  const escapedTitle = escapeHtml(options.title);
  const csp = [
    "default-src 'none'",
    `img-src ${options.cspSource} data:`,
    `style-src ${options.cspSource} 'unsafe-inline'`,
    `font-src ${options.cspSource} data:`,
    `script-src 'nonce-${options.nonce}'`,
    "object-src 'none'",
    "base-uri 'none'",
  ].join('; ');

  const block = options.block;
  return `<!DOCTYPE html>
<html lang="en" data-mpk-mode="standalone">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <title>${escapedTitle}</title>
  <link rel="stylesheet" href="${escapeHtml(options.previewCssUri)}" />
</head>
<body data-mpk-mode="standalone">
  <main class="mpk-stage-container" id="mpk-mermaid-standalone-root">
    <div class="mermaid-preview mpk-diagram-card" dir="auto" data-diagram-kind="mermaid" data-source="${escapeHtml(block.sourceBase64)}" data-config="${escapeHtml(block.configBase64)}">Rendering Mermaid…</div>
  </main>
  <script nonce="${escapeHtml(options.nonce)}" src="${escapeHtml(options.mermaidJsUri)}"></script>
  <script nonce="${escapeHtml(options.nonce)}" src="${escapeHtml(options.mermaidPreviewJsUri)}"></script>
</body>
</html>`;
}

function getDocDisplayName(doc: vscode.TextDocument): string {
  const base = path.basename(doc.fileName);
  return base.length > 0 ? base : 'Mermaid Preview';
}

function getWatchKey(uri: vscode.Uri): string {
  return `mermaid-standalone:${uri.toString()}`;
}

/**
 * Manages the reusable standalone Mermaid `.mmd` preview WebviewPanel, live
 * document/include refreshes, and the shared preview theme settings.
 */
export class MermaidStandalonePreviewManager implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private currentDocUri: vscode.Uri | undefined;
  private updateTimer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  public constructor(
    private readonly vscodeApi: typeof vscode,
    private readonly extensionUri: vscode.Uri,
    private readonly watcherManager: IncludeWatcherManager,
  ) {}

  public async showPreview(
    doc: vscode.TextDocument,
    viewColumn: vscode.ViewColumn,
  ): Promise<void> {
    if (this.disposed) {
      return;
    }

    const previousKey = this.currentDocUri ? getWatchKey(this.currentDocUri) : undefined;
    this.currentDocUri = doc.uri;
    if (previousKey && previousKey !== getWatchKey(doc.uri)) {
      this.watcherManager.removeDocument(previousKey);
    }

    const displayName = getDocDisplayName(doc);
    if (!this.panel) {
      const distUri = this.vscodeApi.Uri.joinPath(this.extensionUri, 'dist');
      const panel = this.vscodeApi.window.createWebviewPanel(
        MERMAID_STANDALONE_PREVIEW_VIEW_TYPE,
        `Preview ${displayName}`,
        { viewColumn, preserveFocus: viewColumn === this.vscodeApi.ViewColumn.Beside },
        {
          enableScripts: true,
          retainContextWhenHidden: true,
          localResourceRoots: [distUri],
        },
      );

      panel.iconPath = this.vscodeApi.Uri.joinPath(this.extensionUri, 'assets', 'icon.png');
      panel.onDidDispose(() => this.handlePanelDisposed());
      panel.webview.onDidReceiveMessage((msg) => {
        void this.handleWebviewMessage(msg);
      });

      this.panel = panel;
      const block = this.buildBlockPayload(doc);
      panel.webview.html = buildMermaidStandalonePreviewHtml({
        title: `Preview ${displayName}`,
        cspSource: panel.webview.cspSource,
        previewCssUri: panel.webview
          .asWebviewUri(this.vscodeApi.Uri.joinPath(distUri, 'preview.css'))
          .toString(),
        mermaidJsUri: panel.webview
          .asWebviewUri(this.vscodeApi.Uri.joinPath(distUri, 'mermaid.js'))
          .toString(),
        mermaidPreviewJsUri: panel.webview
          .asWebviewUri(this.vscodeApi.Uri.joinPath(distUri, 'mermaidPreview.js'))
          .toString(),
        nonce: crypto.randomBytes(16).toString('base64'),
        block,
      });
      return;
    }

    this.panel.title = `Preview ${displayName}`;
    this.panel.reveal(viewColumn, viewColumn === this.vscodeApi.ViewColumn.Beside);
    await this.postDiagramUpdate(doc);
  }

  public async showSource(): Promise<void> {
    if (!this.currentDocUri) {
      return;
    }
    const existingEditor = this.vscodeApi.window.visibleTextEditors.find(
      (editor) => editor.document.uri.toString() === this.currentDocUri?.toString(),
    );
    const doc = await this.vscodeApi.workspace.openTextDocument(this.currentDocUri);
    await this.vscodeApi.window.showTextDocument(doc, {
      viewColumn: existingEditor?.viewColumn ?? this.vscodeApi.ViewColumn.One,
      preserveFocus: false,
    });
  }

  public async requestExportSvg(): Promise<void> {
    if (!this.panel) {
      const activeDoc = this.vscodeApi.window.activeTextEditor?.document;
      if (activeDoc && isMermaidDocument(activeDoc)) {
        await this.showPreview(activeDoc, this.vscodeApi.ViewColumn.Beside);
      } else {
        void this.vscodeApi.window.showInformationMessage(
          'Open a Mermaid preview before exporting SVG.',
        );
        return;
      }
    }
    await this.panel?.webview.postMessage({ type: 'requestExportSvg' });
  }

  public async zoomIn(): Promise<void> {
    await this.panel?.webview.postMessage({ type: 'zoom', action: 'in' });
  }

  public async zoomOut(): Promise<void> {
    await this.panel?.webview.postMessage({ type: 'zoom', action: 'out' });
  }

  public async resetZoom(): Promise<void> {
    await this.panel?.webview.postMessage({ type: 'zoom', action: 'reset' });
  }

  public handleDocumentChanged(doc: vscode.TextDocument): void {
    if (!this.panel || !this.currentDocUri) {
      return;
    }
    if (doc.uri.toString() !== this.currentDocUri.toString()) {
      return;
    }
    this.scheduleUpdate(doc);
  }

  public handleActiveEditorChanged(editor: vscode.TextEditor | undefined): void {
    if (!this.panel || !editor || !isMermaidDocument(editor.document)) {
      return;
    }
    if (editor.document.uri.toString() === this.currentDocUri?.toString()) {
      return;
    }
    const prevKey = this.currentDocUri ? getWatchKey(this.currentDocUri) : undefined;
    this.currentDocUri = editor.document.uri;
    if (prevKey) {
      this.watcherManager.removeDocument(prevKey);
    }
    this.panel.title = `Preview ${getDocDisplayName(editor.document)}`;
    void this.postDiagramUpdate(editor.document);
  }

  public refreshIfOpen(): void {
    if (!this.panel || !this.currentDocUri) {
      return;
    }
    const targetUri = this.currentDocUri;
    const openDoc = this.vscodeApi.workspace.textDocuments.find(
      (d) => d.uri.toString() === targetUri.toString(),
    );
    if (openDoc) {
      void this.postDiagramUpdate(openDoc);
      return;
    }
    void this.vscodeApi.workspace.openTextDocument(targetUri).then(
      (doc) => this.postDiagramUpdate(doc),
      () => undefined,
    );
  }

  public dispose(): void {
    this.disposed = true;
    this.clearTimer();
    if (this.currentDocUri) {
      this.watcherManager.removeDocument(getWatchKey(this.currentDocUri));
      this.currentDocUri = undefined;
    }
    this.panel?.dispose();
    this.panel = undefined;
  }

  private scheduleUpdate(doc: vscode.TextDocument): void {
    this.clearTimer();
    this.updateTimer = setTimeout(() => {
      this.updateTimer = undefined;
      if (!this.disposed && this.panel && this.currentDocUri?.toString() === doc.uri.toString()) {
        void this.postDiagramUpdate(doc);
      }
    }, LIVE_UPDATE_DEBOUNCE_MS);
  }

  private clearTimer(): void {
    if (this.updateTimer !== undefined) {
      clearTimeout(this.updateTimer);
      this.updateTimer = undefined;
    }
  }

  private handlePanelDisposed(): void {
    this.clearTimer();
    if (this.currentDocUri) {
      this.watcherManager.removeDocument(getWatchKey(this.currentDocUri));
    }
    this.panel = undefined;
    this.currentDocUri = undefined;
  }

  private async postDiagramUpdate(doc: vscode.TextDocument): Promise<void> {
    if (!this.panel || this.disposed) {
      return;
    }
    const block = this.buildBlockPayload(doc);
    await this.panel.webview.postMessage({
      type: 'updateDiagram',
      blocks: [block],
    });
  }

  private buildBlockPayload(doc: vscode.TextDocument): MermaidStandaloneBlockPayload {
    const settings = getMarkdownPreviewKitConfig(this.vscodeApi, doc.uri).mermaid;
    const config: MermaidPreviewSettings = {
      lightModeTheme: settings.lightModeTheme,
      darkModeTheme: settings.darkModeTheme,
    };
    const configBase64 = encodeUtf8Base64(JSON.stringify(config));

    const isFileDoc = isFileDocumentUri(doc.uri);
    const folder = isFileDoc ? this.vscodeApi.workspace.getWorkspaceFolder(doc.uri) : undefined;
    const allowedRoot = isFileDoc
      ? folder?.uri.fsPath ?? path.dirname(doc.uri.fsPath)
      : undefined;

    let source = doc.getText();
    let includedPaths: readonly string[] = [];
    if (settings.enableLocalIncludes && isFileDoc && allowedRoot) {
      const expanded = expandMermaidSourceIncludes(source, {
        documentPath: doc.uri.fsPath,
        allowedRoot,
        maxDepth: settings.includeMaxDepth,
      });
      source = expanded.markdown;
      includedPaths = expanded.includedPaths;
    }

    if (isFileDoc) {
      this.watcherManager.syncDocumentIncludes(getWatchKey(doc.uri), includedPaths);
    } else {
      this.watcherManager.removeDocument(getWatchKey(doc.uri));
    }

    return {
      sourceBase64: encodeUtf8Base64(source),
      configBase64,
    };
  }

  private async handleWebviewMessage(rawMsg: unknown): Promise<void> {
    if (!rawMsg || typeof rawMsg !== 'object') {
      return;
    }
    const msg = rawMsg as { type?: unknown; svgs?: unknown };
    if (msg.type !== 'exportSvgResult' || !Array.isArray(msg.svgs)) {
      return;
    }
    const svgs = msg.svgs.filter((item): item is string => typeof item === 'string' && item.length > 0);
    if (svgs.length === 0) {
      void this.vscodeApi.window.showInformationMessage(
        'No rendered Mermaid SVG is available to export yet.',
      );
      return;
    }

    let selectedSvg = svgs[0];
    let diagramSuffix = '';
    if (svgs.length > 1) {
      const picks = svgs.map((_, idx) => ({
        label: `Diagram ${idx + 1}`,
        index: idx,
      }));
      const picked = await this.vscodeApi.window.showQuickPick(picks, {
        placeHolder: 'Select which Mermaid diagram to export as SVG',
      });
      if (!picked) {
        return;
      }
      selectedSvg = svgs[picked.index];
      diagramSuffix = `-${picked.index + 1}`;
    }

    if (!selectedSvg) {
      return;
    }

    const baseUri = this.currentDocUri;
    let defaultUri: vscode.Uri | undefined;
    if (baseUri && isFileDocumentUri(baseUri)) {
      const parsed = path.parse(baseUri.fsPath);
      const suggestedPath = path.join(parsed.dir, `${parsed.name}${diagramSuffix}.svg`);
      defaultUri = this.vscodeApi.Uri.file(suggestedPath);
    }

    const targetUri = await this.vscodeApi.window.showSaveDialog({
      defaultUri,
      filters: { 'SVG Image': ['svg'] },
      saveLabel: 'Export SVG',
    });
    if (!targetUri) {
      return;
    }

    const content = Buffer.from(selectedSvg, 'utf8');
    await this.vscodeApi.workspace.fs.writeFile(targetUri, content);
    void this.vscodeApi.window.showInformationMessage(
      `Exported Mermaid SVG to ${path.basename(targetUri.fsPath)}.`,
    );
  }
}
