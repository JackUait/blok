import { describe, expect, it } from 'vitest';
import { boxOf, centerOf, clamp, ease, h3, hullOf, outlineOf, parsePath, rect, sized } from './geometry';
import { LOOPS, ZZZ } from '../../../../brand/character/drawing';

describe('toy box geometry', () => {
  // The doodle's hit box: every point of the drawn line inside it, with the pen's width around it.
  it('boxes a pen path tightly, padded on every side', () => {
    const pts = parsePath(LOOPS).flatMap((sub) => sub.pts);
    const xs = pts.map(([x]) => x), ys = pts.map(([, y]) => y);
    const box = boxOf(LOOPS, 0.5);

    expect(box.w).toBeCloseTo(Math.max(...xs) - Math.min(...xs) + 1);
    expect(box.h).toBeCloseTo(Math.max(...ys) - Math.min(...ys) + 1);
    expect(box.cx).toBeCloseTo((Math.max(...xs) + Math.min(...xs)) / 2);
    expect(box.cy).toBeCloseTo((Math.max(...ys) + Math.min(...ys)) / 2);
  });

  it('reads straight path commands into one run of points', () => {
    expect(parsePath('M0 0h2l1 1')).toEqual([{ pts: [[0, 0], [2, 0], [3, 1]], curved: false }]);
  });

  it('starts a new run at every move', () => {
    const subs = parsePath(ZZZ);

    expect(subs).toHaveLength(3);
    expect(subs.every((sub) => sub.pts.length === 4 && !sub.curved)).toBe(true);
  });

  it('cuts a curve into fourteen steps that end on its last point', () => {
    const [sub] = parsePath('M0 0c1 0 2 1 3 3');

    expect(sub.curved).toBe(true);
    expect(sub.pts).toHaveLength(15);
    expect(sub.pts[14][0]).toBeCloseTo(3);
    expect(sub.pts[14][1]).toBeCloseTo(3);
  });

  it('rounds a corner with an arc of the given radius', () => {
    const ring = outlineOf(rect(100, 60, 10), 1);

    ring.forEach(([x, y, lim]) => {
      expect(Math.abs(x)).toBeLessThanOrEqual(50 + 1e-9);
      expect(Math.abs(y)).toBeLessThanOrEqual(30 + 1e-9);
      expect(lim).toBeCloseTo(10);
      // No point is left in the square corner the arc cut away.
      if (Math.abs(x) > 40 && Math.abs(y) > 20) expect(Math.hypot(Math.abs(x) - 40, Math.abs(y) - 20)).toBeCloseTo(10);
    });
    expect(ring.some(([x, y]) => Math.abs(x) > 40 && Math.abs(y) > 20)).toBe(true);
  });

  it('never lets a corner eat more than half of a side', () => {
    const ring = outlineOf(rect(10, 10, 20), 1);

    ring.forEach(([, , lim]) => expect(lim).toBeCloseTo(4.8));
  });

  it('keeps a corner with no radius sharp', () => {
    expect(outlineOf([[0, 0, 0], [10, 0, 0], [0, 10, 0]], 1)).toEqual([[0, 0, Infinity], [10, 0, Infinity], [0, 10, Infinity]]);
  });

  it('scales and moves a ring', () => {
    expect(sized([[2, 4, 1]], 2, 1, 3)).toEqual([[3, 5, 2]]);
  });

  it('drops inner points from a hull and finds its middle', () => {
    const hull = hullOf([[0, 0], [4, 0], [4, 4], [0, 4], [2, 2], [1, 3]]);

    expect(hull).toHaveLength(4);
    expect(centerOf(hull)).toEqual([2, 2]);
  });

  it('eases and clamps without leaving the range', () => {
    expect(ease(0)).toBe(0);
    expect(ease(0.5)).toBe(0.5);
    expect(ease(1)).toBe(1);
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-5, 0, 3)).toBe(0);
    expect(h3(1.3, 2, 2.7)).toBeGreaterThanOrEqual(0);
    expect(h3(1.3, 2, 2.7)).toBeLessThan(1);
    expect(h3(1.3, 2, 2.7)).toBe(h3(1.3, 2, 2.7));
  });
});
