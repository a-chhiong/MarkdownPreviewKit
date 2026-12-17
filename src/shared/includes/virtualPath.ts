export const VIRTUAL_WS_PREFIX = '/__ws__/';

/**
 * Treats both slash styles as path separators. Virtual workspace paths are
 * always POSIX-like, regardless of the host operating system.
 */
export function toVirtualSeparators(value: string): string {
  return value.replace(/\\/g, '/');
}

/**
 * Lexically normalizes an absolute or relative virtual POSIX path.
 *
 * - never percent-encodes the result
 * - preserves Unicode exactly as supplied
 * - collapses '.', '..', and repeated slashes
 * - never escapes above the virtual root
 */
export function normalizeVirtualPath(value: string): string {
  const posix = toVirtualSeparators(value);
  const isAbsolute = posix.startsWith('/');
  const segments: string[] = [];

  for (const segment of posix.split('/')) {
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segment === '..') {
      if (segments.length > 0) {
        segments.pop();
      }
      continue;
    }
    segments.push(segment);
  }

  const joined = segments.join('/');
  return isAbsolute ? `/${joined}` : joined;
}

/**
 * Builds the virtual base directory of a document relative to the workspace
 * root. `relativeDir` is expected to be relative, e.g. `spec/貴賓室人流APP`.
 */
export function toVirtualRootBase(relativeDir: string): string {
  const rel = normalizeVirtualPath(relativeDir).replace(/^\/+|\/+$/g, '');
  return rel ? `${VIRTUAL_WS_PREFIX}${rel}/` : VIRTUAL_WS_PREFIX;
}

/**
 * Resolves an include target against the id of the file that contains it, or
 * against `rootBase` when the include appears in the diagram itself.
 *
 * This deliberately mirrors the engine's documented contract without using
 * `URL`: filesystem-like paths must not be percent-encoded.
 */
export function resolveVirtualPath(
  reqPath: string,
  from: string | null,
  rootBase: string,
): string {
  const target = toVirtualSeparators(reqPath);
  if (target.startsWith('/')) {
    return normalizeVirtualPath(target);
  }

  const fromPath = from === null ? null : toVirtualSeparators(from);
  const baseDir =
    fromPath !== null && fromPath.includes('/')
      ? fromPath.slice(0, fromPath.lastIndexOf('/') + 1)
      : rootBase;
  const baseWithSlash = baseDir.endsWith('/') ? baseDir : `${baseDir}/`;

  return normalizeVirtualPath(`${baseWithSlash}${target}`);
}

/**
 * Comparison key used only after an exact lookup fails. macOS may return NFD
 * paths from realpath; Windows and macOS are case-insensitive by default.
 */
export function virtualPathComparisonKey(
  value: string,
  caseInsensitive: boolean,
): string {
  const nfc = toVirtualSeparators(value).normalize('NFC');
  return caseInsensitive ? nfc.toLowerCase() : nfc;
}
