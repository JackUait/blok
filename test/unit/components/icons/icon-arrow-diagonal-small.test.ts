/**
 * Notion's arrowDiagonalUpRightSmall: the link to page's arrow. Shorter than the full diagonal
 * arrow, with the same head. Its path is the shaft, then the head: left end, tip, bottom end.
 */
import { describe, expect, it } from 'vitest';

import { IconArrowDiagonal16, IconArrowDiagonal20, IconArrowDiagonalSmall16, IconArrowDiagonalSmall20 } from '../../../../src/components/icons';

import { subpaths, type Point } from './kin-geometry';

const linesOf = (markup: string): Point[][] =>
  subpaths(new DOMParser().parseFromString(markup, 'image/svg+xml').querySelector('path')?.getAttribute('d') ?? '').map(({ line }) => line);

/** The head's two arms, measured from its tip. */
const armsOf = (head: Point[]): Point[] => [ head[0], head[2] ].map(([x, y]) => [ x - head[1][0], y - head[1][1] ]);

describe.each([
  { size: 20, arrow: IconArrowDiagonalSmall20, full: IconArrowDiagonal20, shaft: 9.5 },
  // Notion's 16 drawing runs its shaft over 7.44 units; Blok snaps it to the 0.25 grid.
  { size: 16, arrow: IconArrowDiagonalSmall16, full: IconArrowDiagonal16, shaft: 7.5 },
])('IconArrowDiagonalSmall$size', ({ size, arrow, full, shaft }) => {
  const [[[x0, y0], [x1, y1]], head] = linesOf(arrow);
  const [[fx0], [fx1]] = linesOf(full)[0];

  it(`has a ${shaft}-unit diagonal shaft, shorter than the full arrow's`, () => {
    expect(x1 - x0).toBe(shaft);
    expect(y0 - y1).toBe(shaft);
    expect(shaft).toBeLessThan(fx1 - fx0);
  });

  it('ends the shaft on the tip of the head', () => {
    expect(head[1]).toEqual([x1, y1]);
  });

  it('keeps the full arrow\'s head', () => {
    expect(armsOf(head)).toEqual(armsOf(linesOf(full)[1]));
  });

  it('sits on the centre of its canvas', () => {
    expect((x0 + x1) / 2).toBe(size / 2);
    expect((y0 + y1) / 2).toBe(size / 2);
  });

  it('draws the same line as every Blok Line icon', () => {
    expect(arrow).toContain('stroke-width="1.25"');
    expect(arrow).toContain('stroke-linecap="round"');
    expect(arrow).toContain(`viewBox="0 0 ${size} ${size}"`);
  });
});
