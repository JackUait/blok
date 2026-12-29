import { describe, expect, it } from 'vitest';

import { withoutRepeatedWrites } from '../../../../../src/components/modules/agent/repeated-writes';

import type { Edit } from '../../../../../types/agent';

const blocks: Record<string, { name: string; parentId: string | null }> = {
  table: { name: 'table', parentId: null },
  a: { name: 'paragraph', parentId: 'table' },
  b: { name: 'paragraph', parentId: 'table' },
  top: { name: 'paragraph', parentId: null },
  row: { name: 'database-row', parentId: 'database' },
  text: { name: 'paragraph', parentId: 'row' },
};
const left = (edits: Edit[]): Edit[] => withoutRepeatedWrites(edits, id => blocks[id]);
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

  // Its database takes each write for an edit and tells the host.
  it.each<[string, Edit[]]>([
    ['one right after the other', []],
    ['with a line of the row deleted in between', [remove('text')]],
  ])('keeps both writes of a database row, %s', (_name, between) => {
    const edits = [write('row', { properties: 1 }), ...between, write('row', { properties: 2, position: 'a1' })];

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
