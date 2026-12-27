import { describe, expect, it } from 'vitest';

import { listWithout } from '../../../../src/components/utils/child-list';

describe('listWithout', () => {
  it.each([
    [['a', 'b', 'c'], 'a', ['b', 'c']],
    [['a', 'b', 'c'], 'b', ['a', 'c']],
    [['a', 'b', 'c'], 'c', ['a', 'b']],
    [['b', 'a', 'b', 'c', 'b'], 'b', ['a', 'c']],
    [['a', 'c'], 'b', ['a', 'c']],
    [[], 'b', []],
  ])('%j without %s is %j', (items, item, rest) => {
    const before = [...items];
    const result = listWithout(items, item);

    expect(result).toEqual(rest);
    expect(result).not.toBe(items);
    expect(items).toEqual(before);
  });
});
