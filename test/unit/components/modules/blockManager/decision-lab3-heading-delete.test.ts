import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../../types';
import { bootExact, expectExactUndo, holderOf, P, settle, type Booted } from '../../../undo-audit/helpers/exactness';

/**
 * Neighbour Lab 3, answer 5 (USER, 2026-12-12): deleting a toggle heading
 * deletes everything inside it, like a toggle. A plain heading still lifts
 * its children. Undo brings the whole subtree back in one step.
 * The block menu path is covered in Chromium by the spec of the same name.
 */

type Saved = OutputBlockData & { parent?: string; content?: string[] };
type Api = Record<string, (...args: unknown[]) => unknown>;

const api = (b: Booted): Api => b.editor.blocks as unknown as Api;
const ids = (saved: unknown[]): string[] => (saved as Saved[]).map(block => block.id ?? '');
const parentOf = (saved: unknown[], id: string): string | undefined =>
  (saved as Saved[]).find(block => block.id === id)?.parent;

const HEADING = (id: string, toggle: boolean, open: boolean, content: string[], parent?: string): OutputBlockData => ({
  id,
  type: 'header',
  data: { text: id, level: 2, ...(toggle ? { isToggleable: true } : {}), ...(open ? { isOpen: true } : {}) },
  content,
  ...(parent === undefined ? {} : { parent }),
});

interface CurrentSetter { setCurrentBlockByChildNode: (node: Node) => unknown }

/** Backspace with the caret at the start of the block's own editable. */
const backspaceAtStart = async (b: Booted, id: string): Promise<void> => {
  const holder = holderOf(b.root, id);
  const editable = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .find(element => element.closest('[data-blok-id]') === holder);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }
  const range = document.createRange();

  editable.focus();
  range.setStart(editable, 0);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  // jsdom fires no selectionchange, so the current block is set the way BlockEvents would.
  (b.editor.module.blockManager as unknown as CurrentSetter).setCurrentBlockByChildNode(editable);
  editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', keyCode: 8, bubbles: true, cancelable: true }));
  await settle();
};

const apiDelete = async (b: Booted, id: string): Promise<void> => {
  await api(b).delete(await api(b).getBlockIndex(id), false);
};

let booted: Booted | undefined;

describe('decision lab 3: deleting a toggle heading', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('api delete of an open toggle heading deletes its children too; undo restores them in one step', async () => {
    booted = await bootExact([
      HEADING('h', true, true, ['k1', 'k2']),
      P('k1', 'one', 'h'),
      P('k2', 'two', 'h'),
      P('x', 'x'),
    ]);
    const b = booted;

    const { after } = await expectExactUndo(b, () => apiDelete(b, 'h'));

    expect(ids(after.saved)).toEqual(['x']);
  });

  it('api delete of a collapsed toggle heading deletes its hidden children too', async () => {
    booted = await bootExact([HEADING('h', true, false, ['k']), P('k', 'kid', 'h'), P('x', 'x')]);
    const b = booted;

    const { after } = await expectExactUndo(b, () => apiDelete(b, 'h'));

    expect(ids(after.saved)).toEqual(['x']);
  });

  it('a toggle heading inside a toggle takes its subtree; the outer toggle keeps its other children', async () => {
    booted = await bootExact([
      { id: 'o', type: 'toggle', data: { text: 'O', isOpen: true }, content: ['h', 'sib'] },
      HEADING('h', true, true, ['k'], 'o'),
      P('k', 'kid', 'h'),
      P('sib', 'sib', 'o'),
    ]);
    const b = booted;

    const { after } = await expectExactUndo(b, () => apiDelete(b, 'h'));

    expect(ids(after.saved)).toEqual(['o', 'sib']);
    expect(parentOf(after.saved, 'sib')).toBe('o');
  });

  it('api delete of a plain heading still lifts its children', async () => {
    booted = await bootExact([HEADING('h', false, false, ['k']), P('k', 'kid', 'h'), P('x', 'x')]);
    const b = booted;

    const { after } = await expectExactUndo(b, () => apiDelete(b, 'h'));

    expect(ids(after.saved)).toEqual(['k', 'x']);
    expect(parentOf(after.saved, 'k')).toBeUndefined();
  });

  // The lever reads the block's current data, not the data it was loaded with.
  it('a toggle heading turned plain with Backspace lifts its children when deleted', async () => {
    booted = await bootExact([
      { id: 'h', type: 'header', data: { text: '', level: 2, isToggleable: true }, content: ['k'] },
      P('k', 'kid', 'h'),
      P('x', 'x'),
    ]);
    const b = booted;

    await backspaceAtStart(b, 'h');
    const turned = await b.editor.save();

    expect((turned.blocks.find(block => block.id === 'h')?.data as { isToggleable?: boolean }).isToggleable ?? false).toBe(false);

    await apiDelete(b, 'h');

    expect(ids((await b.editor.save()).blocks)).toEqual(['k', 'x']);
  });

  it('a toggle heading turned plain through the API lifts its children when deleted', async () => {
    booted = await bootExact([HEADING('h', true, false, ['k']), P('k', 'kid', 'h'), P('x', 'x')]);
    const b = booted;

    await (api(b).update('h', { isToggleable: false }) as Promise<unknown>);
    await settle();
    await apiDelete(b, 'h');

    expect(ids((await b.editor.save()).blocks)).toEqual(['k', 'x']);
  });
});
