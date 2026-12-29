import { afterEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../src/components/core';
import { Database, DatabaseRow, Paragraph } from '../../../../src/tools';
import type { BlokModules } from '../../../../src/types-internal/blok-modules';
import type { OutputBlockData, OutputData } from '../../../../types';

const booted: Array<{ core: Core; holder: HTMLDivElement }> = [];

const table = (id: string): Record<string, unknown> => ({ id, name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] });

const database = (id: string, schema: Array<Record<string, unknown>>, rows: Record<string, Record<string, unknown>>): OutputBlockData[] => [
  {
    id,
    type: 'database',
    data: { schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }, ...schema], views: [table(`${id}-v`)], activeViewId: `${id}-v` },
    content: Object.keys(rows),
  },
  ...Object.entries(rows).map(([rowId, properties], i) => ({
    id: rowId, type: 'database-row', parent: id, data: { position: `a${String.fromCharCode(97 + i)}`, properties: { t: rowId, ...properties } },
  })),
];

const to = (...ids: string[]): Array<{ id: string }> => ids.map((id) => ({ id }));

/** One-way links inside the database, a two-way pair inside it, and a two-way pair with another database. */
const linked = (): OutputBlockData[] => [
  ...database('db', [
    { id: 'next', name: 'Next', type: 'relation', position: 'a1', relation: { targetDatabaseId: 'db' } },
    { id: 'blocks', name: 'Blocks', type: 'relation', position: 'a2', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'blockedBy' } },
    { id: 'blockedBy', name: 'Blocked by', type: 'relation', position: 'a3', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'blocks' } },
    { id: 'far', name: 'Far', type: 'relation', position: 'a4', relation: { targetDatabaseId: 'db2', twoWay: true, syncedPropertyId: 'back' } },
  ], {
    r0: { next: to('r1', 'r2', 'r3', 'r4'), blocks: to('r1', 'r2'), far: to('x0') },
    r1: { next: to('r1', 'r2'), blockedBy: to('r0'), blocks: to('r3'), far: to('x0', 'x1') },
    r2: { next: to('r1'), blockedBy: to('r0'), far: to('x0') },
    r3: { blockedBy: to('r1') },
    r4: { next: to('r2', 'r5') },
    r5: {},
  }),
  ...database('db2', [
    { id: 'back', name: 'Back', type: 'relation', position: 'a1', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'far' } },
  ], { x0: { back: to('r0', 'r1', 'r2') }, x1: { back: to('r1') } }),
];

const PAIR = [
  { id: 'parent', name: 'Parent item', type: 'relation', position: 'a1', relation: { targetDatabaseId: 'db', limit: 1, twoWay: true, syncedPropertyId: 'subs', role: 'parentItem' } },
  { id: 'subs', name: 'Sub-items', type: 'relation', position: 'a2', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'parent', role: 'subItems' } },
];

/** `a` holds `b`, which holds `c`; `d` holds `e`; `f` is alone and links to some of them. */
const nested = (): OutputBlockData[] => database('db', [
  ...PAIR,
  { id: 'next', name: 'Next', type: 'relation', position: 'a3', relation: { targetDatabaseId: 'db' } },
], {
  a: { subs: to('b') },
  b: { parent: to('a'), subs: to('c') },
  c: { parent: to('b') },
  d: { subs: to('e') },
  e: { parent: to('d') },
  f: { next: to('b', 'c', 'e', 'g') },
  g: {},
});

const settled = (): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, 50);
});

const boot = async (blocks: OutputBlockData[]): Promise<{ Blok: BlokModules; holder: HTMLElement }> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const core = new Core({
    holder,
    dataModel: 'hierarchical',
    tools: { paragraph: { class: Paragraph }, database: { class: Database }, 'database-row': { class: DatabaseRow } },
    data: { blocks },
  });

  booted.push({ core, holder });
  await core.isReady;
  await settled();

  return { Blok: core.moduleInstances, holder };
};

const destroyQuietly = (module: unknown): void => {
  const destroy = typeof module === 'object' && module !== null && 'destroy' in module ? module.destroy : undefined;

  try {
    if (typeof destroy === 'function') destroy.call(module);
  } catch {
    // A module torn down before its neighbor may throw.
  }
};

const cleanUp = (): void => {
  for (const { core, holder } of booted.splice(0)) {
    Object.values(core.moduleInstances).forEach(destroyQuietly);
    holder.remove();
  }
  vi.restoreAllMocks();
};

