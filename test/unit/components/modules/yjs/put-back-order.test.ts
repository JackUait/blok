import { describe, expect, it } from 'vitest';

import { putBackOrder } from '../../../../../src/components/modules/yjs/put-back-order';

type Recorded = Map<string, { afterId: string | null }>;

/** The rule, word for word: the first block left whose own `afterId` is not left; when each waits, the first one. */
const byScanning = (recorded: Recorded): string[] => {
  const left = [...recorded.keys()];
  const order: string[] = [];

  while (left.length > 0) {
    const ready = left.findIndex((id) => {
      const afterId = recorded.get(id)?.afterId ?? null;

      return afterId === null || !left.includes(afterId);
    });

    order.push(...left.splice(Math.max(ready, 0), 1));
  }

  return order;
};

describe('putBackOrder', () => {
  it('puts each block after the one it was recorded after', () => {
    const recorded: Recorded = new Map([['c', { afterId: 'b' }], ['b', { afterId: 'a' }], ['a', { afterId: null }], ['z', { afterId: 'elsewhere' }]]);

    expect(putBackOrder(recorded)).toEqual(['a', 'b', 'c', 'z']);
  });

  it('gives the same order as scanning, blocks that wait for each other included', () => {
    const seed = { value: 7 };
    const random = (below: number): number => {
      seed.value = (seed.value * 1103515245 + 12345) % 2147483648;

      return Math.floor(seed.value / 65536) % below;
    };

    Array.from({ length: 3000 }).forEach(() => {
      const size = 1 + random(9);
      const recorded: Recorded = new Map(Array.from({ length: size }, (_, index) => {
        const after = random(size + 2);

        return [`${index}`, { afterId: after === size ? null : `${after}` }];
      }));

      expect(putBackOrder(recorded)).toEqual(byScanning(recorded));
    });
  });

  it('asks about each block a few times, however many there are', () => {
    const count = 2000;
    const asked = { count: 0 };
    const recorded: Recorded = new Map(Array.from({ length: count }, (_, index) => [`${count - index}`, {
      get afterId(): string | null {
        asked.count++;

        return index === count - 1 ? null : `${count - index - 1}`;
      },
    }]));

    expect(putBackOrder(recorded)[0]).toBe('1');
    expect(asked.count).toBeLessThan(count * 4);
  });
});
