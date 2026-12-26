import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { DatabaseCommentTool } from '../../../../src/tools/database-comment';
import { DatabaseRowTool } from '../../../../src/tools/database-row';
import { DatabaseTool } from '../../../../src/tools/database';
import { PageTool } from '../../../../src/tools/page';
import { Paragraph } from '../../../../src/tools/paragraph';
import type { API, OutputBlockData, OutputData } from '../../../../types';
import type { PageConfig, PageCreateInit } from '../../../../src/tools/page/types';

type Runtime = { isReady: Promise<void>; destroy(): void; save(): Promise<OutputData>; blocks: API['blocks']; events: API['events'] };

const settle = (ms = 0): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

const quiet = async (): Promise<void> => {
  await settle();
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  }
  await settle(20);
};

const STAGE = { id: 'stage', name: 'Stage', type: 'select', position: 'a1', config: { options: [{ id: 'o-seed', label: 'Seed', position: 'a0' }] } };
const REPLY = { text: 'a reply', createdAt: 2, authorName: 'Second writer' };
const THREAD = { text: 'a comment', createdAt: 1, authorId: 'u1', authorName: 'First writer', resolved: true };

const blocks = (): OutputBlockData[] => [
  { id: 'p', type: 'paragraph', data: { text: 'Above.' } },
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }, STAGE],
      views: [{ id: 'v', name: 'Board', type: 'board', position: 'a0', groupBy: 'stage', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v',
    },
    content: ['r1', 'r2', 'r3'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', stage: 'o-seed' }, position: 'a0' }, content: ['b1', 'c1'] },
  { id: 'b1', type: 'paragraph', parent: 'r1', data: { text: 'row body' } },
  { id: 'c1', type: 'database-comment', parent: 'r1', data: THREAD, content: ['c2'] },
  { id: 'c2', type: 'database-comment', parent: 'c1', data: REPLY },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta' }, position: 'a1' }, content: ['c3'] },
  { id: 'c3', type: 'database-comment', parent: 'r2', data: { text: 'on a row with only a name', createdAt: 3 } },
  { id: 'r3', type: 'database-row', parent: 'db', data: { properties: { t: 'Gamma', stage: 'o-seed' }, position: 'a2' } },
];

describe('a row that becomes a page', () => {
  let editor: Runtime | undefined;
  let holder: HTMLDivElement;
  const create = vi.fn<(init: PageCreateInit) => Promise<{ pageId: string }>>();
  const discard = vi.fn(async () => undefined);
  const events: unknown[] = [];
  const moving: { done?: Promise<void> } = {};

  const boot = async (page: Partial<PageConfig> = {}): Promise<void> => {
    editor = new Blok({
      holder,
      dataModel: 'hierarchical',
      tools: {
        paragraph: Paragraph,
        database: DatabaseTool,
        'database-row': DatabaseRowTool,
        'database-comment': DatabaseCommentTool,
        page: { class: PageTool, config: { databasePages: true, createFromMention: true, search: async () => [], create, discard, ...page } },
      },
      data: { blocks: blocks() },
    } as never) as unknown as Runtime;
    await editor.isReady;
    editor.events.on('database:rowNotMoved', (event) => { events.push(event); });
    await quiet();
  };
  const dialog = (): HTMLElement | null => document.querySelector('[data-blok-database-confirm-dialog]');
  const press = async (label: string): Promise<void> => {
    const button = [...dialog()?.querySelectorAll('button') ?? []].find((one) => one.textContent === label);

    if (button === undefined) throw new Error(`no button ${label}`);
    button.click();
    await moving.done;
    await quiet();
  };
  /** Waits for the end of the move, or for its question. */
  const move = async (rowId: string): Promise<void> => {
    const state = { ended: false };

    moving.done = Promise.resolve(editor?.blocks.getById('db')?.call('moveRowToPage', { rowId, pageId: 'other', title: 'Plans' }))
      .then(() => { state.ended = true; });
    await vi.waitFor(() => expect(state.ended || dialog() !== null).toBe(true), { timeout: 20_000 });
    await quiet();
  };
  const drop = async (rowId: string): Promise<void> => {
    await editor?.blocks.getById('db')?.call('dropRowOnPage', { rowId, afterId: 'p' });
    await quiet();
  };
  const rowIds = async (): Promise<Array<string | undefined>> => ((await editor?.save())?.blocks ?? [])
    .filter((block) => block.type === 'database-row').map((block) => block.id);

  beforeEach(() => {
    vi.clearAllMocks();
    create.mockImplementation(async () => ({ pageId: 'made' }));
    events.length = 0;
    holder = document.createElement('div');
    document.body.append(holder);
  });

  afterEach(() => {
    editor?.destroy();
    editor = undefined;
    document.body.replaceChildren();
  });

  it.each([['moved', move], ['dropped', drop]])('hands its properties and comment threads to the host when it is %s', async (_how, act) => {
    await boot({ keepsRowComments: true });
    await act('r1');

    expect(dialog()).toBeNull();
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].row).toEqual({
      moveId: expect.stringMatching(/.+/),
      databaseId: 'db',
      rowId: 'r1',
      properties: [
        expect.objectContaining({ id: 't', name: 'Name', type: 'title', value: 'Alpha' }),
        expect.objectContaining({ ...STAGE, value: 'o-seed' }),
      ],
      comments: [{ id: 'c1', data: THREAD, replies: [{ id: 'c2', data: REPLY }] }],
    });
    expect(await rowIds()).toEqual(['r2', 'r3']);
  });

  it('gives each move its own key', async () => {
    await boot({ keepsRowComments: true });
    await move('r1');
    await move('r2');
    const keys = create.mock.calls.map(([init]) => init.row?.moveId);

    expect(new Set(keys).size).toBe(2);
    expect(keys).not.toContain(undefined);
  });

  it.each([
    ['r1', 'Alpha', 'The new page will not have the comments of this row, and its properties may be lost.'],
    ['r2', 'Beta', 'The new page will not have the comments of this row.'],
  ])('asks before %s leaves for a page that cannot keep its comments', async (rowId, title, text) => {
    await boot();
    await move(rowId);

    expect(dialog()?.querySelector('[data-blok-database-confirm-title]')?.textContent).toBe(`Move ${title} to Plans?`);
    expect(dialog()?.querySelector('[data-blok-database-confirm-description]')?.textContent).toBe(text);
    expect(create).not.toHaveBeenCalled();

    await press('Cancel');
    expect(create).not.toHaveBeenCalled();
    expect(await rowIds()).toEqual(['r1', 'r2', 'r3']);

    await move(rowId);
    await press('Move anyway');
    expect(create).toHaveBeenCalledTimes(1);
    expect(await rowIds()).not.toContain(rowId);
  });

  it('asks nothing about a row without comments', async () => {
    await boot();
    await move('r3');

    expect(dialog()).toBeNull();
    expect(await rowIds()).toEqual(['r1', 'r2']);
  });

  it('keeps the row when the host fails', async () => {
    create.mockRejectedValue(new Error('no comments today'));
    await boot({ keepsRowComments: true });
    await move('r1');

    expect(await rowIds()).toEqual(['r1', 'r2', 'r3']);
  });

  it('hands a title written during the move on through rename', async () => {
    const rename = vi.fn(async () => undefined);

    create.mockImplementation(async () => {
      editor?.blocks.getById('db')?.call('writeRelatedRow', { rowId: 'r3', changes: { t: 'Gamma two' } });
      await quiet();

      return { pageId: 'made' };
    });
    await boot({ rename });
    await move('r3');

    expect(rename).toHaveBeenCalledWith('made', 'Gamma two');
    expect(await rowIds()).toEqual(['r1', 'r2']);
  });

  it.each([
    ['its text', () => editor?.blocks.update('b1', { text: 'newer words' })],
    ['a property', () => editor?.blocks.getById('db')?.call('writeRelatedRow', { rowId: 'r1', changes: { stage: null } })],
    ['a comment', () => editor?.blocks.insertAt('database-comment', { text: 'wait', createdAt: 4 }, { parentId: 'r1', position: 'end' })],
  ])('keeps the row, gives the page back and tells the host when %s changed during the move', async (_what, change) => {
    create.mockImplementation(async () => {
      await change();
      await quiet();

      return { pageId: 'made' };
    });
    await boot({ keepsRowComments: true, rename: async () => undefined });
    await move('r1');

    expect(await rowIds()).toEqual(['r1', 'r2', 'r3']);
    expect(discard).toHaveBeenCalledWith('made');
    expect(events).toEqual([{ databaseId: 'db', rowId: 'r1', reason: 'changed' }]);
  });
});
