// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData, OutputData } from '../../../../../types';
import { openJsonSession, openStoreSession } from '../../../agent/harness';

type Cell = { blocks: string[] };

const paragraph = (id: string, text: string): OutputBlockData => ({ id, type: 'paragraph', parent: 't', data: { text } });

const table = (): OutputData => ({
  blocks: [
    {
      id: 't',
      type: 'table',
      data: {
        withHeadings: false,
        withHeadingColumn: false,
        content: [[{ blocks: ['a'] }, { blocks: ['b'] }], [{ blocks: ['c', 'c2'] }, { blocks: ['d'] }]],
      },
      content: ['a', 'b', 'c', 'c2', 'd'],
    },
    paragraph('a', 'A'), paragraph('b', 'B'), paragraph('c', 'C'), paragraph('c2', 'C2'), paragraph('d', 'D'),
  ],
});

const isCell = (value: unknown): value is Cell =>
  typeof value === 'object' && value !== null && 'blocks' in value && Array.isArray(value.blocks);

const cellsOf = (out: OutputData): Cell[][] => {
  const content: unknown = out.blocks.find(block => block.id === 't')?.data.content;

  return Array.isArray(content)
    ? content.map((row: unknown) => Array.isArray(row) ? row.filter(isCell) : [])
    : [];
};

const sessions = [['stored (json)', openJsonSession], ['live (Yjs store)', openStoreSession]] as const;

describe('headless block.delete of a table cell block', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(sessions)('%s: the cell stops naming the deleted block and keeps its other block', async (_name, open) => {
    const session = open(table());
    const result = await session.execute({ commands: [{ name: 'block.delete', args: { id: 'c2' } }] });

    expect(result.ok).toBe(true);
    const out = session.output();

    expect(cellsOf(out)[1]?.[0]?.blocks).toEqual(['c']);
    expect(out.blocks.some(block => block.id === 'c2')).toBe(false);
  });

  it.each(sessions)('%s: deleting the only block of a cell leaves a fresh empty paragraph in it', async (_name, open) => {
    const session = open(table());
    const result = await session.execute({ commands: [{ name: 'block.delete', args: { id: 'd' } }] });

    expect(result.ok).toBe(true);
    const out = session.output();
    const ids = cellsOf(out)[1]?.[1]?.blocks ?? [];
    const seeded = out.blocks.filter(block => ids.includes(block.id ?? ''));

    expect(ids).toHaveLength(1);
    expect(ids).not.toContain('d');
    expect(seeded.map(block => [block.type, block.parent])).toEqual([['paragraph', 't']]);
    expect(out.blocks.find(block => block.id === 't')?.content).toEqual(['a', 'b', 'c', 'c2', ...ids]);
  });

  it.each(sessions)('%s: the children a deleted cell block hands up stay in its cell', async (_name, open) => {
    const data = table();
    const c2 = data.blocks.find(block => block.id === 'c2');

    if (c2 === undefined) {
      throw new Error('fixture has no c2');
    }
    c2.content = ['kid'];
    data.blocks.push({ id: 'kid', type: 'paragraph', parent: 'c2', data: { text: 'Kid' } });
    const session = open(data);
    const result = await session.execute({ commands: [{ name: 'block.delete', args: { id: 'c2' } }] });

    expect(result.ok).toBe(true);
    const out = session.output();

    expect(cellsOf(out)[1]?.[0]?.blocks).toEqual(['c', 'kid']);
    expect(out.blocks.find(block => block.id === 'kid')?.parent).toBe('t');
  });
});
