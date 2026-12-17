import { hasUnsafeCss } from '../../../shared/sanitization/cssSafety';

const SVG_NS = 'http://www.w3.org/2000/svg';

const DISALLOWED_ELEMENTS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'foreignobject',
  'applet',
  'base',
  'form',
  'input',
  'textarea',
  'button',
  'select',
  'meta',
  'link',
  'audio',
  'video',
  'source',
  'track',
  'canvas',
  'portal',
  'frame',
  'frameset',
]);

const ANIMATION_ELEMENTS = new Set([
  'animate',
  'set',
  'animatetransform',
  'animatemotion',
]);

const URL_ATTRS = new Set(['href', 'xlink:href', 'src']);
const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/i;

function isSafeUrl(rawValue: string, tagName: string): boolean {
  const value = rawValue.trim();
  if (value.length === 0) {
    return false;
  }
  if (value.startsWith('#')) {
    return true;
  }
  if (tagName === 'image' && SAFE_DATA_IMAGE_RE.test(value)) {
    return true;
  }
  try {
    const parsed = new URL(value, 'https://invalid.local');
    if (parsed.origin === 'https://invalid.local' && !/^https?:/i.test(value)) {
      return false;
    }
    return (
      parsed.protocol === 'http:' ||
      parsed.protocol === 'https:' ||
      parsed.protocol === 'mailto:'
    );
  } catch {
    return false;
  }
}

function sanitizeElementTree(root: Element): void {
  const stack: Element[] = [root];

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) {
      continue;
    }

    const children = [...current.childNodes];
    for (const child of children) {
      if (child.nodeType === 8 || child.nodeType === 7) {
        // Strip comments and processing instructions such as <?plantuml-src ...?>.
        child.parentNode?.removeChild(child);
        continue;
      }
      if (child.nodeType !== 1) {
        continue;
      }

      const el = child as Element;
      const localName = (el.localName || el.tagName).toLowerCase();

      if (DISALLOWED_ELEMENTS.has(localName)) {
        el.parentNode?.removeChild(el);
        continue;
      }

      if (ANIMATION_ELEMENTS.has(localName)) {
        const attrName = (el.getAttribute('attributeName') ?? '').trim();
        if (
          attrName === '' ||
          /^(on|href|xlink:href|src|data|attributeName)/i.test(attrName)
        ) {
          el.parentNode?.removeChild(el);
          continue;
        }
      }

      if (localName === 'use') {
        const useHref = (
          el.getAttribute('href') ??
          el.getAttribute('xlink:href') ??
          ''
        ).trim();
        if (useHref !== '' && !useHref.startsWith('#')) {
          el.parentNode?.removeChild(el);
          continue;
        }
      }

      if (localName === 'style') {
        if (hasUnsafeCss(el.textContent ?? '')) {
          el.parentNode?.removeChild(el);
          continue;
        }
      }

      for (const attr of [...el.attributes]) {
        const attrName = attr.name.toLowerCase();
        if (attrName.startsWith('on')) {
          el.removeAttribute(attr.name);
          continue;
        }
        if (attrName === 'style' && hasUnsafeCss(attr.value)) {
          el.removeAttribute(attr.name);
          continue;
        }
        if (URL_ATTRS.has(attrName) && !isSafeUrl(attr.value, localName)) {
          el.removeAttribute(attr.name);
        }
      }

      stack.push(el);
    }
  }
}

/**
 * Sanitizes an SVG element in place. The caller is responsible for ensuring the
 * root is an actual SVG document element.
 */
export function sanitizeSvgElement(root: Element): void {
  for (const attr of [...root.attributes]) {
    const attrName = attr.name.toLowerCase();
    if (attrName.startsWith('on')) {
      root.removeAttribute(attr.name);
    } else if (attrName === 'style' && hasUnsafeCss(attr.value)) {
      root.removeAttribute(attr.name);
    } else if (URL_ATTRS.has(attrName) && !isSafeUrl(attr.value, root.localName)) {
      root.removeAttribute(attr.name);
    }
  }
  sanitizeElementTree(root);
}

/**
 * Parses and sanitizes an untrusted SVG string into a standalone SVG element
 * without using innerHTML or allowing active/unsafe nodes and URLs.
 */
export function parseAndSanitizeSvg(
  svgString: string,
  targetDoc: Document = document,
): SVGSVGElement {
  const ParserCtor = targetDoc.defaultView?.DOMParser ?? DOMParser;
  const parser = new ParserCtor();
  const parsed = parser.parseFromString(svgString, 'image/svg+xml');

  if (parsed.querySelector('parsererror')) {
    throw new Error('Invalid SVG markup (XML parse error)');
  }

  const root = parsed.documentElement;
  if (!root || root.localName.toLowerCase() !== 'svg' || root.namespaceURI !== SVG_NS) {
    throw new Error('Rendered output is not a valid <svg> document');
  }

  sanitizeSvgElement(root);
  return targetDoc.importNode(root, true) as unknown as SVGSVGElement;
}
