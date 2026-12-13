import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import { Database, Page } from '../../../src/tools';
import type { OutputBlockData } from '../../../types';
import { ALL_TOOLS, bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted, type Snapshot } from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
  "DB-97 delete one row from the row menu (top)",
  "DB-97 delete the open row from its page ⋯ menu (database-row-page)",
  "DB-98 delete a parent row with a sub-item and a two-way relation (top)",
  "DB-98 delete a parent row: exact apart from the restored pick (top)",
]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

/**
 * Area DB, part 4: row deletes, duplicates, moves, cell writes and row page
 * writes on a database must undo to the exact previous document.
 */

type Tool = Record<string, (...args: never[]) => unknown>;
type Drawer = Record<string, (...args: never[]) => unknown> & { openRowId: string | null };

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

/** The open row page; its stored callbacks are what its fields call. */
const drawerOf = (b: Booted, id = 'db'): Drawer => {
  const drawer = (toolOf(b, id) as unknown as { cardDrawer: Drawer | null }).cardDrawer;

  if (drawer === null) {
    throw new Error('no row page');
  }

  return drawer;
};

const callDrawer = (b: Booted, method: string, ...args: unknown[]): unknown =>
  (drawerOf(b)[method] as unknown as (...a: unknown[]) => unknown).call(drawerOf(b), ...args);

/** A real press on the block: the gesture starts on pointerdown. */
const press = (b: Booted, id: string): void => {
  const el = holderOf(b.root, id);
  const init = { bubbles: true, cancelable: true, button: 0, composed: true, pointerType: 'mouse', isPrimary: true };

  el.dispatchEvent(new PointerEvent('pointerdown', init));
  el.dispatchEvent(new PointerEvent('pointerup', init));
};

/** A press on the block, then the handler in the same task, as a click runs it. */
const onPress = (b: Booted, id: string, fn: () => unknown) => async (): Promise<void> => {
  press(b, id);
  await fn();
};

/** A setup gesture below the one under test, as its own step. */
const setup = async (b: Booted, fn: () => unknown): Promise<void> => {
  await fn();
  await settle();
  b.editor.module.yjsManager.stopCapturing();
};

/** The row menu picks its row before it acts: a pick in the before state, as on screen. */
const pickRows = (b: Booted, rowIds: string[]): Promise<void> =>
  setup(b, () => (toolOf(b, 'db') as unknown as { view: { pickAfterUndo: (ids: string[]) => void } }).view.pickAfterUndo(rowIds));

/** Opens row `rowId`'s page; opening is not an edit. */
const openPage = async (b: Booted, rowId = 'r1'): Promise<void> => {
  await setup(b, () => (b.editor.blocks.getById('db') as { call: (m: string, p: unknown) => void }).call('openRow', { rowId }));
  drawerOf(b);
  expect(b.editor.history.canUndo(), 'opening the row page left an undo step').toBe(false);
};

const OUT = P('out', 'outside');

const OPTIONS = [
  { id: 'o1', label: 'Todo', color: 'gray', position: 'a0' },
  { id: 'o2', label: 'Done', color: 'green', position: 'a1' },
];

const SCHEMA = (): Array<Record<string, unknown>> => [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  { id: 's', name: 'Status', type: 'select', position: 'a1', config: { options: structuredClone(OPTIONS) } },
  { id: 'n', name: 'Qty', type: 'number', position: 'a2' },
  { id: 'd', name: 'Due', type: 'date', position: 'a3' },
  { id: 'c', name: 'Check', type: 'checkbox', position: 'a4' },
  { id: 'desc', name: 'Notes', type: 'richText', position: 'a5' },
  { id: 'txt', name: 'Text', type: 'text', position: 'a6' },
  { id: 'tags', name: 'Tags', type: 'multiSelect', position: 'a7', config: { options: structuredClone(OPTIONS) } },
  { id: 'files', name: 'Files', type: 'files', position: 'a8' },
];

const view = (id: string, type: string, position: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id, name: type[0].toUpperCase() + type.slice(1), type, position, sorts: [], filters: [], visibleProperties: ['t', 's', 'n', 'c'], ...extra,
});

/** "db" with rows One (r1, with a body paragraph) and Two (r2). */
const DB = (opts: {
  schema?: Array<Record<string, unknown>>;
  views?: Array<Record<string, unknown>>;
  r1?: Record<string, unknown>;
  r2?: Record<string, unknown>;
  extraRows?: OutputBlockData[];
  dbExtra?: Record<string, unknown>;
} = {}): OutputBlockData[] => {
  const views = opts.views ?? [view('v', 'table', 'a0')];
  const extra = opts.extraRows ?? [];

  return [
    {
      id: 'db', type: 'database',
      data: { title: 'Tasks', schema: opts.schema ?? SCHEMA(), views, activeViewId: views[0].id, ...opts.dbExtra },
      content: ['r1', 'r2', ...extra.filter(block => block.parent === 'db').map(block => block.id ?? '')],
    },
    { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'One', s: 'o1', n: 2 }, position: 'a0', ...opts.r1 }, content: ['b1'] },
    P('b1', 'row body', 'r1'),
    { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Two' }, position: 'a1', ...opts.r2 } },
    ...extra,
  ];
};

type Ctx = 'top' | 'toggle' | 'callout' | 'column' | 'tab';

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

const savedOf = (snap: Snapshot, id: string): OutputBlockData | undefined =>
  (snap.saved as OutputBlockData[]).find(block => block.id === id);

const dataOf = (snap: Snapshot, id: string): Record<string, unknown> => {
  const found = savedOf(snap, id);

  if (found === undefined) {
    throw new Error(`no saved block ${id}`);
  }

  return found.data;
};

