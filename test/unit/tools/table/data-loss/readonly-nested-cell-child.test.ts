import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, type Booted } from './roundtrip-harness';

/** A Google Docs nested bullet in a cell: L2 is a child of L1, not of the table. */
const doc = (): OutputData => ({
  blocks: [
    {
      id: 't',
      type: 'table',
      data: { withHeadings: true, content: [[{ blocks: ['h'] }], [{ blocks: ['l1', 'l3'] }]] },
      content: ['h', 'l1', 'l3'],
    },
    { id: 'h', type: 'paragraph', parent: 't', data: { text: 'Head' } },
    { id: 'l1', type: 'list', parent: 't', content: ['l2'], data: { text: 'One', style: 'unordered' } },
    { id: 'l2', type: 'list', parent: 'l1', data: { text: 'Nested', style: 'unordered' } },
    { id: 'l3', type: 'list', parent: 't', data: { text: 'Three', style: 'unordered' } },
    { id: 'after', type: 'paragraph', data: { text: 'After' } },
  ] as OutputBlockData[],
});

/** Holder ids of a cell's blocks, in DOM order. */
const cellIds = (booted: Booted, row: number): string[] => {
  const cell = booted.holder.querySelectorAll('[data-blok-table-row]')[row]?.querySelector('[data-blok-table-cell-blocks]');

  return [...(cell?.querySelectorAll('[data-blok-id]') ?? [])].map(el => el.getAttribute('data-blok-id') ?? '');
};

interface CaretEditor {
  caret: { setToBlock: (id: string, position: string) => boolean };
}

const pressEnterAtEnd = async (booted: Booted, id: string): Promise<void> => {
  const editable = booted.holder.querySelector(`[data-blok-id="${id}"] [contenteditable="true"]`);
  const text = editable?.firstChild;

  if (!(editable instanceof HTMLElement) || !(text instanceof Text)) {
    throw new Error(`no editable text in ${id}`);
  }
  // A click makes the block current; the table reads it to claim new blocks.
  (booted.editor as unknown as CaretEditor).caret.setToBlock(id, 'end');
  editable.focus();
  const range = document.createRange();

  range.setStart(text, text.length);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
  await settle();
};

describe('a nested list item inside a table cell', () => {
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
    { name: 'attached', detached: false },
    { name: 'detached', detached: true },
  ])('is drawn in its cell after a read-only boot ($name holder)', async ({ detached }) => {
    booted = await boot(doc(), { dataModel: 'hierarchical', readOnly: true, detached });

    expect(cellIds(booted, 1)).toEqual(['l1', 'l2', 'l3']);
  });

  it('stays drawn in its cell when read-only is switched on and off', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await booted.editor.readOnly.toggle(true);
    await settle();
    expect(cellIds(booted, 1)).toEqual(['l1', 'l2', 'l3']);

    await booted.editor.readOnly.toggle(false);
    await settle();
    expect(cellIds(booted, 1)).toEqual(['l1', 'l2', 'l3']);
  });

  it('keeps a new item from Enter on a bullet with a nested child in its own cell after a read-only round trip', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await booted.editor.readOnly.set(true);
    await settle();
    await booted.editor.readOnly.set(false);
    await settle();

    await pressEnterAtEnd(booted, 'l1');

    const view = viewTable(await booted.editor.save());

    expect(view?.grid[0][0].texts).toEqual(['paragraph:Head']);
    expect(view?.grid[1][0].texts).toEqual(['list:One', 'list:', 'list:Three']);
    expect(view?.rootTexts).toEqual(['paragraph:After']);
  });

  it('keeps the nested item in its cell through edit, read-only, edit and a reload', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await booted.editor.readOnly.toggle(true);
    await settle();
    await booted.editor.readOnly.toggle(false);
    await settle();

    const saved = await booted.editor.save();

    expect(saved?.blocks.find(block => block.id === 'l2')?.parent).toBe('l1');

    booted.editor.destroy();
    booted.holder.remove();
    booted = await boot(saved ?? { blocks: [] }, { dataModel: 'hierarchical', readOnly: true, detached: true });

    expect(cellIds(booted, 1)).toEqual(['l1', 'l2', 'l3']);
  });
});
