/**
 * One person deletes a block while another types in it. Undo of the delete
 * brings the block back, and what the first person had not seen with it.
 */
import * as Y from 'yjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ImageTool } from '../../../../../src/tools/image';
import { DatabaseTool } from '../../../../../src/tools/database';
import { DatabaseRowTool } from '../../../../../src/tools/database-row';
import type { OutputBlockData } from '../../../../../types';
import type { BlockToolConstructable } from '../../../../../types/tools';
import {
  caretTo, closeRooms, editableOf, exchange, installEditable, joinRoom, linesOf, openRoom, settle, storeOf, type, type Person, type Room,
} from './two-editors-harness';

const BLOCKS: OutputBlockData[] = [
  { id: 'first', type: 'paragraph', data: { text: 'first' } },
  { id: 'plan', type: 'paragraph', data: { text: 'plan' } },
  { id: 'empty', type: 'paragraph', data: { text: '' } },
  { id: 'title', type: 'header', data: { text: 'Plan', level: 4 } },
  { id: 'pic', type: 'image', data: { url: 'https://example.com/a.png' } },
  { id: 'tbl', type: 'table', content: ['c1', 'c2'], data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['c1'], color: 'red' }, { blocks: ['c2'] }]] } },
  { id: 'c1', type: 'paragraph', parent: 'tbl', data: { text: 'one' } },
  { id: 'c2', type: 'paragraph', parent: 'tbl', data: { text: 'two' } },
  { id: 'db', type: 'database', content: ['r1'], data: {
    title: 'Tasks',
    schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }, { id: 'n', name: 'Notes', type: 'text', position: 'a1' }],
    views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['n'] }],
    activeViewId: 'v',
  } },
  { id: 'r1', type: 'database-row', parent: 'db', content: ['body'], data: { properties: { t: 'One', n: 'old' }, position: 'a0' } },
  { id: 'body', type: 'paragraph', parent: 'r1', data: { text: 'body' } },
];

const TOOLS = {
  image: ImageTool as unknown as BlockToolConstructable,
  database: DatabaseTool as unknown as BlockToolConstructable,
  'database-row': DatabaseRowTool as unknown as BlockToolConstructable,
};

const remove = async (person: Person, id: string): Promise<void> => {
  const { blocks } = person.core.moduleInstances.API.methods;
  const index = blocks.getBlockIndex(id);

  if (index === undefined) throw new Error(`no block ${id}`);
  void blocks.delete(index, false);
  await settle();
};

const write = async (person: Person, id: string, text: string, offset = -1): Promise<void> => {
  caretTo(person, id, offset);
  expect(type(person, text)).toBe(true);
  await settle();
};

const replay = async (person: Person, direction: 'undo' | 'redo'): Promise<void> => {
  person.core.moduleInstances.YjsManager[direction]();
  await settle();
};

const everyone = (room: Room): Person[] => [room.a, room.b, ...room.others];

const dataIn = (person: Pick<Person, 'core'>, id: string): Record<string, unknown> | undefined =>
  storeOf(person).toJSON().find((block) => block.id === id)?.data;

const plain = (value: unknown): string => Array.isArray(value) ? value.map((part: { text?: string }) => part.text ?? '').join('') : String(value);

/** The text of a block, one entry per person. The page of each must be the server's. */
const textFor = (room: Room, id: string): string[] => {
  everyone(room).forEach((person) => expect(linesOf(storeOf(person))).toEqual(linesOf(room.server)));

  return everyone(room).map((person) => plain(dataIn(person, id)?.text));
};

