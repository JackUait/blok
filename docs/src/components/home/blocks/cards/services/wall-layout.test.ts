import { describe, it, expect } from 'vitest';
import { layWall } from './wall-layout';

const W = 526;
const H = 424;

describe('layWall', () => {
  it('fits the whole wall as a plain grid with no names', () => {
    const wall = layWall(W, H, 111);

    expect(wall.named).toBe(false);
    expect(wall.label).toBe(0);
    expect(wall.gap).toBe(8);
    expect(wall.places).toHaveLength(111);
    expect(wall.places[0]).toEqual([0, wall.top]);
    expect(wall.places[1][0]).toBeCloseTo(wall.size + 8, 5);

    const last = wall.places[110];

    expect(last[0] + wall.size).toBeLessThanOrEqual(W + 0.5);
    expect(last[1] + wall.size).toBeLessThanOrEqual(H + 0.5);
  });

  it('never grows an icon of a full wall past 132px', () => {
    expect(layWall(4000, 4000, 30).size).toBe(132);
  });

  it('names the icons when twelve or fewer are left', () => {
    expect(layWall(W, H, 13).named).toBe(false);

    const wall = layWall(W, H, 12);

    expect(wall.named).toBe(true);
    expect(wall.label).toBeGreaterThanOrEqual(26);
    expect(wall.label).toBeLessThanOrEqual(44);
    expect(wall.gap).toBeGreaterThanOrEqual(14);
  });

  it('caps one, two and three icons at 340, 300 and 270px', () => {
    expect(layWall(4000, 4000, 1).size).toBe(340);
    expect(layWall(4000, 4000, 2).size).toBe(300);
    expect(layWall(4000, 4000, 3).size).toBe(270);
    expect(layWall(4000, 4000, 4).size).toBe(240);
  });

  it('sets rows of even length, each one centered', () => {
    const wall = layWall(W, H, 10);
    const rows = new Map<number, number[]>();

    for (const [x, y] of wall.places) {
      rows.set(y, [...(rows.get(y) ?? []), x]);
    }

    const lengths = [...rows.values()].map((row) => row.length);

    expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThanOrEqual(1);

    for (const row of rows.values()) {
      const left = row[0];
      const right = W - (row[row.length - 1] + wall.size);

      expect(left).toBeCloseTo(right, 5);
    }
  });

  it('keeps every named icon and its name inside the wall', () => {
    for (const count of [1, 2, 3, 6, 7, 8, 9, 10]) {
      const wall = layWall(W, H, count);

      for (const [x, y] of wall.places) {
        expect(x).toBeGreaterThanOrEqual(-0.5);
        expect(x + wall.size).toBeLessThanOrEqual(W + 0.5);
        expect(y + wall.size + wall.label).toBeLessThanOrEqual(H + 0.5);
      }
    }
  });

  it('sizes the name with the icon, between 13 and 22px', () => {
    expect(layWall(W, H, 111).labelFont).toBe(13);
    expect(layWall(W, H, 1).labelFont).toBe(22);
  });
});
