import { describe, expect, it } from 'vitest';

import { changesBetween } from '../../../../../src/components/modules/yjs/document-diff';

const line = (id: string, text = id, parent?: string): { id: string; type: string; data: { text: string }; parent?: string } =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

const told = (...args: Parameters<typeof changesBetween>): string[] =>
  changesBetween(...args).map((event) => `${event.type} ${event.type === 'batch-add' ? event.blockIds.join(' ') : event.blockId}`);

describe('what a swapped document changes on the page', () => {
  it('is nothing for the same blocks', () => {
    expect(told([line('a'), line('b')], [line('a'), line('b')])).toEqual([]);
  });

  it('names a block that goes, one that comes and one with other text', () => {
    expect(told([line('a'), line('b'), line('c')], [line('a', 'A'), line('new'), line('c')])).toEqual(['remove b', 'batch-add new', 'update a']);
  });

  it('names only blocks that stand elsewhere', () => {
    expect(told([line('a'), line('b'), line('c'), line('d')], [line('a'), line('c'), line('b'), line('d')])).toEqual(['move c', 'move b']);
    expect(told([line('a'), line('b')], [line('a'), line('b', 'b', 'a')])).toEqual(['move b']);
  });
});
