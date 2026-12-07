import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, type Booted } from './roundtrip-harness';

interface Internal {
  module: {
    blockManager: { getBlockById: (id: string) => unknown };
    blockSelection: { selectBlock: (block: unknown) => void };
  };
}

const doc = (): OutputData => ({
  blocks: [
    {
      id: 't',
      type: 'table',
      data: { withHeadings: true, content: [[{ blocks: ['h1'] }, { blocks: ['h2'] }], [{ blocks: ['l1', 'l2', 'l3'] }, { blocks: ['c'] }]] },
      content: ['h1', 'h2', 'l1', 'l2', 'l3', 'c'],
    },
    { id: 'h1', type: 'paragraph', parent: 't', data: { text: 'H1' } },
    { id: 'h2', type: 'paragraph', parent: 't', data: { text: 'H2' } },
    { id: 'l1', type: 'list', parent: 't', data: { text: 'One', style: 'unordered' } },
    { id: 'l2', type: 'list', parent: 't', data: { text: 'Two', style: 'unordered' } },
    { id: 'l3', type: 'list', parent: 't', data: { text: 'Three', style: 'unordered' } },
    { id: 'c', type: 'paragraph', parent: 't', data: { text: 'C' } },
    { id: 'after', type: 'paragraph', data: { text: 'After' } },
  ] as OutputBlockData[],
});

const pressTabOnSelection = async (booted: Booted, ids: string[], shiftKey: boolean): Promise<void> => {
  const { blockManager, blockSelection } = (booted.editor as unknown as Internal).module;

  ids.forEach(id => blockSelection.selectBlock(blockManager.getBlockById(id)));
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', keyCode: 9, shiftKey, bubbles: true, cancelable: true }));
  await settle();
};

const readOnlyRoundTrip = async (booted: Booted): Promise<void> => {
  await booted.editor.readOnly.toggle(true);
  await settle();
  await booted.editor.readOnly.toggle(false);
  await settle();
};

describe('Tab over selected lines in a table cell', () => {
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

  it('Tab on the first lines of a cell nests them in that cell, not under the header', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await pressTabOnSelection(booted, ['l1', 'l2'], false);
    await readOnlyRoundTrip(booted);

    const saved = await booted.editor.save();
    const view = viewTable(saved);

    expect(view?.grid[0].map(cell => cell.texts)).toEqual([['paragraph:H1'], ['paragraph:H2']]);
    // The first line has nothing above it in its cell, so the second nests under it.
    expect(view?.grid[1][0].texts).toEqual(['list:One', 'list:Three']);
    expect(saved?.blocks.find(block => block.id === 'l1')?.parent).toBe('t');
    expect(saved?.blocks.find(block => block.id === 'l2')?.parent).toBe('l1');
    expect(view?.rootTexts).toEqual(['paragraph:After']);
  });

  it('Shift+Tab on lines of a cell keeps them in that cell, not under the table', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await pressTabOnSelection(booted, ['l2', 'l3'], true);
    await readOnlyRoundTrip(booted);

    const view = viewTable(await booted.editor.save());

    expect(view?.rootTexts).toEqual(['paragraph:After']);
    expect(view?.grid[1][0].texts).toEqual(['list:One', 'list:Two', 'list:Three']);
  });
});
