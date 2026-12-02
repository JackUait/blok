// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { applyInlineRenderers, type ViewInlineElement } from '../../../src/view/inline-renderers';

/*
 * An element's `html` and `text` are read on demand: building them for every
 * element of a deep chain is quadratic. Read inside the renderer they are the
 * element as sanitized; read later, they show what later renderers replaced.
 */
describe('applyInlineRenderers element contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gives a renderer the element as sanitized when it reads it at once', () => {
    const seen: Array<{ html: string; text: string }> = [];

    applyInlineRenderers('<span><b>y</b></span>', {
      span: (element) => {
        seen.push({ html: element.html, text: element.text });

        return undefined;
      },
      b: () => '<i>x</i>',
    });

    expect(seen).toEqual([ { html: '<b>y</b>', text: 'y' } ]);
  });

  it('shows later replacements to a renderer that reads the element after it returned', () => {
    const kept: ViewInlineElement[] = [];

    const out = applyInlineRenderers('<span><b>y</b></span>', {
      span: (element) => {
        kept.push(element);

        return undefined;
      },
      b: () => '<i>x</i>',
    });

    expect(out).toBe('<span><i>x</i></span>');
    expect(kept[0].html).toBe('<i>x</i>');
    expect(kept[0].text).toBe('x');
  });

  it('stays linear when every span of a deep chain has a renderer that reads only attributes', () => {
    const depth = 20_000;
    const html = `${Array.from({ length: depth }, (_, i) => `<span data-i="${i}">`).join('')}x`;
    const start = performance.now();
    const renderer = vi.fn((element: ViewInlineElement) => (element.attrs['data-i'] === '-1' ? '' : undefined));

    applyInlineRenderers(html, { span: renderer });

    expect(renderer).toHaveBeenCalledTimes(depth);
    expect(performance.now() - start).toBeLessThan(5_000);
  });
});
