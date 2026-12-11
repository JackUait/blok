import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, holderOf, P, type Booted } from './helpers/exactness';

/**
 * A linked view shows its source's properties. A property edit made from the
 * linked view writes the source; undo and redo of it must redraw the linked
 * view too, not only the source.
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

/** A press on the block starts the gesture, then the tool's handler runs, as a click does. */
const onPress = (b: Booted, id: string, method: string, ...args: unknown[]) => async (): Promise<void> => {
  const holder = holderOf(b.root, id);

  holder.dispatchEvent(new PointerEvent('pointerdown', POINTER));
  holder.dispatchEvent(new PointerEvent('pointerup', POINTER));
  await (toolOf(b, id)[method] as unknown as (...a: unknown[]) => unknown).call(toolOf(b, id), ...args);
};

const table = (id: string): Record<string, unknown> =>
  ({ id, name: 'Table', type: 'table', position: 'a0', filters: [], sorts: [], visibleProperties: [] });

const BLOCKS: OutputBlockData[] = [
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [
        { id: 't', name: 'Name', type: 'title', position: 'a0' },
        { id: 's', name: 'Status', type: 'select', position: 'a1', config: { options: [{ id: 'o1', label: 'Todo', color: 'gray', position: 'a0' }] } },
      ],
      views: [{ ...table('v'), visibleProperties: ['t', 's'] }],
      activeViewId: 'v',
    },
    content: ['r1'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'One', s: 'o1' }, position: 'a0' } },
  {
    id: 'linked',
    type: 'database',
    data: { title: '', source: { databaseId: 'db' }, schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }], views: [table('lv')], activeViewId: 'lv' },
  },
  P('out', 'outside'),
];

const schemaOf = (saved: unknown[]): Array<{ id: string; name: string }> =>
  ((saved as OutputBlockData[]).find(block => block.id === 'db')?.data.schema ?? []) as Array<{ id: string; name: string }>;

describe('a property edit made from a linked view', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('rename: undo and redo redraw the linked view exactly', async () => {
    booted = await bootExact(structuredClone(BLOCKS));
    const { after } = await expectExactUndo(booted, onPress(booted, 'linked', 'renameProperty', 's', 'Stage'));

    expect(schemaOf(after.saved).find(p => p.id === 's')?.name).toBe('Stage');
  });

  it('delete: undo and redo redraw the linked view exactly', async () => {
    booted = await bootExact(structuredClone(BLOCKS));
    const { after } = await expectExactUndo(booted, onPress(booted, 'linked', 'deleteProperty', 's'));

    expect(JSON.stringify(after.saved)).toContain('Status');
  });
});
