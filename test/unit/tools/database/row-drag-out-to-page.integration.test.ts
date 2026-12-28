/**
 * A board card dragged out of its database onto the page becomes a page
 * block there (USER DECISION 2026-12-25, scenario db-card-drag-out-to-page),
 * as Notion: the host makes the page from the row's body, the page block
 * takes the slot, and one undo brings the row back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { Paragraph } from '../../../../src/tools/paragraph';
import { DatabaseTool } from '../../../../src/tools/database';
import { DatabaseRowTool } from '../../../../src/tools/database-row';
import { DatabaseCommentTool } from '../../../../src/tools/database-comment';
import { PageTool } from '../../../../src/tools/page';
import type { PageConfig, PageCreateInit } from '../../../../src/tools/page/types';
import type { API, OutputBlockData, OutputData } from '../../../../types';

interface Runtime {
  isReady: Promise<unknown>;
  destroy: () => void;
  save: () => Promise<OutputData>;
  history: { undo: () => void; redo: () => void };
  blocks: API['blocks'];
  module: { yjsManager: { stopCapturing: () => void } };
}

let editor: Runtime | undefined;
let holder: HTMLDivElement | undefined;

const settle = (ms = 0): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, ms);
});

const quiet = async (): Promise<void> => {
  await settle();
  for (let i = 0; i < 3; i++) {
    await new Promise(resolve => requestAnimationFrame(() => resolve(undefined)));
  }
  await settle();
};

const view = { id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] };

const database = (id: string, title: string, content: string[]): OutputBlockData => ({
  id,
  type: 'database',
  data: {
    title,
    schema: [
      { id: 't', name: 'Name', type: 'title', position: 'a0' },
      { id: 'notes', name: 'Notes', type: 'text', position: 'a1' },
    ],
    views: [{ ...view, id: `${id}-v` }],
    activeViewId: `${id}-v`,
  },
  content,
});

const BLOCKS: OutputBlockData[] = [
  { id: 'p-above', type: 'paragraph', data: { text: 'Above the database.' } },
  database('db', 'Tasks', ['r1', 'r2']),
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', notes: 'short' }, position: 'a0', icon: '🍎' }, content: ['b1'] },
  { id: 'b1', type: 'paragraph', parent: 'r1', data: { text: 'row body' } },
  { id: 'c1', type: 'database-comment', parent: 'r2', data: { text: 'a comment', createdAt: 1 } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta' }, position: 'a1' }, content: ['c1'] },
  { id: 'p-below', type: 'paragraph', data: { text: 'Below the database.' } },
];

const host = (overrides: Partial<PageConfig> = {}): PageConfig & { create: ReturnType<typeof vi.fn> } => ({
  databasePages: true,
  create: vi.fn(async (_init: PageCreateInit) => undefined),
  ...overrides,
}) as never;

const boot = async (page: PageConfig | undefined, blocks: OutputBlockData[] = BLOCKS, databaseConfig: Record<string, unknown> = {}): Promise<Runtime> => {
  const instance = new Blok({
    holder,
    dataModel: 'hierarchical',
    tools: {
      paragraph: Paragraph,
      database: { class: DatabaseTool, config: databaseConfig },
      'database-row': DatabaseRowTool,
      'database-comment': DatabaseCommentTool,
      ...(page === undefined ? {} : { page: { class: PageTool, config: page } }),
    },
    data: { blocks: structuredClone(blocks) },
  } as never) as unknown as Runtime;

  editor = instance;
  await instance.isReady;
  await quiet();
  instance.module.yjsManager.stopCapturing();

  return instance;
};

const topLevel = async (): Promise<string[]> => ((await editor?.save())?.blocks ?? [])
  .filter((block) => block.parent === undefined).map((block) => `${block.type}:${block.type === 'page' ? 'page' : block.id ?? ''}`);

const rowIds = async (): Promise<string[]> => ((await editor?.save())?.blocks ?? [])
  .filter((block) => block.type === 'database-row').map((block) => block.id ?? '');

const dropOnPage = async (rowId: string, afterId: string | null): Promise<void> => {
  await editor?.blocks.getById('db')?.call('dropRowOnPage', { rowId, afterId });
  await quiet();
  await settle(20);
  await quiet();
};

describe('database row dropped on the page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(() => {
    editor?.destroy();
    editor = undefined;
    holder?.remove();
    vi.restoreAllMocks();
  });

  it('turns the row into a page block after the slot\'s block and removes it from the database in one undo step', async () => {
    const page = host({ create: vi.fn(async () => ({ pageId: 'made' })) });

    await boot(page);
    const { parent: _parent, ...body } = (await editor?.save())?.blocks.find((block) => block.id === 'b1') ?? {};
    const rowBefore = (await editor?.save())?.blocks.find((block) => block.id === 'r1');

    await dropOnPage('r1', 'p-above');

    expect(page.create).toHaveBeenCalledTimes(1);
    const init = page.create.mock.calls[0][0] as PageCreateInit;

    // No parentId: the page this editor shows.
    expect(init.parentId).toBeUndefined();
    expect(init.title).toBe('Alpha');
    expect(init.document).toEqual({ title: 'Alpha', icon: { type: 'emoji', value: '🍎' }, blocks: [body] });
    expect(await topLevel()).toEqual(['paragraph:p-above', 'page:page', 'database:db', 'paragraph:p-below']);
    expect((await editor?.save())?.blocks.find((block) => block.type === 'page')?.data).toEqual({ pageId: 'made' });
    expect(await rowIds()).toEqual(['r2']);

    editor?.history.undo();
    await quiet();
    const back = (await editor?.save())?.blocks ?? [];

    expect(back.filter((block) => block.parent === undefined).map((block) => block.id)).toEqual(['p-above', 'db', 'p-below']);
    expect(back.filter((block) => block.type === 'database-row').map((block) => block.id)).toEqual(['r1', 'r2']);
    expect(back.find((block) => block.id === 'b1')?.parent).toBe('r1');
    expect(rowBefore?.data).toMatchObject({ properties: { t: 'Alpha', notes: 'short' } });
    expect(back.find((block) => block.id === 'r1')?.data).toEqual(rowBefore?.data);
  });

  it('takes a table row dragged by its grip past the database, as a board card', async () => {
    await boot(host({ create: vi.fn(async () => ({ pageId: 'made' })) }));
    const place = (el: Element | null | undefined, top: number, bottom: number): void => {
      if (el === null || el === undefined) throw new Error('nothing to place');
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 0, y: top, width: 600, height: bottom - top }));
    };
    const at = (type: string, target: EventTarget, y: number): void => {
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 20, clientY: y }));
    };

    place(editor?.blocks.getById('p-above')?.holder, 0, 30);
    place(editor?.blocks.getById('db')?.holder, 30, 400);
    place(editor?.blocks.getById('p-below')?.holder, 400, 430);
    ['r1', 'r2'].forEach((id, i) => place(holder?.querySelector(`[data-blok-database-table-row][data-row-id="${id}"]`), 100 + i * 40, 140 + i * 40));
    const grip = holder?.querySelector('[data-blok-database-table-row][data-row-id="r1"] [data-blok-database-table-row-handle]');

    if (grip === null || grip === undefined) throw new Error('no grip');
    at('pointerdown', grip, 120);
    at('pointermove', document, 200);
    at('pointermove', document, 428);
    at('pointerup', document, 428);
    await quiet();
    await settle(20);
    await quiet();

    expect(await topLevel()).toEqual(['paragraph:p-above', 'database:db', 'paragraph:p-below', 'page:page']);
    expect(await rowIds()).toEqual(['r2']);
    expect(holder?.querySelector('[data-blok-database-table-selection-bar]')).toBeNull();
  });

  it('puts the page first when the slot is above the first block', async () => {
    await boot(host());
    await dropOnPage('r1', null);

    expect(await topLevel()).toEqual(['page:page', 'paragraph:p-above', 'database:db', 'paragraph:p-below']);
  });

  it.each([
    ['row', 'r1'],
    ['block beside the slot', 'p-above'],
  ])('gives the page back to the host when the %s is gone by the time it is made', async (_case, gone) => {
    const discard = vi.fn(async () => undefined);
    const create = vi.fn(async () => {
      const index = editor?.blocks.getBlockIndex(gone);

      if (index !== undefined) await editor?.blocks.delete(index);

      return { pageId: 'made' };
    });

    await boot(host({ create, discard }));
    await dropOnPage('r1', 'p-above');

    expect(create).toHaveBeenCalledTimes(1);
    expect((await topLevel()).filter((block) => block.startsWith('page'))).toEqual([]);
    expect(discard).toHaveBeenCalledWith('made');
  });

  describe('while the host makes the page', () => {
    const change = (id: string, data: Record<string, unknown>): Promise<unknown> | undefined => editor?.blocks.update(id, data);
    const events = (): Array<{ rowId: string; reason: string }> => {
      const seen: Array<{ rowId: string; reason: string }> = [];

      (editor as unknown as API).events.on('database:rowNotMoved', (event) => { seen.push(event); });

      return seen;
    };

    it('hands a newer title on through rename, and then takes the row', async () => {
      const rename = vi.fn(async () => undefined);
      const create = vi.fn(async () => {
        editor?.blocks.getById('db')?.call('writeRelatedRow', { rowId: 'r1', changes: { t: 'Alpha two' } });
        await quiet();

        return { pageId: 'made' };
      });

      await boot(host({ create, rename }));
      await dropOnPage('r1', 'p-above');

      expect(rename).toHaveBeenCalledWith('made', 'Alpha two');
      expect(await rowIds()).toEqual(['r2']);
    });

    it('keeps the row and gives the page back when its content changed', async () => {
      const discard = vi.fn(async () => undefined);
      const create = vi.fn(async () => {
        await change('b1', { text: 'newer words' });
        await quiet();

        return { pageId: 'made' };
      });

      await boot(host({ create, discard, rename: vi.fn() }));
      const seen = events();

      await dropOnPage('r1', 'p-above');

      expect(await rowIds()).toEqual(['r1', 'r2']);
      expect((await topLevel()).some((block) => block.startsWith('page'))).toBe(false);
      expect(discard).toHaveBeenCalledWith('made');
      expect(seen).toEqual([{ databaseId: 'db', rowId: 'r1', reason: 'changed' }]);
    });

    it('gives the page back when the page here turned read only', async () => {
      const discard = vi.fn(async () => undefined);
      const create = vi.fn(async () => {
        await (editor as unknown as API).readOnly.toggle(true);

        return { pageId: 'made' };
      });

      await boot(host({ create, discard }));
      await dropOnPage('r1', 'p-above');

      expect(discard).toHaveBeenCalledWith('made');
      expect(editor?.blocks.getById('r1')).not.toBeNull();
    });

    it('keeps the row when somebody comments on it', async () => {
      const discard = vi.fn(async () => undefined);
      const create = vi.fn(async () => {
        editor?.blocks.insertAt('database-comment', { text: 'wait', createdAt: 3 }, { parentId: 'r1', position: 'end' });
        await quiet();

        return { pageId: 'made' };
      });

      await boot(host({ create, discard }));
      const seen = events();

      await dropOnPage('r1', 'p-above');

      expect(await rowIds()).toEqual(['r1', 'r2']);
      expect(discard).toHaveBeenCalledWith('made');
      expect(seen).toEqual([{ databaseId: 'db', rowId: 'r1', reason: 'comments' }]);
    });
  });

  it.each([
    ['an open comment', {}, {}],
    ['a resolved comment', { resolved: true }, {}],
    ['a comment the host keeps', undefined, { comments: { open: () => undefined, count: ({ rowId }: { rowId: string }) => rowId === 'r2' ? 1 : 0 } }],
  ])('keeps a row with %s, and tells the host and a screen reader why', async (_case, comment, databaseConfig) => {
    const page = host();
    const said: string[] = [];
    const seen: unknown[] = [];

    await boot(page, BLOCKS.flatMap((block) => {
      if (block.id === 'c1') return comment === undefined ? [] : [{ ...block, data: { ...block.data, ...comment } }];

      return [block.id === 'r2' && comment === undefined ? { ...block, content: [] } : block];
    }), databaseConfig);
    (editor as unknown as API).events.on('database:rowNotMoved', (event) => { seen.push(event); });
    const watch = new MutationObserver(() => {
      said.push(...[...document.querySelectorAll('[aria-live]')].map((region) => region.textContent ?? ''));
    });

    watch.observe(document.body, { subtree: true, childList: true, characterData: true });
    await dropOnPage('r2', 'p-above');
    await settle(200);
    watch.disconnect();

    expect(page.create).not.toHaveBeenCalled();
    expect(await rowIds()).toEqual(['r1', 'r2']);
    expect(seen).toEqual([{ databaseId: 'db', rowId: 'r2', reason: 'comments' }]);
    expect(said).toContain('Not moved: Beta has comments');
  });

  it('leaves the row in its database when the host turns only the card drag off', async () => {
    const page = host({ cardsToPages: false });

    await boot(page);
    await dropOnPage('r1', 'p-above');

    expect(page.create).not.toHaveBeenCalled();
    expect(await rowIds()).toEqual(['r1', 'r2']);
  });

  it('leaves the row where it is when the host fails to make the page', async () => {
    await boot(host({ create: vi.fn(async () => { throw new Error('offline'); }) }));
    await dropOnPage('r1', 'p-above');

    expect(await topLevel()).toEqual(['paragraph:p-above', 'database:db', 'paragraph:p-below']);
    expect(await rowIds()).toEqual(['r1', 'r2']);
  });

  it.each([
    ['no page tool', undefined],
    ['a host that does not store document', host({ databasePages: false })],
  ])('does nothing with %s', async (_case, page) => {
    await boot(page);
    await dropOnPage('r1', 'p-above');

    expect(await topLevel()).toEqual(['paragraph:p-above', 'database:db', 'paragraph:p-below']);
    expect(await rowIds()).toEqual(['r1', 'r2']);
  });
});
