import { describe, expect, it } from 'vitest';

import { withoutRepeatedWrites } from '../../../../../src/components/modules/agent/repeated-writes';

import type { Edit } from '../../../../../types/agent';

const parents: Record<string, string | null> = { a: 'table', b: 'table', top: null };
const left = (edits: Edit[]): Edit[] => withoutRepeatedWrites(edits, id => parents[id]);
const write = (id: string, patch: Record<string, unknown>): Edit => ({ op: 'setData', id, patch });
const remove = (id: string): Edit => ({ op: 'remove', id, withChildren: true });

describe('writes a later write covers', () => {
  it('keeps the last write of a block whose children go one by one', () => {
    const last = write('table', { content: 2 });

    expect(left([remove('a'), write('table', { content: 1 }), remove('b'), last])).toEqual([remove('a'), remove('b'), last]);
  });

  it('keeps a write with a field the later write does not have', () => {
    const edits = [write('table', { content: 1, width: 5 }), remove('b'), write('table', { content: 2 })];

    expect(left(edits)).toEqual(edits);
  });

  it.each([
    ['another block is written', write('other', { content: 1 })],
    ['a block elsewhere goes', remove('top')],
    ['the block itself moves', { op: 'move', id: 'table', parentId: null, afterId: 'top' } satisfies Edit],
  ])('keeps both writes when in between %s', (_name, between) => {
    const edits = [write('table', { content: 1 }), between, write('table', { content: 2 })];

    expect(left(edits)).toEqual(edits);
  });
});
