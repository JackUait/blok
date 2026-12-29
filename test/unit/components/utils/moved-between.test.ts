import { describe, expect, it } from 'vitest';

import { movedBetween } from '../../../../src/components/utils/moved-between';

const moved = (before: string, after: string): string | null => {
  const answer = movedBetween([ ...before ], [ ...after ]);

  return answer === null ? null : `${answer.items.join('')} ${answer.isRun ? 'run' : 'mixed'}`;
};

describe('movedBetween', () => {
  it('names the shorter of two runs that changed places', () => {
    expect(moved('abcdefg', 'acdefbg')).toBe('b run');
    expect(moved('abcdefg', 'afbcdeg')).toBe('f run');
    expect(moved('abcdefg', 'adebcfg')).toBe('bc run');
  });

  it('names everything between the ends that stayed when more changed', () => {
    expect(moved('abcdef', 'adcbef')).toBe('dcb mixed');
  });

  it('names nothing for the same order, and gives up on another number of items', () => {
    expect(moved('abc', 'abc')).toBe(' run');
    expect(moved('abc', 'ab')).toBeNull();
  });
});
