/**
 * The small arrow sits next to the small close, so it is as wide as one.
 */
import { describe, expect, it } from 'vitest';

import { IconArrowUpSmall16, IconArrowUpSmall20, IconChevronDown16, IconChevronDown20, IconCrossSmall16, IconCrossSmall20 } from '../../../../src/components/icons';

/** Absolute points of each stroke in a path of M, L, l, V, v commands. */
const strokesOf = (markup: string): [number, number][][] => {
  const d = new DOMParser().parseFromString(markup, 'image/svg+xml').querySelector('path')?.getAttribute('d') ?? '';
  const strokes: [number, number][][] = [];
  const at: [number, number] = [0, 0];

  for (const [, command = '', args = ''] of d.matchAll(/([MLlVv])([^MLlVv]*)/g)) {
    const numbers = (args.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    const step = command === 'V' || command === 'v' ? 1 : 2;

    for (let index = 0; index < numbers.length; index += step) {
      const [a = 0, b = 0] = numbers.slice(index, index + step);

      if (command === 'V') {
        at[1] = a;
      } else if (command === 'v') {
        at[1] += a;
      } else if (command === 'l') {
        at[0] += a;
        at[1] += b;
      } else {
        at[0] = a;
        at[1] = b;
      }

      if (command === 'M' && index === 0) {
        strokes.push([]);
      }
      strokes.at(-1)?.push([at[0], at[1]]);
    }
  }

  return strokes;
};

const spanOf = (points: [number, number][], axis: 0 | 1): [number, number] => {
  const values = points.map((point) => point[axis]);

  return [Math.min(...values), Math.max(...values)];
};

describe.each([
  { size: 20, arrow: IconArrowUpSmall20, cross: IconCrossSmall20, chevron: IconChevronDown20, shaft: 8 },
  { size: 16, arrow: IconArrowUpSmall16, cross: IconCrossSmall16, chevron: IconChevronDown16, shaft: 7 },
])('IconArrowUpSmall$size', ({ size, arrow, cross, chevron, shaft }) => {
  const [stem = [], head = []] = strokesOf(arrow);

  it('is exactly as wide as the small close it sits beside', () => {
    expect(spanOf(head, 0)).toEqual(spanOf(strokesOf(cross).flat(), 0));
  });

  it('has the chevron\'s head, pointing up', () => {
    const [chevronPoints = []] = strokesOf(chevron);
    const [top] = spanOf(head, 1);
    const [chevronTop, chevronBottom] = spanOf(chevronPoints, 1);

    expect(head.map(([x, y]) => [x, y - top])).toEqual(chevronPoints.map(([x, y]) => [x, chevronBottom - y]));
    expect(chevronBottom - chevronTop).toBe(spanOf(head, 1)[1] - top);
  });

  it('has a short shaft that ends on the head\'s tip', () => {
    const [top, bottom] = spanOf(stem, 1);

    expect(bottom - top).toBe(shaft);
    expect(spanOf(stem, 0)).toEqual([size / 2, size / 2]);
    expect(top).toBe(spanOf(head, 1)[0]);
  });

  it('sits on the centre of its canvas', () => {
    const all = [...stem, ...head];

    expect((spanOf(all, 0)[0] + spanOf(all, 0)[1]) / 2).toBe(size / 2);
    expect((spanOf(all, 1)[0] + spanOf(all, 1)[1]) / 2).toBe(size / 2);
  });

  it('draws the same line as every Blok Line icon', () => {
    expect(arrow).toContain('stroke-width="1.25"');
    expect(arrow).toContain('stroke-linecap="round"');
    expect(arrow).toContain(`viewBox="0 0 ${size} ${size}"`);
  });
});
