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

/** Longer than the history capture window, so each step is its own entry. */
const CAPTURE = 800;
const sleep = (ms: number): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, ms);
});

interface WithHistory { history: { undo: () => unknown } }
interface WithInsertChild { insertChild: (data: { text: string }) => unknown }

const isInsertChildApi = (value: unknown): value is WithInsertChild =>
  typeof value === 'object' && value !== null && 'insertChild' in value;

describe('one undo removes a block inserted at the end of a table', () => {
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

  const undoOnce = async (current: Booted): Promise<void> => {
    await settle();
    expect(viewTable(await current.editor.save())?.grid[1][1].texts).toEqual(['paragraph:D', 'paragraph:D2', 'paragraph:N']);

    await sleep(CAPTURE);
    await (current.editor as unknown as WithHistory).history.undo();
    await settle();
    await sleep(300);
  };

  it('undoes blocks.insertInsideParent after the last cell line in one step', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await sleep(CAPTURE);
    booted.editor.blocks.insertInsideParent('t', (booted.editor.blocks.getBlockIndex('d2') ?? 0) + 1, { text: 'N' });
    await undoOnce(booted);

    const view = viewTable(await booted.editor.save());

    expect(view?.grid[1][1].texts).toEqual(['paragraph:D', 'paragraph:D2']);
    expect(view?.rootTexts).toEqual(['paragraph:Before', 'paragraph:After']);
  });

  it('undoes BlockAPI.insertChild on a table in one step', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await sleep(CAPTURE);
    const table = booted.editor.blocks.getById('t');

    if (!isInsertChildApi(table)) {
      throw new Error('table BlockAPI has no insertChild');
    }
    table.insertChild({ text: 'N' });
    await undoOnce(booted);

    const view = viewTable(await booted.editor.save());

    expect(view?.grid[1][1].texts).toEqual(['paragraph:D', 'paragraph:D2']);
    expect(view?.rootTexts).toEqual(['paragraph:Before', 'paragraph:After']);
  });
});
