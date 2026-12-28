import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { firstPast, itemsTouching } from '../../../../src/components/utils/stacked-items';

/** Items one under the other; null is a hidden one. */
const stack = (heights: Array<number | null>, left = 0): { items: Element[]; reads: () => number } => {
  const next = { top: 0 };
  const counted = { reads: 0 };
  const items = heights.map((height) => {
    const item = document.createElement('div');
    const top = next.top;

    next.top += height === null ? 0 : height + 8;
    vi.spyOn(item, 'getBoundingClientRect').mockImplementation(() => {
      counted.reads++;

      return height === null ? new DOMRect() : new DOMRect(left, top, 200, height);
    });

    return item;
  });

  return { items, reads: () => counted.reads };
};

const touchingEach = (items: Element[], band: { left: number; top: number; right: number; bottom: number }): Element[] =>
  items.filter((item) => {
    const rect = item.getBoundingClientRect();

    return rect.width > 0 && rect.right > band.left && rect.left < band.right && rect.bottom > band.top && rect.top < band.bottom;
  });

describe('stacked items', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const LISTS: Array<Array<number | null>> = [
    [],
    [null],
    [null, null, null],
    [40],
    [40, 60, 20, 90],
    [null, 40, null, null, 60, 20, null],
    Array.from({ length: 57 }, (_, at) => (at % 7 === 3 || (at > 20 && at < 30) ? null : 20 + ((at * 37) % 90))),
  ];

  it('finds the same items as measuring each one, for any box', () => {
    LISTS.forEach((heights) => {
      const { items } = stack(heights);

      Array.from({ length: 120 }, (_, at) => at * 31 - 40).forEach((top) => {
        [0, 1, 45, 700].forEach((height) => {
          const band = { left: 50, right: 60, top, bottom: top + height };

          expect(itemsTouching(items, band)).toEqual(touchingEach(items, band));
        });
      });
      expect(itemsTouching(items, { left: 300, right: 400, top: -10, bottom: 9000 })).toEqual([]);
    });
  });

  it('finds the first item past a place, over hidden ones', () => {
    const { items } = stack([null, 40, null, 60, null]);
    const below = (y: number): number => firstPast(items, (rect) => rect.top > y);

    expect([-1, 0, 47, 48, 200].map(below)).toEqual([1, 3, 3, 5, 5]);
  });

  it('measures a few of thousands', () => {
    const { items, reads } = stack(Array.from({ length: 4000 }, () => 40));

    expect(itemsTouching(items, { left: 0, right: 10, top: 96_000, bottom: 96_100 })).toHaveLength(3);
    expect(reads()).toBeLessThan(20);
  });
});