describe('what one person types while another deletes its block', { timeout: 60_000 }, () => {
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
    ['at the end', 'plan', 'plan', -1, 'plan NEW'],
    ['in the middle', 'plan', 'plan', 2, 'pl NEWan'],
    ['at the start', 'plan', 'plan', 0, ' NEWplan'],
    ['in an empty block', 'empty', 'empty', 0, ' NEW'],
    ['in a cell of a deleted table', 'tbl', 'c1', -1, 'one NEW'],
  ])('is back after undo: %s', async (_name, deleted, typedIn, offset, expected) => {
    const room = await openRoom(BLOCKS, TOOLS);

    await write(room.b, typedIn, ' NEW', offset);
    await remove(room.a, deleted);
    await exchange(room);
    await replay(room.a, 'undo');
    await exchange(room);

    expect(textFor(room, typedIn)).toEqual([expected, expected]);
  });

  it('is back in the page of a deleted database row', async () => {
    const room = await openRoom(BLOCKS, TOOLS);

    // The page of a row is not on the screen, so there is no field to type in.
    storeOf(room.b).updateBlockData('body', 'text', 'body NEW');
    await remove(room.a, 'r1');
    await exchange(room);
    await replay(room.a, 'undo');
    await exchange(room);

    expect(textFor(room, 'body')).toEqual(['body NEW', 'body NEW']);
  });

  it('shows on the screen of both, with its marks', async () => {
    const room = await openRoom(BLOCKS);

    storeOf(room.b).updateBlockData('plan', 'text', 'plan <b>NEW</b>');
    storeOf(room.b).updateBlockData('title', 'level', 3);
    await remove(room.a, 'plan');
    await remove(room.a, 'title');
    await exchange(room);
    await replay(room.a, 'undo');
    await replay(room.a, 'undo');
    await exchange(room);

    [room.a, room.b].forEach((person) => {
      expect(editableOf(person, 'plan').querySelector('b, strong')?.textContent).toBe('NEW');
      expect(editableOf(person, 'title').closest('h3') ?? editableOf(person, 'title').querySelector('h3')).not.toBeNull();
    });
  });

  it('is back when the delete and its undo arrive in one message', async () => {
    const room = await openRoom(BLOCKS);

    await write(room.b, 'plan', ' NEW');
    await remove(room.a, 'plan');
    await replay(room.a, 'undo');

    const joined = Y.mergeUpdates(room.a.takeSent());

    room.server.applyRemoteUpdate(joined);
    room.b.receive(joined);
    await settle();
    await exchange(room);

    expect(textFor(room, 'plan')).toEqual(['plan NEW', 'plan NEW']);
  });

  it('is there once when a message arrives twice', async () => {
    const room = await openRoom(BLOCKS);

    await write(room.b, 'plan', ' NEW');
    await remove(room.a, 'plan');

    const twice = async (): Promise<void> => {
      const updates = room.a.takeSent();

      [...updates, ...updates].forEach((update) => {
        room.server.applyRemoteUpdate(update);
        room.b.receive(update);
      });
      await settle();
      await exchange(room);
    };

    await twice();
    await replay(room.a, 'undo');
    await twice();

    expect(textFor(room, 'plan')).toEqual(['plan NEW', 'plan NEW']);
  });

  it.each(['told each time', 'told at the end'] as const)('is there once after undo, redo and undo, the others %s', async (when) => {
    const room = await openRoom(BLOCKS);
    const tell = async (): Promise<void> => (when === 'told each time' ? exchange(room) : undefined);

    await write(room.b, 'plan', ' NEW');
    await remove(room.a, 'plan');
    await exchange(room);
    await replay(room.a, 'undo');
    await tell();
    await replay(room.a, 'redo');
    await tell();
    await replay(room.a, 'undo');
    await exchange(room);

    expect(textFor(room, 'plan')).toEqual(['plan NEW', 'plan NEW']);
  });

  it('is back for each of two people who typed in the block', async () => {
    const room = await openRoom(BLOCKS);
    const third = await joinRoom(room, 3);

    await write(room.b, 'plan', ' NEW');
    await write(third, 'plan', 'OTHER ', 0);
    await remove(room.a, 'plan');
    await exchange(room);
    await replay(room.a, 'undo');
    await exchange(room);

    expect(textFor(room, 'plan')).toEqual(Array(3).fill('OTHER plan NEW'));
  });

  it('is there once when the person who typed has a second tab', async () => {
    const room = await openRoom(BLOCKS);
    const tab = await joinRoom(room, 3);

    await write(room.b, 'plan', ' NEW');
    const typed = room.b.takeSent();

    typed.forEach((update) => {
      room.server.applyRemoteUpdate(update);
      tab.receive(update);
    });
    await settle();
    await remove(room.a, 'plan');
    typed.forEach((update) => room.a.receive(update));
    await exchange(room);
    await replay(room.a, 'undo');
    await exchange(room);

    expect(textFor(room, 'plan')).toEqual(Array(3).fill('plan NEW'));
  });

  it('goes with the undo of the person who typed it', async () => {
    const room = await openRoom(BLOCKS);

    await write(room.b, 'plan', ' NEW');
    await remove(room.a, 'plan');
    await exchange(room);
    await replay(room.a, 'undo');
    await exchange(room);
    await replay(room.b, 'undo');
    await exchange(room);
    expect(textFor(room, 'plan')).toEqual(['plan', 'plan']);

    await replay(room.b, 'redo');
    await exchange(room);
    expect(textFor(room, 'plan')).toEqual(['plan NEW', 'plan NEW']);
  });

  it('keeps the block from a redo of the delete, as any other text typed since the undo', async () => {
    const room = await openRoom(BLOCKS);

    await write(room.b, 'plan', ' NEW');
    await remove(room.a, 'plan');
    await exchange(room);
    await replay(room.a, 'undo');
    await exchange(room);
    await replay(room.a, 'redo');
    await exchange(room);

    expect(textFor(room, 'plan')).toEqual(['plan NEW', 'plan NEW']);
  });

  it('is not put into another text under the same id', async () => {
    const room = await openRoom(BLOCKS);

    await write(room.b, 'plan', ' NEW');
    await remove(room.a, 'plan');
    await exchange(room);
    await room.a.core.moduleInstances.API.methods.blocks.insertMany([{ id: 'plan', type: 'paragraph', data: { text: 'something else' } }], 1);
    await settle();
    await exchange(room);

    expect(textFor(room, 'plan')).toEqual(['something else', 'something else']);
  });

  it('leaves the block away when nobody brings it back', async () => {
    const room = await openRoom(BLOCKS);

    await write(room.b, 'plan', ' NEW');
    await remove(room.a, 'plan');
    await exchange(room);

    expect(everyone(room).map((person) => dataIn(person, 'plan'))).toEqual([undefined, undefined]);
  });

  it.each([
    ['a heading level', 'title', 'level', 3],
    ['a database cell', 'r1', 'properties', { t: 'One', n: 'new' }],
    ['a first value in a database cell', 'r1', 'properties', { t: 'One', n: 'old', tags: ['x', 'y'] }],
    ['a first caption', 'pic', 'caption', 'a view'],
  ])('is back after undo, and after redo and undo: %s', async (_name, id, key, value) => {
    const room = await openRoom(BLOCKS, TOOLS);

    storeOf(room.b).updateBlockData(id, key, value);
    await remove(room.a, id);
    await exchange(room);
    await replay(room.a, 'undo');
    await exchange(room);
    expect(everyone(room).map((person) => dataIn(person, id)?.[key])).toEqual([value, value]);

    await replay(room.a, 'redo');
    await exchange(room);
    await replay(room.a, 'undo');
    await exchange(room);
    expect(everyone(room).map((person) => dataIn(person, id)?.[key])).toEqual([value, value]);
  });

  it('is back in a table: the color of a cell', async () => {
    const room = await openRoom(BLOCKS);
    const colorIn = (person: Person): unknown => (dataIn(person, 'tbl')?.content as Array<Array<{ color?: string }>>)[0][0].color;
    const [[first, second]] = dataIn(room.b, 'tbl')?.content as Array<Array<Record<string, unknown>>>;

    storeOf(room.b).updateBlockData('tbl', 'content', [[{ ...first, color: 'blue' }, second]]);
    await remove(room.a, 'tbl');
    await exchange(room);
    await replay(room.a, 'undo');
    await exchange(room);

    expect(everyone(room).map(colorIn)).toEqual(['blue', 'blue']);
  });

  it('does not bring back a value that was removed before', async () => {
    const room = await openRoom(BLOCKS, TOOLS);

    storeOf(room.b).updateBlockData('r1', 'properties', { t: 'One', n: 'mine' });
    await settle();
    await exchange(room);
    storeOf(room.b).updateBlockData('r1', 'properties', { t: 'One' });
    await settle();
    await exchange(room);
    await remove(room.a, 'r1');
    await exchange(room);
    await replay(room.a, 'undo');
    await exchange(room);

    expect(everyone(room).map((person) => dataIn(person, 'r1')?.properties)).toEqual([{ t: 'One' }, { t: 'One' }]);
  });

  it('takes a value back with the undo of the person who set it', async () => {
    const room = await openRoom(BLOCKS);

    storeOf(room.b).updateBlockData('title', 'level', 3);
    await remove(room.a, 'title');
    await exchange(room);
    await replay(room.a, 'undo');
    await exchange(room);
    await replay(room.b, 'undo');
    await exchange(room);

    expect(everyone(room).map((person) => dataIn(person, 'title')?.level)).toEqual([4, 4]);
  });
});
