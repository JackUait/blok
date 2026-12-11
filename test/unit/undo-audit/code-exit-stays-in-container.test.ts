import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, P, settle, type Booted, type Snapshot } from './helpers/exactness';

/**
 * Shift+Enter leaves a code block into a new paragraph beside it. When the
 * code is the last child of a container, the paragraph stays in that
 * container, as Enter at the end of a nested paragraph does.
 */

const code = (parent?: string): OutputBlockData =>
  ({ id: 'c', type: 'code', data: { code: 'x = 1', language: 'plain text' }, ...(parent === undefined ? {} : { parent }) });

type Holders = Array<{ id: string; parent: string | null }>;

/** Holders, not saved data: save() drops the new empty paragraph. */
const addedBy = (before: Snapshot, after: Snapshot): Holders => {
  const was = (before.dom as Holders).map(bl => bl.id);

  return (after.dom as Holders).filter(bl => !was.includes(bl.id));
};

const pressShiftEnter = async (b: Booted): Promise<void> => {
  const block = b.editor.module.blockManager.getBlockById('c');
  const codeEl = b.root.querySelector<HTMLElement>('[data-blok-id="c"] [contenteditable="plaintext-only"]');

  if (block === undefined || codeEl === null) {
    throw new Error('no code block');
  }
  const { blockManager } = b.editor.module;

  blockManager.currentBlock = block;
  codeEl.focus();
  const range = document.createRange();

  range.selectNodeContents(codeEl);
  range.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  codeEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, shiftKey: true, bubbles: true, cancelable: true }));
  await settle();
};

describe('Shift+Enter leaves code', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('the new paragraph stays in the toggle that holds the code', async () => {
    booted = await bootExact([
      { id: 'box', type: 'toggle', data: { text: 'Outer', isOpen: true }, content: ['c'] },
      code('box'),
      P('out', 'outside'),
    ]);
    const b = booted;
    const { before, after } = await expectExactUndo(b, () => pressShiftEnter(b));
    const added = addedBy(before, after);

    expect(added).toHaveLength(1);
    expect(added[0].parent, 'the new paragraph sits beside the code').toBe('box');
  });

  it('at the top level the new paragraph stays at the root', async () => {
    booted = await bootExact([code(), P('out', 'outside')]);
    const b = booted;
    const { before, after } = await expectExactUndo(b, () => pressShiftEnter(b));
    const added = addedBy(before, after);

    expect(added).toHaveLength(1);
    expect(added[0].parent).toBeNull();
  });
});
