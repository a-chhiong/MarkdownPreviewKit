import type { MarkdownIt } from 'markdown-it';
import type * as vscode from 'vscode';
import { expandMermaidIncludes } from './includeResolver';

export interface MermaidIncludeDeps {
  readonly getAllowedRoot: (docUri: vscode.Uri) => string | undefined;
  readonly onDocumentIncludes?: (docUri: string, watchedPaths: string[]) => void;
}

interface MarkdownEnvLike {
  currentDocument?: vscode.Uri | { scheme?: string; fsPath?: string; toString(): string };
}

type ParseEnv = Parameters<MarkdownIt['parse']>[1];

/**
 * Expands `!include` directives inside `mermaid` fences before markdown-it
 * tokenizes the document, so both the built-in preview's Mermaid renderer and
 * the HTML exporter see the merged diagram source.
 */
export function applyMermaidIncludePlugin(
  md: MarkdownIt,
  deps: MermaidIncludeDeps,
): MarkdownIt {
  const originalParse = md.parse.bind(md);

  md.parse = ((src: string, env: ParseEnv) => {
    if (!src.includes('!include')) {
      return originalParse(src, env);
    }

    const docUri = (env as MarkdownEnvLike | undefined)?.currentDocument;
    if (!docUri || docUri.scheme !== 'file' || !docUri.fsPath) {
      return originalParse(src, env);
    }

    const result = expandMermaidIncludes(src, {
      documentPath: docUri.fsPath,
      allowedRoot: deps.getAllowedRoot(docUri as vscode.Uri),
    });

    if (result.includedPaths.length > 0) {
      deps.onDocumentIncludes?.(docUri.toString(), [...result.includedPaths]);
    }

    return originalParse(result.markdown, env);
  }) as typeof md.parse;

  return md;
}
