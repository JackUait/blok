import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BlockChanged } from '../../../src/components/events';
import type { EventsDispatcher } from '../../../src/components/utils/events';
import type { BlokEventMap } from '../../../src/components/events';
import { Paragraph } from '../../../src/tools';
import type { OutputBlockData } from '../../../types';
import { ALL_TOOLS, bootExact, holderOf, P, settle, snapshot, type Booted } from './helpers/exactness';

/** A row's blocks leave the shared document in one write, before their tools hear of it. */

const CELLS = ['a', 'b', 'c', 'd', 'e', 'f'];
const inTable = (id: string): OutputBlockData => ({ id, type: id === 'd' ? 'failing' : 'paragraph', data: { text: id }, parent: 'tbl' });
const PAGE: OutputBlockData[] = [
  {
    id: 'tbl',
    type: 'table',
    data: { withHeadings: false, content: [0, 2, 4].map(at => [{ blocks: [CELLS[at]] }, { blocks: [CELLS[at + 1]] }]) },
    content: CELLS,
  },
  ...CELLS.map(inTable),
  P('out', 'outside'),
];

const idsOf = (blocks: unknown[]): unknown[] => (blocks as OutputBlockData[]).map(({ id }) => id);

const deleteSecondRow = async (b: Booted): Promise<void> => {
  holderOf(b.root, 'tbl').querySelector('[data-blok-table-grip-row="1"]')
    ?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
  await settle();
  const row = Array.from(document.querySelectorAll<HTMLElement>('[data-blok-item-name="table-delete-row"]')).at(-1);

  row?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, isPrimary: true }));
  row?.click();
  await settle();
};

describe('deleting a table row while something fails', () => {
  const failing = { removed: false };
  const open: Booted[] = [];

  class FailingTool extends Paragraph {
    public removed(): void {
      if (failing.removed) {
        throw new Error('this tool cannot clean up');
      }
    }
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    failing.removed = false;
  });

  afterEach(async () => {
    failing.removed = false;
    await Promise.all(open.splice(0).map(b => b.destroy()));
    vi.restoreAllMocks();
  });

  const boot = async (): Promise<Booted> => {
    const b = await bootExact(PAGE, { tools: { ...ALL_TOOLS, failing: FailingTool } });

    open.push(b);

    return b;
  };

  const expectRowGoneAndBack = async (b: Booted, before: Awaited<ReturnType<typeof snapshot>>): Promise<void> => {
    const after = await snapshot(b.editor, b.root);

    expect(idsOf(after.saved)).toEqual(['tbl', 'a', 'b', 'e', 'f', 'out']);
    expect(idsOf(after.model.blocks)).toEqual(['tbl', 'a', 'b', 'e', 'f', 'out']);
    b.editor.history.undo();
    expect((await snapshot(b.editor, b.root)).saved).toEqual(before.saved);
  };

  it('takes all its blocks when one tool fails in removed()', async () => {
    const b = await boot();
    const before = await snapshot(b.editor, b.root);

    failing.removed = true;
    await deleteSecondRow(b);
    failing.removed = false;

    await expectRowGoneAndBack(b, before);
  });

  it('takes all its blocks when a listener fails on one removal', async () => {
    const b = await boot();
    const before = await snapshot(b.editor, b.root);
    const { eventsDispatcher } = b.editor.module.blockManager as unknown as { eventsDispatcher: EventsDispatcher<BlokEventMap> };

    eventsDispatcher.on(BlockChanged, ({ event }) => {
      if (event.type === 'block-removed' && event.detail.target.id === 'd') {
        throw new Error('this listener fails');
      }
    });
    await deleteSecondRow(b);

    await expectRowGoneAndBack(b, before);
  });
});
