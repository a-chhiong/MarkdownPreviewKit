import * as path from 'node:path';
import type { MarkdownIt } from 'markdown-it';
import * as vscode from 'vscode';
import { getMarkdownPreviewKitConfig, getMarkdownPreviewSettings } from './host/config';
import { registerHtmlExportCommands } from './host/export/exportCommand';
import {
  isMermaidDocument,
  MermaidStandalonePreviewManager,
} from './host/features/mermaid/standalonePreview';
import { ConflictNotifier, SUPPRESSED_CONFLICT_IDS_KEY } from './host/features/plantuml/conflictDetector';
import { createVsCodeWatcherFactory, IncludeWatcherManager } from './host/features/plantuml/includeWatcher';
import { applySharedMarkdownPlugins } from './host/markdown/renderer';
import {
  isPlantUmlDocument,
  PlantUmlStandalonePreviewManager,
} from './host/features/plantuml/standalonePreview';

function refreshMarkdownPreview(): void {
  void vscode.commands.executeCommand('markdown.preview.refresh');
}

export function activate(context: vscode.ExtensionContext): {
  extendMarkdownIt: (md: MarkdownIt) => MarkdownIt;
} {
  let standalonePreview: PlantUmlStandalonePreviewManager | undefined;
  let mermaidStandalonePreview: MermaidStandalonePreviewManager | undefined;

  function refreshAllPreviews(): void {
    refreshMarkdownPreview();
    standalonePreview?.refreshIfOpen();
    mermaidStandalonePreview?.refreshIfOpen();
  }

  const watcherManager = new IncludeWatcherManager(
    createVsCodeWatcherFactory(vscode),
    refreshAllPreviews,
  );
  context.subscriptions.push(watcherManager);

  standalonePreview = new PlantUmlStandalonePreviewManager(
    vscode,
    context.extensionUri,
    watcherManager,
  );
  context.subscriptions.push(standalonePreview);

  mermaidStandalonePreview = new MermaidStandalonePreviewManager(
    vscode,
    context.extensionUri,
    watcherManager,
  );
  context.subscriptions.push(mermaidStandalonePreview);

  // PlantUML and Mermaid each report their own `!include` paths for a document.
  // Merge them so one plugin's sync cannot drop the other's watchers.
  const includeWatcherSources = new Map<
    string,
    { plantuml: readonly string[]; mermaid: readonly string[] }
  >();

  function syncDocumentIncludes(
    docUri: string,
    kind: 'plantuml' | 'mermaid',
    watchedPaths: readonly string[],
  ): void {
    const previous = includeWatcherSources.get(docUri) ?? { plantuml: [], mermaid: [] };
    const next = { ...previous, [kind]: watchedPaths };
    includeWatcherSources.set(docUri, next);
    watcherManager.syncDocumentIncludes(docUri, [
      ...new Set([...next.plantuml, ...next.mermaid]),
    ]);
  }

  context.subscriptions.push(
    vscode.workspace.onDidCloseTextDocument((doc) => {
      const docUri = doc.uri.toString();
      includeWatcherSources.delete(docUri);
      watcherManager.removeDocument(docUri);
    }),
  );

  const conflictNotifier = new ConflictNotifier({
    selfId: context.extension.id,
    isPlantUmlEnabled: () => getMarkdownPreviewKitConfig(vscode).plantuml.enabled,
    getExtensions: () => vscode.extensions.all,
    getSuppressedIds: () => context.globalState.get<string[]>(SUPPRESSED_CONFLICT_IDS_KEY, []),
    setSuppressedIds: (ids) => context.globalState.update(SUPPRESSED_CONFLICT_IDS_KEY, ids),
    showWarningMessage: (message, ...items) =>
      vscode.window.showWarningMessage(message, ...items),
    openExtension: (extensionId) => vscode.commands.executeCommand('extension.open', extensionId),
  });

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('markdownPreviewKit')) {
        refreshAllPreviews();
        if (event.affectsConfiguration('markdownPreviewKit.plantuml.enabled')) {
          void conflictNotifier.checkAndNotify();
        }
      }
    }),
  );

  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument((event) => {
      standalonePreview?.handleDocumentChanged(event.document);
      mermaidStandalonePreview?.handleDocumentChanged(event.document);
    }),
  );

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      standalonePreview?.handleActiveEditorChanged(editor);
      mermaidStandalonePreview?.handleActiveEditorChanged(editor);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('markdownPreviewKit.plantuml.showPreviewToSide', async (resourceUri?: vscode.Uri) => {
      const doc = await resolveTargetPlantUmlDocument(resourceUri);
      if (doc) {
        await standalonePreview?.showPreview(doc, vscode.ViewColumn.Beside);
      }
    }),
    vscode.commands.registerCommand('markdownPreviewKit.plantuml.showPreview', async (resourceUri?: vscode.Uri) => {
      const doc = await resolveTargetPlantUmlDocument(resourceUri);
      if (doc) {
        await standalonePreview?.showPreview(doc, vscode.ViewColumn.Active);
      }
    }),
    vscode.commands.registerCommand('markdownPreviewKit.plantuml.showSource', async () => {
      await standalonePreview?.showSource();
    }),
    vscode.commands.registerCommand('markdownPreviewKit.plantuml.exportSvg', async () => {
      await standalonePreview?.requestExportSvg();
    }),
    vscode.commands.registerCommand('markdownPreviewKit.plantuml.zoomIn', async () => {
      await standalonePreview?.zoomIn();
    }),
    vscode.commands.registerCommand('markdownPreviewKit.plantuml.zoomOut', async () => {
      await standalonePreview?.zoomOut();
    }),
    vscode.commands.registerCommand('markdownPreviewKit.plantuml.resetZoom', async () => {
      await standalonePreview?.resetZoom();
    }),
    vscode.commands.registerCommand('markdownPreviewKit.mermaid.showPreviewToSide', async (resourceUri?: vscode.Uri) => {
      const doc = await resolveTargetMermaidDocument(resourceUri);
      if (doc) {
        await mermaidStandalonePreview?.showPreview(doc, vscode.ViewColumn.Beside);
      }
    }),
    vscode.commands.registerCommand('markdownPreviewKit.mermaid.showPreview', async (resourceUri?: vscode.Uri) => {
      const doc = await resolveTargetMermaidDocument(resourceUri);
      if (doc) {
        await mermaidStandalonePreview?.showPreview(doc, vscode.ViewColumn.Active);
      }
    }),
    vscode.commands.registerCommand('markdownPreviewKit.mermaid.showSource', async () => {
      await mermaidStandalonePreview?.showSource();
    }),
    vscode.commands.registerCommand('markdownPreviewKit.mermaid.exportSvg', async () => {
      await mermaidStandalonePreview?.requestExportSvg();
    }),
    vscode.commands.registerCommand('markdownPreviewKit.mermaid.zoomIn', async () => {
      await mermaidStandalonePreview?.zoomIn();
    }),
    vscode.commands.registerCommand('markdownPreviewKit.mermaid.zoomOut', async () => {
      await mermaidStandalonePreview?.zoomOut();
    }),
    vscode.commands.registerCommand('markdownPreviewKit.mermaid.resetZoom', async () => {
      await mermaidStandalonePreview?.resetZoom();
    }),
  );

  registerHtmlExportCommands(context, {
    vscode,
    extensionUri: context.extensionUri,
  });

  context.subscriptions.push(
    vscode.extensions.onDidChange(() => {
      void conflictNotifier.checkAndNotify();
    }),
  );

  void conflictNotifier.checkAndNotify();

  return {
    extendMarkdownIt(md: MarkdownIt): MarkdownIt {
      const previewSettings = getMarkdownPreviewSettings(vscode);
      md.set({
        linkify: previewSettings.linkify,
        breaks: previewSettings.breaks,
        typographer: previewSettings.typographer,
      });

      applySharedMarkdownPlugins(md, {
        getGithubSettings: (docUri) => getMarkdownPreviewKitConfig(vscode, docUri).github,
        getPlantUmlSettings: (docUri) =>
          getMarkdownPreviewKitConfig(vscode, docUri).plantuml,
        getMermaidSettings: (docUri) =>
          getMarkdownPreviewKitConfig(vscode, docUri).mermaid,
        getTableSettings: (docUri) =>
          getMarkdownPreviewKitConfig(vscode, docUri).table,
        getAllowedRoot: (docUri) => {
          const folder = vscode.workspace.getWorkspaceFolder(docUri);
          return folder ? folder.uri.fsPath : path.dirname(docUri.fsPath);
        },
        onPlantUmlIncludes: (docUri, watchedPaths) => {
          syncDocumentIncludes(docUri, 'plantuml', watchedPaths);
        },
        onMermaidIncludes: (docUri, watchedPaths) => {
          syncDocumentIncludes(docUri, 'mermaid', watchedPaths);
        },
        headingAnchors: false,
        tableWrappers: true,
        mermaidIncludes: true,
      });

      return md;
    },
  };
}

export function deactivate(): void {}

async function resolveTargetPlantUmlDocument(
  resourceUri?: vscode.Uri,
): Promise<vscode.TextDocument | undefined> {
  if (resourceUri) {
    try {
      return await vscode.workspace.openTextDocument(resourceUri);
    } catch {
      return undefined;
    }
  }
  const activeDoc = vscode.window.activeTextEditor?.document;
  if (activeDoc && isPlantUmlDocument(activeDoc)) {
    return activeDoc;
  }
  void vscode.window.showInformationMessage('Open a PlantUML (.puml) file to preview it.');
  return undefined;
}

async function resolveTargetMermaidDocument(
  resourceUri?: vscode.Uri,
): Promise<vscode.TextDocument | undefined> {
  if (resourceUri) {
    try {
      const doc = await vscode.workspace.openTextDocument(resourceUri);
      return isMermaidDocument(doc) ? doc : undefined;
    } catch {
      return undefined;
    }
  }
  const activeDoc = vscode.window.activeTextEditor?.document;
  if (activeDoc && isMermaidDocument(activeDoc)) {
    return activeDoc;
  }
  void vscode.window.showInformationMessage('Open a Mermaid (.mmd) file to preview it.');
  return undefined;
}
