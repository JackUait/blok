import { describe, expect, it } from 'vitest';
import { rowPickAfter } from '../../../../src/tools/database/row-steps';

describe('rowPickAfter: the row an arrow picks in a view (RULES C8)', () => {
  const rows = [ 'a', 'b', 'c' ];

  it('enters at the first or last shown row', () => {
    expect(rowPickAfter(rows, null, 'enter-first')).toBe('a');
    expect(rowPickAfter(rows, null, 'enter-last')).toBe('c');
  });

  it('enters nowhere when the view shows no row', () => {
    expect(rowPickAfter([], null, 'enter-first')).toBeNull();
    expect(rowPickAfter([], null, 'enter-last')).toBeNull();
  });

  it('moves one row at a time', () => {
    expect(rowPickAfter(rows, 'b', 'next')).toBe('c');
    expect(rowPickAfter(rows, 'b', 'previous')).toBe('a');
  });

  it('stops at the edges', () => {
    expect(rowPickAfter(rows, 'c', 'next')).toBeNull();
    expect(rowPickAfter(rows, 'a', 'previous')).toBeNull();
  });

  it('has nowhere to go from a row the view no longer shows', () => {
    expect(rowPickAfter(rows, 'gone', 'next')).toBeNull();
    expect(rowPickAfter(rows, null, 'previous')).toBeNull();
  });
});
