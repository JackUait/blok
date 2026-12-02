/**
 * The small close sits next to chevrons, so it is as wide as one.
 */
import { describe, expect, it } from 'vitest';

import { IconChevronDown16, IconChevronDown20, IconCrossSmall16, IconCrossSmall20 } from '../../../../src/components/icons';

const numbersOf = (markup: string): number[] =>
  (new DOMParser().parseFromString(markup, 'image/svg+xml').querySelector('path')?.getAttribute('d')?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);

const small = IconCrossSmall20;

describe('IconCrossSmall20', () => {
  it('spans 7 units on each axis, centred on the 20 canvas', () => {
    expect(numbersOf(small)).toEqual([6.5, 6.5, 13.5, 13.5, 13.5, 6.5, 6.5, 13.5]);
  });

  it('is exactly as wide as the chevron it sits beside', () => {
    // M6.5 8.25 10 11.75l3.5-3.5: left end, tip, then a relative step to the right end.
    const [left, , tip, , step] = numbersOf(IconChevronDown20);
    const xs = numbersOf(small).filter((_, index) => index % 2 === 0);

    expect(Math.min(...xs)).toBe(left);
    expect(Math.max(...xs)).toBe(tip + step);
  });

  it('has a 16 drawing as wide as the 16 chevron', () => {
    // M5 6.5l3 3 3-3: the chevron runs from 5 to 11.
    const [left, , stepA, , stepB] = numbersOf(IconChevronDown16);
    const [x1, y1, dx] = numbersOf(IconCrossSmall16);

    expect([x1, y1]).toEqual([left, left]);
    expect(x1 + dx).toBe(left + stepA + stepB);
  });

  it('draws the same line as every Blok Line icon', () => {
    expect(small).toContain('stroke-width="1.25"');
    expect(small).toContain('stroke-linecap="round"');
    expect(small).toContain('viewBox="0 0 20 20"');
  });
});
