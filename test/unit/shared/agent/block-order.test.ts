import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BlockOrder } from '../../../../src/shared/agent/block-order';

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the order of a document in runs', () => {
  it('takes no slice of the whole list: Jint gives each one room for all of it', () => {
    const places = Array.from({ length: 200 }, (_, at) => ({ id: `b${at}`, depth: 0 }));
    const slices = vi.fn();
    const slice = places.slice.bind(places);

    places.slice = (...range) => {
      slices(...range);

      return slice(...range);
    };
    const order = BlockOrder.of(places);

    expect(slices.mock.calls).toHaveLength(0);
    expect(order.places()).toEqual([...places]);
    expect(order.depthOf('b199')).toBe(0);
  });
});
