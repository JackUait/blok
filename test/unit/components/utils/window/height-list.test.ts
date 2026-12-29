import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HeightList } from '../../../../../src/components/utils/window/height-list';

/** A fixed sequence, so a failure repeats. */
const randomFrom = (seed: number): ((below: number) => number) => {
  const state = { value: seed };

  return (below) => {
    state.value = (state.value * 16807) % 2147483647;

    return state.value % below;
  };
};

const plainSum = (heights: number[], end: number): number => heights.slice(0, end).reduce((total, height) => total + height, 0);

const plainRowAt = (heights: number[], y: number): number => {
  const sum = { value: 0 };
  const found = heights.findIndex((height) => {
    sum.value += height;

    return sum.value > y;
  });

  return found === -1 ? heights.length - 1 : found;
};

const MILLION = 1_000_000;

describe('HeightList', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is empty at first', () => {
    const list = new HeightList();

    expect([list.count, list.height, list.rowAt(10), list.topOf(0)]).toEqual([0, 0, -1, 0]);
  });

  it('gives rows nobody measured the same height', () => {
    const list = new HeightList(MILLION, 40);

    expect(list.height).toBe(40 * MILLION);
    expect(list.topOf(500_000)).toBe(20_000_000);
    expect(list.rowAt(20_000_039)).toBe(500_000);
    expect(list.rowAt(20_000_040)).toBe(500_001);
  });

  it('passes over rows without a height, and stops at the ends', () => {
    const list = new HeightList(5, 10);

    list.fit(1, 4, 0);

    expect([list.rowAt(-5), list.rowAt(9), list.rowAt(10), list.rowAt(99)]).toEqual([0, 0, 4, 4]);
  });

  it('shares the height of a measured stretch between its rows', () => {
    const list = new HeightList(3000, 10);

    list.fit(100, 2900, 28_000 * 2);

    expect(list.topOf(100)).toBeCloseTo(1000);
    expect(list.heightOf(1500)).toBeCloseTo(20);
    expect(list.topOf(2900)).toBeCloseTo(57_000);
    expect(list.height).toBeCloseTo(58_000);
  });

  it.each([1, 2, 3, 4, 5, 6])('answers like a plain sum after random edits (seed %i)', (seed) => {
    const random = randomFrom(seed * 7919);
    const plain = Array.from({ length: 1400 }, () => 20);
    const list = new HeightList(plain.length, 20);

    Array.from({ length: 300 }).forEach(() => {
      const kind = random(10);
      const row = random(plain.length);

      if (kind < 5) {
        const height = random(4) === 0 ? 0 : 5 + random(90);

        plain[row] = height;
        list.setHeight(row, height);
      } else if (kind < 7) {
        const count = 1 + random(random(5) === 0 ? 700 : 4);
        const at = random(plain.length + 1);

        plain.splice(at, 0, ...Array.from({ length: count }, () => 33));
        list.insert(at, count, 33);
      } else if (kind < 9) {
        const count = Math.min(1 + random(random(5) === 0 ? 700 : 4), plain.length - 10);

        plain.splice(row, count);
        list.remove(row, count);
      } else {
        const to = Math.min(plain.length, row + 1 + random(1200));

        plain.fill(17, row, to);
        list.fit(row, to, 17 * (to - row) + 1);
        list.fit(row, to, 17 * (to - row));
      }

      const asked = random(plain.length + 1);
      // Never on a border: a sum of parts may miss it by a hair.
      const y = plainSum(plain, asked) + 0.5;

      expect(list.count).toBe(plain.length);
      expect(list.topOf(asked)).toBeCloseTo(plainSum(plain, asked), 4);
      expect(list.rowAt(y)).toBe(plainRowAt(plain, y));
    });
  });

  it('touches a handful of heights for one change among a million rows', () => {
    const list = new HeightList(MILLION, 40);
    const random = randomFrom(11);

    Array.from({ length: 2000 }).forEach(() => list.setHeight(random(MILLION), 10 + random(80)));

    const made = vi.spyOn(Array.prototype, 'fill');

    list.setHeight(400_000, 77);
    list.insert(600_000, 1);
    list.remove(600_001, 1);

    // One stretch, not the list.
    expect(made.mock.contexts.map((stretch) => (stretch as unknown[]).length).every((length) => length <= 1024)).toBe(true);
    expect(list.heightOf(400_000)).toBe(77);
    expect(list.count).toBe(MILLION);
  });
});
