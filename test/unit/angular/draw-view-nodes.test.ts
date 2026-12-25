/** What `<blok-view>` draws. The component itself is tested in a browser: see angular-adapter.spec.ts. */
import { RendererFactory2 } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputData } from '@/types';
import { drawViewNodes } from '../../../packages/angular/src/view/draw-view-nodes';
import { blocksToHtml, blocksToViewNodes, type BlocksToHtmlOptions } from '../../../src/view/index';

const doc = (...blocks: Array<[type: string, data: Record<string, unknown>]>): OutputData => ({
  blocks: blocks.map(([type, data], index) => ({ id: `b${index}`, type, data })),
});

const draw = (data: OutputData | null, options?: BlocksToHtmlOptions, root: HTMLElement = document.createElement('div')): HTMLElement => {
  drawViewNodes(TestBed.inject(RendererFactory2).createRenderer(null, null), root, blocksToViewNodes(data, options));

  return root;
};

/** Compared as DOM, so attribute quoting does not matter. */
const normalized = (html: string): string => {
  const template = document.createElement('template');

  template.innerHTML = html;

  return template.innerHTML;
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('drawViewNodes', () => {
  it.each([true, false])('draws what blocksToHtml writes, with classes: %s', (classes) => {
    const data = doc(
      ['paragraph', { text: 'Hello <b>bold</b> <a href="https://a.io">link</a> &amp; more' }],
      ['list', { text: 'Done', style: 'checklist', checked: true }],
      ['header', { text: 'Title', level: 2 }]
    );

    expect(draw(data, { classes }).innerHTML).toBe(normalized(blocksToHtml(data, { classes })));
  });

  it('makes svg and math elements that a browser draws', () => {
    const root = draw(doc(['custom', {}]), {
      renderers: {
        custom: () => '<div><svg viewBox="0 0 1 1"><path d="M0 0"></path><foreignObject><p>x</p></foreignObject></svg><math><mi>x</mi></math></div>',
      },
    });

    expect(root.querySelector('path')?.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(root.querySelector('p')?.namespaceURI).toBe('http://www.w3.org/1999/xhtml');
    expect(root.querySelector('mi')?.namespaceURI).toBe('http://www.w3.org/1998/Math/MathML');
  });

  it('replaces what it drew before', () => {
    const root = draw(doc(['paragraph', { text: 'One' }]));

    expect(draw(doc(['paragraph', { text: 'Two' }]), undefined, root).textContent).toBe('Two');
    expect(draw(null, undefined, root).childNodes).toHaveLength(0);
  });

  it('never lets a script through', () => {
    const root = draw(doc(['paragraph', {
      text: '<img src=x onerror="alert(1)"><script>alert(1)</script><a href="javascript:alert(1)">x</a>',
    }]));

    expect(root.querySelector('script, [onerror], [href^="javascript"]')).toBeNull();
  });
});
