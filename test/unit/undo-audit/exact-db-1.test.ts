import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import { CAPTURE_TIMEOUT_MS } from '../../../src/components/modules/yjs/serializer';
import { Database, Page } from '../../../src/tools';
import type { OutputBlockData } from '../../../types';
import { ALL_TOOLS, bootExact, expectExactUndo, holderOf, P, settle, type Booted, type Snapshot } from './helpers/exactness';

/**
 * Area DB, part 1: database writes made through the API, the block menu or
 * the tool's own methods must undo to the exact previous document.
 */

type Item = { name?: string; title?: string; onActivate?: () => unknown };
type Tool = Record<string, (...args: never[]) => unknown>;

const blockOf = (b: Booted, id: string): Block => {
  const found = b.editor.module.blockManager.getBlockById(id);

  if (found === undefined) {
    throw new Error(`no block ${id}`);
  }

  return found;
};

/** Block.toolInstance is private; the tool's own handlers are what the UI calls. */
const toolOf = (b: Booted, id: string): Tool => (blockOf(b, id) as unknown as { toolInstance: Tool }).toolInstance;

const callTool = (b: Booted, id: string, method: string, ...args: unknown[]): unknown =>
  (toolOf(b, id)[method] as unknown as (...a: unknown[]) => unknown).call(toolOf(b, id), ...args);

const menuItem = (b: Booted, id: string, name: string): Item => {
  const items = blockOf(b, id).getTunes().toolTunes as Item[];
  const found = items.find(item => item.name === name);

  if (found === undefined) {
    throw new Error(`no menu item ${name}; shown: ${items.map(item => item.name).join(',')}`);
  }

  return found;
};

/** A real press on the block: the gesture starts on pointerdown. */
const press = (b: Booted, id: string): void => {
  const el = holderOf(b.root, id);
  const init = { bubbles: true, cancelable: true, button: 0, composed: true, pointerType: 'mouse', isPrimary: true };

  el.dispatchEvent(new PointerEvent('pointerdown', init));
  el.dispatchEvent(new PointerEvent('pointerup', init));
};

/** A press on the block, then the tool's handler in the same task, as a click runs it. */
const onPress = (b: Booted, id: string, fn: () => unknown) => async (): Promise<void> => {
  press(b, id);
  await fn();
};

const OUT = P('out', 'outside');

const SCHEMA = [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  {
    id: 's',
    name: 'Status',
    type: 'select',
    position: 'a1',
    config: { options: [{ id: 'o1', label: 'Todo', color: 'gray', position: 'a0' }] },
  },
];
const TABLE_VIEW = { id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t', 's'] };

const dbData = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  title: 'Tasks',
  schema: structuredClone(SCHEMA),
  views: [structuredClone(TABLE_VIEW)],
  activeViewId: 'v',
  ...extra,
});

/** db with two rows, the first holding a body paragraph. */
const DB = (id = 'db', extra: Record<string, unknown> = {}): OutputBlockData[] => [
  { id, type: 'database', data: dbData(extra), content: [`${id}-r1`, `${id}-r2`] },
  { id: `${id}-r1`, type: 'database-row', parent: id, data: { properties: { t: 'One', s: 'o1' }, position: 'a0' }, content: [`${id}-b1`] },
  P(`${id}-b1`, 'row body', `${id}-r1`),
  { id: `${id}-r2`, type: 'database-row', parent: id, data: { properties: { t: 'Two' }, position: 'a1' } },
];

const CONTEXTS = ['top', 'toggle', 'callout', 'column', 'tab'] as const;

type Ctx = typeof CONTEXTS[number];

