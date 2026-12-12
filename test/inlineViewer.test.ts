import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { ensureViewerStage, refreshViewer } from '../src/preview/inlineViewer';

function setup(mode?: string) {
  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
  if (mode) {
    dom.window.document.documentElement.dataset.mpkMode = mode;
  }
  const host = dom.window.document.createElement('div');
  host.className = 'puml-preview';
  dom.window.document.body.appendChild(host);

  const stage = ensureViewerStage(host);
  const svg = dom.window.document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 50');
  stage.appendChild(svg);

  return { dom, host, stage, svg };
}

function click(host: HTMLElement, action: string): void {
  const button = host.shadowRoot?.querySelector<HTMLButtonElement>(
    `button[data-action="${action}"]`,
  );
  button?.click();
}

describe('inline PlantUML viewer', () => {
  it('creates a hover toolbar with zoom controls', () => {
    const { host, svg } = setup();
    const shadow = host.shadowRoot;

    expect(shadow?.querySelector('.puml-viewer')).not.toBeNull();
    expect(shadow?.querySelector('button[data-action="zoom-in"]')).not.toBeNull();
    expect(shadow?.querySelector('button[data-action="copy"]')).not.toBeNull();
    expect(shadow?.querySelector('.puml-zoom')?.textContent).toBe('100%');

    click(host, 'zoom-in');
    expect(shadow?.querySelector('.puml-zoom')?.textContent).toBe('125%');
    expect(svg.style.width).toBe('125px');

    click(host, 'reset');
    expect(shadow?.querySelector('.puml-zoom')?.textContent).toBe('100%');
    expect(svg.style.width).toBe('');
  });

  it('applies the configured max-height to the viewport', () => {
    const { host } = setup();
    host.setAttribute('data-max-height', '300px');
    refreshViewer(host);

    const viewport = host.shadowRoot?.querySelector<HTMLDivElement>('.puml-viewport');
    expect(viewport?.style.maxHeight).toBe('300px');
  });

  it('keeps the plain stage in standalone previews', () => {
    const { host } = setup('standalone');
    const shadow = host.shadowRoot;

    expect(shadow?.querySelector('.puml-stage')).not.toBeNull();
    expect(shadow?.querySelector('.puml-viewer')).toBeNull();
  });

  it('does not throw when copying without a clipboard API', () => {
    const { host } = setup();
    host.setAttribute('data-source', Buffer.from('A -> B').toString('base64'));
    expect(() => click(host, 'copy')).not.toThrow();
  });
});