/** Checks these rows of the first table and presses Backspace. */
const trash = async (holder: HTMLElement, ids: string[]): Promise<void> => {
  ids.forEach((id) => {
    const box = holder.querySelector<HTMLElement>(`[data-blok-database-table-row][data-row-id="${id}"] [data-blok-database-table-row-checkbox]`);

    if (box === null) throw new Error(`no checkbox for ${id}`);
    box.click();
  });
  holder.querySelector('[role="grid"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
  await settled();
};

/** The blocks without who edited them last and when: undo is an edit too. */
const saved = async (Blok: BlokModules): Promise<OutputBlockData[]> => {
  const output: OutputData | undefined = await Blok.Saver.save();

  return (output?.blocks ?? []).map(({ lastEditedAt: _at, lastEditedBy: _by, lastEditedWith: _with, ...block }) => block);
};

/** Each row's links. */
const links = (blocks: OutputBlockData[]): Record<string, Record<string, unknown>> => Object.fromEntries(blocks
  .filter((block) => block.type === 'database-row')
  .map((block) => {
    const { t: _title, ...rest } = (block.data as { properties: Record<string, unknown> }).properties;

    return [block.id ?? '', rest];
  }));

describe('deleting several rows', () => {
  afterEach(cleanUp);

  it.each([['with links', true], ['without links', false]])('reads each row a fixed number of times, however many go (%s)', async (_name, withLinks) => {
    const ids = Array.from({ length: 20 }, (_value, i) => `n${i}`);
    const readsFor = async (count: number): Promise<number> => {
      const { holder } = await boot(database('db', withLinks ? [{ id: 'next', name: 'Next', type: 'relation', position: 'a1', relation: { targetDatabaseId: 'db' } }] : [],
        Object.fromEntries(ids.map((id) => [id, {}]))));
      const read = vi.spyOn(DatabaseRow.prototype, 'readData');

      await trash(holder, ids.slice(0, count));
      const { length } = read.mock.calls;

      read.mockRestore();
      cleanUp();

      return length;
    };
    const two = await readsFor(2);

    expect(two).toBeGreaterThan(0);
    expect(await readsFor(12)).toBeLessThanOrEqual(two);
  });

  it('takes every link to them away, in this database and in the other one', async () => {
    const { Blok, holder } = await boot(linked());

    await trash(holder, ['r1', 'r2']);

    expect(links(await saved(Blok))).toEqual({
      r0: { next: to('r3', 'r4'), blocks: [], far: to('x0') },
      r3: { blockedBy: [] },
      r4: { next: to('r5') },
      r5: {},
      x0: { back: to('r0') },
      x1: { back: [] },
    });
  });

  it.each([
    ['links', linked, ['r1', 'r2', 'r4']],
    ['sub-items', nested, ['a', 'd']],
  ])('is one undo step that puts everything back, and redo takes it away again (%s)', async (_name, blocks, ids) => {
    const { Blok, holder } = await boot(blocks());
    const before = await saved(Blok);

    await trash(holder, ids);
    const after = await saved(Blok);

    expect(after).not.toEqual(before);
    Blok.YjsManager.undo();
    await settled();
    expect(await saved(Blok)).toEqual(before);
    Blok.YjsManager.redo();
    await settled();
    expect(await saved(Blok)).toEqual(after);
  });

  it('takes the sub-items with their parents, and every link to them', async () => {
    const { Blok, holder } = await boot(nested());

    await trash(holder, ['a', 'd']);

    expect(links(await saved(Blok))).toEqual({ f: { next: to('g') }, g: {} });
  });

  it('a row that links to two sub-items of a deleted parent loses both links', async () => {
    const { Blok, holder } = await boot(nested());

    await trash(holder, ['a']);

    expect(links(await saved(Blok)).f).toEqual({ next: to('e', 'g') });
  });

  it('tells the host about each row once, in order', async () => {
    const { Blok, holder } = await boot(linked());
    const removed: string[] = [];

    Blok.API.methods.events.on('block changed', (payload) => {
      const { event } = payload as { event: CustomEvent<{ target: { id: string } }> };

      if (event.type === 'block-removed') removed.push(event.detail.target.id);
    });
    await trash(holder, ['r1', 'r2', 'r4']);

    expect(removed).toEqual(['r1', 'r2', 'r4']);
  });
});
