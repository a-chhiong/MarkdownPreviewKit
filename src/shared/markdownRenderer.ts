import MarkdownIt from 'markdown-it';
import type { MarkdownIt as MarkdownItInstance } from 'markdown-it';
import type * as vscode from 'vscode';
import type { GithubMarkdownSettings, PlantUmlSettings } from '../config';
import { applyGithubMarkdownPlugin } from '../github/markdownPlugin';
import { applyMermaidIncludePlugin } from '../mermaid/markdownPlugin';
import {
  applyPlantUmlPlugin,
  type PlantUmlBlockPayload,
} from '../plantuml/markdownPlugin';
import { applyDiffPlugin } from './diffPlugin';
import { applyHeadingAnchorsPlugin } from './headingAnchors';
import { applyTableWrapperPlugin } from './tablePlugin';

export interface SharedMarkdownOptions {
  readonly getGithubSettings: (docUri?: vscode.Uri) => GithubMarkdownSettings;
  readonly getPlantUmlSettings: (docUri?: vscode.Uri) => PlantUmlSettings;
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
    applyTableWrapperPlugin(md);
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

  if (options.mermaidIncludes !== false) {
    applyMermaidIncludePlugin(md, {
      getAllowedRoot: (docUri) => options.getAllowedRoot?.(docUri),
      onDocumentIncludes: options.onMermaidIncludes
        ? (docUri, watchedPaths) => options.onMermaidIncludes?.(docUri, watchedPaths)
        : undefined,
    });
  }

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
