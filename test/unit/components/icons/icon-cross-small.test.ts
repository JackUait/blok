/**
 * The small close sits next to the find bar's arrows, so it is as wide as one.
 */
import { describe, expect, it } from 'vitest';

import { IconArrowUpSmall16, IconArrowUpSmall20, IconCrossSmall16, IconCrossSmall20 } from '../../../../src/components/icons';

import { subpaths, type Point } from './kin-geometry';

const linesOf = (markup: string): Point[][] =>
  subpaths(new DOMParser().parseFromString(markup, 'image/svg+xml').querySelector('path')?.getAttribute('d') ?? '').map(({ line }) => line);

/** A stroke as its two ends, in a fixed order, so the way it is drawn does not matter. */
const strokeKey = (ends: Point[]): string => ends.map(([x, y]) => `${x} ${y}`).sort().join(' / ');

/** Left and right end of the arrow's head: the second stroke, after the shaft. */
const headSpan = (arrow: string): [number, number] => {
  const xs = (linesOf(arrow)[1] ?? []).map(([x]) => x);

  return [Math.min(...xs), Math.max(...xs)];
};

describe.each([
  { size: 20, cross: IconCrossSmall20, arrow: IconArrowUpSmall20, span: 9 },
  { size: 16, cross: IconCrossSmall16, arrow: IconArrowUpSmall16, span: 7 },
])('IconCrossSmall$size', ({ size, cross, arrow, span }) => {
  const from = (size - span) / 2;
  const to = from + span;

  it(`spans ${span} units on each axis, centred on the canvas`, () => {
    const strokes = linesOf(cross);

    strokes.forEach((stroke) => expect(stroke).toHaveLength(2));
    expect(strokes.map(strokeKey).sort()).toEqual([
      strokeKey([[from, from], [to, to]]),
      strokeKey([[to, from], [from, to]]),
    ].sort());
  });

  it('is exactly as wide as the arrow it sits beside', () => {
    expect(headSpan(arrow)).toEqual([from, to]);
  });

  it('draws the same line as every Blok Line icon', () => {
    expect(cross).toContain('stroke-width="1.25"');
    expect(cross).toContain('stroke-linecap="round"');
    expect(cross).toContain(`viewBox="0 0 ${size} ${size}"`);
  });
});
