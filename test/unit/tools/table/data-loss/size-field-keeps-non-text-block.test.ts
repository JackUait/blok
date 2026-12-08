import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DividerTool } from '../../../../../src/tools/divider';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, saveOrThrow, type Booted } from './roundtrip-harness';

interface SizeField {
  setSize: (size: { rows: number; cols: number }) => void;
  getMinSize: () => { rows: number; cols: number };
}

interface Internal {
  module: {
    blockManager: { getBlockById: (id: string) => { toolInstance: unknown } | undefined };
  };
}

/** 2x2 with a divider in the last row or the last column. */
const doc = (where: 'row' | 'col'): OutputData => ({
  blocks: [
    {
      id: 'tbl',
      type: 'table',
      data: {
        withHeadings: false,
        content: where === 'row'
          ? [[{ blocks: ['a'] }, { blocks: ['b'] }], [{ blocks: ['dv'] }, { blocks: ['e'] }]]
          : [[{ blocks: ['a'] }, { blocks: ['dv'] }], [{ blocks: ['b'] }, { blocks: ['e'] }]],
      },
      content: ['a', 'b', 'dv', 'e'],
    },
    { id: 'a', type: 'paragraph', parent: 'tbl', data: { text: 'A' } },
    { id: 'b', type: 'paragraph', parent: 'tbl', data: { text: 'B' } },
    { id: 'dv', type: 'divider', parent: 'tbl', data: {} },
    { id: 'e', type: 'paragraph', parent: 'tbl', data: { text: '' } },
  ] as OutputBlockData[],
});

const sizeFieldOf = (booted: Booted): SizeField => {
  // The fullscreen size field reads getMinSize and calls setSize.
  const table = (booted.editor as unknown as Internal).module.blockManager.getBlockById('tbl');

  return (table?.toolInstance as { fullscreen: { options: SizeField } }).fullscreen.options;
};

describe('the table size field keeps a row or column that holds a block with no text', () => {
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

  it.each([
    { where: 'row' as const, shrinkTo: { rows: 1, cols: 2 } },
    { where: 'col' as const, shrinkTo: { rows: 2, cols: 1 } },
  ])('keeps a divider in the last $where', async ({ where, shrinkTo }) => {
    booted = await boot(doc(where), { dataModel: 'hierarchical', tools: { divider: DividerTool } });
    const sizeField = sizeFieldOf(booted);
    const minSize = sizeField.getMinSize();

    sizeField.setSize(shrinkTo);
    await settle();

    const saved = await saveOrThrow(booted.editor);
    const cellIds = (data: OutputData): string[][] =>
      (data.blocks.find(block => block.id === 'tbl')?.data as { content: Array<Array<{ blocks: string[] }>> }).content.flat().map(cell => cell.blocks);
    const expected = where === 'row' ? [['a'], ['b'], ['dv'], ['e']] : [['a'], ['dv'], ['b'], ['e']];

    expect(saved.blocks.find(block => block.id === 'dv')?.parent).toBe('tbl');
    expect(cellIds(saved)).toEqual(expected);
    expect(booted.holder.querySelector('[data-blok-id="dv"]')).not.toBeNull();
    expect(minSize).toEqual({ rows: 2, cols: 2 });

    await booted.editor.readOnly.toggle(true);
    await settle();
    await booted.editor.readOnly.toggle(false);
    await settle();

    expect(cellIds(await saveOrThrow(booted.editor))).toEqual(expected);
    expect(booted.onError).not.toHaveBeenCalled();
  }, 30_000);
});
