import type { ExportImageResolution } from './localImageInliner';

export interface RemoteImageFetchOptions {
  /** Per-image limit. Defaults to 10 MiB. */
  readonly maxImageBytes?: number;
  /** Total embedded-image budget. Defaults to 25 MiB. */
  readonly maxTotalBytes?: number;
  /** Per-request timeout. Defaults to 15 seconds. */
  readonly timeoutMs?: number;
  /** Aborts all pending requests when the export is cancelled. */
  readonly signal?: AbortSignal;
  /** Test seam. */
  readonly fetchImpl?: typeof fetch;
}

const DEFAULT_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const DEFAULT_MAX_TOTAL_BYTES = 25 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_REMOTE_IMAGES = 100;
const MAX_CONCURRENCY = 4;

const ALLOWED_CONTENT_TYPES: ReadonlyMap<string, string> = new Map([
  ['image/png', 'image/png'],
  ['image/jpeg', 'image/jpeg'],
  ['image/jpg', 'image/jpeg'],
  ['image/gif', 'image/gif'],
  ['image/webp', 'image/webp'],
  ['image/svg+xml', 'image/svg+xml'],
  ['image/avif', 'image/avif'],
  ['image/bmp', 'image/bmp'],
]);

export function isRemoteImageSource(src: string): boolean {
  return /^https?:\/\//i.test(src);
}

/**
 * Blocks loopback, private, and link-local hosts so a document cannot use the
 * exporter to probe the local network. This is a best-effort guard; it cannot
 * defeat DNS rebinding.
 */
export function isBlockedRemoteHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    return true;
  }
  if (host === '::1' || host === '::' || host === '0.0.0.0') {
    return true;
  }
  // IPv6 unique-local (fc00::/7) and link-local (fe80::/10).
  if (
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe8') ||
    host.startsWith('fe9') ||
    host.startsWith('fea') ||
    host.startsWith('feb')
  ) {
    return true;
  }
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!v4) {
    return false;
  }
  const first = Number(v4[1]);
  const second = Number(v4[2]);
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    (first === 169 && second === 254) ||
    (first === 192 && second === 168) ||
    (first === 172 && second >= 16 && second <= 31)
  );
}

function formatBytes(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
    : `${Math.max(1, Math.ceil(bytes / 1024))} KiB`;
}

/**
 * Downloads remote Markdown images and returns `data:` URIs keyed by their
 * original source, so an exported HTML file can embed them instead of linking
 * to the network.
 */
export async function fetchRemoteImages(
  sources: readonly string[],
  options: RemoteImageFetchOptions = {},
): Promise<Map<string, ExportImageResolution>> {
  const maxImageBytes = options.maxImageBytes ?? DEFAULT_MAX_IMAGE_BYTES;
  const maxTotalBytes = options.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? fetch;

  const unique = [...new Set(sources)];
  const results = new Map<string, ExportImageResolution>();
  let totalBytes = 0;

  const fetchOne = async (src: string): Promise<void> => {
    let url: URL;
    try {
      url = new URL(src);
    } catch {
      results.set(src, { warning: `Skipped "${src}": invalid URL.` });
      return;
    }

    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      url.username !== '' ||
      url.password !== ''
    ) {
      results.set(src, { warning: `Skipped "${src}": unsupported remote image URL.` });
      return;
    }
    if (isBlockedRemoteHost(url.hostname)) {
      results.set(src, { warning: `Skipped "${src}": private or local hosts are not fetched.` });
      return;
    }

    const controller = new AbortController();
    const abortFromParent = (): void => controller.abort();
    options.signal?.addEventListener('abort', abortFromParent, { once: true });
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImpl(src, {
        redirect: 'follow',
        signal: controller.signal,
        headers: { accept: 'image/*' },
      });

      if (!response.ok) {
        results.set(src, {
          warning: `Skipped "${src}": the server returned HTTP ${response.status}.`,
        });
        return;
      }

      if (response.url) {
        const finalUrl = new URL(response.url);
        if (isBlockedRemoteHost(finalUrl.hostname)) {
          results.set(src, {
            warning: `Skipped "${src}": redirected to a private or local host.`,
          });
          return;
        }
      }

      const contentType =
        (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
      const mime = ALLOWED_CONTENT_TYPES.get(contentType);
      if (!mime) {
        results.set(src, {
          warning: `Skipped "${src}": unsupported content type "${contentType || 'unknown'}".`,
        });
        return;
      }

      const declared = Number(response.headers.get('content-length') ?? Number.NaN);
      if (Number.isFinite(declared) && declared > maxImageBytes) {
        results.set(src, {
          warning: `Skipped "${src}": ${formatBytes(declared)} exceeds the ${formatBytes(maxImageBytes)} per-image limit.`,
        });
        return;
      }

      const data = Buffer.from(await response.arrayBuffer());
      if (data.byteLength > maxImageBytes) {
        results.set(src, {
          warning: `Skipped "${src}": ${formatBytes(data.byteLength)} exceeds the ${formatBytes(maxImageBytes)} per-image limit.`,
        });
        return;
      }
      if (totalBytes + data.byteLength > maxTotalBytes) {
        results.set(src, {
          warning: `Skipped "${src}": the ${formatBytes(maxTotalBytes)} total embedding budget was reached.`,
        });
        return;
      }

      totalBytes += data.byteLength;
      results.set(src, { dataUri: `data:${mime};base64,${data.toString('base64')}` });
    } catch (err) {
      const reason = options.signal?.aborted
        ? 'the export was cancelled'
        : err instanceof Error
          ? err.message
          : String(err);
      results.set(src, { warning: `Skipped "${src}": ${reason}.` });
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abortFromParent);
    }
  };

  const queue = unique.slice(0, MAX_REMOTE_IMAGES);
  for (const skipped of unique.slice(MAX_REMOTE_IMAGES)) {
    results.set(skipped, {
      warning: `Skipped "${skipped}": more than ${MAX_REMOTE_IMAGES} remote images.`,
    });
  }

  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < queue.length) {
      const src = queue[next];
      next += 1;
      if (src) {
        await fetchOne(src);
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(MAX_CONCURRENCY, queue.length) }, worker),
  );

  return results;
}
