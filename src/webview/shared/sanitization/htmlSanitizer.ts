import { sanitizeCssText } from '../../../shared/sanitization/cssSafety';
import { sanitizeSvgElement } from './svgSanitizerCore';

/**
 * Allowlist-based sanitizer for author HTML embedded in Markdown exports.
 *
 * The export worker runs this with the browser's DOMParser, so the extension
 * host does not need jsdom/DOMPurify. The sanitizer preserves the document
 * authoring surface used by MPE-style documents (wrappers, anchors, tables,
 * `<style>` blocks, task-list checkboxes) while removing active content.
 */

const DANGEROUS_ELEMENTS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'applet',
  'base',
  'form',
  'button',
  'select',
  'textarea',
  'meta',
  'link',
  'frame',
  'frameset',
  'portal',
  'template',
  'noscript',
  'audio',
  'video',
  'source',
  'track',
  'canvas',
]);

const ALLOWED_ELEMENTS = new Set([
  'div',
  'span',
  'p',
  'br',
  'hr',
  'wbr',
  'section',
  'article',
  'header',
  'footer',
  'main',
  'nav',
  'aside',
  'details',
  'summary',
  'blockquote',
  'pre',
  'code',
  'kbd',
  'samp',
  'var',
  'mark',
  'small',
  'sub',
  'sup',
  'dl',
  'dt',
  'dd',
  'ul',
  'ol',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'strong',
  'em',
  'b',
  'i',
  'u',
  's',
  'del',
  'ins',
  'a',
  'img',
  'figure',
  'figcaption',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'colgroup',
  'col',
  'input',
  'time',
]);

const GLOBAL_ATTRS = new Set([
  'class',
  'id',
  'title',
  'lang',
  'dir',
  'role',
  'tabindex',
  'open',
  'align',
  'colspan',
  'rowspan',
  'scope',
  'span',
  'width',
  'height',
]);

const ELEMENT_ATTRS: Record<string, ReadonlySet<string>> = {
  a: new Set(['href', 'target', 'rel', 'download']),
  img: new Set(['src', 'alt', 'width', 'height']),
  input: new Set(['type', 'checked', 'disabled']),
  ol: new Set(['start', 'reversed']),
  time: new Set(['datetime']),
};

const URL_ATTRS = new Set(['href', 'src']);
const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/i;

export interface SanitizedAuthorHtml {
  readonly html: string;
  readonly styles: readonly string[];
  readonly warnings: readonly string[];
}

function isSafeUrl(rawValue: string, tagName: string): boolean {
  const value = rawValue.trim();
  if (value.length === 0) {
    return false;
  }
  if (value.startsWith('#')) {
    return true;
  }
  if (value.startsWith('//')) {
    return false;
  }
  if (/^data:/i.test(value)) {
    return tagName === 'img' && SAFE_DATA_IMAGE_RE.test(value);
  }
  if (/^(https?:|mailto:)/i.test(value)) {
    return true;
  }
  // A relative URL cannot execute script; the offline CSP still blocks network
  // loads, and local images are normally inlined before this point.
  return !/^[a-z][a-z0-9+.-]*:/i.test(value);
}

function isAllowedAttr(localName: string, attrName: string): boolean {
  if (attrName.startsWith('data-') || attrName.startsWith('aria-')) {
    return true;
  }
  if (GLOBAL_ATTRS.has(attrName)) {
    return true;
  }
  return ELEMENT_ATTRS[localName]?.has(attrName) === true;
}

