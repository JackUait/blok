/**
 * Text in an open cell editor is on one person's screen only. Someone else who
 * turns the database into a page has to hear of it, or it goes with the cell.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DatabaseTool } from '../../../../../src/tools/database';
import { DatabaseRowTool } from '../../../../../src/tools/database-row';
import { PageTool } from '../../../../../src/tools/page';
import { Toggle } from '../../../../../src/tools';
import { turnIntoPage } from '../../../../../src/tools/page/turn-into-page';
import type { OutputBlockData } from '../../../../../types';
import type { BlockToolConstructable } from '../../../../../types/tools';
import { closeRooms, exchange, exchangePresence, installEditable, openRoom, settle, type Person, type Room } from './two-editors-harness';

const VIEW = { id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['n'] };
const BLOCKS: OutputBlockData[] = [
  { id: 'above', type: 'paragraph', data: { text: 'above' } },
  { id: 'fold', type: 'toggle', data: { text: 'Plans', isOpen: true }, content: ['db'] },
  { id: 'db', type: 'database', parent: 'fold', content: ['r1', 'r2'], data: {
    title: 'Tasks',
    schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }, { id: 'n', name: 'Notes', type: 'text', position: 'a1' }],
    views: [VIEW],
    activeViewId: 'v',
  } },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'One', n: 'old' }, position: 'a0' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Two' }, position: 'a1' } },
];

const host = { create: vi.fn(), discard: vi.fn(), rename: vi.fn(), search: vi.fn() };
const asTool = (tool: unknown): BlockToolConstructable => tool as BlockToolConstructable;

const open = (): Promise<Room> => openRoom(BLOCKS, {
  toggle: asTool(Toggle),
  database: asTool(DatabaseTool),
  'database-row': asTool(DatabaseRowTool),
  page: { class: asTool(PageTool), config: { databasePages: true, createFromMention: true, turnIntoPage: true, ...host } },
});

const wrapperOf = (person: Person): HTMLElement => person.core.moduleInstances.UI.nodes.wrapper;
const field = (): HTMLTextAreaElement | null =>
  document.querySelector<HTMLTextAreaElement>('[data-blok-database-cell-editor] [data-blok-database-cell-input]');

const openCell = (person: Person, rowId: string): void => {
  wrapperOf(person).querySelector(`[data-blok-database-table-row][data-row-id="${rowId}"] [role="gridcell"][data-property-id="n"]`)
    ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  if (field() === null) throw new Error('no cell editor');
};

const typeInCell = (text: string): void => {
  const input = field();

  if (input === null) throw new Error('no cell editor');
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

const press = (key: string): void => {
  field()?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
};

/** Each side hears where the other is, then both get all writes. */
const meet = async (room: Room): Promise<void> => {
  await settle();
  exchangePresence(room);
  await exchange(room);
};

const convertToggle = async (person: Person): Promise<void> => {
  const api = person.core.moduleInstances.API.methods;
  const tool = person.core.moduleInstances.Tools.blockTools.get('page');

  if (tool === undefined) throw new Error('no page tool');
  await turnIntoPage(api, tool, 'fold').catch(() => undefined);
};

const moveRow = async (person: Person): Promise<void> => {
  person.core.moduleInstances.API.methods.blocks.getById('db')?.call('moveRowToPage', { rowId: 'r1', pageId: 'p', title: 'P' });
  await settle(8);
};

const idsOf = (room: Room): string[] => room.server.toJSON().map(({ id }) => id ?? '');
const notesOf = (room: Room, rowId: string): unknown =>
  (room.server.toJSON().find(({ id }) => id === rowId)?.data as { properties?: { n?: unknown } } | undefined)?.properties?.n;

describe('a cell another person types in', { timeout: 60_000 }, () => {
  const restore: { editable?: () => void } = {};

  beforeEach(() => {
    vi.clearAllMocks();
    restore.editable = installEditable();
    host.create.mockResolvedValue({ pageId: 'made' });
    host.search.mockResolvedValue([]);
  });

  afterEach(() => {
    closeRooms();
    restore.editable?.();
    vi.restoreAllMocks();
  });

  it.each([
    ['the toggle around it is turned into a page', convertToggle],
    ['its row is moved to a page', moveRow],
  ])('keeps its text when %s', async (_name, act) => {
    const room = await open();

    openCell(room.b, 'r1');
    typeInCell('half a word');
    await meet(room);
    await act(room.a);
    await meet(room);

    expect(field()?.value).toBe('half a word');
    expect(host.discard.mock.calls).toEqual([['made']]);
    press('Enter');
    await meet(room);
    expect(notesOf(room, 'r1')).toBe('half a word');
  });

  it.each([
    ['only opened', (): void => undefined],
    ['written and closed', (): void => {
      typeInCell('done');
      press('Enter');
    }],
  ])('holds nothing back once it is %s', async (_name, act) => {
    const room = await open();

    openCell(room.b, 'r1');
    act();
    await meet(room);
    await convertToggle(room.a);
    await meet(room);

    expect(host.discard).not.toHaveBeenCalled();
    expect(idsOf(room)).not.toContain('db');
  });

  it('holds back only its own row', async () => {
    const room = await open();

    openCell(room.b, 'r2');
    typeInCell('half a word');
    await meet(room);
    await moveRow(room.a);
    await meet(room);

    expect(idsOf(room)).not.toContain('r1');
    press('Enter');
    await meet(room);
    expect(notesOf(room, 'r2')).toBe('half a word');
  });

  it('holds nothing back after that person left', async () => {
    const room = await open();

    openCell(room.b, 'r1');
    typeInCell('half a word');
    await meet(room);
    room.b.core.moduleInstances.Collaboration.destroy();
    await meet(room);
    await convertToggle(room.a);

    expect(host.discard).not.toHaveBeenCalled();
  });
});
