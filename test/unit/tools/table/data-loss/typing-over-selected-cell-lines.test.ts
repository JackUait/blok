import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { API, OutputBlockData, OutputData } from '../../../../../types';
import { boot, reflectContentEditable, settle, viewTable, saveOrThrow, type Booted } from './roundtrip-harness';

const doc = (): OutputData => ({
  blocks: [
    { id: 'top', type: 'paragraph', data: { text: 'Top' } },
    {
      id: 't',
      type: 'table',
      data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b1', 'b2'] }], [{ blocks: ['c'] }, { blocks: ['d'] }]] },
      content: ['a', 'b1', 'b2', 'c', 'd'],
    },
    { id: 'a', type: 'paragraph', parent: 't', data: { text: 'A' } },
    { id: 'b1', type: 'paragraph', parent: 't', data: { text: 'B1' } },
    { id: 'b2', type: 'paragraph', parent: 't', data: { text: 'B2' } },
    { id: 'c', type: 'paragraph', parent: 't', data: { text: 'C' } },
    { id: 'd', type: 'paragraph', parent: 't', data: { text: 'D' } },
    { id: 'after', type: 'paragraph', data: { text: 'After' } },
  ] as OutputBlockData[],
});

/** Cell lines of every shape: the only line, a list line with a nested child, a merged cell's line. */
const shapesDoc = (): OutputData => ({
  blocks: [
    {
      id: 't',
      type: 'table',
      data: {
        withHeadings: false,
        content: [
          [{ blocks: ['m1'], colspan: 2 }, { blocks: [], mergedInto: [0, 0] }],
          [{ blocks: ['q'] }, { blocks: ['n1', 'n3'] }],
        ],
      },
      content: ['m1', 'q', 'n1', 'n3'],
    },
    { id: 'm1', type: 'paragraph', parent: 't', data: { text: 'Merged' } },
    { id: 'q', type: 'paragraph', parent: 't', data: { text: 'Q' } },
    { id: 'n1', type: 'list', parent: 't', content: ['n2'], data: { text: 'One', style: 'unordered' } },
    { id: 'n2', type: 'list', parent: 'n1', data: { text: 'Nested', style: 'unordered' } },
    { id: 'n3', type: 'list', parent: 't', data: { text: 'Three', style: 'unordered' } },
    { id: 'after', type: 'paragraph', data: { text: 'After' } },
  ] as OutputBlockData[],
});

const toggleDoc = (): OutputData => ({
  blocks: [
    { id: 'tg', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['tc1', 'tc2'] },
    { id: 'tc1', type: 'paragraph', parent: 'tg', data: { text: 'One' } },
    { id: 'tc2', type: 'paragraph', parent: 'tg', data: { text: 'Two' } },
    { id: 'after', type: 'paragraph', data: { text: 'After' } },
  ] as OutputBlockData[],
});

interface CaretEditor { caret: { setToBlock: (id: string, position: string) => boolean } }
interface HistoryEditor { history: API['history'] }

const press = (target: HTMLElement, key: string, init: KeyboardEventInit = {}): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, bubbles: true, cancelable: true, ...init }));
};

/** Click into a line and press Cmd+A `times`. */
const selectWithCmdA = async (booted: Booted, id: string, times: number): Promise<HTMLElement> => {
  const editable = booted.holder.querySelector<HTMLElement>(`[data-blok-id="${id}"] [contenteditable="true"]`);

  if (editable === null || editable.firstChild === null) {
    throw new Error(`no editable text in ${id}`);
  }
  // jsdom: no click sets the current block, so set it like a click does.
  (booted.editor as unknown as CaretEditor).caret.setToBlock(id, 'end');
  editable.focus();
  const range = document.createRange();

  range.setStart(editable.firstChild, 1);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);

  for (let i = 0; i < times; i++) {
    press(editable, 'a', { metaKey: true });
    await settle();
  }

  return document.activeElement instanceof HTMLElement ? document.activeElement : editable;
};

const typeAfterCmdA = async (booted: Booted, id: string, times: number, character: string): Promise<void> => {
  press(await selectWithCmdA(booted, id, times), character);
  await settle();
};

const pasteAfterCmdA = async (booted: Booted, id: string, times: number, text: string): Promise<void> => {
  const target = await selectWithCmdA(booted, id, times);
  const event = new Event('paste', { bubbles: true, cancelable: true });

  Object.defineProperty(event, 'clipboardData', {
    value: { types: ['text/plain'], files: [], items: [], getData: (type: string): string => type === 'text/plain' ? text : '' },
  });
  target.dispatchEvent(event);
  await settle();
  await new Promise(resolve => setTimeout(resolve, 50));
  await settle();
};

const typedZ = (saved: OutputData | undefined): OutputBlockData | undefined =>
  saved?.blocks.find(block => block.type === 'paragraph' && JSON.stringify(block.data.text) === '[{"text":"z"}]');