function sanitizeAttributes(el: Element, warnings: string[]): void {
  const localName = (el.localName || el.tagName).toLowerCase();

  for (const attr of [...el.attributes]) {
    const attrName = attr.name.toLowerCase();

    if (attrName.startsWith('on')) {
      el.removeAttribute(attr.name);
      continue;
    }

    if (attrName === 'style') {
      const result = sanitizeCssText(attr.value);
      if (!result.safe) {
        el.removeAttribute(attr.name);
        warnings.push(`Removed unsafe style attribute on <${localName}>.`);
      }
      continue;
    }

    if (attrName === 'srcdoc' || attrName === 'formaction' || attrName === 'srcset') {
      el.removeAttribute(attr.name);
      continue;
    }

    if (URL_ATTRS.has(attrName)) {
      if (!isSafeUrl(attr.value, localName)) {
        el.removeAttribute(attr.name);
        warnings.push(`Removed unsafe ${attrName} on <${localName}>.`);
      }
      continue;
    }

    if (!isAllowedAttr(localName, attrName)) {
      el.removeAttribute(attr.name);
    }
  }

  if (localName === 'a') {
    const target = el.getAttribute('target');
    if (target !== null && target !== '_blank' && target !== '_self') {
      el.removeAttribute('target');
    }
    if (el.getAttribute('target') === '_blank') {
      el.setAttribute('rel', 'noopener noreferrer');
    }
  }

  if (localName === 'input') {
    if ((el.getAttribute('type') ?? '').toLowerCase() !== 'checkbox') {
      el.remove();
      return;
    }
    // Task-list checkboxes are display-only in exported documents.
    el.setAttribute('disabled', '');
  }

  if (localName === 'img' && !el.getAttribute('src')) {
    el.remove();
  }
}

function sanitizeNode(node: Node, warnings: string[]): Node | null {
  if (node.nodeType === 3) {
    return node;
  }
  if (node.nodeType === 8 || node.nodeType === 7) {
    return null;
  }
  if (node.nodeType !== 1) {
    return null;
  }

  const el = node as Element;
  const localName = (el.localName || el.tagName).toLowerCase();

  if (localName === 'style') {
    // Author styles are collected and hoisted separately.
    return null;
  }

  if (localName === 'svg') {
    sanitizeSvgElement(el);
    return el;
  }

  if (DANGEROUS_ELEMENTS.has(localName)) {
    warnings.push(`Removed <${localName}> element.`);
    return null;
  }

  if (!ALLOWED_ELEMENTS.has(localName)) {
    const fragment = el.ownerDocument.createDocumentFragment();
    for (const child of [...el.childNodes]) {
      const sanitized = sanitizeNode(child, warnings);
      if (sanitized) {
        fragment.appendChild(sanitized);
      }
    }
    warnings.push(`Unwrapped unsupported <${localName}> element.`);
    return fragment;
  }

  sanitizeAttributes(el, warnings);
  if (!el.parentNode) {
    // sanitizeAttributes removed a non-checkbox input or an image without src.
    return null;
  }

  for (const child of [...el.childNodes]) {
    const sanitized = sanitizeNode(child, warnings);
    if (!sanitized) {
      if (child.parentNode === el) {
        el.removeChild(child);
      }
    } else if (sanitized !== child && child.parentNode === el) {
      el.replaceChild(sanitized, child);
    }
  }

  return el;
}

/**
 * Sanitizes an HTML fragment and returns the safe body markup plus author
 * styles that should be hoisted into `<head>`.
 */
export function sanitizeAuthorHtml(
  html: string,
  targetDoc: Document = document,
): SanitizedAuthorHtml {
  const ParserCtor = targetDoc.defaultView?.DOMParser ?? DOMParser;
  const parser = new ParserCtor();
  const parsed = parser.parseFromString(html, 'text/html');
  const warnings: string[] = [];
  const styles: string[] = [];

  for (const styleEl of [...parsed.querySelectorAll('style')]) {
    if (styleEl.closest('svg')) {
      continue;
    }
    const result = sanitizeCssText(styleEl.textContent ?? '');
    if (result.safe) {
      if (result.css.length > 0) {
        styles.push(result.css);
      }
    } else {
      warnings.push('Removed an unsafe <style> block.');
    }
    styleEl.remove();
  }

  const container = parsed.createElement('div');
  for (const child of [...parsed.body.childNodes]) {
    const sanitized = sanitizeNode(child, warnings);
    if (sanitized) {
      container.appendChild(sanitized);
    }
  }

  return {
    html: container.innerHTML,
    styles,
    warnings,
  };
}
