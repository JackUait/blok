import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, type Booted } from './roundtrip-harness';

const doc = (): OutputData => ({
  blocks: [
    { id: 'before', type: 'paragraph', data: { text: 'Before' } },
    {
      id: 't',
      type: 'table',
      data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }], [{ blocks: ['c'] }, { blocks: ['d', 'd2'] }]] },
      content: ['a', 'b', 'c', 'd', 'd2'],
    },
    { id: 'a', type: 'paragraph', parent: 't', data: { text: 'A' } },
    { id: 'b', type: 'paragraph', parent: 't', data: { text: 'B' } },
    { id: 'c', type: 'paragraph', parent: 't', data: { text: 'C' } },
    { id: 'd', type: 'paragraph', parent: 't', data: { text: 'D' } },
    { id: 'd2', type: 'paragraph', parent: 't', data: { text: 'D2' } },
    { id: 'after', type: 'paragraph', data: { text: 'After' } },
  ] as OutputBlockData[],
});

const grid = (output: OutputData | undefined): string[][][] | undefined =>
  viewTable(output)?.grid.map(row => row.map(cell => cell.texts));

describe('blocks.insertMany at a flat index inside a table', () => {
  reflectContentEditable();
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    booted?.editor.destroy();
    booted?.holder.remove();
    booted = null;
    vi.restoreAllMocks();
  });

  it('puts a root block right after the table, in the store, the DOM and the save', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });
    const { editor, holder } = booted;
    const index = (editor.blocks.getBlockIndex('a') ?? 0) + 1;

    editor.blocks.insertMany([{ id: 'n', type: 'paragraph', data: { text: 'N' } }] as OutputBlockData[], index);
    await settle();

    const saved = await editor.save();

    expect(saved?.blocks.map(block => block.id)).toEqual(['before', 't', 'a', 'b', 'c', 'd', 'd2', 'n', 'after']);
    expect(editor.blocks.getBlockIndex('n')).toBe(7);

    const holders = [...holder.querySelectorAll('[data-blok-id]')].filter(el => el.parentElement?.closest('[data-blok-id]') === null);

    expect(holders.map(el => el.getAttribute('data-blok-id'))).toEqual(['before', 't', 'n', 'after']);

    await editor.readOnly.toggle(true);
    await settle();
    await editor.readOnly.toggle(false);
    await settle();

    const again = await editor.save();

    expect(grid(again)).toEqual([[['paragraph:A'], ['paragraph:B']], [['paragraph:C'], ['paragraph:D', 'paragraph:D2']]]);
    expect(viewTable(again)?.rootTexts).toEqual(['paragraph:Before', 'paragraph:N', 'paragraph:After']);
    expect(booted.onError).not.toHaveBeenCalled();
  });

  it('keeps a batch of a root block and its child together after the table', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });
    const { editor } = booted;
    const index = (editor.blocks.getBlockIndex('c') ?? 0) + 1;

    editor.blocks.insertMany([
      { id: 'g', type: 'toggle', data: { text: 'G' }, content: ['g1'] },
      { id: 'g1', type: 'paragraph', parent: 'g', data: { text: 'G1' } },
    ] as OutputBlockData[], index);
    await settle();

    const saved = await editor.save();

    expect(saved?.blocks.map(block => block.id)).toEqual(['before', 't', 'a', 'b', 'c', 'd', 'd2', 'g', 'g1', 'after']);
    expect(grid(saved)).toEqual([[['paragraph:A'], ['paragraph:B']], [['paragraph:C'], ['paragraph:D', 'paragraph:D2']]]);
  });
});
