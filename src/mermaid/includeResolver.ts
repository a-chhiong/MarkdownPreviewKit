import * as fs from 'node:fs';
import * as path from 'node:path';

export interface MermaidIncludeOptions {
  /** Absolute path of the Markdown document being rendered. */
  readonly documentPath: string;
  /** When set, included files must resolve inside this directory tree. */
  readonly allowedRoot?: string;
  /** Maximum include nesting depth. Defaults to 10. */
  readonly maxDepth?: number;
  /** Test seams. */
  readonly readFile?: (filePath: string) => string;
  readonly realpath?: (filePath: string) => string;
}

export interface MermaidIncludeResult {
  readonly markdown: string;
  readonly includedPaths: readonly string[];
  readonly warnings: readonly string[];
}

const INCLUDE_RE = /^\s*!include\s+(.+?)\s*$/;
const FENCE_OPEN_RE = /^\s*(`{3,}|~{3,})(.*)$/;
const MAX_DEFAULT_DEPTH = 10;

/**
 * Expands `!include <file>` directives inside `mermaid` fenced code blocks so a
 * diagram can live in a reusable `.mmd` file. Non-Mermaid fences and the rest
 * of the document are left untouched.
 */
export function expandMermaidIncludes(
  markdown: string,
  options: MermaidIncludeOptions,
): MermaidIncludeResult {
  const includedPaths = new Set<string>();
  const warnings: string[] = [];
  const maxDepth = options.maxDepth ?? MAX_DEFAULT_DEPTH;
  const readFile = options.readFile ?? ((filePath: string) => fs.readFileSync(filePath, 'utf8'));
  const realpath = options.realpath ?? ((filePath: string) => fs.realpathSync(filePath));

  const canonical = (filePath: string): string | undefined => {
    try {
      return realpath(filePath);
    } catch {
      return undefined;
    }
  };

  const root = options.allowedRoot ? canonical(options.allowedRoot) : undefined;

  const resolveTarget = (target: string, fromFile: string): string | undefined => {
    let decoded: string;
    try {
      decoded = decodeURIComponent(target.replace(/^["']|["']$/g, ''));
    } catch {
      warnings.push(`Skipped Mermaid include "${target}": the path could not be decoded.`);
      return undefined;
    }
    const candidate = path.isAbsolute(decoded)
      ? decoded
      : path.resolve(path.dirname(fromFile), decoded);
    const resolved = canonical(candidate);
    if (!resolved) {
      warnings.push(`Skipped Mermaid include "${target}": the file could not be read.`);
      return undefined;
    }
    if (root) {
      const relative = path.relative(root, resolved);
      if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
        warnings.push(`Skipped Mermaid include "${target}": the file is outside the workspace.`);
        return undefined;
      }
    }
    return resolved;
  };

  const active = new Set<string>();

  const expandFile = (filePath: string, depth: number): string => {
    if (depth > maxDepth) {
      warnings.push(`Skipped Mermaid include "${filePath}": nested too deeply.`);
      return '%% !include skipped: nested too deeply';
    }
    if (active.has(filePath)) {
      warnings.push(`Skipped Mermaid include "${filePath}": circular include.`);
      return '%% !include skipped: circular include';
    }

    let content: string;
    try {
      content = readFile(filePath);
    } catch {
      warnings.push(`Skipped Mermaid include "${filePath}": the file could not be read.`);
      return '%% !include skipped: unreadable file';
    }

    active.add(filePath);
    includedPaths.add(filePath);
    const expanded = content
      .split(/\r?\n/)
      .map((line) => {
        const match = INCLUDE_RE.exec(line);
        if (!match?.[1]) {
          return line;
        }
        const target = resolveTarget(match[1], filePath);
        return target ? expandFile(target, depth + 1) : '%% !include skipped';
      })
      .join('\n');
    active.delete(filePath);
    return expanded;
  };

  const output: string[] = [];
  let fence: { readonly char: string; readonly length: number; readonly mermaid: boolean } | undefined;

  for (const line of markdown.split(/\r?\n/)) {
    const open = FENCE_OPEN_RE.exec(line);

    if (!fence) {
      if (open) {
        const marker = open[1] ?? '';
        const info = open[2]?.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
        fence = { char: marker[0] ?? '', length: marker.length, mermaid: info === 'mermaid' };
      }
      output.push(line);
      continue;
    }

    if (
      open &&
      open[1]?.[0] === fence.char &&
      (open[1]?.length ?? 0) >= fence.length &&
      (open[2]?.trim() ?? '') === ''
    ) {
      fence = undefined;
      output.push(line);
      continue;
    }

    if (!fence.mermaid) {
      output.push(line);
      continue;
    }

    const match = INCLUDE_RE.exec(line);
    if (!match?.[1]) {
      output.push(line);
      continue;
    }

    const target = resolveTarget(match[1], options.documentPath);
    output.push(target ? expandFile(target, 1) : '%% !include skipped');
  }

  return {
    markdown: output.join('\n'),
    includedPaths: [...includedPaths],
    warnings,
  };
}