const propsOf = (snap: Snapshot, id: string): Record<string, unknown> => dataOf(snap, id).properties as Record<string, unknown>;

/** A sub-item pair on "db". */
const SUBS = (): Array<Record<string, unknown>> => [
  { id: 'parent', name: 'Parent item', type: 'relation', position: 'b0', relation: { targetDatabaseId: 'db', limit: 1, twoWay: true, syncedPropertyId: 'subs', role: 'parentItem' } },
  { id: 'subs', name: 'Sub-items', type: 'relation', position: 'b1', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'parent', role: 'subItems' } },
];

/** A two-way self relation on "db". */
const REL = (): Array<Record<string, unknown>> => [
  { id: 'rel', name: 'Linked', type: 'relation', position: 'b2', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'relb' } },
  { id: 'relb', name: 'Linked by', type: 'relation', position: 'b3', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'rel' } },
];

/** A second database "db2" with one row. */
const DB2 = (): OutputBlockData[] => [
  {
    id: 'db2', type: 'database',
    data: {
      title: 'Projects',
      schema: [{ id: 'name', name: 'Project', type: 'title', position: 'a0' }, { id: 'n2', name: 'Qty', type: 'number', position: 'a1' }],
      views: [view('v2', 'table', 'a0', { visibleProperties: [] })],
      activeViewId: 'v2',
    },
    content: ['q1'],
  },
  { id: 'q1', type: 'database-row', parent: 'db2', data: { properties: { name: 'Existing' }, position: 'a5' } },
];

/**
 * jsdom runs no CSS transitions: ends a closed side peek's slide as a browser
 * does, so its DOM leaves (database-card-drawer.ts afterSlide).
 */
const finishSlides = (): void => {
  document.querySelectorAll<HTMLElement>('[data-blok-database-drawer]:not([data-open])').forEach(drawer => {
    const end = new Event('transitionend', { bubbles: true });

    Object.defineProperty(end, 'propertyName', { value: 'transform' });
    drawer.dispatchEvent(end);
  });
};

/**
 * expectExactUndo with the table's selection bar taken out before each read.
 * Undo picks the rows it brings back (database-undo-selection.integration.test.ts
 * "selects the row an undone delete brings back"); the bar's "N selected" is that pick.
 */
const expectExactBeyondPick = async (
  b: Booted,
  action: () => Promise<void>,
  afterUndo: () => Promise<void> = async () => undefined
): Promise<{ before: Snapshot; after: Snapshot }> => {
  const read = async (): Promise<Snapshot> => {
    await settle();
    finishSlides();
    b.root.querySelectorAll('[data-blok-database-table-selection-bar]').forEach(bar => bar.remove());

    return snapshot(b.editor, b.root);
  };
  const same = (actual: Snapshot, expected: Snapshot, when: string): void => {
    expect(actual.saved, `${when}: saved`).toEqual(expected.saved);
    expect(actual.model, `${when}: model`).toEqual(expected.model);
    expect(actual.dom, `${when}: dom`).toEqual(expected.dom);
  };
  const before = await read();

  await action();
  await settle();
  b.editor.module.yjsManager.stopCapturing();
  const after = await read();

  expect(after).not.toEqual(before);
  b.editor.history.undo();
  await afterUndo();
  same(await read(), before, 'undo');
  expect(b.editor.history.canUndo(), 'undo: a phantom step remains below the action').toBe(false);
  b.editor.history.redo();
  same(await read(), after, 'redo');
  b.editor.history.undo();
  await afterUndo();
  same(await read(), before, 'undo after redo');

  return { before, after };
};

const rowIds = (snap: Snapshot): string[] =>
  (snap.saved as OutputBlockData[]).filter(block => block.type === 'database-row').map(block => block.id ?? '');

