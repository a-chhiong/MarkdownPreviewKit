import { describe, expect, it, vi } from 'vitest';
import { collectImageSources } from '../src/host/export/htmlDocumentBuilder';
import {
  fetchRemoteImages,
  isBlockedRemoteHost,
  isRemoteImageSource,
} from '../src/host/export/remoteImageFetcher';

const PNG_BYTES = Buffer.from('89504e470d0a1a0a', 'hex');
const PNG_DATA_URI = `data:image/png;base64,${PNG_BYTES.toString('base64')}`;

function imageResponse(
  bytes: Buffer = PNG_BYTES,
  contentType = 'image/png',
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(bytes as unknown as BodyInit, {
    status: 200,
    headers: { 'content-type': contentType, ...extraHeaders },
  });
}

describe('isRemoteImageSource', () => {
  it('accepts http and https only', () => {
    expect(isRemoteImageSource('https://example.com/a.png')).toBe(true);
    expect(isRemoteImageSource('http://example.com/a.png')).toBe(true);
    expect(isRemoteImageSource('file:///a.png')).toBe(false);
    expect(isRemoteImageSource('img/a.png')).toBe(false);
    expect(isRemoteImageSource('data:image/png;base64,AAAA')).toBe(false);
  });
});

describe('isBlockedRemoteHost', () => {
  it('blocks loopback, private, and link-local hosts', () => {
    for (const host of [
      'localhost',
      'app.localhost',
      '127.0.0.1',
      '10.1.2.3',
      '192.168.0.5',
      '172.16.4.4',
      '169.254.169.254',
      '0.0.0.0',
      '[::1]',
      'fd00::1',
    ]) {
      expect(isBlockedRemoteHost(host), host).toBe(true);
    }
  });

  it('allows public hosts', () => {
    for (const host of ['example.com', 'cdn.jsdelivr.net', '8.8.8.8']) {
      expect(isBlockedRemoteHost(host), host).toBe(false);
    }
  });
});

describe('fetchRemoteImages', () => {
  it('downloads an image and returns a data URI', async () => {
    const results = await fetchRemoteImages(['https://example.com/a.png'], {
      fetchImpl: async () => imageResponse(),
    });

    expect(results.get('https://example.com/a.png')).toEqual({ dataUri: PNG_DATA_URI });
  });

  it('deduplicates repeated sources', async () => {
    const fetchImpl = vi.fn(async () => imageResponse());
    await fetchRemoteImages(
      ['https://example.com/a.png', 'https://example.com/a.png'],
      { fetchImpl },
    );

    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('skips non-image content types', async () => {
    const results = await fetchRemoteImages(['https://example.com/a.html'], {
      fetchImpl: async () => imageResponse(Buffer.from('<html>'), 'text/html'),
    });

    expect(results.get('https://example.com/a.html')?.warning).toContain(
      'unsupported content type',
    );
  });

  it('skips failed responses', async () => {
    const results = await fetchRemoteImages(['https://example.com/missing.png'], {
      fetchImpl: async () => new Response('nope', { status: 404 }),
    });

    expect(results.get('https://example.com/missing.png')?.warning).toContain('HTTP 404');
  });

  it('enforces the declared and actual per-image limits', async () => {
    const declared = await fetchRemoteImages(['https://example.com/big.png'], {
      fetchImpl: async () => imageResponse(PNG_BYTES, 'image/png', { 'content-length': '999' }),
      maxImageBytes: 10,
    });
    expect(declared.get('https://example.com/big.png')?.warning).toContain(
      'per-image limit',
    );

    const actual = await fetchRemoteImages(['https://example.com/big.png'], {
      fetchImpl: async () => imageResponse(),
      maxImageBytes: 4,
    });
    expect(actual.get('https://example.com/big.png')?.warning).toContain(
      'per-image limit',
    );
  });

  it('enforces the total embedding budget', async () => {
    const results = await fetchRemoteImages(
      ['https://example.com/a.png', 'https://example.com/b.png'],
      {
        fetchImpl: async () => imageResponse(),
        maxTotalBytes: 10,
      },
    );

    const values = [...results.values()];
    expect(values.filter((value) => value.dataUri !== undefined)).toHaveLength(1);
    expect(
      values.some((value) => value.warning?.includes('total embedding budget')),
    ).toBe(true);
  });

  it('refuses private hosts without making a request', async () => {
    const fetchImpl = vi.fn(async () => imageResponse());
    const results = await fetchRemoteImages(['http://127.0.0.1:4096/secret.png'], {
      fetchImpl,
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(results.get('http://127.0.0.1:4096/secret.png')?.warning).toContain(
      'private or local hosts',
    );
  });

  it('refuses URLs with credentials', async () => {
    const fetchImpl = vi.fn(async () => imageResponse());
    const results = await fetchRemoteImages(['https://user:pass@example.com/a.png'], {
      fetchImpl,
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(results.get('https://user:pass@example.com/a.png')?.warning).toContain(
      'unsupported remote image URL',
    );
  });
});

describe('collectImageSources', () => {
  it('collects standard Markdown image sources once each', () => {
    const markdown = [
      '![a](one.png)',
      '',
      '![b](https://example.com/b.png)',
      '',
      '[![nested](two.png)](https://example.com)',
      '',
      '![a again](one.png)',
    ].join('\n');

    expect(collectImageSources(markdown)).toEqual([
      'one.png',
      'https://example.com/b.png',
      'two.png',
    ]);
  });
});
