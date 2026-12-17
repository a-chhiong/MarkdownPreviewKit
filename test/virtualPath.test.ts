import { describe, expect, it } from 'vitest';
import {
  normalizeVirtualPath,
  resolveVirtualPath,
  toVirtualRootBase,
  toVirtualSeparators,
  virtualPathComparisonKey,
  VIRTUAL_WS_PREFIX,
} from '../src/shared/includes/virtualPath';

describe('virtualPath', () => {
  it('builds a raw Unicode virtual root base without URL encoding', () => {
    expect(toVirtualRootBase('')).toBe(VIRTUAL_WS_PREFIX);
    expect(toVirtualRootBase('examples')).toBe('/__ws__/examples/');
    expect(toVirtualRootBase('spec/貴賓室人流APP')).toBe(
      '/__ws__/spec/貴賓室人流APP/',
    );
  });

  it('resolves ASCII, CJK base paths, and CJK file names without encoding', () => {
    const cjkRoot = toVirtualRootBase('spec/貴賓室人流APP');

    expect(resolveVirtualPath('./puml/pax.puml', null, '/__ws__/examples/')).toBe(
      '/__ws__/examples/puml/pax.puml',
    );
    expect(resolveVirtualPath('./puml/pax.puml', null, cjkRoot)).toBe(
      '/__ws__/spec/貴賓室人流APP/puml/pax.puml',
    );
    expect(
      resolveVirtualPath('./puml/10_華航ESB會員登入.puml', null, cjkRoot),
    ).toBe('/__ws__/spec/貴賓室人流APP/puml/10_華航ESB會員登入.puml');

    for (const result of [
      resolveVirtualPath('./puml/pax.puml', null, cjkRoot),
      resolveVirtualPath('./puml/10_華航ESB會員登入.puml', null, cjkRoot),
    ]) {
      expect(result).not.toContain('%E8');
      expect(result).not.toContain('%20');
    }
  });

  it('preserves spaces and URL-reserved characters as literal path characters', () => {
    const root = toVirtualRootBase('spec/貴賓室人流APP');

    expect(resolveVirtualPath('./my file.puml', null, root)).toBe(
      '/__ws__/spec/貴賓室人流APP/my file.puml',
    );
    expect(resolveVirtualPath('./a#b?.puml', null, root)).toBe(
      '/__ws__/spec/貴賓室人流APP/a#b?.puml',
    );
    expect(resolveVirtualPath('./100%.puml', null, root)).toBe(
      '/__ws__/spec/貴賓室人流APP/100%.puml',
    );
    expect(resolveVirtualPath('./A&B.puml', null, root)).toBe(
      '/__ws__/spec/貴賓室人流APP/A&B.puml',
    );
  });

  it('resolves nested includes relative to the including file id', () => {
    const first = resolveVirtualPath(
      '../shared/defs.puml',
      '/__ws__/docs/arch/root.puml',
      '/__ws__/docs/arch/',
    );
    expect(first).toBe('/__ws__/docs/shared/defs.puml');

    expect(resolveVirtualPath('./sub/leaf.puml', first, '/__ws__/')).toBe(
      '/__ws__/docs/shared/sub/leaf.puml',
    );
  });

  it('normalizes separators, dot segments, and repeated slashes', () => {
    expect(toVirtualSeparators('.\\puml\\pax.puml')).toBe('./puml/pax.puml');
    expect(resolveVirtualPath('.\\puml\\pax.puml', null, '/__ws__/examples/')).toBe(
      '/__ws__/examples/puml/pax.puml',
    );
    expect(normalizeVirtualPath('/__ws__//docs/./arch/../shared.puml')).toBe(
      '/__ws__/docs/shared.puml',
    );
    expect(resolveVirtualPath('../../outside.puml', null, '/__ws__/docs/arch/')).toBe(
      '/__ws__/outside.puml',
    );
  });

  it('keeps absolute virtual targets absolute', () => {
    expect(resolveVirtualPath('/__ws__/shared.puml', '/__ws__/docs/root.puml', '/__ws__/')).toBe(
      '/__ws__/shared.puml',
    );
  });

  it('normalizes NFC/NFD for comparison and applies optional case folding', () => {
    const nfd = 'e\u0301';
    const nfc = '\u00e9';

    expect(virtualPathComparisonKey(nfd, false)).toBe(
      virtualPathComparisonKey(nfc, false),
    );
    expect(virtualPathComparisonKey('/__ws__/Shared.puml', false)).toBe(
      '/__ws__/Shared.puml',
    );
    expect(virtualPathComparisonKey('/__ws__/Shared.puml', true)).toBe(
      '/__ws__/shared.puml',
    );
  });
});
