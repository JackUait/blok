/**
 * The find bar's arrow: shorter than the full arrow, with a square head.
 * Its path is `M<x> <bottom>V<top>M<left> <y>L<x> <top>l<dx> <dy>`.
 */
import { describe, expect, it } from 'vitest';

import { IconArrowUp16, IconArrowUp20, IconArrowUpSmall16, IconArrowUpSmall20 } from '../../../../src/components/icons';

const numbersOf = (markup: string): number[] =>
  (new DOMParser().parseFromString(markup, 'image/svg+xml').querySelector('path')?.getAttribute('d')?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);

describe.each([
  { size: 20, arrow: IconArrowUpSmall20, full: IconArrowUp20, shaft: 11, wide: 9 },
  { size: 16, arrow: IconArrowUpSmall16, full: IconArrowUp16, shaft: 9, wide: 7 },
])('IconArrowUpSmall$size', ({ size, arrow, full, shaft, wide }) => {
  const [x, bottom, top, left, headY, tipX, tipY, dx, dy] = numbersOf(arrow);

  it(`has a ${shaft}-unit shaft on the centre line, shorter than the full arrow's`, () => {
    const [, fullBottom, fullOther] = numbersOf(full);

    expect(x).toBe(size / 2);
    expect(bottom - top).toBe(shaft);
    // The 16 full arrow is written with a relative `v`.
    expect(shaft).toBeLessThan(Math.max(Math.abs(fullOther), fullBottom - fullOther));
  });

  it('ends the shaft on the tip of the head', () => {
    expect([tipX, tipY]).toEqual([x, top]);
  });

  it(`has a square head ${wide} units wide`, () => {
    expect(tipX - left).toBe(wide / 2);
    expect(headY - tipY).toBe(wide / 2);
    expect([dx, dy]).toEqual([wide / 2, wide / 2]);
  });

  it('sits on the centre of its canvas', () => {
    expect((left + tipX + dx) / 2).toBe(size / 2);
    expect((bottom + top) / 2).toBe(size / 2);
  });

  it('draws the same line as every Blok Line icon', () => {
    expect(arrow).toContain('stroke-width="1.25"');
    expect(arrow).toContain('stroke-linecap="round"');
    expect(arrow).toContain(`viewBox="0 0 ${size} ${size}"`);
  });
});
