/**
 * The small close sits next to the find bar's arrows, so it is as wide as one.
 */
import { describe, expect, it } from 'vitest';

import { IconArrowUpSmall16, IconArrowUpSmall20, IconCrossSmall16, IconCrossSmall20 } from '../../../../src/components/icons';

const numbersOf = (markup: string): number[] =>
  (new DOMParser().parseFromString(markup, 'image/svg+xml').querySelector('path')?.getAttribute('d')?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);

/** Left and right end of the arrow's head: `M<x> <bottom>V<top>M<left> <y>L<tip>...l<dx> <dy>`. */
const headSpan = (arrow: string): [number, number] => {
  const [, , , left, , , , dx] = numbersOf(arrow);

  return [left, left + 2 * dx];
};

describe.each([
  { size: 20, cross: IconCrossSmall20, arrow: IconArrowUpSmall20, span: 9 },
  { size: 16, cross: IconCrossSmall16, arrow: IconArrowUpSmall16, span: 7 },
])('IconCrossSmall$size', ({ size, cross, arrow, span }) => {
  const from = (size - span) / 2;

  it(`spans ${span} units on each axis, centred on the canvas`, () => {
    // M<from> <from>l<span> <span>M<to> <from>l-<span> <span>
    expect(numbersOf(cross)).toEqual([from, from, span, span, from + span, from, -span, span]);
  });

  it('is exactly as wide as the arrow it sits beside', () => {
    expect(headSpan(arrow)).toEqual([from, from + span]);
  });

  it('draws the same line as every Blok Line icon', () => {
    expect(cross).toContain('stroke-width="1.25"');
    expect(cross).toContain('stroke-linecap="round"');
    expect(cross).toContain(`viewBox="0 0 ${size} ${size}"`);
  });
});
