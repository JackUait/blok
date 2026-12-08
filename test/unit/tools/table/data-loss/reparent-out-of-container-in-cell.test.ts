import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, type Booted } from './roundtrip-harness';

type B = OutputBlockData;

interface Internal {
  module: {
    blockManager: { getBlockById: (id: string) => unknown };
    blockSelection: { selectBlock: (block: unknown) => void };
  };
}

const p = (id: string, text: string, parent?: string): B => ({ id, type: 'paragraph', data: { text }, ...(parent ? { parent } : {}) });

const doc = (cellIds: string[], rest: B[]): OutputData => ({ blocks: [
  { id: 't', type: 'table', data: { withHeadings: false, content: [[{ blocks: cellIds }, { blocks: ['b'] }]] }, content: [...cellIds, 'b'] },
  ...rest,
  p('b', 'B', 't'),
  p('after', 'After'),
] });

const firstCellDom = (booted: Booted): string[] => [...(booted.holder.querySelector('[data-blok-table-cell-blocks]')?.querySelectorAll('[data-blok-id]') ?? [])]
  .map(el => el.getAttribute('data-blok-id') ?? '');

const firstCellSaved = (saved: OutputData | undefined): unknown =>
  (saved?.blocks.find(block => block.id === 't')?.data as { content?: Array<Array<{ blocks?: string[] }>> } | undefined)?.content?.[0][0].blocks;

describe('a line that leaves a container inside a table cell', () => {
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

  it('converting a callout in a cell to a paragraph keeps its lines on screen and in order', async () => {
    booted = await boot(doc(['y', 'co', 'z'], [
      p('y', 'Y', 't'),
      { id: 'co', type: 'callout', parent: 't', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['k1', 'k2', 'k3'] },
      p('k1', 'K1', 'co'),
      p('k2', 'K2', 'co'),
      p('k3', 'K3', 'co'),
      p('z', 'Z', 't'),
    ]), { dataModel: 'hierarchical' });

    await booted.editor.blocks.convert('co', 'paragraph');
    await settle();

    expect(firstCellDom(booted)).toEqual(['y', 'co', 'k2', 'k3', 'z']);

    const saved = await booted.editor.save();

    expect(viewTable(saved)?.grid[0][0].texts).toEqual(['paragraph:Y', 'paragraph:K1', 'paragraph:K2', 'paragraph:K3', 'paragraph:Z']);
    expect(firstCellDom(booted)).toEqual(firstCellSaved(saved));
  });

  it('Shift+Tab on a selected line in a toggle in a cell moves it into the cell and shows it once', async () => {
    booted = await boot(doc(['tg', 'z'], [
      { id: 'tg', type: 'toggle', parent: 't', data: { text: 'Tog' }, content: ['k1', 'k2'] },
      p('k1', 'K1', 'tg'),
      p('k2', 'K2', 'tg'),
      p('z', 'Z', 't'),
    ]), { dataModel: 'hierarchical' });
    const arrow = booted.holder.querySelector('[data-blok-id="tg"] [data-blok-toggle-arrow]');

    if (!(arrow instanceof HTMLElement)) {
      throw new Error('no toggle arrow');
    }
    arrow.click();
    await settle();

    const { blockManager, blockSelection } = (booted.editor as unknown as Internal).module;

    blockSelection.selectBlock(blockManager.getBlockById('k2'));
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', keyCode: 9, shiftKey: true, bubbles: true, cancelable: true }));
    await settle();

    const cell = booted.holder.querySelector('[data-blok-table-cell-blocks]');

    expect(booted.holder.querySelector('[data-blok-id="k2"]')?.parentElement).toBe(cell);

    const saved = await booted.editor.save();

    expect(firstCellSaved(saved)).toEqual(['tg', 'k2', 'z']);

    await booted.editor.readOnly.toggle(true);
    await settle();
    expect(booted.holder.querySelectorAll('[data-blok-id="k2"]')).toHaveLength(1);

    await booted.editor.readOnly.toggle(false);
    await settle();
    expect(booted.holder.querySelectorAll('[data-blok-id="k2"]')).toHaveLength(1);
    expect(firstCellSaved(await booted.editor.save())).toEqual(['tg', 'k2', 'z']);
  });
});
