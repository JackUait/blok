import { describe, expect, it } from 'vitest';
import { brushInk, centerInk, inkBounds, inkShown, penStroke, type Ink } from './pen';

/** A sheet of ink W by H with the given pixels filled. */
const sheet = (W: number, H: number, on: (x: number, y: number) => number): Pick<Ink, 'W' | 'H' | 'ink' | 'spots'> => {
  const ink = new Uint8Array(W * H), spots: number[] = [];

  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { ink[y * W + x] = on(x, y); if (ink[y * W + x] > 8) spots.push(y * W + x); }

  return { W, H, ink, spots: Int32Array.from(spots) };
};

describe('penStroke', () => {
  it('turns a lone point into a dot the pen touches once', () => {
    const dot = penStroke([[4, 7]], 3);

    expect(dot.pts).toEqual([[4, 7]]);
    expect(dot.at).toEqual([0]);
    expect(dot.a).toEqual([4, 7]);
    expect(dot.b).toEqual([4, 7]);
  });

  it('keeps both ends of a line and runs its time from 0 to 1 without going back', () => {
    const line = penStroke([[0, 0], [60, 0]], 3);

    expect(line.a).toEqual([0, 0]);
    expect(line.b[0]).toBeCloseTo(60, 5);
    expect(line.len).toBeCloseTo(60, 1);
    expect(line.at[0]).toBe(0);
    expect(line.at.at(-1)).toBeCloseTo(1, 10);
    for (let n = 1; n < line.at.length; n += 1) expect(line.at[n]).toBeGreaterThan(line.at[n - 1]);
  });

  it('moves slower at each end of a stroke than in its middle', () => {
    const { at } = penStroke([[0, 0], [120, 0]], 3), mid = at.length >> 1;

    expect(at[1] - at[0]).toBeGreaterThan(at[mid + 1] - at[mid]);
    expect(at[at.length - 1] - at[at.length - 2]).toBeGreaterThan(at[mid + 1] - at[mid]);
  });

  it('keeps a turn back on itself sharp, and rounds a gentler corner', () => {
    const reach = (pts: number[][]): number => Math.min(...pts.map((p) => Math.hypot(p[0] - 40, p[1])));

    expect(reach(penStroke([[0, 0], [40, 0], [10, 20]], 3).pts)).toBeLessThan(0.01);
    expect(reach(penStroke([[0, 0], [40, 0], [40, 40]], 3).pts)).toBeGreaterThan(0.5);
  });

  it('hurries back over a stretch the pen has already drawn', () => {
    const fresh = penStroke([[0, 0], [80, 0]], 3), again = penStroke([[0, 0], [80, 0, 1]], 3);

    expect(again.time).toBeLessThan(fresh.time * .2);
  });
});

describe('inkBounds', () => {
  it('finds where the ink starts and ends and where its weight sits', () => {
    // A heavy block at the left and one faint far pixel that weighs little.
    const ink = sheet(20, 10, (x, y) => (x >= 2 && x <= 5 && y >= 3 && y <= 6 ? 255 : x === 15 && y === 4 ? 60 : 0));
    const b = inkBounds(ink);

    expect([b.x0, b.x1, b.y0, b.y1]).toEqual([2, 16, 3, 7]);
    expect(b.mx).toBeGreaterThan(3.5);
    expect(b.mx).toBeLessThan(3.7);
    expect(b.my).toBeCloseTo(4.5, 1);
  });

  it('ignores ink too faint to see', () => {
    const b = inkBounds(sheet(20, 10, (x, y) => (x === 4 && y === 4 ? 255 : x === 18 ? 30 : 0)));

    expect([b.x0, b.x1]).toEqual([4, 5]);
  });

  it('falls back to the whole sheet when there is no ink', () => {
    expect(inkBounds(sheet(20, 10, () => 0))).toEqual({ x0: 0, x1: 20, y0: 0, y1: 10, mx: 10, my: 5 });
  });
});

describe('centerInk', () => {
  // The lab's own "Hello": a 738x435 canvas drawn at 229px, shown at 228.8px in a 900px box.
  const ink = { W: 738, H: 435, F: 229 };
  const bounds = { x0: 300, x1: 466.4788268166131, y0: 200, y1: 235.61067265076815, mx: 383.2394134083065, my: 217.80533632538408 };

  it('places a greeting the way the lab does', () => {
    const at = centerInk(ink, bounds, 228.8, 900);

    expect(at.width).toBeCloseTo(737.355, 3);
    expect(at.height).toBeCloseTo(434.62, 3);
    expect(at.marginX).toBeCloseTo(-368.678, 3);
    expect(at.shiftX).toBeCloseTo(-14.227, 3);
    expect(at.shiftY).toBeCloseTo(-0.30507, 4);
  });

  it('shrinks a greeting whose ink is wider than the box, and never enlarges one', () => {
    const wide = { ...bounds, x0: 10, x1: 710 };

    expect(centerInk(ink, wide, 229, 350).width).toBeCloseTo(738 / 2, 6);
    expect(centerInk(ink, wide, 229, 5000).width).toBe(738);
  });
});

describe('inkShown', () => {
  it('shows nothing before the pen arrives, then lets the ink soak in, then all of it', () => {
    expect(inkShown(200, 100, 99)).toBe(0);
    expect(inkShown(200, 100, 100)).toBe(0);
    expect(inkShown(200, 100, 109)).toBe(100);
    expect(inkShown(200, 100, 118)).toBe(200);
    expect(inkShown(200, 100, Infinity)).toBe(200);
  });
});

describe('brushInk', () => {
  // A bar 40 long and 7 thick, written left to right in one second.
  const bar = (): Ink => {
    const base = sheet(60, 21, (x, y) => (x >= 10 && x < 50 && y >= 7 && y < 14 ? 255 : 0));

    return {
      ...base, pad: 0, base: 14, F: 20, end: 1000,
      T: new Float32Array(60 * 21).fill(500),
      strokes: [{ pts: [[10, 10], [49, 10]], at: [0, 1], from: 0, dur: 1000, dot: false }],
    };
  };

  it('inks the bar in the direction the pen travels', () => {
    const { T } = brushInk(bar()), at = (x: number): number => T[10 * 60 + x];

    expect(at(12)).toBeLessThan(at(25));
    expect(at(25)).toBeLessThan(at(47));
  });

  it('gives every dot of ink a time, and ends when the last one is reached', () => {
    const ink = bar(), brush = brushInk(ink);
    const times = Array.from(ink.spots, (n) => brush.T[n]);

    expect(times.every(Number.isFinite)).toBe(true);
    expect(brush.end).toBe(Math.max(...times));
  });

  it('works the times out once', () => {
    const ink = bar();

    expect(brushInk(ink)).toBe(brushInk(ink));
  });
});
