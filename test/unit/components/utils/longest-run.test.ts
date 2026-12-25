import { describe, expect, it } from 'vitest';

import { longestRun } from '../../../../src/components/utils/longest-run';

const lengthByTrying = (numbers: number[]): number => {
  const best: number[] = [];

  numbers.forEach((number, at) => {
    best.push(1 + Math.max(0, ...best.filter((_, before) => numbers[before] < number)));
    expect(at).toBe(best.length - 1);
  });

  return Math.max(0, ...best);
};

describe('longestRun', () => {
  it('keeps everything that is already in order', () => {
    expect([...longestRun([0, 1, 2, 3])]).toEqual([0, 1, 2, 3]);
    expect([...longestRun([])]).toEqual([]);
  });

  it('leaves out the one number that is out of place', () => {
    expect([...longestRun([1, 2, 3, 0])].sort()).toEqual([1, 2, 3]);
    expect([...longestRun([3, 0, 1, 2])].sort()).toEqual([0, 1, 2]);
  });

  it('finds a longest rising run in every order of six numbers', () => {
    const orders = (rest: number[]): number[][] =>
      rest.length === 0 ? [[]] : rest.flatMap((first) => orders(rest.filter((other) => other !== first)).map((order) => [first, ...order]));

    orders([0, 1, 2, 3, 4, 5]).forEach((order) => {
      const run = longestRun(order);
      const kept = order.filter((number) => run.has(number));

      expect(kept).toEqual([...kept].sort((a, b) => a - b));
      expect(kept).toHaveLength(lengthByTrying(order));
    });
  });
});