describe('typing over selected lines in a table cell', () => {
  reflectContentEditable();
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    booted?.editor.destroy();
    booted?.holder.remove();
    booted = null;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('a character typed over one selected cell line is saved in that cell', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await typeAfterCmdA(booted, 'b2', 2, 'z');
    const saved = await booted.editor.save();

    expect(typedZ(saved)?.parent).toBe('t');
    expect(viewTable(saved)?.rootTexts).toEqual(['paragraph:Top', 'paragraph:After']);
    expect(viewTable(saved)?.grid[0][1].texts).toEqual(['paragraph:B1', 'paragraph:z']);
  });

  it('save does not throw after typing over one selected cell line', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await typeAfterCmdA(booted, 'b2', 2, 'z');

    await expect(booted.editor.save()).resolves.toBeDefined();
  });

  it('a character typed over every selected line of a table stays in the table', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await typeAfterCmdA(booted, 'b2', 3, 'z');
    const view = viewTable(await booted.editor.save());

    expect(view?.rootTexts).toEqual(['paragraph:Top', 'paragraph:After']);
    expect(view?.grid[0][0].texts).toEqual(['paragraph:z']);
  });

  it('the typed cell line survives a read-only toggle and a re-render', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await typeAfterCmdA(booted, 'b2', 2, 'z');
    const first = await booted.editor.save();

    await booted.editor.readOnly.toggle(true);
    await booted.editor.readOnly.toggle(false);
    await settle();
    const afterToggle = await saveOrThrow(booted.editor);

    await booted.editor.render(afterToggle);
    await settle();
    const afterRender = await booted.editor.save();

    for (const saved of [first, afterToggle, afterRender]) {
      expect(viewTable(saved)?.rootTexts).toEqual(['paragraph:Top', 'paragraph:After']);
      expect(viewTable(saved)?.grid[0][1].texts).toEqual(['paragraph:B1', 'paragraph:z']);
    }
  });

  it.each([
    { id: 'q', row: 1, col: 0, expected: ['paragraph:z'] },
    { id: 'm1', row: 0, col: 0, expected: ['paragraph:z'] },
    { id: 'n3', row: 1, col: 1, expected: ['list:One', 'paragraph:z'] },
  ])('the line typed over $id keeps its cell', async ({ id, row, col, expected }) => {
    booted = await boot(shapesDoc(), { dataModel: 'hierarchical' });

    await typeAfterCmdA(booted, id, 2, 'z');
    const saved = await booted.editor.save();

    expect(typedZ(saved)?.parent).toBe('t');
    expect(viewTable(saved)?.grid[row][col].texts).toEqual(expected);
    expect(viewTable(saved)?.grid[0][0].colspan).toBe(2);
    expect(viewTable(saved)?.rootTexts).toEqual(['paragraph:After']);
  });

  it('typing over a list line with a nested child replaces both, like Backspace', async () => {
    booted = await boot(shapesDoc(), { dataModel: 'hierarchical' });

    await typeAfterCmdA(booted, 'n1', 2, 'z');
    const saved = await booted.editor.save();
    const view = viewTable(saved);

    expect(typedZ(saved)?.parent).toBe('t');
    expect(view?.rootTexts).toEqual(['paragraph:After']);
    expect(view?.grid[1][1].texts).toEqual(['paragraph:z', 'list:Three']);
    expect(saved?.blocks.map(block => block.id)).not.toContain('n2');
  });

  it('leaves no block selected after typing', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await typeAfterCmdA(booted, 'b2', 2, 'z');

    expect(booted.holder.querySelectorAll('[data-blok-selected="true"]')).toHaveLength(0);
  });

  it('one undo brings the replaced cell line back', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });
    const before = viewTable(await booted.editor.save());

    await typeAfterCmdA(booted, 'b2', 2, 'z');
    (booted.editor as unknown as HistoryEditor).history.undo();
    await settle();
    const after = await booted.editor.save();

    expect(viewTable(after)).toEqual(before);
  });

  it('a fresh boot from the save keeps the typed line in its cell, attached and detached', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await typeAfterCmdA(booted, 'b2', 2, 'z');
    const saved = await booted.editor.save();

    if (saved === undefined) {
      throw new Error('no save');
    }
    booted.editor.destroy();
    booted.holder.remove();

    for (const detached of [false, true]) {
      booted = await boot(saved, { dataModel: 'hierarchical', detached });
      const resaved = await booted.editor.save();

      expect(viewTable(resaved)?.rootTexts, String(detached)).toEqual(['paragraph:Top', 'paragraph:After']);
      expect(viewTable(resaved)?.grid[0][1].texts, String(detached)).toEqual(['paragraph:B1', 'paragraph:z']);
      booted.editor.destroy();
      booted.holder.remove();
      booted = null;
    }
  });

  it('a character typed over a selected toggle child stays in the toggle', async () => {
    booted = await boot(toggleDoc(), { dataModel: 'hierarchical' });

    await typeAfterCmdA(booted, 'tc2', 2, 'z');
    const saved = await booted.editor.save();

    expect(typedZ(saved)?.parent).toBe('tg');
  });

  // RULES E36: a paste over a selection lands after it, here in the same cell.
  it('a paste over one selected cell line lands after it in that cell', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await pasteAfterCmdA(booted, 'b2', 2, 'z');
    const saved = await booted.editor.save();

    expect(typedZ(saved)?.parent).toBe('t');
    expect(viewTable(saved)?.grid[0][1].texts).toEqual(['paragraph:B1', 'paragraph:B2', 'paragraph:z']);
  });
});
