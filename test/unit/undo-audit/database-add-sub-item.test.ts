import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { PropertyDefinition } from '../../../src/shared/database/types';
import type { OutputBlockData } from '../../../types';
import { bootExact, holderOf, P, settle, snapshot, type Booted } from './helpers/exactness';

/**
 * Adding a sub-item writes the new row's "Parent item" and the parent's
 * "Sub-items" in one undo step: undo takes back both, redo brings back both.
 * (The parent stays expanded after undo: expansion is personal view state.)
 */

type Tool = Record<string, (...args: never[]) => unknown>;

/** Block.toolInstance is private; the tool's own handlers are what the UI calls. */
const toolOf = (b: Booted, id: string): Tool => {
  const block: Block | undefined = b.editor.module.blockManager.getBlockById(id);

  if (block === undefined) {
    throw new Error(`no block ${id}`);
  }

  return (block as unknown as { toolInstance: Tool }).toolInstance;
};

const callTool = (b: Booted, id: string, method: string, ...args: unknown[]): unknown =>
  (toolOf(b, id)[method] as unknown as (...a: unknown[]) => unknown).call(toolOf(b, id), ...args);

const POINTER = { bubbles: true, cancelable: true, button: 0, composed: true, pointerType: 'mouse', isPrimary: true };

/** A press on the block starts the gesture, then the tool's handler runs, as a click does. */
const onPress = async (b: Booted, fn: () => unknown): Promise<void> => {
  const holder = holderOf(b.root, 'db');

  holder.dispatchEvent(new PointerEvent('pointerdown', POINTER));
  holder.dispatchEvent(new PointerEvent('pointerup', POINTER));
  await fn();
  await settle();
  b.editor.module.yjsManager.stopCapturing();
};

const SCHEMA = [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  { id: 'txt', name: 'Notes', type: 'text', position: 'a1' },
] as PropertyDefinition[];

const DB: OutputBlockData[] = [
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: SCHEMA,
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t', 'txt'] }],
      activeViewId: 'v',
    },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta', txt: 'hello' }, position: 'a0' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', txt: '42' }, position: 'a1' } },
  P('out', 'outside'),
];

/** The rows' properties as saved, without the editor-only metadata. */
const rowProps = async (b: Booted): Promise<Record<string, unknown>> => {
  const snap = await snapshot(b.editor, b.root);

  const rows = (snap.saved as OutputBlockData[]).filter(block => block.type === 'database-row');
  const entries: Array<[string, unknown]> = rows.map(block => [block.id ?? '', (block.data as { properties: unknown }).properties]);

  return Object.fromEntries(entries);
};

describe('database: add a sub-item', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  it('one undo takes back the row and the parent link; redo brings both back', async () => {
    booted = await bootExact(structuredClone(DB));
    const b = booted;

    await onPress(b, () => callTool(b, 'db', 'setSubItemsEnabled', true));
    const before = await snapshot(b.editor, b.root);
    const beforeRows = await rowProps(b);

    await onPress(b, () => callTool(b, 'db', 'addSubItem', 'r1'));
    const after = await snapshot(b.editor, b.root);
    const afterRows = await rowProps(b);

    expect(Object.keys(afterRows)).toHaveLength(3);

    b.editor.history.undo();
    await settle();
    const undone = await snapshot(b.editor, b.root);

    expect(undone.saved).toEqual(before.saved);
    expect(undone.model).toEqual(before.model);
    expect(await rowProps(b)).toEqual(beforeRows);

    b.editor.history.redo();
    await settle();
    const redone = await snapshot(b.editor, b.root);

    expect(redone.saved).toEqual(after.saved);
    expect(redone.model).toEqual(after.model);
  });
});