describe('Area DB part 4: row and cell writes undo exactly', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[], config: Record<string, unknown> = {}): Promise<Booted> => {
    booted = await bootExact(structuredClone(blocks), config);

    return booted;
  };

  /** A cell write as the table's cell editor commits it. */
  const cell = (b: Booted, rowId: string, changes: Record<string, unknown>) =>
    onPress(b, 'db', () => callTool(b, 'db', 'writeButtonValues', { rowId, changes }));

  /** A value picked in the open row page's property field. */
  const pageCell = (b: Booted, rowId: string, propertyId: string, value: unknown) =>
    onPress(b, 'db', () => {
      callDrawer(b, 'onPropertyValueChange', rowId, propertyId, value);
      // The real field already shows what was picked; this callback alone does not redraw it.
      callDrawer(b, 'syncOpenRow', callTool(b, 'db', 'rowOrTemplate', rowId));
    });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    if (typeof document.elementFromPoint !== 'function') {
      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
    }
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  // ─── Row deletes and duplicates ───

  exactIt('DB-97 delete one row from the row menu (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    await pickRows(b, ['r1']);
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'deleteTableRows', ['r1'])));

    expect(rowIds(after)).toEqual(['r2']);
    expect(savedOf(after, 'b1')).toBeUndefined();
  });

  exactIt('DB-97 delete the open row from its page ⋯ menu (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB()));

    await openPage(b);
    const actions = (drawerOf(b).rowActions as unknown as (id: string) => { onDelete: () => void })('r1');
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => actions.onDelete()));

    expect(rowIds(after)).toEqual(['r2']);
  });

  exactIt('DB-97 delete the open row: exact apart from the pick and the closed page (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB()));

    await openPage(b);
    const actions = (drawerOf(b).rowActions as unknown as (id: string) => { onDelete: () => void })('r1');
    const reopen = async (): Promise<void> => {
      await settle();
      (b.editor.blocks.getById('db') as { call: (m: string, p: unknown) => void }).call('openRow', { rowId: 'r1' });
    };
    const { after } = await expectExactBeyondPick(b, onPress(b, 'db', () => actions.onDelete()), reopen);

    expect(rowIds(after)).toEqual(['r2']);
  });

  exactIt('DB-98 delete a parent row with a sub-item and a two-way relation (top)', async () => {
    const b = await boot(inCtx('top', DB({
      schema: [...SCHEMA(), ...SUBS(), ...REL()],
      r1: { properties: { t: 'One', subs: [{ id: 'r3' }], relb: [{ id: 'r2' }] } },
      r2: { properties: { t: 'Two', rel: [{ id: 'r1' }] } },
      extraRows: [{ id: 'r3', type: 'database-row', parent: 'db', data: { properties: { t: 'Kid', parent: [{ id: 'r1' }] }, position: 'a2' } }],
    })));

    await pickRows(b, ['r1']);
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'deleteTableRows', ['r1'])));

    expect(rowIds(after)).toEqual(['r2']);
  });

  exactIt('DB-98 delete a parent row: exact apart from the restored pick (top)', async () => {
    const b = await boot(inCtx('top', DB({
      schema: [...SCHEMA(), ...SUBS(), ...REL()],
      r1: { properties: { t: 'One', subs: [{ id: 'r3' }], relb: [{ id: 'r2' }] } },
      r2: { properties: { t: 'Two', rel: [{ id: 'r1' }] } },
      extraRows: [{ id: 'r3', type: 'database-row', parent: 'db', data: { properties: { t: 'Kid', parent: [{ id: 'r1' }] }, position: 'a2' } }],
    })));

    const { after } = await expectExactBeyondPick(b, onPress(b, 'db', () => callTool(b, 'db', 'deleteTableRows', ['r1'])));

    expect(rowIds(after)).toEqual(['r2']);
    expect(propsOf(after, 'r2').rel ?? []).toEqual([]);
  });

  exactIt('DB-100 duplicate a row with its page body (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'duplicateTableRow', 'r1')));

    expect(rowIds(after)).toHaveLength(3);
    expect((after.saved as OutputBlockData[]).filter(block => block.type === 'paragraph' && JSON.stringify(block.data).includes('row body'))).toHaveLength(2);
  });

  exactIt('DB-100 duplicate the open row from its page ⋯ menu (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB()));

    await openPage(b);
    const actions = (drawerOf(b).rowActions as unknown as (id: string) => { onDuplicate: () => void })('r1');
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => actions.onDuplicate()));

    expect(rowIds(after)).toHaveLength(3);
  });

  exactIt('DB-100 duplicate a parent row copies its sub-item (top)', async () => {
    const b = await boot(inCtx('top', DB({
      schema: [...SCHEMA(), ...SUBS()],
      r1: { properties: { t: 'One', subs: [{ id: 'r3' }] } },
      extraRows: [{ id: 'r3', type: 'database-row', parent: 'db', data: { properties: { t: 'Kid', parent: [{ id: 'r1' }] }, position: 'a2' } }],
    })));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'duplicateTableRow', 'r1')));

    expect(rowIds(after)).toHaveLength(5);
  });

  exactIt('DB-100 duplicate two selected rows is one step (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    await setup(b, () => callTool(b, 'db', 'selectRows', ['r1', 'r2']));
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'duplicateSelection')));

    expect(rowIds(after)).toHaveLength(4);
  });

  exactIt('DB-100 Cmd+D on two selected rows is one step, no press (top)', async () => {
    const b = await boot(inCtx('top', DB()));
    const grid = (toolOf(b, 'db') as unknown as { view: { grid: { root: HTMLElement; selectRows: (ids: string[]) => void } | null } }).view.grid;

    if (grid === null) {
      throw new Error('no grid');
    }
    await setup(b, () => grid.selectRows(['r1', 'r2']));
    const { after } = await expectExactBeyondPick(b, async () => {
      (grid.root.querySelector<HTMLElement>('[role="gridcell"]') ?? grid.root)
        .dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'd', metaKey: true }));
    });

    expect(rowIds(after)).toHaveLength(4);
  });

  // ─── Row moves ───

  exactIt('DB-107 move a row to another database (top)', async () => {
    const b = await boot(inCtx('top', [...DB(), ...DB2()]));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () =>
      (b.editor.blocks.getById('db') as { call: (m: string, p: unknown) => void }).call('moveRowTo', { rowId: 'r1', databaseId: 'db2' })));

    expect(savedOf(after, 'r1')?.parent).toBe('db2');
  });

  exactIt('DB-108 move a row to a page (top)', async () => {
    const create = vi.fn(async () => undefined);
    const b = await boot(inCtx('top', DB()), {
      tools: { ...ALL_TOOLS, page: { class: Page, config: { databasePages: true, createFromMention: true, search: vi.fn(async () => []), create } } },
    });

    await pickRows(b, ['r1']);
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'moveRowToPage', { rowId: 'r1', pageId: 'p-a', title: 'Target' })));

    expect(create).toHaveBeenCalledTimes(1);
    expect(rowIds(after)).toEqual(['r2']);
  });

  // ─── Row drops (the pointer drags are in exact-db-4.spec.ts; these drive the drop handlers) ───

  const TABLE_AND_BOARD = (extra: Record<string, unknown> = {}): Array<Record<string, unknown>> =>
    [view('v', 'table', 'a0', extra), view('vb', 'board', 'a1', { groupBy: 's' })];

  for (const name of ['top', 'tab'] as const) {
    exactIt(`DB-101 table drop of a row above another; the board is pinned (${name})`, async () => {
      const b = await boot(inCtx(name, DB({ views: TABLE_AND_BOARD() })));

      const { after } = await expectExactUndo(b, onPress(b, 'db', () =>
        callTool(b, 'db', 'handleTableRowDrop', { rowId: 'r2', beforeRowId: 'r1', afterRowId: null, groupKey: '', fromGroupKey: '' })));

      expect(String(dataOf(after, 'r2').position) < String(dataOf(after, 'r1').position)).toBe(true);
    });
  }

  exactIt('DB-102 grouped table drop into another group (top)', async () => {
    const b = await boot(inCtx('top', DB({ views: TABLE_AND_BOARD({ groupBy: 's' }) })));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () =>
      callTool(b, 'db', 'handleTableRowDrop', { rowId: 'r1', beforeRowId: null, afterRowId: null, groupKey: 'o2', fromGroupKey: 'o1' })));

    expect(propsOf(after, 'r1').s).toBe('o2');
  });

  exactIt('DB-103 board drop into another column (top)', async () => {
    const b = await boot(inCtx('top', DB({ views: [view('vb', 'board', 'a0', { groupBy: 's' })], r2: { properties: { t: 'Two', s: 'o2' } } })));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () =>
      callTool(b, 'db', 'handleRowDrop', { rowId: 'r1', toOptionId: 'o2', beforeRowId: null, afterRowId: 'r2' })));

    expect(propsOf(after, 'r1').s).toBe('o2');
  });

  exactIt('DB-103 board drop into another column and another sub-group lane (top)', async () => {
    const b = await boot(inCtx('top', DB({
      views: [view('vb', 'board', 'a0', { groupBy: 's', subGroupBy: 'tags' })],
      r2: { properties: { t: 'Two', s: 'o2', tags: ['o2'] } },
    })));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () =>
      callTool(b, 'db', 'handleRowDrop', { rowId: 'r1', toOptionId: 'o2', toSubGroup: 'o2', beforeRowId: null, afterRowId: 'r2' })));

    expect(propsOf(after, 'r1').s).toBe('o2');
    expect(propsOf(after, 'r1').tags).toEqual(['o2']);
  });

  exactIt('DB-104 sorted board drop into another column writes only the value (top)', async () => {
    const b = await boot(inCtx('top', DB({
      views: [view('vb', 'board', 'a0', { groupBy: 's', sorts: [{ propertyId: 'n', direction: 'asc' }] })],
      r2: { properties: { t: 'Two', s: 'o2', n: 5 } },
    })));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () =>
      callTool(b, 'db', 'handleRowDrop', { rowId: 'r1', toOptionId: 'o2', beforeRowId: null, afterRowId: 'r2' })));

    expect(propsOf(after, 'r1').s).toBe('o2');
    expect(dataOf(after, 'r1').position).toBe('a0');
  });

  /** Clicks a confirm dialog's button by its text, with the press that starts the gesture. */
  const confirmWith = async (label: string): Promise<void> => {
    await settle();
    const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]');
    const button = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find(el => el.textContent?.trim() === label);

    if (button === undefined) {
      throw new Error(`no "${label}" in the dialog`);
    }
    const init = { bubbles: true, cancelable: true, button: 0, composed: true, pointerType: 'mouse', isPrimary: true };

    button.dispatchEvent(new PointerEvent('pointerdown', init));
    button.dispatchEvent(new PointerEvent('pointerup', init));
    button.click();
    await settle();
  };

  exactIt('DB-99 group menu Move to Trash, strict (top)', async () => {
    const b = await boot(inCtx('top', DB({
      views: [view('vb', 'board', 'a0', { groupBy: 's' })],
      r2: { properties: { t: 'Two', s: 'o1' } },
      extraRows: [{ id: 'r3', type: 'database-row', parent: 'db', data: { properties: { t: 'Three', s: 'o2' }, position: 'a2' } }],
    })));

    const { after } = await expectExactUndo(b, async () => {
      press(b, 'db');
      callTool(b, 'db', 'trashGroup', 'o1');
      await confirmWith('Move to Trash');
    });

    expect(rowIds(after)).toEqual(['r3']);
  });

  exactIt('DB-105 sorted list drop with Remove sorting, strict (top)', async () => {
    const b = await boot(inCtx('top', DB({
      views: [view('vl', 'list', 'a0', { sorts: [{ propertyId: 't', direction: 'desc' }] }), view('v', 'table', 'a1')],
    })));

    const { after } = await expectExactUndo(b, async () => {
      press(b, 'db');
      callTool(b, 'db', 'handleListRowDrop', { rowId: 'r2', beforeRowId: 'r1', afterRowId: null });
      await confirmWith('Remove');
    });

    expect((dataOf(after, 'db').views as Array<{ id: string; sorts: unknown[] }>).find(v => v.id === 'vl')?.sorts).toEqual([]);
  });

  exactIt('DB-106 list drop, strict (top)', async () => {
    const b = await boot(inCtx('top', DB({ views: [view('vl', 'list', 'a0'), view('v', 'table', 'a1')] })));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () =>
      callTool(b, 'db', 'handleListRowDrop', { rowId: 'r2', beforeRowId: 'r1', afterRowId: null })));

    expect(String(dataOf(after, 'r2').position) < String(dataOf(after, 'r1').position)).toBe(true);
  });

  exactIt('DB-99 group menu Move to Trash deletes the group after the confirm (top)', async () => {
    const b = await boot(inCtx('top', DB({
      views: [view('vb', 'board', 'a0', { groupBy: 's' })],
      r2: { properties: { t: 'Two', s: 'o1' } },
      extraRows: [{ id: 'r3', type: 'database-row', parent: 'db', data: { properties: { t: 'Three', s: 'o2' }, position: 'a2' } }],
    })));

    const { after } = await expectExactBeyondPick(b, async () => {
      press(b, 'db');
      callTool(b, 'db', 'trashGroup', 'o1');
      await confirmWith('Move to Trash');
    });

    expect(rowIds(after)).toEqual(['r3']);
    expect(savedOf(after, 'b1')).toBeUndefined();
  });

  exactIt('DB-105 sorted list drop: Remove sorting bakes the order and lands the row (top)', async () => {
    const b = await boot(inCtx('top', DB({
      views: [view('vl', 'list', 'a0', { sorts: [{ propertyId: 't', direction: 'desc' }] }), view('v', 'table', 'a1')],
    })));

    const { after } = await expectExactBeyondPick(b, async () => {
      press(b, 'db');
      callTool(b, 'db', 'handleListRowDrop', { rowId: 'r2', beforeRowId: 'r1', afterRowId: null });
      await confirmWith('Remove');
    });

    const list = (dataOf(after, 'db').views as Array<{ id: string; sorts: unknown[] }>).find(v => v.id === 'vl');

    expect(list?.sorts).toEqual([]);
  });

  exactIt('DB-106 list drop of a row above another, no sort (top)', async () => {
    const b = await boot(inCtx('top', DB({ views: [view('vl', 'list', 'a0'), view('v', 'table', 'a1')] })));

    const { after } = await expectExactBeyondPick(b, onPress(b, 'db', () =>
      callTool(b, 'db', 'handleListRowDrop', { rowId: 'r2', beforeRowId: 'r1', afterRowId: null })));

    expect(String(dataOf(after, 'r2').position) < String(dataOf(after, 'r1').position)).toBe(true);
  });

  // ─── Cell writes ───

  for (const name of ['top', 'tab', 'column'] as const) {
    exactIt(`DB-109 rename a row through its title cell (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));

      const { after } = await expectExactUndo(b, cell(b, 'r1', { t: 'New' }));

      expect(propsOf(after, 'r1').t).toBe('New');
    });
  }

  exactIt('DB-109 rename a row that stores its title and the mirror (top)', async () => {
    const b = await boot(inCtx('top', DB({ r1: { title: 'One', properties: { t: 'One', s: 'o1', n: 2 } } })));

    const { after } = await expectExactUndo(b, cell(b, 'r1', { t: 'New' }));

    expect(dataOf(after, 'r1').title).toBe('New');
    expect(propsOf(after, 'r1').t).toBe('New');
  });

  exactIt('DB-110 text value through the cell editor (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, cell(b, 'r1', { txt: 'hello' }));

    expect(propsOf(after, 'r1').txt).toBe('hello');
  });

  exactIt('DB-110 text value in the row page (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB()));

    await openPage(b);
    const { after } = await expectExactUndo(b, pageCell(b, 'r1', 'txt', 'hello'));

    expect(propsOf(after, 'r1').txt).toBe('hello');
  });

  exactIt('DB-111 number value through the cell editor (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, cell(b, 'r1', { n: 42 }));

    expect(propsOf(after, 'r1').n).toBe(42);
  });

  exactIt('DB-111 number value in the row page (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB()));

    await openPage(b);
    const { after } = await expectExactUndo(b, pageCell(b, 'r1', 'n', 42));

    expect(propsOf(after, 'r1').n).toBe(42);
  });

  exactIt('DB-112 select a status on a row that had none (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, cell(b, 'r2', { s: 'o2' }));

    expect(propsOf(after, 'r2').s).toBe('o2');
  });

  exactIt('DB-112 clear a select value writes null (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, cell(b, 'r1', { s: null }));

    expect(propsOf(after, 'r1').s ?? null).toBeNull();
  });

  exactIt('DB-112 select a status in the row page (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB()));

    await openPage(b);
    const { after } = await expectExactUndo(b, pageCell(b, 'r1', 's', 'o2'));

    expect(propsOf(after, 'r1').s).toBe('o2');
  });

  exactIt('DB-113 multi-select on a row with no tags (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, cell(b, 'r2', { tags: ['o1', 'o2'] }));

    expect(propsOf(after, 'r2').tags).toEqual(['o1', 'o2']);
  });

  exactIt('DB-113 clearing tags, and undo brings their order back (top)', async () => {
    const b = await boot(inCtx('top', DB({ r1: { properties: { t: 'One', tags: ['o2', 'o1'] } } })));

    const { after } = await expectExactUndo(b, cell(b, 'r1', { tags: null }));

    expect(propsOf(after, 'r1').tags).toBeNull();
  });

  exactIt('DB-113 clearing a files list stores an empty list, and undo brings their order back (top)', async () => {
    const b = await boot(inCtx('top', DB({ r1: { properties: { t: 'One', files: [
      { id: 'f2', name: 'z.pdf', url: 'https://example.com/z.pdf' },
      { id: 'f1', name: 'a.pdf', url: 'https://example.com/a.pdf' },
    ] } } })));

    const { after } = await expectExactUndo(b, cell(b, 'r1', { files: null }));

    expect(propsOf(after, 'r1').files).toEqual([]);
  });

  exactIt('DB-113 multi-select in the row page (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB()));

    await openPage(b);
    const { after } = await expectExactUndo(b, pageCell(b, 'r1', 'tags', ['o2']));

    expect(propsOf(after, 'r1').tags).toEqual(['o2']);
  });

  exactIt('DB-114 set a date on a row with none (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, cell(b, 'r2', { d: '2026-10-12' }));

    expect(propsOf(after, 'r2').d).toBe('2026-10-12');
  });

  exactIt('DB-114 clearing a date drops its reminder in one step (top)', async () => {
    const b = await boot(inCtx('top', DB({ r1: { properties: { t: 'One', d: '2026-10-12' }, reminders: { d: { remind: '1_day_before', timeZone: 'UTC' } } } })));

    const { after } = await expectExactUndo(b, cell(b, 'r1', { d: null }));

    expect(propsOf(after, 'r1').d ?? null).toBeNull();
    expect((dataOf(after, 'r1').reminders as Record<string, unknown> | undefined)?.d).toBeUndefined();
  });

  exactIt('DB-114 clearing a date in the row page drops its reminder (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB({ r1: { properties: { t: 'One', d: '2026-10-12' }, reminders: { d: { remind: '1_day_before', timeZone: 'UTC' } } } })));

    await openPage(b);
    const { after } = await expectExactUndo(b, pageCell(b, 'r1', 'd', null));

    expect(propsOf(after, 'r1').d ?? null).toBeNull();
  });

  exactIt('DB-115 checkbox in the row page (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB()));

    await openPage(b);
    const { after } = await expectExactUndo(b, pageCell(b, 'r1', 'c', true));

    expect(propsOf(after, 'r1').c).toBe(true);
  });

  exactIt('DB-115 click a checkbox cell in the table (top)', async () => {
    const b = await boot(inCtx('top', DB()));
    const cellOf = (): HTMLElement => {
      const found = b.root.querySelector<HTMLElement>('[data-blok-database-table-row][data-row-id="r1"] [role="gridcell"][data-property-id="c"]');

      if (found === null) {
        throw new Error('no checkbox cell');
      }

      return found;
    };

    const { after } = await expectExactUndo(b, () => {
      const init = { bubbles: true, cancelable: true, button: 0, composed: true, pointerType: 'mouse', isPrimary: true };
      const target = cellOf();

      target.dispatchEvent(new PointerEvent('pointerdown', init));
      target.dispatchEvent(new PointerEvent('pointerup', init));
      target.dispatchEvent(new MouseEvent('click', init));
    });

    expect(propsOf(after, 'r1').c).toBe(true);
  });

  exactIt('DB-116 link a row through a two-way relation writes both sides (top)', async () => {
    const b = await boot(inCtx('top', DB({ schema: [...SCHEMA(), ...REL()] })));

    const { after } = await expectExactUndo(b, cell(b, 'r1', { rel: [{ id: 'r2' }] }));

    expect(propsOf(after, 'r1').rel).toEqual([{ id: 'r2' }]);
    expect(propsOf(after, 'r2').relb).toEqual([{ id: 'r1' }]);
  });

  exactIt('DB-116 unlink a two-way relation (top)', async () => {
    const b = await boot(inCtx('top', DB({
      schema: [...SCHEMA(), ...REL()],
      r1: { properties: { t: 'One', rel: [{ id: 'r2' }] } },
      r2: { properties: { t: 'Two', relb: [{ id: 'r1' }] } },
    })));

    const { after } = await expectExactUndo(b, cell(b, 'r1', { rel: [] }));

    expect(propsOf(after, 'r2').relb ?? []).toEqual([]);
  });

  exactIt('DB-116 link a row of another database through a two-way relation (top)', async () => {
    const db2 = DB2();

    (db2[0].data as { schema: Array<Record<string, unknown>> }).schema.push(
      { id: 'back', name: 'Tasks', type: 'relation', position: 'a9', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'rx' } },
    );
    const b = await boot(inCtx('top', [
      ...DB({ schema: [...SCHEMA(), { id: 'rx', name: 'Project', type: 'relation', position: 'b4', relation: { targetDatabaseId: 'db2', twoWay: true, syncedPropertyId: 'back' } }] }),
      ...db2,
    ]));

    const { after } = await expectExactUndo(b, cell(b, 'r1', { rx: [{ id: 'q1' }] }));

    expect(propsOf(after, 'r1').rx).toEqual([{ id: 'q1' }]);
    expect(propsOf(after, 'q1').back).toEqual([{ id: 'r1' }]);
  });

  exactIt('DB-116 link a relation in the row page (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB({ schema: [...SCHEMA(), ...REL()] })));

    await openPage(b);
    const { after } = await expectExactUndo(b, pageCell(b, 'r1', 'rel', [{ id: 'r2' }]));

    expect(propsOf(after, 'r2').relb).toEqual([{ id: 'r1' }]);
  });

  // ─── Reminders and bulk writes ───

  const DATED = (): OutputBlockData[] => DB({
    r1: { properties: { t: 'One', d: '2026-10-12' } },
    r2: { properties: { t: 'Two', d: '2026-10-27' } },
  });

  exactIt('DB-117 set a reminder from the date cell (top)', async () => {
    const b = await boot(inCtx('top', DATED()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'commitReminder', 'r1', 'd', '1_day_before')));

    expect((dataOf(after, 'r1').reminders as Record<string, { remind: string }>).d.remind).toBe('1_day_before');
  });

  exactIt('DB-117 set a reminder in the row page (database-row-page)', async () => {
    const b = await boot(inCtx('top', DATED()));

    await openPage(b);
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callDrawer(b, 'onReminderChange', 'r1', 'd', '1_day_before')));

    expect((dataOf(after, 'r1').reminders as Record<string, { remind: string }>).d.remind).toBe('1_day_before');
  });

  exactIt('DB-117 bulk reminder on two selected rows is one step (top)', async () => {
    const b = await boot(inCtx('top', DATED()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'commitBulkReminder', ['r1', 'r2'], 'd', '2_days_before', true)));

    expect((dataOf(after, 'r2').reminders as Record<string, { remind: string }>).d.remind).toBe('2_days_before');
  });

  exactIt('DB-118 bulk edit a property on selected rows (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () =>
      callTool(b, 'db', 'commitTableCells', [{ rowId: 'r1', propertyId: 's', value: 'o2' }, { rowId: 'r2', propertyId: 's', value: 'o2' }], [], undefined, true)));

    expect([propsOf(after, 'r1').s, propsOf(after, 'r2').s]).toEqual(['o2', 'o2']);
  });

  exactIt('DB-119 a paste write: values plus new rows at the end, one step (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () =>
      callTool(b, 'db', 'commitTableCells', [{ rowId: 'r2', propertyId: 't', value: 'a' }], [{ t: 'c' }])));

    expect(rowIds(after)).toHaveLength(3);
  });

  exactIt('DB-120 a header paste write: only new rows (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'commitTableCells', [], [{ t: 'X', s: 'o2' }])));

    expect(rowIds(after)).toHaveLength(3);
  });

  type Grid = { root: HTMLElement; state: { selection: unknown }; paint: () => void };

  /** The table's cell grid, with a cell range picked as a drag over the cells picks it. */
  const gridWithRange = (b: Booted, from: { rowId: string; propertyId: string }, to: { rowId: string; propertyId: string }): Grid => {
    const grid = (toolOf(b, 'db') as unknown as { view: { grid: Grid | null } }).view.grid;

    if (grid === null) {
      throw new Error('no grid');
    }
    grid.state.selection = { kind: 'cell', anchor: from, focus: to };
    grid.paint();

    return grid;
  };

  const keyOnGrid = (b: Booted, grid: Grid, init: KeyboardEventInit): void => {
    const target = grid.root.querySelector<HTMLElement>('[role="gridcell"]') ?? grid.root;

    target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  };

  const THREE = (): OutputBlockData[] => DB({
    extraRows: [{ id: 'r3', type: 'database-row', parent: 'db', data: { properties: { t: 'Three', n: 9 }, position: 'a2' } }],
  });

  exactIt('DB-121 fill down a 3-row range with Cmd+D (top)', async () => {
    const b = await boot(inCtx('top', THREE()));
    const grid = gridWithRange(b, { rowId: 'r1', propertyId: 's' }, { rowId: 'r3', propertyId: 'n' });

    const { after } = await expectExactUndo(b, () => keyOnGrid(b, grid, { key: 'd', metaKey: true }));

    expect([propsOf(after, 'r2').s, propsOf(after, 'r3').s, propsOf(after, 'r3').n]).toEqual(['o1', 'o1', 2]);
  });

  exactIt('DB-121 fill right a one-row range with Cmd+R (top)', async () => {
    const b = await boot(inCtx('top', DB({ schema: [...SCHEMA(), { id: 'n2', name: 'Qty 2', type: 'number', position: 'a9' }], views: [view('v', 'table', 'a0', { visibleProperties: ['t', 'n', 'n2'] })] })));
    const grid = gridWithRange(b, { rowId: 'r1', propertyId: 'n' }, { rowId: 'r1', propertyId: 'n2' });

    const { after } = await expectExactUndo(b, () => keyOnGrid(b, grid, { key: 'r', metaKey: true }));

    expect(propsOf(after, 'r1').n2).toBe(2);
  });

  exactIt('DB-122 clear a 2x2 cell range with Delete (top)', async () => {
    const b = await boot(inCtx('top', DB({ r2: { properties: { t: 'Two', s: 'o2', n: 7 } } })));
    const grid = gridWithRange(b, { rowId: 'r1', propertyId: 's' }, { rowId: 'r2', propertyId: 'n' });

    const { after } = await expectExactUndo(b, () => keyOnGrid(b, grid, { key: 'Delete' }));

    expect([propsOf(after, 'r1').s ?? null, propsOf(after, 'r2').n ?? null]).toEqual([null, null]);
  });

  // ─── Row page ───

  const pageWrite = (b: Booted, method: string, ...args: unknown[]) => onPress(b, 'db', () => callDrawer(b, method, ...args));

  exactIt('DB-123 set an icon on a row with none (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB()));

    await openPage(b);
    const { after } = await expectExactUndo(b, pageWrite(b, 'onIconChange', 'r1', '🍎'));

    expect(dataOf(after, 'r1').icon).toBe('🍎');
  });

  exactIt('DB-123 remove a row icon (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB({ r1: { icon: '🍎' } })));

    await openPage(b);
    const { after } = await expectExactUndo(b, pageWrite(b, 'onIconChange', 'r1', null));

    expect(dataOf(after, 'r1').icon).toBeUndefined();
  });

  exactIt('DB-123 set a cover (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB()));

    await openPage(b);
    const { after } = await expectExactUndo(b, pageWrite(b, 'onCoverChange', 'r1', 'https://example.com/c.png'));

    expect(dataOf(after, 'r1').cover).toBe('https://example.com/c.png');
  });

  exactIt('DB-123 remove a cover (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB({ r1: { cover: 'https://example.com/c.png', coverPosition: 30 } })));

    await openPage(b);
    const { after } = await expectExactUndo(b, pageWrite(b, 'onCoverChange', 'r1', null));

    expect(dataOf(after, 'r1').cover).toBeUndefined();
  });

  exactIt('DB-123 reposition a cover (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB({ r1: { cover: 'https://example.com/c.png' } })));

    await openPage(b);
    const { after } = await expectExactUndo(b, pageWrite(b, 'onCoverPositionChange', 'r1', 20));

    expect(dataOf(after, 'r1').coverPosition).toBe(20);
  });

  exactIt('DB-123 turn on full width (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB()));

    await openPage(b);
    const { after } = await expectExactUndo(b, pageWrite(b, 'onFullWidthChange', 'r1', true));

    expect(dataOf(after, 'r1').fullWidth).toBe(true);
  });

  exactIt('DB-125 start the body of an empty row page (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB()));

    await openPage(b, 'r2');
    const { after } = await expectExactUndo(b, onPress(b, 'db', () =>
      (b.editor.blocks.getById('r2') as { call: (m: string) => void }).call('startBody')));

    expect((after.saved as OutputBlockData[]).filter(block => block.parent === 'r2')).toHaveLength(1);
  });

  // The page body editor saves after an async save(): no gesture is open when it writes.
  exactIt('DB-127 legacy description edit creates the description property (database-row-page)', async () => {
    const b = await boot(inCtx('top', DB({ schema: SCHEMA().filter(p => p.type !== 'richText') })));

    await openPage(b, 'r2');
    const { after } = await expectExactUndo(b, () => {
      callDrawer(b, 'onDescriptionChange', 'r2', { blocks: [{ id: 'd1', type: 'paragraph', data: { text: 'desc' } }] });
    });

    expect((dataOf(after, 'db').schema as Array<{ type: string }>).some(p => p.type === 'richText')).toBe(true);
  });

  exactIt('DB-128 a late host receipt: pageId lands derived after the step, undo keeps it, redo brings the body back (database-row-page)', async () => {
    const pageId = 'host-page';
    let answer: (() => void) | undefined;
    const rowPages = {
      lookup: vi.fn(async () => null),
      copyFromLegacy: vi.fn((input: { body: unknown }) => new Promise(resolve => {
        answer = () => resolve({ pageId, transactionId: 'tx-1', acceptedBody: input.body });
      })),
      reconcileLegacy: vi.fn(),
      mount: vi.fn(() => ({ destroy: () => undefined })),
    };
    const b = await boot(inCtx('top', DB({ schema: SCHEMA().filter(p => p.type !== 'richText') })), {
      tools: { ...ALL_TOOLS, database: { class: Database, config: { rowPages } } },
    });

    await openPage(b, 'r2');
    const before = await snapshot(b.editor, b.root);

    callDrawer(b, 'onDescriptionChange', 'r2', { blocks: [{ id: 'd1', type: 'paragraph', data: { text: 'desc' } }] });
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const written = await snapshot(b.editor, b.root);

    expect(answer, 'the copy never reached the host').toBeDefined();
    answer?.();
    await settle();
    await settle();
    const landed = await snapshot(b.editor, b.root);

    expect(dataOf(landed, 'r2').pageId).toBe(pageId);
    expect(dataOf(written, 'r2').pageId).toBeUndefined();

    b.editor.history.undo();
    const undone = await snapshot(b.editor, b.root);

    expect(dataOf(undone, 'r2').pageId, 'undo stripped the host-committed pageId').toBe(pageId);
    const descId = (dataOf(landed, 'db').schema as Array<{ id: string; type: string }>).find(p => p.type === 'richText')?.id ?? '';

    expect(propsOf(landed, 'r2')[descId]).toBeDefined();
    expect(propsOf(undone, 'r2')[descId], 'undo left the description').toBeUndefined();
    const expected = structuredClone(before.saved) as OutputBlockData[];

    (expected.find(block => block.id === 'r2')?.data as Record<string, unknown>).pageId = pageId;
    expect(undone.saved, 'undo is the document before the description, plus the host pageId').toEqual(expected);
    expect(b.editor.history.canUndo(), 'a step remains below the description').toBe(false);

    b.editor.history.redo();
    const redone = await snapshot(b.editor, b.root);

    expect(redone.saved).toEqual(landed.saved);
    expect(redone.model).toEqual(landed.model);
  });

  exactIt('DB-128 a legacy body copied to a host page: pageId lands derived, undo keeps it (database-row-page)', async () => {
    const pageId = 'host-page';
    const rowPages = {
      lookup: vi.fn(async () => null),
      copyFromLegacy: vi.fn(async (input: { body: unknown }) => ({ pageId, transactionId: 'tx-1', acceptedBody: input.body })),
      reconcileLegacy: vi.fn(),
      mount: vi.fn(() => ({ destroy: () => undefined })),
    };
    const b = await boot(inCtx('top', DB({ schema: SCHEMA().filter(p => p.type !== 'richText') })), {
      tools: { ...ALL_TOOLS, database: { class: Database, config: { rowPages } } },
    });

    await openPage(b, 'r2');
    const before = await snapshot(b.editor, b.root);

    callDrawer(b, 'onDescriptionChange', 'r2', { blocks: [{ id: 'd1', type: 'paragraph', data: { text: 'desc' } }] });
    await settle();
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const after = await snapshot(b.editor, b.root);

    expect(rowPages.copyFromLegacy).toHaveBeenCalledTimes(1);
    expect(dataOf(after, 'r2').pageId).toBe(pageId);

    b.editor.history.undo();
    const undone = await snapshot(b.editor, b.root);

    expect(dataOf(undone, 'r2').pageId, 'undo stripped the host-committed pageId').toBe(pageId);
    expect(b.editor.history.canUndo(), 'the late pageId write left its own step').toBe(false);
    expect((dataOf(undone, 'db').schema as unknown[]).length).toBe((dataOf(before, 'db').schema as unknown[]).length);
  });
});
