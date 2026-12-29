import { describe, expect, it } from 'vitest';

import { expectJoins, joinAfter } from '../../../../src/components/utils/child-list';

const LONG = 100;
const longList = (): string[] => Array.from({ length: LONG }, (_, at) => `k${at}`);

const expected = (list: readonly string[]): string[] => {
  expectJoins(list, list.length - 1);

  return [...list];
};

describe('joinAfter', () => {
  it('puts one id after another wherever they go, as a search would', () => {
    const list = longList();

    expected(list);
    const places: Array<string | null> = ['k99', 'n0', 'k3', 'n2', null, 'n4', 'k50'];
    const joined = places.reduce<{ fast: string[]; slow: string[] }>(({ fast, slow }, afterId, at) => {
      const next = joinAfter(fast, `n${at}`, afterId);
      const slot = afterId === null ? 0 : slow.indexOf(afterId) + 1;

      expect(next).not.toBeNull();

      return { fast: next ?? [], slow: [...slow.slice(0, slot), `n${at}`, ...slow.slice(slot)] };
    }, { fast: list, slow: [...list] });

    expect(joined.fast).toEqual(joined.slow);
    expect(list).toEqual(longList());
  });

  it('knows an id that was added in place before the first join', () => {
    const list = longList();

    expected(list);
    list.push('later');

    expect(joinAfter(list, 'new', 'k99')).toEqual([...longList(), 'new', 'later']);
  });

  it('leaves it to a search when it cannot know the answer', () => {
    const named = longList();
    const without = longList();
    const twice = [...longList(), 'k5'];
    const start = longList();

    [named, without, twice, start].forEach(expected);

    const added = joinAfter(start, 'first', 'k99') ?? [];

    expect(added).toHaveLength(LONG + 1);
    added.push('later');

    expect(joinAfter(named, 'k7', 'k6')).toBeNull();
    expect(joinAfter(without, 'new', 'nobody')).toBeNull();
    expect(joinAfter(twice, 'new', 'k99')).toBeNull();
    expect(joinAfter(added, 'new', 'first')).toBeNull();
    expect(joinAfter(longList(), 'new', 'k99')).toBeNull();
  });
});
