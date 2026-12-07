import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, type Booted } from './roundtrip-harness';

const doc = (): OutputData => ({
  blocks: [
    { id: 'before', type: 'paragraph', data: { text: 'Before' } },
    {
      id: 't',
      type: 'table',
      data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }]] },
      content: ['a', 'b'],
    },
    { id: 'a', type: 'paragraph', parent: 't', data: { text: 'A' } },
    { id: 'b', type: 'paragraph', parent: 't', data: { text: 'B' } },
    { id: 'end', type: 'paragraph', data: { text: 'End' } },
  ],
});

const sleep = (ms: number): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, ms);
});

const cellEditables = (holder: HTMLElement, col: number): number =>
  holder
    .querySelector(`[data-blok-table-cell][data-blok-table-cell-row="0"][data-blok-table-cell-col="${col}"]`)
    ?.querySelectorAll('[contenteditable="true"]').length ?? -1;

describe('the API moves the only line of a table cell out of the table', () => {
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

  const look = async (current: Booted): Promise<{ cell: string[]; editables: number; bCount: number; bParent: string | null | undefined }> => {
    const out = await current.editor.save();

    return {
      cell: viewTable(out)?.grid[0][1].texts ?? [],
      editables: cellEditables(current.holder, 1),
      bCount: out?.blocks.filter(block => block.id === 'b').length ?? 0,
      bParent: out?.blocks.find(block => block.id === 'b')?.parent,
    };
  };

  const expected = { cell: ['paragraph:'], editables: 1, bCount: 1, bParent: undefined };

  it('move to the end leaves the cell a line to type in', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });
    const { editor } = booted;

    editor.blocks.move(editor.blocks.getBlocksCount() - 1, editor.blocks.getBlockIndex('b'));
    await settle();

    expect(await look(booted)).toEqual(expected);
  });

  it('move to the top leaves the cell a line to type in', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });
    const { editor } = booted;

    editor.blocks.move(0, editor.blocks.getBlockIndex('b'));
    await settle();

    expect(await look(booted)).toEqual(expected);
  });

  it('setBlockParent(cell line, null) leaves the cell a line to type in', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    booted.editor.blocks.setBlockParent('b', null);
    await settle();

    expect(await look(booted)).toEqual(expected);
  });

  it('undo puts the line back in its cell with no stand-in left', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });
    const editor = booted.editor as Booted['editor'] & { history: { undo: () => void } };

    await sleep(700);
    editor.blocks.move(editor.blocks.getBlocksCount() - 1, editor.blocks.getBlockIndex('b'));
    await settle();
    await sleep(700);
    editor.history.undo();
    await sleep(300);
    await settle();

    const out = await editor.save();

    expect({
      cell: viewTable(out)?.grid[0][1].texts,
      bParent: out?.blocks.find(block => block.id === 'b')?.parent,
      tableChildren: out?.blocks.filter(block => block.parent === 't').map(block => block.id),
    }).toEqual({ cell: ['paragraph:B'], bParent: 't', tableChildren: ['a', 'b'] });
  });
});
