import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, P, settle, type Booted } from './helpers/exactness';

/**
 * Tab with block-selected list items changes only their depth. The list
 * item's data must not pick up the fields of a whole save result (id, tool,
 * time, tunes, a nested data), and undo and redo must land exactly.
 */

interface SelectionModules {
  blockManager: { getBlockById: (id: string) => Block | undefined };
  blockSelection: { selectBlock: (block: Block) => void };
}

const L = (id: string, text: string): OutputBlockData => ({ id, type: 'list', data: { text, style: 'unordered' } });

/** Block-selects `ids` (no text range), then presses Tab on the page. */
const selectAndTab = async (b: Booted, ids: string[]): Promise<void> => {
  const modules = b.editor.module as unknown as SelectionModules;

  for (const id of ids) {
    const block = modules.blockManager.getBlockById(id);

    if (block === undefined) {
      throw new Error(`no block ${id}`);
    }
    modules.blockSelection.selectBlock(block);
  }
  window.getSelection()?.removeAllRanges();
  document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Tab', code: 'Tab', keyCode: 9 }));
  await settle();
  await settle();
};

describe('Tab on block-selected list items', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('a list item and a paragraph selected: only depth changes, undone exactly', async () => {
    booted = await bootExact([P('a', 'A'), L('b', 'B'), P('c', 'C'), P('out', 'outside')]);
    const b = booted;
    const { after } = await expectExactUndo(b, () => selectAndTab(b, ['b', 'c']));
    const listItem = (after.model.blocks as OutputBlockData[]).find(block => block.id === 'b');

    expect(listItem?.data).toEqual({ text: 'B', style: 'unordered', depth: 1 });
  });
});