/** Puts c1 and `inner` (root blocks have no parent) inside the context's container `box`. */
const inCtx = (name: Ctx, inner: OutputBlockData[]): OutputBlockData[] => {
  const roots = inner.filter(block => block.parent === undefined).map(block => block.id ?? '');
  const under = (parent: string): OutputBlockData[] =>
    inner.map(block => (block.parent === undefined ? { ...block, parent } : block));
  const ids = ['c1', ...roots];

  switch (name) {
    case 'top':
      return [P('c1', 'first'), ...inner, OUT];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ids }, P('c1', 'first', 'box'), ...under('box'), OUT];
    case 'callout':
      return [
        { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ids },
        P('c1', 'first', 'box'),
        ...under('box'),
        OUT,
      ];
    case 'column':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: ids },
        P('c1', 'first', 'box'),
        ...under('box'),
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    case 'tab':
      return [
        { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
        { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: ids },
        P('c1', 'first', 'box'),
        ...under('box'),
        { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
        P('y', 'beta body', 'tab2'),
        OUT,
      ];
  }
};

const containerOf = (name: Ctx): string | null => (name === 'top' ? null : 'box');

type Api = Record<string, (...args: never[]) => unknown>;

const call = async (b: Booted, method: string, ...args: unknown[]): Promise<unknown> =>
  await ((b.editor.blocks as unknown as Api)[method] as unknown as (...a: unknown[]) => unknown)(...args);

const withTools = (extra: Record<string, unknown>): { tools: typeof ALL_TOOLS } =>
  ({ tools: { ...ALL_TOOLS, ...extra } as typeof ALL_TOOLS });

const dataOf = (snap: Snapshot, id: string): Record<string, unknown> => {
  const found = (snap.saved as OutputBlockData[]).find(block => block.id === id);

  if (found === undefined) {
    throw new Error(`no saved block ${id}`);
  }

  return found.data;
};

const titleProp = (data: Record<string, unknown>): Record<string, unknown> | undefined =>
  (data.schema as Array<Record<string, unknown>>).find(p => p.type === 'title');

const table = (id: string, position: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id, name: 'Table', type: 'table', position, filters: [], sorts: [], visibleProperties: [], ...extra,
});

/** "db" shows its own data, its second source "src-b" and the page's other database "other". "spare" is linked by nothing. */
const SOURCES: OutputBlockData[] = [
  {
    id: 'db', type: 'database', content: ['r1', 'src-b'],
    data: {
      title: 'Projects',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [table('v1', 'a0'), table('vb', 'a1', { dataSourceId: 'src-b' }), table('vo', 'a2', { dataSourceId: 'other' })],
      activeViewId: 'v1',
    },
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Parent row' }, position: 'a0' } },
  {
    id: 'src-b', type: 'database', parent: 'db',
    data: { title: 'Src B', schema: [{ id: 'bt', name: 'Name', type: 'title', position: 'a0' }], views: [table('bv', 'a0')], activeViewId: 'bv' },
  },
  { id: 'other', type: 'database', data: { title: 'Stock', schema: [{ id: 'ot', name: 'Name', type: 'title', position: 'a0' }], views: [table('ov', 'a0')], activeViewId: 'ov' } },
  { id: 'spare', type: 'database', data: { title: 'Spare', schema: [{ id: 'st', name: 'Name', type: 'title', position: 'a0' }], views: [table('sv', 'a0')], activeViewId: 'sv' } },
];

/** Source "db" (with rows) and a linked view "linked" of it. */
const LINKED = (container: 'top' | 'tab'): OutputBlockData[] => {
  const linked: OutputBlockData = {
    id: 'linked', type: 'database',
    data: { title: '', source: { databaseId: 'db' }, schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }], views: [table('lv', 'a0')], activeViewId: 'lv' },
  };

  return container === 'top' ? [...DB(), linked, OUT] : inCtx('tab', [...DB(), linked]);
};

/** The toolbox's "Linked view of data source" pick: a seeded database that opens the source picker. */
const insertLinkedPicker = async (b: Booted): Promise<void> => {
  await call(b, 'create', 'database', { data: { initialView: 'table', linkPicker: true }, position: { after: 'c1' }, id: 'ndb' });
  await settle();
  b.editor.module.yjsManager.stopCapturing();
  expect(holderOf(b.root, 'ndb').querySelector('[data-blok-database-unlinked]'), 'the picker state shows').not.toBeNull();
};

