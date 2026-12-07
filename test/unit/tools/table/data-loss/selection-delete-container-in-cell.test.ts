import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, type Booted } from './roundtrip-harness';

type B = OutputBlockData;

const p = (id: string, text: string, parent?: string): B => ({ id, type: 'paragraph', data: { text }, ...(parent !== undefined ? { parent } : {}) });

const tableDoc = (container: B): OutputData => ({ blocks: [
  { id: 't', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['tg', 'z'] }, { blocks: ['b'] }]] }, content: ['tg', 'z', 'b'] },
  container,
  p('k1', 'K1', 'tg'),
  p('k2', 'K2', 'tg'),
  p('z', 'Z', 't'),
  p('b', 'B', 't'),
  p('after', 'After'),
] });

const toggle: B = { id: 'tg', type: 'toggle', parent: 't', data: { text: 'Tog' }, content: ['k1', 'k2'] };

interface Internal {
  module: {
    blockManager: { getBlockById: (id: string) => unknown };
    blockSelection: { selectBlock: (block: unknown) => void };
  };
}

const selectAndPress = async (booted: Booted, id: string, key: 'Backspace' | 'Delete'): Promise<void> => {
  const { blockManager, blockSelection } = (booted.editor as unknown as Internal).module;

  blockSelection.selectBlock(blockManager.getBlockById(id));
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, keyCode: key === 'Backspace' ? 8 : 46, bubbles: true, cancelable: true }));
  await settle();
};

describe('deleting a selected container inside a table cell', () => {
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

  it.each(['Backspace', 'Delete'] as const)('%s on a selected toggle deletes its lines with it, as at the root', async (key) => {
    booted = await boot(tableDoc(toggle), { dataModel: 'hierarchical' });

    await selectAndPress(booted, 'tg', key);
    const saved = await booted.editor.save();
    const ids = saved?.blocks.map(block => block.id);

    expect(ids).not.toContain('k1');
    expect(ids).not.toContain('k2');
    expect(viewTable(saved)?.grid[0][0].texts).toEqual(['paragraph:Z']);
    expect(viewTable(saved)?.grid[0][1].texts).toEqual(['paragraph:B']);
    expect(ids).toContain('after');

    await booted.editor.readOnly.toggle(true);
    await booted.editor.readOnly.toggle(false);
    const again = await booted.editor.save();

    expect(again?.blocks.map(block => block.id)).toEqual(ids);
  });

  it('deletes a nested toggle\'s grandchildren too', async () => {
    const data: OutputData = { blocks: [
      { id: 't', type: 'table', data: { withHeadings: false, content: [[{ blocks: ['tg', 'z'] }, { blocks: ['b'] }]] }, content: ['tg', 'z', 'b'] },
      { id: 'tg', type: 'toggle', parent: 't', data: { text: 'Tog' }, content: ['inner'] },
      { id: 'inner', type: 'toggle', parent: 'tg', data: { text: 'Inner' }, content: ['g1'] },
      p('g1', 'G1', 'inner'),
      p('z', 'Z', 't'),
      p('b', 'B', 't'),
    ] };

    booted = await boot(data, { dataModel: 'hierarchical' });

    await selectAndPress(booted, 'tg', 'Backspace');
    const saved = await booted.editor.save();

    expect(saved?.blocks.map(block => block.id)).toEqual(['t', 'z', 'b']);
    expect(viewTable(saved)?.grid[0][0].texts).toEqual(['paragraph:Z']);
  });
});
