import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { API, OutputBlockData, OutputData } from '../../../../../types';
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

/** Past the history capture window, so each step is its own undo entry. */
const CAPTURE = 800;
const sleep = (ms: number): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, ms);
});

interface Internals {
  history: API['history'];
  module: { yjsManager: { toJSON: () => OutputBlockData[] } };
}

const internals = (b: Booted): Internals => b.editor as unknown as Internals;

const insertN = (b: Booted): void => {
  b.editor.blocks.insertMany([{ id: 'n', type: 'paragraph', parent: 't', data: { text: 'N' } }] as OutputBlockData[]);
};

describe('insertMany of a block into a table cell', () => {
  reflectContentEditable();
  const booted: Booted[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    booted.splice(0).forEach(b => {
      b.editor.destroy();
      b.holder.remove();
    });
    vi.restoreAllMocks();
  });

  it('writes the cell claim to the document, so a rebuild from it keeps the block in its cell', async () => {
    const first = await boot(doc(), { dataModel: 'hierarchical' });

    booted.push(first);
    insertN(first);
    await settle();

    const fromDoc = await boot({ blocks: internals(first).module.yjsManager.toJSON() }, { dataModel: 'hierarchical' });

    booted.push(fromDoc);

    expect(viewTable(await fromDoc.editor.save())?.grid[0][0].texts).toEqual(['paragraph:A', 'paragraph:N']);
    expect(fromDoc.onError).not.toHaveBeenCalled();
  });

  it('keeps the block in its cell after undo then redo', async () => {
    const first = await boot(doc(), { dataModel: 'hierarchical' });
    const { history } = internals(first);

    booted.push(first);
    await sleep(CAPTURE);
    insertN(first);
    await settle();
    await sleep(CAPTURE);
    await history.undo();
    await settle();
    await sleep(300);

    expect(viewTable(await first.editor.save())?.grid[0][0].texts).toEqual(['paragraph:A']);

    await history.redo();
    await settle();
    await sleep(300);

    expect(viewTable(await first.editor.save())?.grid[0][0].texts).toEqual(['paragraph:A', 'paragraph:N']);
  });
});
