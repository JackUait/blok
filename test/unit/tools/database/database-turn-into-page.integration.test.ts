/**
 * "Turn into page" on an inline database (Notion: research-live-notion.md §4)
 * moves the database, its rows and their bodies into a new page, and leaves a
 * database page link in its place. The move spans two documents, so it must
 * undo as ONE step in this one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import type { Block } from '../../../../src/components/block';
import { DocumentStore } from '../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../src/components/modules/yjs/serializer';
import { Paragraph } from '../../../../src/tools/paragraph';
import { DatabaseTool } from '../../../../src/tools/database';
import { DatabaseRowTool } from '../../../../src/tools/database-row';
import { PageTool } from '../../../../src/tools/page';
import { Toggle } from '../../../../src/tools';
import type { PageConfig } from '../../../../src/tools/page/types';
import type { API, OutputBlockData, OutputData } from '../../../../types';

interface Runtime {
  isReady: Promise<unknown>;
  destroy: () => void;
  save: () => Promise<OutputData>;
  history: { undo: () => void; redo: () => void; canUndo: () => boolean; canRedo: () => boolean };
  blocks: API['blocks'];
  module: {
    blockManager: { blocks: Block[] };
    readOnly: { toggle: (state: boolean) => Promise<boolean> };
    yjsManager: {
      stopCapturing: () => void;
      encodeStateAsUpdate: () => Uint8Array;
      applyRemoteUpdate: (update: Uint8Array) => void;
    };
  };
}

type Item = { name?: string; title?: string; onActivate?: () => unknown };

let editor: Runtime | undefined;
let holder: HTMLDivElement | undefined;

const settle = (ms = 0): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, ms);
});

const settleFrame = async (): Promise<void> => {
  await settle();
  for (let i = 0; i < 3; i++) {
    await new Promise(resolve => requestAnimationFrame(() => resolve(undefined)));
  }
  await settle();
};

const BLOCKS: OutputBlockData[] = [
  { id: 'a', type: 'paragraph', data: { text: 'before' } },
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v',
    },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'One' }, position: 'a0' }, content: ['b1'] },
  { id: 'b1', type: 'paragraph', parent: 'r1', data: { text: 'row body' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Two' }, position: 'a1' } },
  { id: 'z', type: 'paragraph', data: { text: 'after' } },
];

/** A database backend that records every write and never answers a load. */
const backend = () => ({
  // Never answers: a load would replace the schema mid-test.
  loadDatabase: vi.fn(() => new Promise<never>(() => undefined)),
  createRow: vi.fn(async (params: { id: string }) => ({ ...params })),
  updateRow: vi.fn(async () => undefined),
  moveRow: vi.fn(async () => undefined),
  deleteRow: vi.fn(async () => undefined),
  createProperty: vi.fn(async (params: { id: string }) => ({ ...params })),
  updateProperty: vi.fn(async () => undefined),
  deleteProperty: vi.fn(async () => undefined),
  createView: vi.fn(async (params: { id: string }) => ({ ...params })),
  updateView: vi.fn(async () => undefined),
  deleteView: vi.fn(async () => undefined),
});

const boot = async (page: PageConfig, database: Record<string, unknown> = {}, blocks: OutputBlockData[] = BLOCKS): Promise<Runtime> => {
  const instance = new Blok({
    holder,
    dataModel: 'hierarchical',
    tools: {
      paragraph: Paragraph,
      toggle: Toggle,
      database: { class: DatabaseTool, config: database },
      'database-row': DatabaseRowTool,
      page: { class: PageTool, config: page },
    },
    data: { blocks: structuredClone(blocks) },
  } as never) as unknown as Runtime;

  editor = instance;
  await instance.isReady;
  await settleFrame();
  instance.module.yjsManager.stopCapturing();

  return instance;
};

const step = async (instance: Runtime, action: () => unknown): Promise<void> => {
  await action();
  await settleFrame();
  await settle(50);
  await settleFrame();
  instance.module.yjsManager.stopCapturing();
};