describe('Area DB part 1: database writes undo exactly', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[], config: Record<string, unknown> = {}): Promise<Booted> => {
    booted = await bootExact(structuredClone(blocks), config);

    return booted;
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  for (const name of CONTEXTS) {
    it(`DB-1 insert a seeded database, as the toolbox does (${name})`, async () => {
      const b = await boot(inCtx(name, []));

      const { after } = await expectExactUndo(b, async () => {
        await call(b, 'insertAt', 'database', { initialView: 'table' }, { parentId: containerOf(name), position: { after: 'c1' }, id: 'ndb' });
      });

      expect(dataOf(after, 'ndb')).not.toHaveProperty('initialView');
      expect(Array.isArray(dataOf(after, 'ndb').views)).toBe(true);
    });
  }

  for (const name of CONTEXTS) {
    it(`DB-1 create a seeded database as a toolbox pick (${name})`, async () => {
      const b = await boot(inCtx(name, []));

      const { after } = await expectExactUndo(b, async () => {
        await call(b, 'create', 'database', { data: { initialView: 'table' }, parentId: containerOf(name), position: { after: 'c1' }, id: 'ndb' });
      });

      expect(dataOf(after, 'ndb')).not.toHaveProperty('initialView');
    });
  }

  for (const name of CONTEXTS) {
    it(`DB-2 delete a database with its rows and row bodies (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));

      const { after } = await expectExactUndo(b, async () => {
        await call(b, 'delete', await call(b, 'getBlockIndex', 'db'));
      });

      expect((after.saved as OutputBlockData[]).map(block => block.id)).not.toContain('db-r1');
    });
  }

  for (const name of CONTEXTS) {
    it(`DB-5 Turn into page moves the database into a new page (${name})`, async () => {
      const create = vi.fn().mockResolvedValue(undefined);
      const b = await boot(inCtx(name, DB()), withTools({ page: { class: Page, config: { databasePages: true, create } } }));

      menuItem(b, 'db', 'database-turn-into-page');
      const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'turnIntoPage')));

      expect(create).toHaveBeenCalledTimes(1);
      expect((after.saved as OutputBlockData[]).map(block => block.type)).toContain('page');
      expect((after.saved as OutputBlockData[]).map(block => block.id)).not.toContain('db');
    });
  }

  for (const name of CONTEXTS) {
    it(`DB-6 Turn into inline database brings a full-page database in (${name})`, async () => {
      const pageDoc = {
        title: 'Tasks',
        blocks: DB('pdb', { fullPage: true, title: '' }),
      };
      const loadDocument = vi.fn(async () => structuredClone(pageDoc));
      const blocks = inCtx(name, [{ id: 'link', type: 'page', data: { pageId: 'p1', kind: 'database' } }]);
      const b = await boot(blocks, withTools({ page: { class: Page, config: { databasePages: true, loadDocument, create: vi.fn() } } }));

      menuItem(b, 'link', 'page-turn-into-inline-database');
      const { after } = await expectExactUndo(b, onPress(b, 'link', () => callTool(b, 'link', 'turnIntoInlineDatabase')));

      expect(dataOf(after, 'pdb')).not.toHaveProperty('fullPage');
      expect((after.saved as OutputBlockData[]).map(block => block.id)).not.toContain('link');
    });
  }

  it('DB-9 Hide description removes a non-empty description (top)', async () => {
    const b = await boot([...DB('db', { fullPage: true, description: 'Hi' })]);
    const actions = toolOf(b, 'db').pageHeaderActions() as Array<{ name: string; onActivate: () => void }>;
    const hide = actions.find(action => action.name === 'database-description');

    expect(hide, 'the page header offers the description action').toBeDefined();
    const { before, after } = await expectExactUndo(b, onPress(b, 'db', () => hide?.onActivate()));

    expect(dataOf(before, 'db').description).toBe('Hi');
    expect(dataOf(after, 'db')).not.toHaveProperty('description');
  });

  for (const name of ['top', 'column'] as const) {
    it(`DB-11 lock the database from the block menu (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));

      const { after } = await expectExactUndo(b, onPress(b, 'db', () => menuItem(b, 'db', 'database-lock').onActivate?.()));

      expect(titleProp(dataOf(after, 'db'))?.databaseLocked).toBe(true);
    });

    it(`DB-11 unlock a locked database (${name})`, async () => {
      const locked = DB();

      (locked[0].data as { schema: Array<Record<string, unknown>> }).schema[0].databaseLocked = true;
      const b = await boot(inCtx(name, locked));

      expect(callTool(b, 'db', 'isLocked'), 'fixture starts locked').toBe(true);
      const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setDatabaseLocked', false)));

      expect(titleProp(dataOf(after, 'db'))).not.toHaveProperty('databaseLocked');
    });
  }

  for (const name of ['top', 'tab'] as const) {
    it(`DB-12 Lock views on a linked view (${name})`, async () => {
      const b = await boot(LINKED(name));

      const { after } = await expectExactUndo(b, onPress(b, 'linked', () => callTool(b, 'linked', 'setDatabaseLocked', true)));

      expect(titleProp(dataOf(after, 'linked'))?.databaseLocked).toBe(true);
      expect(titleProp(dataOf(after, 'db'))).not.toHaveProperty('databaseLocked');
    });

    it(`DB-12 unlock views on a locked linked view (${name})`, async () => {
      const blocks = LINKED(name);
      const linked = blocks.find(block => block.id === 'linked');

      ((linked?.data as { schema: Array<Record<string, unknown>> }).schema[0]).databaseLocked = true;
      const b = await boot(blocks);

      const { after } = await expectExactUndo(b, onPress(b, 'linked', () => callTool(b, 'linked', 'setDatabaseLocked', false)));

      expect(titleProp(dataOf(after, 'linked'))).not.toHaveProperty('databaseLocked');
    });
  }

  it('DB-13 hide data source titles (top)', async () => {
    const b = await boot([...SOURCES, OUT]);

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'toggleDataSourceTitles')));

    expect(dataOf(after, 'db').hideDataSourceTitles).toBe(true);
  });

  it('DB-13 show data source titles again drops per-view hidden values (top)', async () => {
    const blocks = structuredClone(SOURCES);
    const views = (blocks[0].data as { views: Array<Record<string, unknown>> }).views;

    blocks[0].data = { ...blocks[0].data, hideDataSourceTitles: true };
    views[1].showDataSourceTitle = false;
    const b = await boot([...blocks, OUT]);

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'toggleDataSourceTitles')));

    expect(dataOf(after, 'db')).not.toHaveProperty('hideDataSourceTitles');
    expect((dataOf(after, 'db').views as Array<Record<string, unknown>>)[1]).not.toHaveProperty('showDataSourceTitle');
  });

  it('DB-16 New database from an AI prompt (top)', async () => {
    const setupDatabase = vi.fn(async () => ({
      schema: [
        { id: 'h-title', name: 'Task', type: 'title', position: 'a0' },
        { id: 'due', name: 'Due', type: 'date', position: 'a1' },
      ],
    }));
    const b = await boot([...DB(), OUT], withTools({ database: { class: Database, config: { ai: { setupDatabase } } } }));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setupFromPrompt', 'track tasks')));

    expect(setupDatabase).toHaveBeenCalledTimes(1);
    expect((dataOf(after, 'db').schema as Array<{ name: string }>).map(p => p.name)).toContain('Due');
  });

  it('DB-17 a new timeline database gets its three sample cards in the insert step (top)', async () => {
    const b = await boot([P('c1', 'first'), OUT]);

    const { after } = await expectExactUndo(b, async () => {
      // blocks.create inserts as a toolbox pick does (origin 'user'); only that origin adds sample cards.
      await call(b, 'create', 'database', { data: { initialView: 'timeline' }, position: { after: 'c1' }, id: 'ndb' });
    });

    const rows = (after.saved as OutputBlockData[]).filter(block => block.parent === 'ndb' && block.type === 'database-row');

    expect(rows).toHaveLength(3);
  });

  for (const name of ['top', 'column', 'toggle'] as const) {
    it(`DB-18 Import CSV as a new database after this one (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));

      const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'importCsv', 'Name,Qty\na,1\nb,2')));

      expect((after.saved as OutputBlockData[]).filter(block => block.type === 'database')).toHaveLength(2);
    });
  }

  it('DB-19 Merge CSV adds rows, a select option and a property (top)', async () => {
    const b = await boot([...DB(), OUT]);

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'mergeCsv', 'Name,Status,NewCol\nx,Done,z')));

    const schema = dataOf(after, 'db').schema as Array<{ name: string; config?: { options?: Array<{ label: string }> } }>;

    expect(schema.map(p => p.name)).toContain('NewCol');
    expect(schema.find(p => p.name === 'Status')?.config?.options?.map(o => o.label)).toContain('Done');
    expect((after.saved as OutputBlockData[]).filter(block => block.parent === 'db')).toHaveLength(3);
  });

  it('DB-20 Merge CSV with a Person column waits for the people directory (top)', async () => {
    let release: (people: Array<{ id: string; name: string }>) => void = () => undefined;
    const list = vi.fn(() => new Promise<Array<{ id: string; name: string }>>(resolve => {
      release = resolve;
    }));
    const blocks = DB();
    const data = blocks[0].data as { schema: Array<Record<string, unknown>>; views: Array<{ visibleProperties: string[] }> };

    data.schema.push({ id: 'pp', name: 'Owner', type: 'person', position: 'a2' });
    data.views[0].visibleProperties.push('pp');
    const b = await boot([...blocks, OUT], withTools({ database: { class: Database, config: { people: { list } } } }));

    expect(list, 'the directory load started on render').toHaveBeenCalled();
    const { after } = await expectExactUndo(b, onPress(b, 'db', async () => {
      callTool(b, 'db', 'mergeCsv', 'Name,Owner\nx,Bob');
      await settle();
      release([{ id: 'u-bob', name: 'Bob' }]);
      await settle();
    }));

    const added = (after.saved as OutputBlockData[]).filter(block => block.parent === 'db');

    expect(added).toHaveLength(3);
    expect(JSON.stringify(added)).toContain('u-bob');
  });

  it('DB-21 Import CSV into a second data source (top)', async () => {
    const b = await boot([...SOURCES, OUT]);

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'importCsvIntoSource', 'src-b', 'Name,Qty\na,1\nb,2')));

    expect((after.saved as OutputBlockData[]).filter(block => block.parent === 'src-b')).toHaveLength(2);
  });

  for (const name of ['top', 'tab'] as const) {
    it(`DB-22 turn an empty database into a linked view of another (${name})`, async () => {
      const empty: OutputBlockData = { id: 'ndb', type: 'database', data: dbData({ title: '' }) };
      const blocks = name === 'top' ? [...DB('db2'), empty, OUT] : inCtx('tab', [...DB('db2'), empty]);
      const b = await boot(blocks);

      const { after } = await expectExactUndo(b, onPress(b, 'ndb', () => callTool(b, 'ndb', 'linkTo', 'db2')));

      expect(dataOf(after, 'ndb').source).toEqual({ databaseId: 'db2' });
    });
  }

  for (const answer of ['at once', 'late'] as const) {
    it(`DB-23 linked view picker: link to a database in another document (top), which answers ${answer}`, async () => {
      const snapshot = {
        title: 'Remote',
        schema: [{ id: 'rt', name: 'Name', type: 'title', position: 'a0' }],
        views: [{ ...table('rv', 'a0'), name: 'Far view' }],
        rows: [{ id: 'rr1', properties: { rt: 'Far row' }, position: 'a0' }],
      };
      const host = { answer: (): void => undefined };
      const ready = new Promise<void>((done) => {
        host.answer = done;
      });
      const resolve = vi.fn(async () => {
        if (answer === 'late') await ready;

        return structuredClone(snapshot);
      });
      const b = await boot([P('c1', 'first'), OUT], withTools({ database: { class: Database, config: { linkedSources: { resolve, search: vi.fn(async () => []) } } } }));

      await insertLinkedPicker(b);
      const { after } = await expectExactUndo(
        b,
        onPress(b, 'ndb', async () => {
          const linked = callTool(b, 'ndb', 'linkToRemote', 'doc-2', { id: 'rdb', title: 'Remote', parent: 'Elsewhere', documentId: 'doc-2' });

          // Past the window in which a second write still joins the step.
          if (answer === 'late') await new Promise((done) => {
            setTimeout(done, CAPTURE_TIMEOUT_MS * 2);
          });
          host.answer();
          await linked;
        }),
        { freshLoad: false }
      );

      expect(resolve).toHaveBeenCalled();
      expect(dataOf(after, 'ndb').source).toEqual({ databaseId: 'rdb', documentId: 'doc-2' });
      expect(dataOf(after, 'ndb').views).toEqual([expect.objectContaining({ name: 'Far view' })]);
    });
  }

  it('DB-24 linked view picker: New empty database named after the search (top)', async () => {
    const b = await boot([P('c1', 'first'), ...DB('src'), OUT]);

    await insertLinkedPicker(b);
    const { after } = await expectExactUndo(b, onPress(b, 'ndb', () => callTool(b, 'ndb', 'unlinkPicker', 'Reading list')), { freshLoad: false });

    expect(dataOf(after, 'ndb').title).toBe('Reading list');
  });

  for (const name of ['top', 'tab'] as const) {
    it(`DB-25 New data source adds a child database and a view of it (${name})`, async () => {
      const b = await boot(name === 'top' ? [...DB(), OUT] : inCtx('tab', DB()));

      const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'addDataSource')));

      expect((after.saved as OutputBlockData[]).filter(block => block.parent === 'db' && block.type === 'database')).toHaveLength(1);
      expect((dataOf(after, 'db').views as unknown[]).length).toBe(2);
    });
  }

  it('DB-26 Link existing data source adds a view of another database (top)', async () => {
    const b = await boot([...SOURCES, OUT]);

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'linkExistingSource', 'spare')));

    expect((dataOf(after, 'db').views as Array<{ dataSourceId?: string }>).map(view => view.dataSourceId)).toContain('spare');
  });

  it('DB-27 Manage data sources x removes every view of a source (top)', async () => {
    const b = await boot([...SOURCES, OUT]);

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'unlinkSource', 'other')));

    expect((dataOf(after, 'db').views as Array<{ dataSourceId?: string }>).map(view => view.dataSourceId)).not.toContain('other');
  });

  for (const name of ['top', 'tab'] as const) {
    it(`DB-28 rename a property in a linked view writes the source (${name})`, async () => {
      const b = await boot(LINKED(name));

      const { after } = await expectExactUndo(b, onPress(b, 'linked', () => callTool(b, 'linked', 'renameProperty', 's', 'Stage')));

      expect((dataOf(after, 'db').schema as Array<{ id: string; name: string }>).find(p => p.id === 's')?.name).toBe('Stage');
    });

    it(`DB-29 delete a property from a linked view (${name})`, async () => {
      const b = await boot(LINKED(name));

      const { after } = await expectExactUndo(b, onPress(b, 'linked', () => callTool(b, 'linked', 'deleteProperty', 's')));

      expect((dataOf(after, 'db').schema as Array<{ id: string }>).map(p => p.id)).not.toContain('s');
    });

    for (const op of ['restoreProperty', 'deletePropertyPermanently'] as const) {
      it(`DB-29 ${op} from a linked view (${name})`, async () => {
        const b = await boot(LINKED(name));

        press(b, 'linked');
        callTool(b, 'linked', 'deleteProperty', 's');
        await settle();
        b.editor.module.yjsManager.stopCapturing();
        expect(JSON.stringify((await b.editor.save()).blocks.find(block => block.id === 'db')?.data.deletedProperties)).toContain('"s"');

        const { after } = await expectExactUndo(b, onPress(b, 'linked', () => callTool(b, 'linked', op, 's')), { freshLoad: false });

        expect(JSON.stringify(dataOf(after, 'db').deletedProperties ?? {})).not.toContain('"s"');
      });
    }
  }
});
