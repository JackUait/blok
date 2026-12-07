import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { API, OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, type Booted } from './roundtrip-harness';

/**
 * A host or agent edits a table through the API while the editor is read-only.
 * The new block must still land in a cell when the user turns editing on,
 * not at the root after the table.
 */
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

const ROOT = ['paragraph:Before', 'paragraph:After'];
const LAST_CELL = ['paragraph:D', 'paragraph:D2', 'paragraph:N'];

const historyOf = (b: Booted): API['history'] => (b.editor as unknown as { history: API['history'] }).history;

/** Every id a cell lists, so a dangling one shows up. */
const cellIds = (out: OutputData | undefined): string[] => {
  const content = out?.blocks.find(block => block.type === 'table')?.data.content as Array<Array<{ blocks: string[] }>> | undefined;

  return (content ?? []).flat().flatMap(cell => cell.blocks);
};

describe('API edits on a table while the editor is read-only', () => {
  reflectContentEditable();
  let booted: Booted | null = null;

  const reopen = async (saved: OutputData | undefined, detached: boolean): Promise<OutputData | undefined> => {
    booted?.editor.destroy();
    booted?.holder.remove();
    booted = await boot(saved ?? { blocks: [] }, { dataModel: 'hierarchical', detached });

    return booted.editor.save();
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    booted?.editor.destroy();
    booted?.holder.remove();
    booted = null;
    vi.restoreAllMocks();
  });

  it('insertAt with parentId = table keeps the block in the table after leaving read-only', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical', readOnly: true });

    booted.editor.blocks.insertAt('paragraph', { text: 'N' }, { parentId: 't', id: 'n' });
    await settle();
    await booted.editor.readOnly.toggle(false);
    await settle();

    const saved = await booted.editor.save();

    expect(viewTable(saved)?.rootTexts).toEqual(ROOT);
    expect(viewTable(saved)?.grid[1][1].texts).toEqual(LAST_CELL);

    for (const detached of [false, true]) {
      const reopened = await reopen(saved, detached);

      expect(viewTable(reopened)?.rootTexts).toEqual(ROOT);
      expect(viewTable(reopened)?.grid[1][1].texts).toEqual(LAST_CELL);
    }
  });

  it('splitBlock of a cell block keeps the tail in the cell after leaving read-only', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical', readOnly: true });

    booted.editor.blocks.splitBlock('a', { text: 'A' }, 'paragraph', { text: 'A2' }, (booted.editor.blocks.getBlockIndex('a') ?? 0) + 1);
    await settle();
    await booted.editor.readOnly.toggle(false);
    await settle();

    const saved = await booted.editor.save();

    expect(viewTable(saved)?.rootTexts).toEqual(ROOT);
    expect(viewTable(saved)?.grid[0][0].texts).toEqual(['paragraph:A', 'paragraph:A2']);

    for (const detached of [false, true]) {
      const reopened = await reopen(saved, detached);

      expect(viewTable(reopened)?.rootTexts).toEqual(ROOT);
      expect(viewTable(reopened)?.grid[0][0].texts).toEqual(['paragraph:A', 'paragraph:A2']);
    }
  });

  it('an insert made after toggling into read-only is claimed too', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await booted.editor.readOnly.toggle(true);
    booted.editor.blocks.insertAt('paragraph', { text: 'N' }, { parentId: 't', id: 'n' });
    await settle();
    await booted.editor.readOnly.toggle(false);
    await settle();

    const saved = await booted.editor.save();

    expect(viewTable(saved)?.rootTexts).toEqual(ROOT);
    expect(viewTable(saved)?.grid[1][1].texts).toEqual(LAST_CELL);

    await booted.editor.readOnly.toggle(true);
    await booted.editor.readOnly.toggle(false);
    await booted.editor.render(saved ?? { blocks: [] });
    await settle();

    expect(viewTable(await booted.editor.save())?.grid[1][1].texts).toEqual(LAST_CELL);
  });

  it('undo after leaving read-only leaves no stray block and no dangling cell id', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical', readOnly: true });

    booted.editor.blocks.insertAt('paragraph', { text: 'N' }, { parentId: 't', id: 'n' });
    await settle();
    await booted.editor.readOnly.toggle(false);
    await settle();

    historyOf(booted).undo();
    await settle();

    const out = await booted.editor.save();
    const ids = new Set(out?.blocks.map(block => block.id));

    expect(viewTable(out)?.rootTexts).toEqual(ROOT);
    expect(cellIds(out).filter(id => !ids.has(id))).toEqual([]);
  });
});
