import { describe, expect, it } from 'vitest';

import { splitTrail } from '../../../../src/components/breadcrumbs/trail';

const pages = (count: number): Array<{ pageId: string }> =>
  Array.from({ length: count }, (_, index) => ({ pageId: `p${index + 1}` }));
const ids = (list: ReadonlyArray<{ pageId: string }>): string[] => list.map((page) => page.pageId);

describe('splitTrail', () => {
  it('shows a block trail of up to 4 pages whole', () => {
    [1, 3, 4].forEach((count) => {
      const split = splitTrail(pages(count), 'block');

      expect(ids(split.head)).toEqual(ids(pages(count)));
      expect(split.hidden).toEqual([]);
      expect(split.tail).toEqual([]);
    });
  });

  it('folds a longer block trail to the first page, "…" and the last 3', () => {
    const five = splitTrail(pages(5), 'block');
    const seven = splitTrail(pages(7), 'block');

    expect([ids(five.head), ids(five.hidden), ids(five.tail)]).toEqual([['p1'], ['p2'], ['p3', 'p4', 'p5']]);
    expect([ids(seven.head), ids(seven.hidden), ids(seven.tail)]).toEqual([['p1'], ['p2', 'p3', 'p4'], ['p5', 'p6', 'p7']]);
  });

  it('folds a bar trail past 3 pages to the first page, "…" and the last 2', () => {
    const three = splitTrail(pages(3), 'bar');
    const four = splitTrail(pages(4), 'bar');

    expect(ids(three.head)).toEqual(['p1', 'p2', 'p3']);
    expect(three.hidden).toEqual([]);
    expect([ids(four.head), ids(four.hidden), ids(four.tail)]).toEqual([['p1'], ['p2'], ['p3', 'p4']]);
  });
});
