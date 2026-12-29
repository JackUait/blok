import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendAll, insertAll, largest, replaceAll, smallest } from '../../../src/shared/large-arrays';

/** More items than a call can take as arguments. */
const MANY = 300_000;
const numbers = (length: number, from = 0): number[] => Array.from({ length }, (_, index) => from + index);

describe('large arrays', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('appends more items than a call can take as arguments', () => {
    const target = [-1];

    appendAll(target, numbers(MANY));

    expect(target).toHaveLength(MANY + 1);
    expect([target[0], target[1], target[MANY]]).toEqual([-1, 0, MANY - 1]);
  });

  it('inserts many items in order, between the ones that are there', () => {
    const target = [-2, -1];

    insertAll(target, 1, numbers(MANY));

    expect(target).toHaveLength(MANY + 2);
    expect(target.slice(1, -1)).toEqual(numbers(MANY));
    expect([target[0], target[MANY + 1]]).toEqual([-2, -1]);
  });

  it('inserts at the end when the index is past it, as splice does', () => {
    const target = [1];

    insertAll(target, 9, [2, 3]);

    expect(target).toEqual([1, 2, 3]);
  });

  it('replaces every item and keeps the same array', () => {
    const target = [7, 8, 9];
    const held = target;

    replaceAll(target, numbers(MANY));

    expect(held).toHaveLength(MANY);
    expect(held[MANY - 1]).toBe(MANY - 1);
  });

  it('replaces an array with its own items', () => {
    const target = [1, 2, 3];

    replaceAll(target, target);

    expect(target).toEqual([1, 2, 3]);
  });

  it('finds the smallest and the largest of many numbers', () => {
    const many = numbers(MANY, 5);

    expect([smallest(many), largest(many)]).toEqual([5, MANY + 4]);
  });

  it('answers as Math.min and Math.max do for no numbers', () => {
    expect([smallest([]), largest([])]).toEqual([Infinity, -Infinity]);
  });
});
