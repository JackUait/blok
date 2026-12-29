/**
 * A nested block's depth margins narrow its holder. A centered column placed in
 * that holder would move half a step, and one at the start would end past the
 * top level's, so it is sized from the un-indented width. Pixels: undo-audit/w5-toggle-kid.spec.ts.
 */
import { describe, expect, it } from 'vitest';

import { readMainCss } from './helpers/read-main-css';

const css = readMainCss().replace(/\/\*[\s\S]*?\*\//g, '');

const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector, body }));

const rulesFor = (selectorPart: string): string[] => rules
  .filter(({ selector }) => selector.includes(selectorPart) && selector.includes('[data-blok-element-content]'))
  .map(({ body }) => body);

describe('nested indent in an aligned column', () => {
  it('narrows the column by the insets, whatever the alignment, so it ends in its own level', () => {
    const bodies = rulesFor('[data-blok-content-align]:not(').join('\n');

    expect(bodies).toMatch(/--_blok-inset:\s*calc\(var\(--_blok-indent\)\s*\+\s*var\(--_blok-end-inset\)\)/);
    expect(bodies).toMatch(/max-width:\s*calc\(min\([^;]*100%\s*\+\s*var\(--_blok-inset\)\)\s*-\s*var\(--_blok-inset\)\)/);
  });

  it('centers the column in the un-indented width', () => {
    const bodies = rulesFor('[data-blok-content-align="center"]').join('\n');

    expect(bodies).toMatch(/margin-(?:left|right):\s*max\(0px,\s*\(100%\s*\+\s*var\(--_blok-inset\)/);
  });

  it('derives the end inset from the same terms as the holder margin', () => {
    const terms = (name: string): string | undefined => new RegExp(`${name}:\\s*([^;]+);`).exec(css)?.[1].replace(/\s+/g, ' ');

    expect(terms('--_blok-end-inset')).toContain('min(var(--_blok-end-step),');
    expect(css.replace(/\s+/g, ' ')).toContain(`margin-inline-end: ${terms('--_blok-end-inset')};`);
  });

  it('derives the indent from the same depth and slot terms as the holder margin', () => {
    const bodies = rulesFor('[data-blok-content-align]:not(').join('\n');

    expect(bodies).toMatch(
      /--_blok-indent:\s*calc\(var\(--_blok-block-depth,\s*0\)\s*\*\s*var\(--blok-block-indent-step,\s*var\(--_blok-indent-step-default\)\)\s*\+\s*var\(--_blok-slot-depth,\s*0\)\s*\*\s*var\(--_blok-slot-indent-step,\s*0px\)\)/
    );
  });

  it('matches only nested holders, and never full width or stretched blocks', () => {
    const selectors = rules.filter(({ body }) => body.includes('--_blok-indent:')).map(({ selector }) => selector);

    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors) {
      expect(selector).toContain(':not([data-blok-width="full"])');
      expect(selector).toContain(':not([data-blok-stretched="true"])');
      expect(selector).toContain('[data-blok-depth]:not([data-blok-depth="0"])');
    }
  });
});
