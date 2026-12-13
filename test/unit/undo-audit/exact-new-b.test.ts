import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, P, settle, type Booted, type Snapshot } from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

/**
 * Undo exactness for key gestures that landed after the scenario map:
 * Shift+Enter out of a code block (b0c75b63) and Cmd/Ctrl+Enter on a to-do
 * (2d74e52e), in the containers their own tests did not cover.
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
  b.editor.module.blockManager.currentBlock = block;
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
});
