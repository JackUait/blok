import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { loadPasteEngine } from '../helpers/paste-engine';
import { bootExact, expectExactUndo, holderOf, P, settle, type Booted, type Snapshot } from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

/**
 * Undo exactness for key gestures that landed after the scenario map:
 * Shift+Enter out of a code block (b0c75b63) and Cmd/Ctrl+Enter on a to-do
 * (2d74e52e), in the containers their own tests did not cover, and a block
 * run pasted in a later table cell (2967ce78).
 */

type Holders = Array<{ id: string; parent: string | null }>;

/** Wraps `inner` (blocks whose first one is `first`) in a container. */
const CONTAINERS: Record<string, (inner: OutputBlockData[]) => OutputBlockData[]> = {
  toggle: inner => [
    { id: 'box', type: 'toggle', data: { text: 'Outer', isOpen: true }, content: inner.map(bl => bl.id ?? '') },
    ...inner.map(bl => ({ ...bl, parent: 'box' })),
    P('out', 'outside'),
  ],
  callout: inner => [
    { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: inner.map(bl => bl.id ?? '') },
    ...inner.map(bl => ({ ...bl, parent: 'box' })),
    P('out', 'outside'),
  ],
  column: inner => [
    { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
    { id: 'box', type: 'column', data: {}, parent: 'row', content: inner.map(bl => bl.id ?? '') },
    ...inner.map(bl => ({ ...bl, parent: 'box' })),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
    P('x', 'right', 'col2'),
    P('out', 'outside'),
  ],
  'table cell': inner => [
    {
      id: 'box',
      type: 'table',
      data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: inner.map(bl => bl.id ?? ''), id: 'k0', rowId: 'r0' }, { blocks: ['x'], id: 'k1', rowId: 'r0' }]] },
      content: [...inner.map(bl => bl.id ?? ''), 'x'],
    },
    ...inner.map(bl => ({ ...bl, parent: 'box' })),
    P('x', 'right', 'box'),
    P('out', 'outside'),
  ],
};

const placeCaret = (b: Booted, id: string, selector: string, atEnd: boolean): HTMLElement => {
  const block = b.editor.module.blockManager.getBlockById(id);
  const el = b.root.querySelector<HTMLElement>(`[data-blok-id="${id}"] ${selector}`);

  if (block === undefined || el === null) {
    throw new Error(`no editable in ${id}`);
  }
  const { blockManager } = b.editor.module;

  blockManager.currentBlock = block;
  el.focus();
  const range = document.createRange();

  if (atEnd) {
    range.selectNodeContents(el);
    range.collapse(false);
  } else {
    range.setStart(el.firstChild ?? el, 2);
    range.collapse(true);
  }
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);

  return el;
};

const pressShiftEnterInCode = async (b: Booted): Promise<void> => {
  const el = placeCaret(b, 'c', '[contenteditable="plaintext-only"]', true);

  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, shiftKey: true, bubbles: true, cancelable: true }));
  await settle();
};

const pressCheckShortcut = async (b: Booted, id: string): Promise<void> => {
  const el = placeCaret(b, id, '[contenteditable="true"]', false);

  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, metaKey: true, ctrlKey: true, bubbles: true, cancelable: true }));
  await settle();
  await settle();
};

const TABLE_DOC: OutputBlockData[] = [
  P('before', 'before'),
  {
    id: 'tbl',
    type: 'table',
    data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['c00'] }, { blocks: ['c01'] }], [{ blocks: ['c10'] }, { blocks: ['c11'] }]] },
    content: ['c00', 'c01', 'c10', 'c11'],
  },
  P('c00', 'T00', 'tbl'), P('c01', 'T01', 'tbl'), P('c10', 'T10', 'tbl'), P('c11', 'hello', 'tbl'),
  P('out', 'outside'),
];

const pasteAt = async (b: Booted, id: string, offset: number, data: Record<string, string>): Promise<void> => {
  const el = holderOf(b.root, id).querySelector<HTMLElement>('[contenteditable="true"]');
  const text = el?.firstChild;

  if (el === null || el === undefined || text === null || text === undefined) {
    throw new Error(`no text in ${id}`);
  }
  el.focus();
  el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  window.getSelection()?.collapse(text, offset);
  document.dispatchEvent(new Event('selectionchange'));
  el.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
    clipboardData: { getData: (type: string): string => data[type] ?? '', types: Object.keys(data) },
  }));
  await settle();
  await settle();
};

const HTML_RUN = { 'text/html': '<p>First</p><p>Middle</p><p>Second</p>', 'text/plain': 'First\n\nMiddle\n\nSecond' };
const blokRun = (): Record<string, string> => ({
  'application/x-blok': JSON.stringify(['First', 'Middle', 'Second'].map((text, i) => ({ id: `p${i}`, tool: 'paragraph', data: { text }, parentId: null, contentIds: [], tunes: {} }))),
  ...HTML_RUN,
});

/** Holders, not saved data: save() drops a new empty paragraph. */
const addedBy = (before: Snapshot, after: Snapshot): Holders => {
  const was = (before.dom as Holders).map(bl => bl.id);

  return (after.dom as Holders).filter(bl => !was.includes(bl.id));
};

describe('undo exactness, new gestures part B (jsdom)', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  for (const [ctx, wrap] of Object.entries(CONTAINERS)) {
    exactIt(`NEWB-1 Shift+Enter at the end of a code block makes a paragraph beside it (${ctx})`, async () => {
      booted = await bootExact(wrap([{ id: 'c', type: 'code', data: { code: 'x = 1', language: 'plain text' } }]));
      const b = booted;
      const { before, after } = await expectExactUndo(b, () => pressShiftEnterInCode(b));
      const added = addedBy(before, after);

      expect(added).toHaveLength(1);
      expect(added[0].parent, 'the new paragraph stays in the container').toBe('box');
    });

    exactIt(`NEWB-2 Cmd/Ctrl+Enter checks a to-do (${ctx})`, async () => {
      booted = await bootExact(wrap([
        { id: 'l', type: 'list', data: { text: 'Task', style: 'checklist' } },
        { id: 'l2', type: 'list', data: { text: 'Other', style: 'checklist' } },
      ]));
      const b = booted;
      const { after } = await expectExactUndo(b, () => pressCheckShortcut(b, 'l'));
      const saved = after.saved as Array<{ id: string; data: { checked?: boolean } }>;

      expect(saved.find(bl => bl.id === 'l')?.data.checked).toBe(true);
      expect(saved.find(bl => bl.id === 'l2')?.data.checked).not.toBe(true);
    });
  }

  for (const [cell, offset] of [['c11', 2], ['c01', 1]] as const) {
    for (const [kind, data] of [['html', (): Record<string, string> => HTML_RUN], ['Blok copy', blokRun]] as const) {
      exactIt(`NEWB-14 a ${kind} run of paragraphs pasted in cell ${cell} stays in that cell`, async () => {
        booted = await bootExact(structuredClone(TABLE_DOC));
        await loadPasteEngine();
        const b = booted;
        const { after } = await expectExactUndo(b, () => pasteAt(b, cell, offset, data()));
        const table = (after.saved as Array<{ id: string; data: { content?: Array<Array<{ blocks: string[] }>> } }>).find(bl => bl.id === 'tbl');
        const blocksIn = table?.data.content?.flat().map(c => c.blocks.length);

        expect(blocksIn).toEqual(cell === 'c11' ? [1, 1, 1, 3] : [1, 3, 1, 1]);
      });
    }
  }
});
