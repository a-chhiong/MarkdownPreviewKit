import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Result of trying to embed a single Markdown image. */
export interface ExportImageResolution {
  /** `data:` URI to embed, or `undefined` to keep the original source. */
  readonly dataUri?: string;
  /** Why the image could not be embedded. Surfaced to the user after export. */
  readonly warning?: string;
}

export type ExportImageResolver = (src: string) => ExportImageResolution | undefined;

export interface LocalImageInlinerOptions {
  /** Absolute path of the Markdown document being exported. */
  readonly documentPath: string;
  /** When set, images must resolve inside this directory tree. */
  readonly workspaceRoot?: string;
  /** Per-image limit. Defaults to 10 MiB. */
  readonly maxImageBytes?: number;
  /** Total embedded-image budget. Defaults to 25 MiB. */
  readonly maxTotalBytes?: number;
  /** Test seams. */
  readonly readFile?: (filePath: string) => Buffer;
  readonly statFile?: (filePath: string) => { isFile(): boolean; size: number };
}

const DEFAULT_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const DEFAULT_MAX_TOTAL_BYTES = 25 * 1024 * 1024;

const IMAGE_MIME_TYPES: ReadonlyMap<string, string> = new Map([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.svg', 'image/svg+xml'],
]);

const SCHEME_RE = /^([a-z][a-z0-9+.-]*):/i;

function formatBytes(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
    : `${Math.max(1, Math.ceil(bytes / 1024))} KiB`;
}

/**
 * Builds a resolver that turns local Markdown image sources into `data:` URIs
 * so an exported HTML file stays self-contained. Remote URLs, `data:` URIs, and
 * anything that cannot be embedded are left untouched (with a warning).
 */
export function createLocalImageInliner(
  options: LocalImageInlinerOptions,
): ExportImageResolver {
  const maxImageBytes = options.maxImageBytes ?? DEFAULT_MAX_IMAGE_BYTES;
  const maxTotalBytes = options.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
  const readFile = options.readFile ?? ((filePath: string) => fs.readFileSync(filePath));
  const statFile = options.statFile ?? ((filePath: string) => fs.statSync(filePath));

  if (!path.isAbsolute(options.documentPath)) {
    return () => undefined;
  }

  const documentDir = path.dirname(options.documentPath);
  const cache = new Map<string, ExportImageResolution>();
  let totalBytes = 0;

  return (src: string): ExportImageResolution | undefined => {
    if (!src || /^data:/i.test(src)) {
      return undefined;
    }

    // `path.isAbsolute` also keeps Windows drive paths (`C:\...`) from being
    // mistaken for a URL scheme.
    const scheme = path.isAbsolute(src)
      ? undefined
      : SCHEME_RE.exec(src)?.[1]?.toLowerCase();
    if (scheme && scheme !== 'file') {
      // http(s), vscode-*, and other remote/virtual sources stay as authored.
      return undefined;
    }

    let resolvedPath: string;
    try {
      if (scheme === 'file') {
        resolvedPath = fileURLToPath(src);
      } else {
        const decoded = decodeURIComponent(src);
        resolvedPath = path.isAbsolute(decoded)
          ? decoded
          : path.resolve(documentDir, decoded);
      }
    } catch {
      return { warning: `Skipped "${src}": the path could not be resolved.` };
    }

    const cached = cache.get(resolvedPath);
    if (cached) {
      return cached;
    }

    const resolution = inlineImage(resolvedPath, src);
    cache.set(resolvedPath, resolution);
    return resolution;
  };

  function inlineImage(resolvedPath: string, src: string): ExportImageResolution {
    const mime = IMAGE_MIME_TYPES.get(path.extname(resolvedPath).toLowerCase());
    if (!mime) {
      return { warning: `Skipped "${src}": unsupported image type.` };
    }

    if (options.workspaceRoot) {
      const relative = path.relative(options.workspaceRoot, resolvedPath);
      if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
        return { warning: `Skipped "${src}": the file is outside the workspace.` };
      }
    }

    let size: number;
    try {
      const stat = statFile(resolvedPath);
      if (!stat.isFile()) {
        return { warning: `Skipped "${src}": the path is not a file.` };
      }
      size = stat.size;
    } catch {
      return { warning: `Skipped "${src}": the file could not be read.` };
    }

    if (size > maxImageBytes) {
      return {
        warning: `Skipped "${src}": ${formatBytes(size)} exceeds the ${formatBytes(maxImageBytes)} per-image limit.`,
      };
    }
    if (totalBytes + size > maxTotalBytes) {
      return {
        warning: `Skipped "${src}": the ${formatBytes(maxTotalBytes)} total embedding budget was reached.`,
      };
    }

    try {
      const data = readFile(resolvedPath);
      totalBytes += data.byteLength;
      return { dataUri: `data:${mime};base64,${data.toString('base64')}` };
    } catch {
      return { warning: `Skipped "${src}": the file could not be read.` };
    }
  }
}
