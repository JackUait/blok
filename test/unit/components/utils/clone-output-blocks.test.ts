import { describe, expect, it } from 'vitest';
import { cloneOutputBlocks } from '../../../../src/components/utils/clone-output-blocks';
import type { OutputBlockData } from '../../../../types';

/** One block whose data goes through structuredClone's refusal: a proxy. */
const cloneThroughProxy = (data: Record<string, unknown>): Record<string, unknown> => {
  const block: OutputBlockData = { id: 'a', type: 'plain', data: new Proxy(data, {}) };

  return cloneOutputBlocks([ block ])[0].data;
};

describe('cloneOutputBlocks', () => {
  it('copies nested objects and arrays of a proxied block', () => {
    const data = { list: [ { deep: [ 1, undefined ] } ], empty: null };
    const copy = cloneThroughProxy(data);

    expect(copy).toStrictEqual(data);
    expect(copy.list).not.toBe(data.list);
  });

  it('keeps functions and class instances by reference beside copied data', () => {
    class Money {
      public amount = 1;
    }
    const format = (): string => 'x';
    const money = new Money();
    const nested = { format, money };
    const copy = cloneThroughProxy({ nested });

    expect(copy.nested).not.toBe(nested);
    expect(copy.nested).toStrictEqual({ format, money });
    expect((copy.nested as typeof nested).money).toBe(money);
  });

  it('copies a date beside a function, as structuredClone does', () => {
    const at = new Date(5);
    const copy = cloneThroughProxy({ at, format: () => 'x' });

    expect(copy.at).toEqual(at);
    expect(copy.at).not.toBe(at);
  });

  it('keeps cycles and shared references', () => {
    const shared = { n: 1 };
    const data: Record<string, unknown> = { left: shared, right: shared };

    data.self = shared;
    Object.assign(shared, { back: shared });
    const copy = cloneThroughProxy(data);

    expect(copy.left).toBe(copy.right);
    expect(copy.left).not.toBe(shared);
    expect((copy.left as { back?: unknown }).back).toBe(copy.left);
  });

  it('keeps an own __proto__ key as plain data', () => {
    const data: Record<string, unknown> = JSON.parse('{"__proto__":{"admin":true}}');
    const copy = cloneThroughProxy(data);

    expect(Object.getPrototypeOf(copy)).toBe(Object.prototype);
    expect(Object.hasOwn(copy, '__proto__')).toBe(true);
  });
});
