import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, holderOf, P, type Booted } from './helpers/exactness';

/**
 * A table's full width is drawn by the block holder. Every path that changes
 * `stretched` in the table data (an update, undo, redo) must draw it too.
 */

const TABLE: OutputBlockData[] = [
  P('before', 'before'),
  {
    id: 'tbl',
    type: 'table',
    data: { withHeadings: false, content: [[{ blocks: ['a'] }, { blocks: ['b'] }]] },
    content: ['a', 'b'],
  },
  P('a', 'A', 'tbl'),
  P('b', 'B', 'tbl'),
];

interface Updater {
  update: (id: string, data: Record<string, unknown>) => Promise<unknown>;
}

describe('table full width', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('an update to stretched draws the holder full width, and undo and redo follow', async () => {
    booted = await bootExact(structuredClone(TABLE));
    const b = booted;

    await expectExactUndo(b, async () => {
      await (b.editor.blocks as unknown as Updater).update('tbl', { stretched: true });
    });
    b.editor.history.redo();
    await new Promise(resolve => setTimeout(resolve, 50));

    expect(holderOf(b.root, 'tbl').getAttribute('data-blok-stretched')).toBe('true');
  });
});
