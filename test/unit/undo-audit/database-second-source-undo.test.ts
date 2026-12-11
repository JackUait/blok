import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, holderOf, P, type Booted } from './helpers/exactness';

/**
 * A database can hold a second data source: a child database block, kept
 * hidden, shown through a view bound to it. Undo and redo of adding one must
 * hide the child again and draw that view as editable as before.
 */

type Tool = Record<string, (...args: never[]) => unknown>;

const POINTER = { bubbles: true, cancelable: true, button: 0, composed: true, pointerType: 'mouse', isPrimary: true };

/** Block.toolInstance is private; the tool's own handlers are what the UI calls. */
const toolOf = (b: Booted, id: string): Tool => {
  const block: Block | undefined = b.editor.module.blockManager.getBlockById(id);

  if (block === undefined) {
    throw new Error(`no block ${id}`);
  }

  return (block as unknown as { toolInstance: Tool }).toolInstance;
};

const DOC: OutputBlockData[] = [
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t'] }],
      activeViewId: 'v',
    },
    content: ['r1'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'One' }, position: 'a0' } },
  P('out', 'outside'),
];

describe('a second data source', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('New data source: undo and redo restore a hidden source and an editable view', async () => {
    booted = await bootExact(structuredClone(DOC));
    const b = booted;
    const { after } = await expectExactUndo(b, async () => {
      const holder = holderOf(b.root, 'db');

      holder.dispatchEvent(new PointerEvent('pointerdown', POINTER));
      holder.dispatchEvent(new PointerEvent('pointerup', POINTER));
      await toolOf(b, 'db').addDataSource.call(toolOf(b, 'db'));
    });

    expect((after.saved as OutputBlockData[]).filter(block => block.parent === 'db' && block.type === 'database')).toHaveLength(1);
  });
});
