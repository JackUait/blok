import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, P, settle, type Booted } from './helpers/exactness';

/**
 * Tab and Shift+Tab on a flat list item change its depth only. A plain bullet
 * must not gain a `checked` key in the document, or redo, which replays saved
 * data, lands on a different document than the key press did.
 */

const L = (id: string, text: string, depth: number): OutputBlockData =>
  ({ id, type: 'list', data: { text, style: 'unordered', ...(depth > 0 ? { depth } : {}) } });

const pressTab = async (b: Booted, id: string, shiftKey: boolean): Promise<void> => {
  const block: Block | undefined = b.editor.module.blockManager.getBlockById(id);
  const editable = b.root.querySelector<HTMLElement>(`[data-blok-id="${id}"] [contenteditable="true"]`);

  if (block === undefined || editable === null) {
    throw new Error(`no list item ${id}`);
  }
  const blockManager = b.editor.module.blockManager as typeof b.editor.module.blockManager & { currentBlock: Block | undefined };

  blockManager.currentBlock = block;
  editable.focus();
  const range = document.createRange();

  range.setStart(editable, 0);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', keyCode: 9, shiftKey, bubbles: true, cancelable: true }));
  await settle();
  await settle();
};

const checkedKeys = (model: unknown): number => JSON.stringify(model).split('"checked"').length - 1;

describe('Tab on a flat list item', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('Tab: only depth is written, undone and redone exactly', async () => {
    booted = await bootExact([L('a', 'A', 0), L('b', 'B', 1), L('c', 'C', 1), P('out', 'outside')]);
    const b = booted;
    const { after } = await expectExactUndo(b, () => pressTab(b, 'c', false));

    expect(checkedKeys(after.model)).toBe(0);
  });

  it('Shift+Tab: only depth is written, undone and redone exactly', async () => {
    booted = await bootExact([L('a', 'A', 0), L('b', 'B', 1), L('c', 'C', 2), P('out', 'outside')]);
    const b = booted;
    const { after } = await expectExactUndo(b, () => pressTab(b, 'b', true));

    expect(checkedKeys(after.model)).toBe(0);
  });
});
