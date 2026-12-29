import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutputBlockData, OutputData } from '../../../../../types';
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

  // RULES K2: a letter on a block selection does nothing, so no cell line is lost or moved.
  it.each([
    { name: 'one selected cell line', make: doc, id: 'b2', times: 2 },
    { name: 'every line of the table', make: doc, id: 'b2', times: 3 },
    { name: 'the only line of a cell', make: shapesDoc, id: 'q', times: 2 },
    { name: 'a merged cell\'s line', make: shapesDoc, id: 'm1', times: 2 },
    { name: 'a list line after another', make: shapesDoc, id: 'n3', times: 2 },
    { name: 'a list line with a nested child', make: shapesDoc, id: 'n1', times: 2 },
    { name: 'a toggle child', make: toggleDoc, id: 'tc2', times: 2 },
  ])('a character typed over $name changes nothing and keeps the selection', async ({ make, id, times }) => {
    booted = await boot(make(), { dataModel: 'hierarchical' });
    const before = await saveOrThrow(booted.editor);

    await typeAfterCmdA(booted, id, times, 'z');
    const after = await saveOrThrow(booted.editor);

    expect(typedZ(after)).toBeUndefined();
    expect(after.blocks).toEqual(before.blocks);
    expect(booted.holder.querySelectorAll('[data-blok-selected="true"]').length).toBeGreaterThan(0);
  });

  it('the cell lines survive a read-only toggle and a re-render after a typed character', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });
    const before = viewTable(await saveOrThrow(booted.editor));

    await typeAfterCmdA(booted, 'b2', 2, 'z');
    await booted.editor.readOnly.toggle(true);
    await booted.editor.readOnly.toggle(false);
    await settle();
    const afterToggle = await saveOrThrow(booted.editor);

    await booted.editor.render(afterToggle);
    await settle();

    expect(viewTable(afterToggle)).toEqual(before);
    expect(viewTable(await saveOrThrow(booted.editor))).toEqual(before);
  });

  // RULES E36: a paste over a selection lands after it, here in the same cell.
  it('a paste over one selected cell line lands after it in that cell', async () => {
    booted = await boot(doc(), { dataModel: 'hierarchical' });

    await pasteAfterCmdA(booted, 'b2', 2, 'z');
    const saved = await booted.editor.save();

    expect(typedZ(saved)?.parent).toBe('t');
    expect(viewTable(saved)?.grid[0][1].texts).toEqual(['paragraph:B1', 'paragraph:B2', 'paragraph:z']);
  });

  it.each([
    ['with a line below the table', (blocks: OutputBlockData[]) => blocks],
    ['at the end of the page', (blocks: OutputBlockData[]) => blocks.filter(({ id }) => id !== 'after')],
  ])('a paste over the last line of the last cell lands in that cell: %s', async (_where, cut) => {
    booted = await boot({ blocks: cut(doc().blocks) }, { dataModel: 'hierarchical' });

    await pasteAfterCmdA(booted, 'd', 2, 'z');
    const saved = await booted.editor.save();

    expect(typedZ(saved)?.parent).toBe('t');
    expect(viewTable(saved)?.grid.map((row) => row.map(({ texts }) => texts))).toEqual([
      [['paragraph:A'], ['paragraph:B1', 'paragraph:B2']],
      [['paragraph:C'], ['paragraph:D', 'paragraph:z']],
    ]);
  });
});
