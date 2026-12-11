/**
 * The page layout builder's visibility glyphs (research/09 §5: Notion's
 * `eyeFill`, `eyeSlash`, `eyeClosed`). Always show reuses IconPreview20; the
 * other two are drawn from its eye.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IconEyeClosed20, IconEyeSlash20, IconPreview20 } from '../../../../src/components/icons';

const svg = (markup: string): SVGSVGElement => {
  const root = new DOMParser().parseFromString(markup, 'image/svg+xml').querySelector('svg');

  if (root === null) throw new Error('no svg');

  return root;
};
const paths = (markup: string): string[] => [...svg(markup).querySelectorAll('path')].map((path) => path.getAttribute('d') ?? '');
const numbers = (d: string): number[] => [...d.matchAll(/-?(?:\d*\.)?\d+/g)].map((m) => Number(m[0]));

type Point = [number, number];

const SIZES: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, a: 7, c: 6 };

/** The point one path command lands on; h and v keep the other coordinate. */
const stepTo = (lower: string, relative: boolean, chunk: number[], [x, y]: Point): Point => {
  const [ox, oy] = relative ? [x, y] : [0, 0];

  if (lower === 'h') {
    return [ox + chunk[0], y];
  }
  if (lower === 'v') {
    return [x, oy + chunk[0]];
  }

  return [ox + chunk[chunk.length - 2], oy + chunk[chunk.length - 1]];
};

/** Absolute end points of every subpath (M/L/H/V/A/C, curve handles left out). */
const subpathsOf = (d: string): Point[][] => {
  const subpaths: Point[][] = [];
  let current: Point[] = [];
  let point: Point = [0, 0];

  for (const [, letter, args] of d.matchAll(/([MLHVACZmlhvacz])([^MLHVACZmlhvacz]*)/g)) {
    const lower = letter.toLowerCase();
    const size = SIZES[lower] ?? 0;
    const values = (args.match(/-?(?:\d*\.)?\d+/g) ?? []).map(Number);

    if (lower === 'z') {
      point = current[0] ?? point;
      continue;
    }
    if (lower === 'm') {
      current = [];
      subpaths.push(current);
    }
    for (let i = 0; i + size <= values.length; i += size) {
      point = stepTo(lower, letter === lower, values.slice(i, i + size), point);
      current.push(point);
    }
  }

  return subpaths;
};

describe('eye icons', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('slashes the open eye: same outline, a solid pupil the size of the iris, plus one diagonal', () => {
    const [eye] = paths(IconPreview20);
    const slashed = paths(IconEyeSlash20);
    const iris = svg(IconPreview20).querySelector('circle');
    const pupil = svg(IconEyeSlash20).querySelector('circle');
    const place = (circle: Element | null): Array<string | null | undefined> => ['cx', 'cy', 'r'].map((name) => circle?.getAttribute(name));

    expect(slashed).toContain(eye);
    expect(place(pupil)).toEqual(place(iris));
    // The slash covers the ring's whole hole, so a ring would leave two slivers.
    expect(pupil?.getAttribute('fill')).toBe('currentColor');
    expect(pupil?.hasAttribute('stroke')).toBe(false);
    const [slash] = slashed.filter((d) => d !== eye).flatMap(subpathsOf);
    const [[x1, y1], [x2, y2]] = slash;

    expect(Math.sign(x2 - x1)).toBe(Math.sign(y2 - y1));
    expect(Math.abs(x2 - x1)).toBe(Math.abs(y2 - y1));
    expect(Math.abs(x2 - x1)).toBeGreaterThanOrEqual(10);
  });

  it('closes the eye with one lid that hangs between the open eye corners', () => {
    const [lid] = paths(IconEyeClosed20);
    const [x0, y0, c1x, c1y, c2x, c2y, x3, y3] = numbers(lid);
    // IconPreview20 is two arcs: M left-corner A ... right-corner A ... left-corner.
    const eye = numbers(paths(IconPreview20)[0]);
    const corners = [eye[0], eye[7]];

    expect(svg(IconEyeClosed20).querySelector('circle')).toBeNull();
    expect([x0, x3]).toEqual(corners);
    expect(y3).toBe(y0);
    // The handles sit below the corners and mirror each other.
    expect(c1y).toBeGreaterThan(y0);
    expect(c2y).toBe(c1y);
    expect(c1x - x0).toBe(x3 - c2x);
  });

  it('keeps every drawing inside x/y 3-17', () => {
    for (const d of [...paths(IconEyeSlash20), ...paths(IconEyeClosed20)]) {
      for (const n of subpathsOf(d).flat(2)) {
        expect(n).toBeGreaterThanOrEqual(3);
        expect(n).toBeLessThanOrEqual(17);
      }
    }
  });
});