/** id, parent and data of every saved block. */
const saved = async (instance: Runtime): Promise<string> => {
  const output = await instance.save();

  return JSON.stringify(output.blocks.map(block => [block.id, block.parent ?? null, block.type, block.data]));
};

const toolItems = (instance: Runtime, id: string): Item[] => {
  const block = instance.module.blockManager.blocks.find(candidate => candidate.id === id);

  if (block === undefined) {
    throw new Error(`no block ${id}`);
  }

  return block.getTunes().toolTunes as Item[];
};

const turnIntoPage = (instance: Runtime): Item | undefined =>
  toolItems(instance, 'db').find(item => item.name === 'database-turn-into-page');

describe('Turn into page on an inline database', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NODE_ENV', 'test');
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(async () => {
    editor?.destroy();
    await settle();
    holder?.remove();
    editor = undefined;
    holder = undefined;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('moves the database into a new page and undoes as one step', async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    const instance = await boot({ databasePages: true, create });
    const before = await saved(instance);
    const item = turnIntoPage(instance);

    expect(item?.title).toBe('Turn into page');

    await step(instance, () => item?.onActivate?.());

    // The new page holds the whole subtree, same ids, as a full-page database.
    expect(create).toHaveBeenCalledTimes(1);
    const init = create.mock.calls[0][0] as { pageId: string; title?: string; document?: OutputData };
    const moved = init.document?.blocks ?? [];

    expect(init.title).toBe('Tasks');
    expect(init.document?.title).toBe('Tasks');
    expect(moved.map(block => [block.id, block.parent ?? null])).toEqual([
      ['db', null], ['r1', 'db'], ['b1', 'r1'], ['r2', 'db'],
    ]);
    expect(moved[0].data).toMatchObject({ title: 'Tasks', fullPage: true });

    // The parent keeps a database page link in the same place.
    const after = await instance.save();

    expect(after.blocks.map(block => [block.type, block.parent ?? null])).toEqual([
      ['paragraph', null], ['page', null], ['paragraph', null],
    ]);
    expect(after.blocks[1].data).toEqual({ pageId: init.pageId, kind: 'database' });
    // research-live-notion.md §4: the new link row stays selected.
    expect(instance.module.blockManager.blocks.find(block => block.name === 'page')?.selected).toBe(true);

    // One undo brings the inline database back, rows and bodies included.
    await step(instance, () => instance.history.undo());
    expect(await saved(instance)).toBe(before);

    // Redo puts the same link back; the host makes no second page.
    await step(instance, () => instance.history.redo());
    const redone = await instance.save();

    expect(redone.blocks.map(block => block.type)).toEqual(['paragraph', 'page', 'paragraph']);
    expect(redone.blocks[1].data).toEqual({ pageId: init.pageId, kind: 'database' });
    expect(create).toHaveBeenCalledTimes(1);
  }, 30_000);

  it('gives the host the page when the database was deleted before the page was made', async () => {
    const answer: { give?: () => void } = {};
    const create = vi.fn(() => new Promise<{ pageId: string }>((resolve) => {
      answer.give = () => resolve({ pageId: 'made' });
    }));
    const discard = vi.fn();
    const instance = await boot({ databasePages: true, create, discard });

    void turnIntoPage(instance)?.onActivate?.();
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    await instance.blocks.delete(1, false);
    answer.give?.();
    await settleFrame();

    expect(discard.mock.calls).toEqual([['made']]);
  }, 30_000);

  it('keeps a title typed as the host answers in a step of its own', async () => {
    const answer: { give?: () => void } = {};
    const create = vi.fn(() => new Promise<{ pageId: string }>((resolve) => {
      answer.give = () => resolve({ pageId: 'made' });
    }));
    const instance = await boot({ databasePages: true, create, rename: vi.fn() });

    void turnIntoPage(instance)?.onActivate?.();
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    const title = holder?.querySelector<HTMLElement>('[data-blok-database-title]');

    if (title === null || title === undefined) throw new Error('no title');
    title.focus();
    document.getSelection()?.selectAllChildren(title);
    document.getSelection()?.collapseToEnd();
    const init = { inputType: 'insertText', data: ' now', bubbles: true, cancelable: true };

    title.dispatchEvent(new InputEvent('beforeinput', init));
    title.append(' now');
    title.dispatchEvent(new InputEvent('input', init));
    answer.give?.();
    await settleFrame();
    await settle(50);
    expect((await instance.save()).blocks.map((block) => block.type)).toEqual(['paragraph', 'page', 'paragraph']);

    await step(instance, () => instance.history.undo());
    expect((await instance.save()).blocks.find((block) => block.id === 'db')?.data).toMatchObject({ title: 'Tasks now' });
  }, 30_000);

  /** Turns the database into a page and edits it before the host answers. */
  const editMeanwhile = async (page: PageConfig, edit: (instance: Runtime) => unknown, document?: OutputBlockData[]): Promise<{ instance: Runtime; edited: string; made: OutputData | undefined }> => {
    const answer: { give?: () => void } = {};
    const create = vi.fn((_init: { document?: OutputData }) => new Promise<{ pageId: string }>((resolve) => {
      answer.give = () => resolve({ pageId: 'made' });
    }));
    const instance = await boot({ databasePages: true, create, ...page }, {}, document);

    void turnIntoPage(instance)?.onActivate?.();
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    await step(instance, () => edit(instance));
    const edited = await saved(instance);

    await step(instance, () => answer.give?.());

    return { instance, edited, made: create.mock.calls[0][0].document };
  };

  const EDITS: Array<{ name: string; edit: (instance: Runtime) => unknown; has: (blocks: OutputBlockData[]) => boolean }> = [
    {
      name: 'a changed cell',
      edit: ({ blocks }) => blocks.update('r1', { properties: { t: 'Changed' } }),
      has: (blocks) => JSON.stringify(blocks.find((block) => block.id === 'r1')?.data).includes('Changed'),
    },
    {
      name: 'a new row',
      edit: ({ blocks }) => blocks.insertAt('database-row', { properties: { t: 'Three' }, position: 'a2' }, { parentId: 'db', position: 'end', id: 'r3' }),
      has: (blocks) => blocks.some((block) => block.id === 'r3'),
    },
    {
      name: 'a deleted row',
      edit: ({ blocks }) => blocks.delete(blocks.getBlockIndex('r2'), false),
      has: (blocks) => !blocks.some((block) => block.id === 'r2'),
    },
    {
      name: 'a renamed view',
      edit: ({ blocks }) => blocks.update('db', { views: [{ id: 'v', name: 'Renamed', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }] }),
      has: (blocks) => JSON.stringify(blocks.find((block) => block.id === 'db')?.data).includes('Renamed'),
    },
    {
      name: 'words in a row page',
      edit: ({ blocks }) => blocks.update('b1', { text: 'newer body' }),
      has: (blocks) => JSON.stringify(blocks.find((block) => block.id === 'b1')?.data).includes('newer body'),
    },
  ];

  it.each(EDITS)('does not lose $name made while the host makes the page: the database stays', async ({ edit, has }) => {
    const discard = vi.fn();
    const rename = vi.fn();
    const { instance, edited, made } = await editMeanwhile({ discard, rename }, edit);
    const { blocks } = await instance.save();
    const holdsDatabase = blocks.some((block) => block.id === 'db') ? blocks : made?.blocks ?? [];

    const savedEdit = JSON.parse(edited) as Array<[string, string | null, string, OutputBlockData['data']]>;

    expect(has(savedEdit.map(([id, , type, data]) => ({ id, type, data })))).toBe(true);
    expect(has(holdsDatabase)).toBe(true);
    expect(await saved(instance)).toBe(edited);
    expect(discard.mock.calls).toEqual([['made']]);
    expect(rename).not.toHaveBeenCalled();
  }, 30_000);

  it('gives the page a title that changed while the host made it', async () => {
    const discard = vi.fn();
    const rename = vi.fn().mockResolvedValue(undefined);
    const { instance } = await editMeanwhile({ discard, rename }, ({ blocks }) => blocks.update('db', { title: 'Newer' }));

    expect(rename.mock.calls).toEqual([['made', 'Newer']]);
    expect((await instance.save()).blocks.map((block) => block.type)).toEqual(['paragraph', 'page', 'paragraph']);
    expect(discard).not.toHaveBeenCalled();
  }, 30_000);

  it.each([
    ['has no rename', undefined],
    ['cannot rename', vi.fn().mockRejectedValue(new Error('no'))],
  ])('keeps the database with its newer title when the host %s', async (_case, rename) => {
    const discard = vi.fn();
    const { instance, edited } = await editMeanwhile({ discard, rename }, ({ blocks }) => blocks.update('db', { title: 'Newer' }));

    expect(edited).toContain('Newer');
    expect(await saved(instance)).toBe(edited);
    expect(discard.mock.calls).toEqual([['made']]);
  }, 30_000);

  /** Another person writes into the shared document. */
  const peerWrites = (instance: Runtime, write: (peer: DocumentStore) => unknown): void => {
    const peer = new DocumentStore(new YBlockSerializer());

    peer.applyRemoteUpdate(instance.module.yjsManager.encodeStateAsUpdate());
    write(peer);
    instance.module.yjsManager.applyRemoteUpdate(peer.encodeStateAsUpdate());
    peer.destroy();
  };

  it('keeps the database when another person writes into a row meanwhile', async () => {
    const discard = vi.fn();
    const { instance, edited } = await editMeanwhile({ discard, rename: vi.fn() }, (current) =>
      peerWrites(current, (peer) => peer.updateBlockData('b1', 'text', 'from a peer')));

    expect(edited).toContain('from a peer');
    expect(await saved(instance)).toBe(edited);
    expect(discard.mock.calls).toEqual([['made']]);
  }, 30_000);

  it('gives the page a title another person typed meanwhile', async () => {
    const rename = vi.fn().mockResolvedValue(undefined);
    const { instance } = await editMeanwhile({ rename }, (current) =>
      peerWrites(current, (peer) => peer.updateBlockData('db', 'title', 'From a peer')));

    expect(rename.mock.calls).toEqual([['made', 'From a peer']]);
    expect((await instance.save()).blocks.map((block) => block.type)).toEqual(['paragraph', 'page', 'paragraph']);
  }, 30_000);

  it('keeps a cell that is still being typed in, with its editor open', async () => {
    const [before, database, ...rest] = structuredClone(BLOCKS);
    const withNotes: OutputBlockData[] = [before, { ...database, data: {
      ...database.data,
      schema: [...(database.data as { schema: unknown[] }).schema, { id: 'n', name: 'Notes', type: 'text', position: 'a1' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['n'] }],
    } }, ...rest];
    const discard = vi.fn();
    const field = (): HTMLTextAreaElement | null => document.querySelector('[data-blok-database-cell-editor] [data-blok-database-cell-input]');
    const { instance } = await editMeanwhile({ discard, rename: vi.fn() }, () => {
      holder?.querySelector('[data-blok-database-table-row][data-row-id="r1"] [role="gridcell"][data-property-id="n"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const input = field();

      if (input === null) throw new Error('no cell editor');
      input.value = 'half a word';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, withNotes);

    expect(discard.mock.calls).toEqual([['made']]);
    expect(field()?.value).toBe('half a word');
    await step(instance, () => field()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    expect((await instance.save()).blocks.find((block) => block.id === 'r1')?.data).toMatchObject({ properties: { n: 'half a word' } });
  }, 30_000);

  it('gives the page a title typed while it was renamed', async () => {
    const running: { instance?: Runtime } = {};
    const rename = vi.fn(async (_pageId: string, title: string) => {
      if (title === 'one') await running.instance?.blocks.update('db', { title: 'two' });
    });
    const { instance } = await editMeanwhile({ rename }, (current) => {
      running.instance = current;

      return current.blocks.update('db', { title: 'one' });
    });

    expect(rename.mock.calls.map(([, title]) => title)).toEqual(['one', 'two']);
    expect((await instance.save()).blocks.map((block) => block.type)).toEqual(['paragraph', 'page', 'paragraph']);
  }, 30_000);

  it('undo and redo right after keep the newer title', async () => {
    const { instance, edited } = await editMeanwhile({ rename: vi.fn() }, ({ blocks }) => blocks.update('db', { title: 'Newer' }));
    const linked = await saved(instance);

    instance.history.undo();
    await settleFrame();
    expect(await saved(instance)).toBe(edited);
    instance.history.redo();
    await settleFrame();
    expect(await saved(instance)).toBe(linked);
    instance.history.undo();
    await settleFrame();
    expect(await saved(instance)).toBe(edited);
  }, 30_000);

  it('keeps an edit made before the host fails', async () => {
    const refuse: { now?: () => void } = {};
    const create = vi.fn(() => new Promise<never>((_resolve, reject) => {
      refuse.now = () => reject(new Error('canceled'));
    }));
    const instance = await boot({ databasePages: true, create });

    void turnIntoPage(instance)?.onActivate?.();
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    await step(instance, () => instance.blocks.update('r1', { properties: { t: 'Changed' } }));
    const edited = await saved(instance);

    await step(instance, () => refuse.now?.());
    expect(edited).toContain('Changed');
    expect(await saved(instance)).toBe(edited);
  }, 30_000);

  it('keeps the database and gives the page back when the editor became read only', async () => {
    const answer: { give?: () => void } = {};
    const create = vi.fn(() => new Promise<{ pageId: string }>((resolve) => {
      answer.give = () => resolve({ pageId: 'made' });
    }));
    const discard = vi.fn();
    const instance = await boot({ databasePages: true, create, discard });

    void turnIntoPage(instance)?.onActivate?.();
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    await step(instance, () => instance.blocks.update('db', { title: 'Newer' }));
    await instance.module.readOnly.toggle(true);
    await step(instance, () => answer.give?.());
    await instance.module.readOnly.toggle(false);

    expect(discard.mock.calls).toEqual([['made']]);
    expect((await instance.save()).blocks.find((block) => block.id === 'db')?.data).toMatchObject({ title: 'Newer' });
  }, 30_000);

  it.each([
    ['before the host answers', false],
    ['while the host renames the page', true],
  ])('gives the page back when the editor closes %s', async (_case, renames) => {
    const answer: { give?: () => void; renamed?: () => void } = {};
    const create = vi.fn(() => new Promise<{ pageId: string }>((resolve) => {
      answer.give = () => resolve({ pageId: 'made' });
    }));
    const rename = vi.fn(() => new Promise<void>((resolve) => {
      answer.renamed = resolve;
    }));
    const discard = vi.fn();
    const instance = await boot({ databasePages: true, create, rename, discard });

    void turnIntoPage(instance)?.onActivate?.();
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    await step(instance, () => instance.blocks.update('db', { title: 'Newer' }));
    if (renames) {
      answer.give?.();
      await vi.waitFor(() => expect(rename).toHaveBeenCalled());
    }
    instance.destroy();
    editor = undefined;
    answer.give?.();
    answer.renamed?.();
    await settleFrame();

    expect(discard.mock.calls).toEqual([['made']]);
  }, 30_000);

  it('leaves the link inside the same parent', async () => {
    const nested: OutputBlockData[] = [
      { id: 'tg', type: 'toggle', data: { text: 'box' }, content: ['a', 'db', 'z'] },
      ...BLOCKS.map(block => block.parent === undefined ? { ...block, parent: 'tg' } : block),
    ];
    const create = vi.fn().mockResolvedValue(undefined);
    const instance = await boot({ databasePages: true, create }, {}, nested);
    const before = await saved(instance);

    await step(instance, () => turnIntoPage(instance)?.onActivate?.());

    const after = await instance.save();

    expect(after.blocks.map(block => [block.type, block.parent ?? null])).toEqual([
      ['toggle', null], ['paragraph', 'tg'], ['page', 'tg'], ['paragraph', 'tg'],
    ]);
    // The page's database is top level there.
    expect(create.mock.calls[0][0].document.blocks[0].parent).toBeUndefined();

    await step(instance, () => instance.history.undo());
    expect(await saved(instance)).toBe(before);
  }, 30_000);

  it('uses the id the host gave the page', async () => {
    const create = vi.fn().mockResolvedValue({ pageId: 'host-1' });
    const instance = await boot({ databasePages: true, create });

    await step(instance, () => turnIntoPage(instance)?.onActivate?.());

    const after = await instance.save();

    expect(after.blocks[1].data).toEqual({ pageId: 'host-1', kind: 'database' });
  }, 30_000);

  it('changes nothing when the host fails to make the page', async () => {
    const create = vi.fn().mockRejectedValue(new Error('offline'));
    const instance = await boot({ databasePages: true, create });
    const before = await saved(instance);
    const couldUndo = instance.history.canUndo();

    await step(instance, () => turnIntoPage(instance)?.onActivate?.());

    expect(create).toHaveBeenCalledTimes(1);
    expect(await saved(instance)).toBe(before);
    expect(instance.history.canUndo()).toBe(couldUndo);
  }, 30_000);

  it('keeps the rows in the backend: no row is deleted or made twice, here, in the page, or on undo', async () => {
    const adapter = backend();
    const create = vi.fn();
    const instance = await boot({ databasePages: true, create }, { adapter });

    await step(instance, () => turnIntoPage(instance)?.onActivate?.());

    expect((await instance.save()).blocks.map(block => block.type)).toEqual(['paragraph', 'page', 'paragraph']);
    expect(adapter.deleteRow).not.toHaveBeenCalled();
    expect(adapter.createRow).not.toHaveBeenCalled();

    await step(instance, () => instance.history.undo());
    await step(instance, () => instance.history.redo());
    expect(adapter.deleteRow).not.toHaveBeenCalled();
    expect(adapter.createRow).not.toHaveBeenCalled();

    // The page opens its document in an editor of its own, on the same backend.
    instance.destroy();
    editor = undefined;
    const page = new Blok({
      holder,
      dataModel: 'hierarchical',
      tools: { paragraph: Paragraph, toggle: Toggle, database: { class: DatabaseTool, config: { adapter } }, 'database-row': DatabaseRowTool },
      data: create.mock.calls[0][0].document,
    } as never) as unknown as Runtime;

    editor = page;
    await page.isReady;
    await settleFrame();
    await settle(600);
    expect((await page.save()).blocks.map(block => block.id)).toEqual(['db', 'r1', 'b1', 'r2']);
    expect(adapter.deleteRow).not.toHaveBeenCalled();
    expect(adapter.createRow).not.toHaveBeenCalled();
  }, 30_000);

  it('is not offered on a database inside a database, which refuses a page', async () => {
    const instance = await boot({ databasePages: true, create: vi.fn() }, {}, [
      { ...BLOCKS[1], id: 'outer', content: ['db'], data: { ...BLOCKS[1].data, title: 'Outer' } },
      { ...BLOCKS[1], parent: 'outer', content: [] },
    ]);

    expect(instance.module.blockManager.blocks.find(block => block.id === 'db')?.parentId).toBe('outer');
    expect(turnIntoPage(instance)).toBeUndefined();
  }, 30_000);

  it('is not offered unless the host opts into database pages', async () => {
    const instance = await boot({ create: vi.fn() });

    expect(turnIntoPage(instance)).toBeUndefined();
  }, 30_000);
});
