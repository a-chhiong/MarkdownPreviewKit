import MarkdownIt from 'markdown-it';
import type { MarkdownIt as MarkdownItInstance } from 'markdown-it';
import type * as vscode from 'vscode';
import type {
  GithubMarkdownSettings,
  MermaidSettings,
  PlantUmlSettings,
  TableSettings,
} from '../../shared/config';
import { applyGithubMarkdownPlugin } from '../features/github/markdownPlugin';
import { applyMermaidPlugin } from '../features/mermaid/markdownPlugin';
import {
  applyPlantUmlPlugin,
  type PlantUmlBlockPayload,
} from '../features/plantuml/markdownPlugin';
import { applyDiffPlugin } from '../../shared/markdown/diffPlugin';
import { applyHeadingAnchorsPlugin } from '../../shared/markdown/headingAnchors';
import { applyTableWrapperPlugin } from '../../shared/markdown/tablePlugin';

export interface SharedMarkdownOptions {
  readonly getGithubSettings: (docUri?: vscode.Uri) => GithubMarkdownSettings;
  readonly getPlantUmlSettings: (docUri?: vscode.Uri) => PlantUmlSettings;
  readonly getMermaidSettings: (docUri?: vscode.Uri) => MermaidSettings;
  readonly getTableSettings?: (docUri?: vscode.Uri) => TableSettings;
  readonly getAllowedRoot?: (docUri: vscode.Uri) => string | undefined;
  readonly onPlantUmlIncludes?: (
    docUri: string,
    watchedPaths: readonly string[],
  ) => void;
  readonly onMermaidIncludes?: (
    docUri: string,
    watchedPaths: readonly string[],
  ) => void;
  readonly renderPlantUmlBlock?: (block: PlantUmlBlockPayload) => string;
  /** Export-only: the built-in preview already supplies heading IDs. */
  readonly headingAnchors?: boolean;
  readonly tableWrappers?: boolean;
  readonly mermaidIncludes?: boolean;
}

export interface SharedMarkdownRenderOptions extends SharedMarkdownOptions {
  readonly html?: boolean;
  readonly linkify?: boolean;
  readonly breaks?: boolean;
  readonly typographer?: boolean;
}

/**
 * Applies the shared Markdown pipeline in a fixed, order-sensitive sequence:
 * GitHub extras -> heading anchors -> table wrappers -> PlantUML -> Mermaid.
 */
export function applySharedMarkdownPlugins(
  md: MarkdownItInstance,
  options: SharedMarkdownOptions,
): MarkdownItInstance {
  applyGithubMarkdownPlugin(md, {
    getSettings: (docUri) => options.getGithubSettings(docUri),
  });

  if (options.headingAnchors) {
    applyHeadingAnchorsPlugin(md);
  }

  if (options.tableWrappers !== false) {
    applyTableWrapperPlugin(md, {
      getStyle: (docUri) =>
        options.getTableSettings?.(docUri as vscode.Uri | undefined).style ?? 'unified',
    });
  }

  applyPlantUmlPlugin(md, {
    getSettings: (docUri) => options.getPlantUmlSettings(docUri),
    getAllowedRoot: options.getAllowedRoot,
    onDocumentIncludes: options.onPlantUmlIncludes
      ? (docUri, watchedPaths) => options.onPlantUmlIncludes?.(docUri, watchedPaths)
      : undefined,
    renderBlock: options.renderPlantUmlBlock,
  });

  applyDiffPlugin(md);

  applyMermaidPlugin(md, {
    getSettings: (docUri) => options.getMermaidSettings(docUri),
    getAllowedRoot: (docUri) => options.getAllowedRoot?.(docUri),
    onDocumentIncludes: options.onMermaidIncludes
      ? (docUri, watchedPaths) => options.onMermaidIncludes?.(docUri, watchedPaths)
      : undefined,
    includeDirectives: options.mermaidIncludes !== false,
  });

  return md;
}

/**
 * Creates a MarkdownIt instance configured with the shared pipeline. Used by
 * the HTML exporter; the live preview receives the same plugins through
 * `extendMarkdownIt()`.
 */
export function createSharedMarkdownRenderer(
  options: SharedMarkdownRenderOptions,
): MarkdownItInstance {
  const md = new MarkdownIt({
    html: options.html === true,
    linkify: options.linkify !== false,
    breaks: options.breaks === true,
    typographer: options.typographer === true,
  });
  return applySharedMarkdownPlugins(md, options);
}
