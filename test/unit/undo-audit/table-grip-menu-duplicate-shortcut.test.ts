import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * Cmd/Ctrl+D in an open row grip menu runs the menu's Duplicate, as its label
 * shows. The table's own fill-down shortcut, which also listens for Cmd/Ctrl+D
 * while cells are selected, must leave a key pressed in the menu alone.
 */

const TABLE: OutputBlockData[] = [
  P('before', 'before'),
  {
    id: 'tbl',
    type: 'table',
    data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }], [{ blocks: ['c'] }, { blocks: ['d'] }]] },
    content: ['a', 'b', 'c', 'd'],
  },
  P('a', 'A', 'tbl'),
  P('b', 'B', 'tbl'),
  P('c', 'C', 'tbl'),
  P('d', 'D', 'tbl'),
  P('out', 'outside'),
];

/** Opens the first row's grip menu the keyboard way. */
const openRowMenu = async (b: Booted): Promise<HTMLElement> => {
  const grip = holderOf(b.root, 'tbl').querySelector<HTMLElement>('[data-blok-table-grip-row="0"]');

  if (grip === null) {
    throw new Error('no row grip');
  }
  grip.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
  await settle();
  const menu = document.querySelector<HTMLElement>('[data-blok-item-name="table-duplicate-row"]')?.closest<HTMLElement>('[data-blok-popover]');

  if (menu === null || menu === undefined) {
    throw new Error('no open grip menu');
  }

  return menu;
};

describe('table row grip menu', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('Cmd/Ctrl+D in the open menu duplicates the row once, undone exactly', async () => {
    booted = await bootExact(structuredClone(TABLE));
    const b = booted;
    const { after } = await expectExactUndo(b, async () => {
      const menu = await openRowMenu(b);

      menu.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'd', metaKey: true, ctrlKey: true }));
    });
    // save() holds rich text and the model plain strings; count the text either way.
    const saved = JSON.stringify(after.saved);

    expect(saved.match(/"text":"A"/g), 'row 0 copied exactly once').toHaveLength(2);
    expect(saved.match(/"text":"C"/g), 'other cells not copied').toHaveLength(1);
  });
});
