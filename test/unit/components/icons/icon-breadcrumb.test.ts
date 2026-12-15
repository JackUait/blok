/**
 * The Breadcrumb block's glyph (Notion's page with a "#") and Notion's `arrowTurnDownRightSmall` (↳).
 */
import { describe, expect, it } from 'vitest';
import {
  IconArrowTurnDownRight16,
  IconArrowTurnDownRight20,
  IconBreadcrumb16,
  IconBreadcrumb20,
  IconFile16,
  IconFile20,
  IconReturn16,
  IconReturn20,
} from '../../../../src/components/icons';

const parse = (icon: string): Document => new DOMParser().parseFromString(icon, 'image/svg+xml');

const framesOf = (icon: string): string[][] =>
  Array.from(parse(icon).querySelectorAll('rect'), rect => ['x', 'y', 'width', 'height', 'rx'].map(name => rect.getAttribute(name) ?? ''));

const pathsOf = (icon: string): string[] =>
  Array.from(parse(icon).querySelectorAll('path'), path => path.getAttribute('d') ?? '');

interface Line { x1: number; y1: number; x2: number; y2: number }

/** Reads a hash written as `Mx yv…` and `Mx yh…` strokes. */
const linesOf = (d: string): Line[] =>
  Array.from(d.matchAll(/M([\d.]+) ([\d.]+)([vh])([\d.]+)/g), ([, x, y, axis, len]) => {
    const [x1, y1, n] = [Number(x), Number(y), Number(len)];

    return axis === 'v' ? { x1, y1, x2: x1, y2: y1 + n } : { x1, y1, x2: x1 + n, y2: y1 };
  });

// The folded sheet's box: x, y, width, height.
describe.each([
  { icon: IconBreadcrumb20, sheet: IconFile20, box: [4.5, 3, 11, 14], size: 20, minGap: 2.25, minFrameGap: 2.25, offCentre: 0 },
  // A 9-wide sheet with a fold leaves room for the hash only 0.25 left of centre.
  { icon: IconBreadcrumb16, sheet: IconFile16, box: [3.5, 2, 9, 12], size: 16, minGap: 2.75, minFrameGap: 2, offCentre: 0.25 },
])('IconBreadcrumb$size', ({ icon, sheet, box, size, minGap, minFrameGap, offCentre }) => {
  it('draws the folded sheet every page uses', () => {
    const own = pathsOf(sheet);

    expect(pathsOf(icon).slice(0, own.length)).toEqual(own);
    expect(framesOf(icon)).toEqual([]);
  });

  it('puts an open hash in the lower half of the sheet, clear of the frame', () => {
    const [fx, fy, fw, fh] = box;
    const paths = pathsOf(icon).slice(pathsOf(sheet).length);

    expect(paths).toHaveLength(1);

    const lines = linesOf(paths[0] ?? '');
    const verticals = lines.filter(l => l.x1 === l.x2);
    const horizontals = lines.filter(l => l.y1 === l.y2);

    expect(verticals).toHaveLength(2);
    expect(horizontals).toHaveLength(2);

    const [v1, v2] = verticals;
    const [h1, h2] = horizontals;

    expect(Math.abs(v2.x1 - v1.x1)).toBeGreaterThanOrEqual(minGap);
    expect(Math.abs(h2.y1 - h1.y1)).toBeGreaterThanOrEqual(minGap);

    // The bars cross past each other, so it reads as "#", not a box. 0.5 is all a 9-wide sheet leaves on 16.
    for (const h of horizontals) {
      expect(Math.min(v1.x1, v2.x1) - h.x1).toBeGreaterThanOrEqual(0.5);
      expect(h.x2 - Math.max(v1.x1, v2.x1)).toBeGreaterThanOrEqual(0.5);
    }
    for (const v of verticals) {
      expect(Math.min(h1.y1, h2.y1) - v.y1).toBeGreaterThanOrEqual(1);
      expect(v.y2 - Math.max(h1.y1, h2.y1)).toBeGreaterThanOrEqual(1);
    }

    const xs = lines.flatMap(l => [l.x1, l.x2]);
    const ys = lines.flatMap(l => [l.y1, l.y2]);

    expect(Math.min(...xs) - fx).toBeGreaterThanOrEqual(minFrameGap);
    expect(fx + fw - Math.max(...xs)).toBeGreaterThanOrEqual(minFrameGap);
    expect(fy + fh - Math.max(...ys)).toBeGreaterThanOrEqual(minFrameGap);
    expect(size / 2 - (Math.min(...xs) + Math.max(...xs)) / 2).toBe(offCentre);
    expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeGreaterThan(size / 2);
  });
});

describe.each([
  { icon: IconArrowTurnDownRight20, mirror: IconReturn20, size: 20 },
  { icon: IconArrowTurnDownRight16, mirror: IconReturn16, size: 16 },
])('IconArrowTurnDownRight$size', ({ icon, mirror, size }) => {
  it('is one stroke: down, a round turn, then right into the arrowhead', () => {
    const [d] = pathsOf(icon);

    expect(pathsOf(icon)).toHaveLength(1);
    // The arc turns counter-clockwise: the mirror of IconReturn's clockwise turn.
    expect(d).toMatch(/ 0 0 0[ -]/);
    expect(pathsOf(mirror)[0]).toMatch(/ 0 0 1[ -]/);
  });

  it('starts its stroke and its head where IconReturn\'s mirror image does', () => {
    const starts = (svg: string): number[][] =>
      Array.from((pathsOf(svg)[0] ?? '').matchAll(/M([\d.]+) ([\d.]+)/g), m => [Number(m[1]), Number(m[2])]);

    expect(starts(icon)).toEqual(starts(mirror).map(([x, y]) => [size - x, y]));
  });
});
