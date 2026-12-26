import { describe, expect, it } from 'vitest';
import { cutSelfReferences } from '../../../../src/components/utils/clone-output-blocks';

describe('cutSelfReferences', () => {
  it('returns the same object when nothing contains itself', () => {
    const shared = { color: 'red' };
    const data = { first: shared, second: shared, list: [shared, [1, 2]], when: new Date(0) };

    expect(cutSelfReferences(data)).toBe(data);
  });

  it('leaves out a value that contains itself and keeps the rest', () => {
    const data: Record<string, unknown> = { text: 'a', nested: { deep: 1 } };

    data.self = data;
    (data.nested as Record<string, unknown>).up = data;

    expect(cutSelfReferences(data)).toEqual({ text: 'a', nested: { deep: 1 } });
  });

  it('puts null for it in an array, so the other items keep their places', () => {
    const list: unknown[] = ['a'];

    list.push(list, 'b');

    expect(cutSelfReferences({ list })).toEqual({ list: ['a', null, 'b'] });
  });

  it('keeps a value that is used twice but does not contain itself', () => {
    const shared = { color: 'red' };
    const data: Record<string, unknown> = { first: shared, second: shared };

    data.self = data;

    expect(cutSelfReferences(data)).toEqual({ first: { color: 'red' }, second: { color: 'red' } });
  });
});
