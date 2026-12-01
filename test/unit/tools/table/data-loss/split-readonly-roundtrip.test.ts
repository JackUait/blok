import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, type Booted } from './roundtrip-harness';

/**
 * A split, paste or API insert in a cell must land in the table's own cell model, not only in the
 * cell's DOM. Read-only remounts each cell from that model, so a block only
 * the DOM knows is dropped there and saved at root afterwards.
 */
const doc = (text: string): OutputData => ({
  blocks: [
    {
      id: 't',
      type: 'table',
      data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }]] },
      content: ['a', 'b'],
    },
    { id: 'a', type: 'paragraph', parent: 't', data: { text } },
    { id: 'b', type: 'paragraph', parent: 't', data: { text: 'B' } },
  ] as OutputBlockData[],
});

const pause = (ms: number): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, ms);
});

const readOnlyRoundTrip = async (booted: Booted): Promise<OutputData | undefined> => {
  await booted.editor.readOnly.toggle(true);
  await settle();
  await booted.editor.readOnly.toggle(false);
  await settle();

  return booted.editor.save();
};

describe('a local add inside a table cell survives a read-only round trip', () => {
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

  it('blocks.splitBlock in a cell keeps the tail in that cell', async () => {
    booted = await boot(doc('one two'));

    const index = booted.editor.blocks.getBlockIndex('a');

    booted.editor.blocks.splitBlock('a', { text: 'one' }, 'paragraph', { text: 'two' }, (index ?? 0) + 1);
    await settle();

    const out = await readOnlyRoundTrip(booted);

    expect(viewTable(out)?.grid).toEqual([
      [{ texts: ['paragraph:one', 'paragraph:two'] }, { texts: ['paragraph:B'] }],
    ]);
    expect(viewTable(out)?.rootTexts).toEqual([]);
  });

  it('one undo takes the split back, one redo puts the tail back in its cell', async () => {
    booted = await boot(doc('one two'));
    // Past the undo capture window, so the split starts its own undo step.
    await pause(700);

    const history = (booted.editor as unknown as { history: { undo: () => void; redo: () => void } }).history;
    const index = booted.editor.blocks.getBlockIndex('a');

    booted.editor.blocks.splitBlock('a', { text: 'one' }, 'paragraph', { text: 'two' }, (index ?? 0) + 1);
    await settle();
    await pause(700);

    history.undo();
    await settle();

    const undone = await booted.editor.save();

    expect(viewTable(undone)?.grid).toEqual([
      [{ texts: ['paragraph:one two'] }, { texts: ['paragraph:B'] }],
    ]);
    expect(viewTable(undone)?.rootTexts).toEqual([]);

    history.redo();
    await settle();

    const out = await readOnlyRoundTrip(booted);

    expect(viewTable(out)?.grid).toEqual([
      [{ texts: ['paragraph:one', 'paragraph:two'] }, { texts: ['paragraph:B'] }],
    ]);
    expect(viewTable(out)?.rootTexts).toEqual([]);
  });

  it('Enter in the middle of a cell paragraph keeps the tail in that cell', async () => {
    booted = await boot(doc('onetwo'));

    const editable = booted.holder.querySelector('[data-blok-id="a"] [contenteditable="true"]');
    const textNode = editable?.firstChild;

    if (!(editable instanceof HTMLElement) || textNode === null || textNode === undefined) {
      throw new Error('cell paragraph not rendered');
    }

    editable.focus();

    const range = document.createRange();

    range.setStart(textNode, 3);
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
    await settle();

    const out = await readOnlyRoundTrip(booted);

    expect(viewTable(out)?.grid).toEqual([
      [{ texts: ['paragraph:one', 'paragraph:two'] }, { texts: ['paragraph:B'] }],
    ]);
    expect(viewTable(out)?.rootTexts).toEqual([]);
  });

  it('pasting several lines into a cell keeps every line in that cell', async () => {
    booted = await boot(doc('A1'));

    const editable = booted.holder.querySelector('[data-blok-id="a"] [contenteditable="true"]');
    const textNode = editable?.firstChild;

    if (!(editable instanceof HTMLElement) || textNode === null || textNode === undefined) {
      throw new Error('cell paragraph not rendered');
    }

    editable.focus();

    const range = document.createRange();

    range.setStart(textNode, 2);
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);

    const event = new Event('paste', { bubbles: true, cancelable: true });

    Object.defineProperty(event, 'clipboardData', {
      value: { getData: (type: string): string => (type === 'text/plain' ? 'line2\nline3\nline4' : ''), types: ['text/plain'] },
    });
    editable.dispatchEvent(event);
    await settle();
    await pause(50);
    await settle();

    const out = await readOnlyRoundTrip(booted);
    const cellTexts = viewTable(out)?.grid[0]?.[0]?.texts.join('|') ?? '';

    expect(cellTexts).toContain('line3');
    expect(cellTexts).toContain('line4');
    expect(viewTable(out)?.rootTexts).toEqual([]);
  });

  it('blocks.insertAt with the table as parent keeps the block in a cell', async () => {
    booted = await boot(doc('A1'));
    booted.editor.blocks.insertAt('paragraph', { text: 'solo' }, { parentId: 't', position: { after: 'a' } });
    await settle();

    const out = await readOnlyRoundTrip(booted);

    expect(viewTable(out)?.grid[0]?.[0]?.texts).toEqual(['paragraph:A1', 'paragraph:solo']);
    expect(viewTable(out)?.rootTexts).toEqual([]);
  });

  describe('when the cell block is the last table child in flat order', () => {
    /** Cell (1,0) holds 'a', listed after cell (1,1) in the flat order. */
    const lastInFlatOrder = (text: string): OutputData => ({
      blocks: [
        {
          id: 't',
          type: 'table',
          data: { withHeadings: false, content: [[{ blocks: ['b'] }, { blocks: ['c'] }], [{ blocks: ['a'] }, { blocks: ['d'] }]] },
        },
        { id: 'b', type: 'paragraph', parent: 't', data: { text: 'B' } },
        { id: 'c', type: 'paragraph', parent: 't', data: { text: 'C' } },
        { id: 'd', type: 'paragraph', parent: 't', data: { text: 'D' } },
        { id: 'a', type: 'paragraph', parent: 't', data: { text } },
        { id: 'after', type: 'paragraph', data: { text: 'After' } },
      ] as OutputBlockData[],
    });

    const pressEnter = (offset: number): void => {
      const editable = booted?.holder.querySelector('[data-blok-id="a"] [contenteditable="true"]');
      const textNode = editable?.firstChild;

      if (!(editable instanceof HTMLElement) || textNode === null || textNode === undefined) {
        throw new Error('cell paragraph not rendered');
      }

      editable.focus();

      const range = document.createRange();

      range.setStart(textNode, offset);
      range.collapse(true);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
    };

    it('Enter in the middle keeps the tail in that cell', async () => {
      booted = await boot(lastInFlatOrder('onetwo'));
      pressEnter(3);
      await settle();

      const out = await readOnlyRoundTrip(booted);

      expect(viewTable(out)?.grid[1]?.[0]?.texts).toEqual(['paragraph:one', 'paragraph:two']);
      expect(viewTable(out)?.grid[0]?.[0]?.texts).toEqual(['paragraph:B']);
      expect(viewTable(out)?.rootTexts).toEqual(['paragraph:After']);
    });

    it('Enter at the end puts the new block in that cell, not the first one', async () => {
      booted = await boot(lastInFlatOrder('one'));
      pressEnter(3);
      await settle();

      const out = await readOnlyRoundTrip(booted);

      expect(viewTable(out)?.grid[1]?.[0]?.texts).toEqual(['paragraph:one', 'paragraph:']);
      expect(viewTable(out)?.grid[0]?.[0]?.texts).toEqual(['paragraph:B']);
    });
  });
});
