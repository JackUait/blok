import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { DatabaseTool } from '../../../../src/tools/database';
import { DatabaseRowTool } from '../../../../src/tools/database-row';
import type { DatabaseConfig, DatabaseData, PropertyDefinition } from '../../../../src/tools/database/types';
import type { Blok as PublicBlok } from '../../../../types';

let editor: PublicBlok | undefined;
let holder: HTMLDivElement;

beforeEach(() => {
  holder = document.createElement('div');
  document.body.appendChild(holder);
});
afterEach(() => {
  editor?.destroy();
  editor = undefined;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const schema: PropertyDefinition[] = [
  { id: 'title', name: 'Name', type: 'title', position: 'a0' },
  { id: 'port', name: 'Port', type: 'relation', position: 'a1', relation: { targetDatabaseId: 'far-db', targetDocumentId: 'far-doc' } },
];

const mount = async (config: DatabaseConfig): Promise<void> => {
  class ConfiguredDatabase extends DatabaseTool {
    constructor(options: ConstructorParameters<typeof DatabaseTool>[0]) {
      super({ ...options, config });
    }
  }
  editor = new Blok({
    holder,
    dataModel: 'hierarchical',
    tools: { database: ConfiguredDatabase, 'database-row': DatabaseRowTool },
    data: { blocks: [
      { id: 'db', type: 'database', content: ['r1'], data: {
        schema,
        views: [{ id: 'table', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['title', 'port'] }],
        activeViewId: 'table',
      } satisfies DatabaseData },
      { id: 'r1', type: 'database-row', parent: 'db', data: { position: 'a0', properties: { title: 'Boat', port: [{ id: 'far-row' }] } } },
    ] },
  }) as unknown as PublicBlok;
  await editor.isReady;
};

/** Holds what the host was given to call when something changed. */
const watcher = (): { subscribe: (input: unknown, onChange: () => void) => () => void; tell: () => void; asked: unknown[]; stopped: () => number } => {
  const listeners = new Set<() => void>();
  const asked: unknown[] = [];
  const state = { stopped: 0 };

  return {
    subscribe: (input, onChange) => {
      asked.push(input);
      listeners.add(onChange);

      return () => {
        state.stopped += 1;
        listeners.delete(onChange);
      };
    },
    tell: () => [...listeners].forEach((run) => run()),
    asked,
    stopped: () => state.stopped,
  };
};

it('a relation to another document shows the new title when the host says it changed, and the old one until then', async () => {
  const titles = { now: 'Lisbon' };
  const answers: Array<() => void> = [];
  const resolve = vi.fn(() => new Promise<Array<{ id: string; title: string }>>((done) => {
    const title = titles.now;

    answers.push(() => done([{ id: 'far-row', title }]));
  }));
  const watch = watcher();

  await mount({ relations: { resolve, subscribe: watch.subscribe } as DatabaseConfig['relations'] });
  await vi.waitFor(() => expect(resolve).toHaveBeenCalledOnce());
  answers[0]();
  await vi.waitFor(() => expect(holder.textContent).toContain('Lisbon'));
  expect(watch.asked).toEqual([{ documentId: 'far-doc', databaseId: 'far-db' }]);

  titles.now = 'Porto';
  watch.tell();
  await vi.waitFor(() => expect(resolve).toHaveBeenCalledTimes(2));
  expect(resolve).toHaveBeenLastCalledWith({ documentId: 'far-doc', databaseId: 'far-db', rowIds: ['far-row'] });
  expect(holder.textContent).toContain('Lisbon');
  answers[1]();
  await vi.waitFor(() => expect(holder.textContent).toContain('Porto'));

  editor?.destroy();
  editor = undefined;
  expect(watch.stopped()).toBe(1);
});

it('asks again for a relation title that did not load, when the host says something changed', async () => {
  const resolve = vi.fn<NonNullable<DatabaseConfig['relations']>['resolve']>()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue([{ id: 'far-row', title: 'Lisbon' }]);
  const watch = watcher();

  await mount({ relations: { resolve, subscribe: watch.subscribe } as DatabaseConfig['relations'] });
  await vi.waitFor(() => expect(resolve).toHaveBeenCalledOnce());
  watch.tell();
  await vi.waitFor(() => expect(holder.textContent).toContain('Lisbon'));
});

it('the backlinks of an open row are asked for again when the host says they changed, until the editor goes away', async () => {
  const links = [{ pageId: 'other', title: 'Old name' }];
  const list = vi.fn(() => Promise.resolve(links.map((link) => ({ ...link }))));
  const watch = watcher();

  await mount({ relations: { resolve: () => Promise.resolve([]) }, backlinks: { list, open: () => undefined, subscribe: watch.subscribe } as DatabaseConfig['backlinks'] });
  editor?.blocks.getById('db')?.call('openRow', { rowId: 'r1' });
  await vi.waitFor(() => expect(list).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(document.querySelector('[data-blok-database-drawer-backlinks]')).not.toBeNull());
  expect(watch.asked).toEqual([{ databaseId: 'db', rowId: 'r1' }]);

  links.push({ pageId: 'third', title: 'Another' });
  watch.tell();
  await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(document.querySelector('[data-blok-database-drawer-backlinks]')?.textContent).toContain('2'));
  editor?.destroy();
  editor = undefined;
  expect(watch.stopped()).toBe(1);
});
