/**
 * One person deletes a block while another changes a value in it. Undo of the
 * delete brings the block back as it was, so the value must not be missing.
 * The person who changed it then puts the newer value back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DatabaseTool } from '../../../../../src/tools/database';
import { DatabaseRowTool } from '../../../../../src/tools/database-row';
import type { OutputBlockData } from '../../../../../types';
import type { BlockToolConstructable } from '../../../../../types/tools';
import { closeRooms, exchange, installEditable, openRoom, settle, storeOf, type Person, type Room } from './two-editors-harness';

const BLOCKS: OutputBlockData[] = [
  { id: 'first', type: 'paragraph', data: { text: 'first' } },
  { id: 'title', type: 'header', data: { text: 'Plan', level: 4 } },
  { id: 'todo', type: 'list', data: { text: 'buy milk', style: 'checklist', checked: true } },
  { id: 'tbl', type: 'table', content: ['c1', 'c2'], data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['c1'], color: 'red' }, { blocks: ['c2'] }]] } },
  { id: 'c1', type: 'paragraph', parent: 'tbl', data: { text: 'one' } },
  { id: 'c2', type: 'paragraph', parent: 'tbl', data: { text: 'two' } },
  { id: 'db', type: 'database', content: ['r1'], data: {
    title: 'Tasks',
    schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }, { id: 'n', name: 'Notes', type: 'text', position: 'a1' }],
    views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['n'] }],
    activeViewId: 'v',
  } },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'One', n: 'old' }, position: 'a0' } },
];

// Defaults would hide a loss: a tool that saves again writes them back.
const TOOLS = {
  database: DatabaseTool as unknown as BlockToolConstructable,
  'database-row': DatabaseRowTool as unknown as BlockToolConstructable,
};

const remove = (person: Person, id: string): void => {
  const { blocks } = person.core.moduleInstances.API.methods;
  const index = blocks.getBlockIndex(id);

  if (index === undefined) throw new Error(`no block ${id}`);
  void blocks.delete(index, false);
};

const dataOf = (room: Room, id: string): Record<string, unknown> | undefined => room.server.toJSON().find((block) => block.id === id)?.data;

const cellOf = (data: Record<string, unknown> | undefined): Record<string, unknown> | undefined =>
  (data?.content as Array<Array<Record<string, unknown>>> | undefined)?.[0][0];

/** The table's grid with another color in its first cell; its row and column ids stay. */
const recolored = (room: Room): unknown => {
  const [[first, ...rest], ...rows] = dataOf(room, 'tbl')?.content as Array<Array<Record<string, unknown>>>;

  return [[{ ...first, color: 'blue' }, ...rest], ...rows];
};

const replay = async (room: Room, direction: 'undo' | 'redo'): Promise<void> => {
  room.a.core.moduleInstances.YjsManager[direction]();
  await settle();
  await exchange(room);
};

describe('a value one person changes while another deletes its block', { timeout: 60_000 }, () => {
  const restore: { editable?: () => void } = {};

  beforeEach(() => {
    vi.clearAllMocks();
    restore.editable = installEditable();
  });

  afterEach(() => {
    closeRooms();
    restore.editable?.();
    vi.restoreAllMocks();
  });

  it.each([
    ['a database cell', 'r1', 'properties', () => ({ t: 'One', n: 'new' }), (data?: Record<string, unknown>) => data?.properties, { t: 'One', n: 'old' }],
    ['a heading level', 'title', 'level', () => 3, (data?: Record<string, unknown>) => data?.level, 4],
    ['a checked box', 'todo', 'checked', () => false, (data?: Record<string, unknown>) => data?.checked, true],
    ['the color of a table cell', 'tbl', 'content', recolored, (data?: Record<string, unknown>) => cellOf(data)?.color, 'red'],
  ])('is as before after undo, until the newer one is back: %s', async (_name, id, key, next, read, before) => {
    const room = await openRoom(BLOCKS, TOOLS);

    await exchange(room);
    storeOf(room.b).updateBlockData(id, key, next(room));
    const newer = read(storeOf(room.b).toJSON().find((block) => block.id === id)?.data);

    remove(room.a, id);
    await settle();
    await exchange(room);
    expect(dataOf(room, id)).toBeUndefined();

    room.a.core.moduleInstances.YjsManager.undo();
    await settle();
    expect(read(storeOf(room.a).toJSON().find((block) => block.id === id)?.data)).toEqual(before);
    await exchange(room);
    expect(read(dataOf(room, id))).toEqual(newer);

    // Redo leaves a block another person wrote into since the undo.
    await replay(room, 'redo');
    await replay(room, 'undo');
    [room.a, room.b].forEach((person) => {
      expect(read(storeOf(person).toJSON().find((block) => block.id === id)?.data)).toEqual(newer);
    });
  });

  it('brings back the whole block when the other person turned it into another type', async () => {
    const room = await openRoom(BLOCKS, TOOLS);

    await room.b.core.moduleInstances.API.methods.blocks.convert('title', 'paragraph');
    remove(room.a, 'title');
    await settle();
    await exchange(room);
    await replay(room, 'undo');

    expect(room.server.toJSON().find((block) => block.id === 'title')).toMatchObject({ type: 'header', data: { text: 'Plan', level: 4 } });
  });

  it('stays the other person\'s in a block that was never away', async () => {
    const room = await openRoom(BLOCKS, TOOLS);

    storeOf(room.a).updateBlockData('title', 'level', 1);
    remove(room.a, 'todo');
    await settle();
    await exchange(room);
    storeOf(room.b).updateBlockData('title', 'level', 3);
    await settle();
    await exchange(room);

    await replay(room, 'undo');

    expect(dataOf(room, 'todo')?.checked).toBe(true);
    expect(dataOf(room, 'title')?.level).toBe(3);
  });

  it('stays the newer one written after the block came back', async () => {
    const room = await openRoom(BLOCKS, TOOLS);

    storeOf(room.b).updateBlockData('title', 'level', 3);
    remove(room.a, 'title');
    await settle();
    await exchange(room);
    await replay(room, 'undo');
    storeOf(room.b).updateBlockData('title', 'level', 5);
    await settle();
    await exchange(room);
    await replay(room, 'redo');
    await replay(room, 'undo');

    expect(dataOf(room, 'title')?.level).toBe(5);
  });
});
