import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { PropertyDefinition } from '../../../src/shared/database/types';
import type { OutputBlockData } from '../../../types';
import { bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted, type Snapshot } from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

/**
 * Area DB, part 3: property type/duplicate/delete/restore/purge, relation,
 * sub-item, template and new-row writes on a database must undo to the exact
 * previous document.
 */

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

const POINTER = { bubbles: true, cancelable: true, button: 0, composed: true, pointerType: 'mouse', isPrimary: true };

/** A real press on an element: the gesture starts on pointerdown. */
const pressEl = (el: Element): void => {
  el.dispatchEvent(new PointerEvent('pointerdown', POINTER));
  el.dispatchEvent(new PointerEvent('pointerup', POINTER));
};

/** A press on the block, then the tool's handler, as a click runs it. */
const onPress = (b: Booted, id: string, fn: () => unknown) => async (): Promise<void> => {
  pressEl(holderOf(b.root, id));
  await fn();
};

const clickEl = async (el: HTMLElement | null, what: string): Promise<void> => {
  expect(el, `${what} shows`).not.toBeNull();
  pressEl(el as HTMLElement);
  (el as HTMLElement).click();
  await settle();
};

/** The gesture opens the new row's peek; undo does not reopen a page, so the gesture ends by closing it. */
const closePeek = async (_b: Booted): Promise<void> => {
  await clickEl(document.querySelector<HTMLElement>('[data-blok-database-drawer-close]'), 'the peek close button');
};

/** A setup gesture below the one under test, as its own step. */
const setup = async (b: Booted, fn: () => unknown): Promise<void> => {
  await fn();
  await settle();
  b.editor.module.yjsManager.stopCapturing();
};

const OUT = P('out', 'outside');

const SCHEMA = (): PropertyDefinition[] => [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  {
    id: 's',
    name: 'Status',
    type: 'select',
    position: 'a1',
    config: { options: [{ id: 'o1', label: 'Todo', color: 'gray', position: 'a0' }, { id: 'o2', label: 'Done', color: 'green', position: 'a1' }] },
  },
  { id: 'n', name: 'Qty', type: 'number', position: 'a2' },
  { id: 'd', name: 'Due', type: 'date', position: 'a3' },
  { id: 'txt', name: 'Notes', type: 'text', position: 'a4' },
] as PropertyDefinition[];

const view = (id: string, type: string, position: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id, name: type === 'table' ? 'Table' : type[0].toUpperCase() + type.slice(1), type, position, sorts: [], filters: [], ...extra,
});

const TABLE = (extra: Record<string, unknown> = {}): Record<string, unknown> =>
  view('v', 'table', 'a0', { visibleProperties: ['t', 's', 'n', 'txt'], ...extra });

interface DbOptions {
  schema?: PropertyDefinition[];
  views?: Array<Record<string, unknown>>;
  extra?: Record<string, unknown>;
  rows?: OutputBlockData[];
}

const ROWS = (): OutputBlockData[] => [
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta', s: 'o1', n: 2, txt: 'hello' }, position: 'a0' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', s: 'o2', n: 5, txt: '42' }, position: 'a1' } },
];

const DB = (options: DbOptions = {}): OutputBlockData[] => {
  const views = options.views ?? [TABLE(), view('v2', 'board', 'a1', { groupBy: 's' })];
  const rows = options.rows ?? ROWS();

  return [
    {
      id: 'db', type: 'database',
      data: { title: 'Tasks', schema: options.schema ?? SCHEMA(), views, activeViewId: views[0].id, ...options.extra },
      content: rows.filter(row => row.parent === 'db').map(row => row.id ?? ''),
    },
    ...rows,
  ];
};

type Ctx = 'top' | 'tab' | 'column';

const inCtx = (name: Ctx, inner: OutputBlockData[]): OutputBlockData[] => {
  const roots = inner.filter(block => block.parent === undefined).map(block => block.id ?? '');
  const under = (parent: string): OutputBlockData[] => inner.map(block => (block.parent === undefined ? { ...block, parent } : block));

  if (name === 'top') {
    return [P('c1', 'first'), ...inner, OUT];
  }
  if (name === 'tab') {
    return [
      { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
      { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: ['c1', ...roots] },
      P('c1', 'first', 'box'),
      ...under('box'),
      { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
      P('y', 'beta body', 'tab2'),
      OUT,
    ];
  }

  return [
    { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
    { id: 'box', type: 'column', data: {}, parent: 'row', content: ['c1', ...roots] },
    P('c1', 'first', 'box'),
    ...under('box'),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
    P('x', 'right', 'col2'),
    OUT,
  ];
};

const savedOf = (snap: Snapshot): OutputBlockData[] => snap.saved as OutputBlockData[];

const dataOf = (snap: Snapshot, id: string): Record<string, unknown> => {
  const found = savedOf(snap).find(block => block.id === id);

  if (found === undefined) {
    throw new Error(`no saved block ${id}`);
  }

  return found.data;
};

const schemaOf = (snap: Snapshot, id = 'db'): PropertyDefinition[] => dataOf(snap, id).schema as PropertyDefinition[];
const propsOf = (snap: Snapshot, id: string): Record<string, unknown> => dataOf(snap, id).properties as Record<string, unknown>;
/** Paragraphs carrying the template's body text: the template's own, plus each copy. */
const bodies = (snap: Snapshot): number =>
  savedOf(snap).filter(block => block.type === 'paragraph' && JSON.stringify(block.data).includes('template body')).length;
const rowIds = (snap: Snapshot, parent = 'db'): string[] =>
  savedOf(snap).filter(block => block.type === 'database-row' && block.parent === parent).map(block => block.id ?? '');

/** A deleted property "x" waiting in the deletedProperties slot; r1 and r2 still hold its values. */
const WITH_DELETED = (): OutputBlockData[] => DB({
  extra: { deletedProperties: { x: { id: 'x', name: 'Old', type: 'text', position: 'a5', deletedAt: 1_700_000_000_000 } } },
  rows: [
    {
      id: 'r1', type: 'database-row', parent: 'db',
      data: {
        properties: { t: 'Beta', s: 'o1', n: 2, txt: 'hello', x: 'kept one' },
        position: 'a0',
        reminders: { x: { remind: 'onDay' } },
        convertedValues: { x: { from: 'text', value: 'raw' } },
      },
    },
    { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', s: 'o2', n: 5, txt: '42', x: 'kept two' }, position: 'a1' } },
  ],
});

/** A self-relation "rel"; r1 links r2. */
const REL_SCHEMA = (relation: Record<string, unknown> = { targetDatabaseId: 'db' }): PropertyDefinition[] => [
  ...SCHEMA(),
  { id: 'rel', name: 'Links', type: 'relation', position: 'a5', relation } as unknown as PropertyDefinition,
];

const REL_ROWS = (): OutputBlockData[] => [
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta', s: 'o1', rel: [{ id: 'r2' }] }, position: 'a0' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', s: 'o2', rel: [] }, position: 'a1' } },
];

/** A second database "db2" with row q1, which "rel" on db targets. */
const FOREIGN = (): OutputBlockData[] => [
  ...DB({ schema: REL_SCHEMA({ targetDatabaseId: 'db2' }), rows: [
    { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta', rel: [{ id: 'q1' }] }, position: 'a0' } },
  ] }),
  {
    id: 'db2', type: 'database', content: ['q1'],
    data: { title: 'Other', schema: [{ id: 'qt', name: 'Name', type: 'title', position: 'a0' }], views: [view('qv', 'table', 'a0', { visibleProperties: ['qt'] })], activeViewId: 'qv' },
  },
  { id: 'q1', type: 'database-row', parent: 'db2', data: { properties: { qt: 'Q one' }, position: 'a0' } },
];

/** A template "tpl" (a row block with template: true) with one body paragraph. */
const TEMPLATE_ROWS = (): OutputBlockData[] => [
  ...ROWS(),
  { id: 'tpl', type: 'database-row', parent: 'db', content: ['tb'], data: { properties: { t: 'Task', s: 'o2' }, position: 'a2', template: true } },
  P('tb', 'template body', 'tpl'),
];

const WITH_TEMPLATE = (defaultOn: boolean): OutputBlockData[] => {
  const schema = SCHEMA();

  if (defaultOn) {
    (schema[0] as PropertyDefinition & { defaultTemplateId?: string }).defaultTemplateId = 'tpl';
  }

  return DB({ schema, rows: TEMPLATE_ROWS() });
};

/**
 * expectExactUndo, but redo is judged on saved and model only. "+ New" on a
 * board or list opens the new title for typing, and redo brings the row back
 * without reopening it: that is UI state (database-undo-new-row-title-open.test.ts).
 */
const expectExactUndoDataRedo = async (b: Booted, action: () => Promise<void>): Promise<{ after: Snapshot }> => {
  const before = await snapshot(b.editor, b.root);

  await action();
  await settle();
  b.editor.module.yjsManager.stopCapturing();
  const after = await snapshot(b.editor, b.root);

  expect(after, 'the action changed nothing').not.toEqual(before);
  b.editor.history.undo();
  expect(await snapshot(b.editor, b.root), 'undo').toEqual(before);
  expect(b.editor.history.canUndo(), 'undo: a phantom step remains').toBe(false);
  b.editor.history.redo();
  const redone = await snapshot(b.editor, b.root);

  expect(redone.saved, 'redo: saved').toEqual(after.saved);
  expect(redone.model, 'redo: model').toEqual(after.model);
  b.editor.history.undo();
  expect(await snapshot(b.editor, b.root), 'undo after redo').toEqual(before);

  return { after };
};

describe('Area DB part 3: property, relation, template and new-row writes undo exactly', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[], config: Record<string, unknown> = {}): Promise<Booted> => {
    booted = await bootExact(structuredClone(blocks), config);

    return booted;
  };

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

  // ─── Property type, duplicate, delete ───

  exactIt('DB-66 change a text property to Number converts every row (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'changePropertyType', 'txt', 'number')));

    expect(schemaOf(after).find(p => p.id === 'txt')?.type).toBe('number');
    expect(propsOf(after, 'r2').txt).toBe(42);
  });

  exactIt('DB-67 change it back to Text restores values from the stash (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    await setup(b, onPress(b, 'db', () => callTool(b, 'db', 'changePropertyType', 'txt', 'number')));
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'changePropertyType', 'txt', 'text')), { freshLoad: false });

    expect(schemaOf(after).find(p => p.id === 'txt')?.type).toBe('text');
    expect(propsOf(after, 'r1').txt).toBe('hello');
  });

  exactIt('DB-68 duplicate a property with its row values (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'duplicateProperty', 's')));
    const copy = schemaOf(after).find(p => p.id !== 's' && p.type === 'select');

    expect(copy).toBeDefined();
    expect(propsOf(after, 'r1')[copy?.id ?? '']).toBe('o1');
  });

  exactIt('DB-69 delete a property, first delete births deletedProperties (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { before, after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'deleteProperty', 'txt')));

    expect(dataOf(before, 'db')).not.toHaveProperty('deletedProperties');
    expect(Object.keys(dataOf(after, 'db').deletedProperties as Record<string, unknown>)).toEqual(['txt']);
    expect(propsOf(after, 'r1').txt).toBe('hello');
  });

  exactIt('DB-69 delete a property with the slot already there (top)', async () => {
    const b = await boot(inCtx('top', WITH_DELETED()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'deleteProperty', 'txt')));

    expect(Object.keys(dataOf(after, 'db').deletedProperties as Record<string, unknown>).sort()).toEqual(['txt', 'x']);
  });

  exactIt('DB-70 restore a deleted property (top)', async () => {
    const b = await boot(inCtx('top', WITH_DELETED()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => (b.editor.blocks.getById('db') as { call: (m: string, p: unknown) => unknown }).call('restoreProperty', { propertyId: 'x' })));

    expect(schemaOf(after).map(p => p.id)).toContain('x');
  });

  exactIt('DB-71 delete a property permanently strips every row (top)', async () => {
    const b = await boot(inCtx('top', WITH_DELETED()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => (b.editor.blocks.getById('db') as { call: (m: string, p: unknown) => unknown }).call('deletePropertyPermanently', { propertyId: 'x' })));

    expect(propsOf(after, 'r1')).not.toHaveProperty('x');
    expect(propsOf(after, 'r2')).not.toHaveProperty('x');
    expect(JSON.stringify(dataOf(after, 'db').deletedProperties ?? {})).not.toContain('"x"');
  });

  // ─── Relations ───

  exactIt('DB-81 turn two-way on for a self-relation (top)', async () => {
    const b = await boot(inCtx('top', DB({ schema: REL_SCHEMA(), rows: REL_ROWS() })));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setRelationTwoWay', 'rel', true)));
    const rel = schemaOf(after).find(p => p.id === 'rel');

    expect(rel?.relation?.twoWay).toBe(true);
    expect(JSON.stringify(propsOf(after, 'r2'))).toContain('r1');
  });

  exactIt('DB-81 turn two-way on toward another database (top)', async () => {
    const b = await boot(inCtx('top', FOREIGN()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setRelationTwoWay', 'rel', true)));

    expect(schemaOf(after, 'db2').map(p => p.type)).toContain('relation');
    expect(JSON.stringify(propsOf(after, 'q1'))).toContain('r1');
  });

  exactIt('DB-82 turn two-way off drops twoWay and syncedPropertyId (top)', async () => {
    const schema = [
      ...SCHEMA(),
      { id: 'rel', name: 'Links', type: 'relation', position: 'a5', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'back' } },
      { id: 'back', name: 'Linked from', type: 'relation', position: 'a6', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'rel' } },
    ] as PropertyDefinition[];
    const b = await boot(inCtx('top', DB({ schema, rows: [
      { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta', rel: [{ id: 'r2' }], back: [] }, position: 'a0' } },
      { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', rel: [], back: [{ id: 'r1' }] }, position: 'a1' } },
    ] })));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setRelationTwoWay', 'rel', false)));
    const rel = schemaOf(after).find(p => p.id === 'rel');

    expect(rel?.relation).not.toHaveProperty('twoWay');
    expect(rel?.relation).not.toHaveProperty('syncedPropertyId');
  });

  exactIt('DB-83 add a synced relation (top)', async () => {
    const b = await boot(inCtx('top', DB()));
    const got: string[] = [];

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => (b.editor.blocks.getById('db') as { call: (m: string, p: unknown) => unknown }).call('addSyncedRelation', {
      name: 'From other', relation: { targetDatabaseId: 'db2', twoWay: true, syncedPropertyId: 'zz' }, receive: (id: string) => got.push(id),
    })));

    expect(schemaOf(after).find(p => p.id === got[0])?.type).toBe('relation');
  });

  // ─── Database settings ───

  exactIt('DB-84 Sub-items on (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setSubItemsEnabled', true)));

    expect(schemaOf(after).filter(p => p.relation?.role !== undefined)).toHaveLength(2);
  });

  exactIt('DB-84 Sub-items off strips the roles (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    await setup(b, onPress(b, 'db', () => callTool(b, 'db', 'setSubItemsEnabled', true)));
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setSubItemsEnabled', false)), { freshLoad: false });

    expect(schemaOf(after).filter(p => p.relation?.role !== undefined)).toHaveLength(0);
  });

  exactIt('DB-84 Dependencies on (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setDependenciesEnabled', true)));

    expect(schemaOf(after).filter(p => p.relation?.role !== undefined)).toHaveLength(2);
  });

  exactIt('DB-84 Dependencies off strips the roles (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    await setup(b, onPress(b, 'db', () => callTool(b, 'db', 'setDependenciesEnabled', true)));
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setDependenciesEnabled', false)), { freshLoad: false });

    expect(schemaOf(after).filter(p => p.relation?.role !== undefined)).toHaveLength(0);
  });

  exactIt('DB-85 set the default template (top)', async () => {
    const b = await boot(inCtx('top', WITH_TEMPLATE(false)));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setDefaultTemplate', 'tpl')));

    expect(schemaOf(after)[0]).toHaveProperty('defaultTemplateId', 'tpl');
  });

  exactIt('DB-85 clear the default template removes the key (top)', async () => {
    const b = await boot(inCtx('top', WITH_TEMPLATE(true)));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setDefaultTemplate', null)));

    expect(schemaOf(after)[0]).not.toHaveProperty('defaultTemplateId');
  });

  // ─── New rows ───

  const addRowButton = (b: Booted): HTMLElement | null =>
    holderOf(b.root, 'db').querySelector<HTMLElement>('[data-blok-database-table-add-row]');

  for (const name of ['top', 'tab', 'column'] as const) {
    exactIt(`DB-86 table "+ New" row (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));

      const { after } = await expectExactUndo(b, () => clickEl(addRowButton(b), 'the "+ New" row'));

      expect(rowIds(after)).toHaveLength(3);
    });
  }

  exactIt('DB-86 table "+ New" row copies the default template (top)', async () => {
    const b = await boot(inCtx('top', WITH_TEMPLATE(true)));

    const { after } = await expectExactUndo(b, () => clickEl(addRowButton(b), 'the "+ New" row'));

    expect(bodies(after)).toBe(2);
  });

  exactIt('DB-87 insert a row below another in a view with its own rowOrder (top)', async () => {
    const b = await boot(inCtx('top', DB({ views: [TABLE({ rowOrder: { r1: 'a0', r2: 'a1' } }), view('v2', 'board', 'a1', { groupBy: 's' })] })));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'addTableRow', null, 'r1')));
    const order = ((dataOf(after, 'db').views as Array<{ id: string; rowOrder?: Record<string, string> }>).find(v => v.id === 'v')?.rowOrder) ?? {};

    expect(Object.keys(order)).toHaveLength(3);
  });

  exactIt('DB-88 board: add a card in a column (top)', async () => {
    const b = await boot(inCtx('top', DB({ views: [view('v2', 'board', 'a0', { groupBy: 's' }), TABLE({ position: 'a1' })] })));
    const add = holderOf(b.root, 'db').querySelector<HTMLElement>('[data-blok-database-column][data-option-id="o1"] [data-blok-database-add-card], [data-blok-database-add-card]');

    const { after } = await expectExactUndoDataRedo(b, () => clickEl(add, 'the add card button'));

    expect(rowIds(after)).toHaveLength(3);
  });

  exactIt('DB-89 list: add a row (top)', async () => {
    const b = await boot(inCtx('top', DB({ views: [view('l', 'list', 'a0'), TABLE({ position: 'a1' })] })));
    const add = holderOf(b.root, 'db').querySelector<HTMLElement>('[data-blok-database-add-row]');

    const { after } = await expectExactUndoDataRedo(b, () => clickEl(add, 'the list add row button'));

    expect(rowIds(after)).toHaveLength(3);
  });

  exactIt('DB-90 calendar: add an event on a day (top)', async () => {
    const b = await boot(inCtx('top', DB({ views: [view('cal', 'calendar', 'a0', { calendarBy: 'd' }), TABLE({ position: 'a1' })] })));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'addCalendarRow', 'd', '2031-01-15')));

    expect(savedOf(after).some(block => JSON.stringify(block.data).includes('2031-01-15'))).toBe(true);
  });

  exactIt('DB-90 timeline: draw a new bar (top)', async () => {
    const b = await boot(inCtx('top', DB({ views: [view('tl', 'timeline', 'a0', { timelineBy: 'd' }), TABLE({ position: 'a1' })] })));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'addTimelineRow', null, { start: '2031-01-15' }, 'd', undefined)));

    expect(savedOf(after).some(block => JSON.stringify(block.data).includes('2031-01-15'))).toBe(true);
  });

  /** Notion (notion-run2 case 5): a submitted answer is not an undo step; Cmd+Z leaves it. */
  const expectSubmitStays = async (b: Booted, submit: () => Promise<void>): Promise<Snapshot> => {
    await submit();
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const after = await snapshot(b.editor, b.root);

    expect(rowIds(after)).toHaveLength(3);
    expect(b.editor.history.canUndo(), 'the submit left an undo step').toBe(false);
    b.editor.history.undo();
    const undone = await snapshot(b.editor, b.root);

    expect(undone.saved, 'undo: saved').toEqual(after.saved);
    expect(undone.model, 'undo: model').toEqual(after.model);

    return after;
  };

  exactIt('DB-91 form: a submitted answer is not an undo step (top)', async () => {
    const b = await boot(inCtx('top', DB({ views: [view('f', 'form', 'a0', { form: {} }), TABLE({ position: 'a1' })] })));

    await expectSubmitStays(b, onPress(b, 'db', () => callTool(b, 'db', 'submitForm', 'f', { t: 'Answer', n: 7 })));
  });

  exactIt('DB-91 form: a submitted anonymous answer is not an undo step (top)', async () => {
    const b = await boot(inCtx('top', DB({ views: [view('f', 'form', 'a0', { form: { anonymous: true } }), TABLE({ position: 'a1' })] })));

    const after = await expectSubmitStays(b, onPress(b, 'db', () => callTool(b, 'db', 'submitForm', 'f', { t: 'Answer' })));

    expect(savedOf(after).some(block => (block.data as { anonymous?: boolean }).anonymous === true)).toBe(true);
  });

  exactIt('DB-91 map: drop a pin (top)', async () => {
    const schema = [...SCHEMA(), { id: 'pl', name: 'Place', type: 'place', position: 'a5' }] as PropertyDefinition[];
    const b = await boot(inCtx('top', DB({ schema, views: [view('m', 'map', 'a0', { mapBy: 'pl' }), TABLE({ position: 'a1' })] })));

    const { after } = await expectExactUndo(b, onPress(b, 'db', async () => {
      callTool(b, 'db', 'addMapPin', 'm', { lng: 2.35, lat: 48.85 });
      await settle();
      await closePeek(b);
    }));

    expect(savedOf(after).some(block => JSON.stringify(block.data).includes('48.85'))).toBe(true);
  });

  exactIt('DB-92 toolbar New with the default template (top)', async () => {
    const b = await boot(inCtx('top', WITH_TEMPLATE(true)));

    // New opens the row page and redo does not; Notion keeps row pages out of undo (notion-run case 9).
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => (b.editor.blocks.getById('db') as { call: (m: string) => unknown }).call('newRow')), { dataOnly: true });

    expect(bodies(after)).toBe(2);
  });

  exactIt('DB-92 New dropdown Empty skips the template (top)', async () => {
    const b = await boot(inCtx('top', WITH_TEMPLATE(true)));

    const { after } = await expectExactUndo(b, onPress(b, 'db', async () => {
      callTool(b, 'db', 'newEmptyRow');
      await settle();
      await closePeek(b);
    }));

    expect(rowIds(after)).toHaveLength(4);
  });

  exactIt('DB-92 New from a specific template (top)', async () => {
    const b = await boot(inCtx('top', WITH_TEMPLATE(false)));

    // New opens the row page. Undo closes it in Chromium; in jsdom the peek slides out only after a
    // 300ms fallback. Notion keeps row pages out of undo (notion-run case 9).
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'newFromTemplate', 'tpl')), { dataOnly: true });

    expect(bodies(after)).toBe(2);
  });

  exactIt('DB-93 add a sub-item under a row (top)', async () => {
    const b = await boot(inCtx('top', DB()));

    await setup(b, onPress(b, 'db', () => callTool(b, 'db', 'setSubItemsEnabled', true)));
    // The parent stays expanded after undo: view state, which Notion keeps out of undo (notion-run case 9).
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'addSubItem', 'r1')), { freshLoad: false, dataOnly: true });

    expect(rowIds(after)).toHaveLength(3);
  });

  exactIt('DB-94 "+ New" in a related view on a row page links the page back (database-row-page)', async () => {
    const schema = [
      ...SCHEMA(),
      { id: 'rel', name: 'Links', type: 'relation', position: 'a5', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'back' } },
      { id: 'back', name: 'Linked from', type: 'relation', position: 'a6', relation: { targetDatabaseId: 'db', twoWay: true, syncedPropertyId: 'rel' } },
    ] as PropertyDefinition[];
    const rows: OutputBlockData[] = [
      { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta', rel: [], back: [] }, position: 'a0' } },
      { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', rel: [], back: [] }, position: 'a1' } },
    ];
    const linked: OutputBlockData = {
      id: 'lk', type: 'database',
      data: {
        title: '', source: { databaseId: 'db' }, schema: structuredClone(schema),
        views: [view('lv', 'table', 'a0', { visibleProperties: ['t', 'back'], filters: [{ id: 'f1', propertyId: 'back', operator: 'contains', value: ['this_page'] }] })],
        activeViewId: 'lv',
      },
    };
    const b = await boot([P('c1', 'first'), ...DB({ schema, rows }), linked, OUT]);

    // The row page that shows this linked view tells it so (attachLayoutTab).
    callTool(b, 'lk', 'showOnRowPage', { rowId: 'r1' });
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    expect(b.editor.history.canUndo(), 'telling the view its page is no step').toBe(false);

    const { after } = await expectExactUndo(b, () => clickEl(holderOf(b.root, 'lk').querySelector<HTMLElement>('[data-blok-database-table-add-row]'), 'the related view\'s "+ New" row'));
    const made = rowIds(after).find(id => id !== 'r1' && id !== 'r2') ?? '';

    expect(JSON.stringify(propsOf(after, made).back)).toContain('r1');
    expect(JSON.stringify(propsOf(after, 'r1').rel)).toContain(made);
  });

  for (const name of ['top', 'tab'] as const) {
    // An undone row delete selects the row it brings back (database-undo-selection.integration.test.ts),
    // so the row is selected before the snapshot, as a user selects it before Backspace.
    exactIt(`DB-96 delete selected rows with Backspace (${name})`, async () => {
      const b = await boot(inCtx(name, DB()));
      const row = (): HTMLElement | null => holderOf(b.root, 'db').querySelector<HTMLElement>('[data-blok-database-table-row][data-row-id="r1"]');

      await clickEl(row()?.querySelector<HTMLElement>('[data-blok-database-table-row-checkbox]') ?? null, 'the row checkbox');
      expect(row()?.getAttribute('aria-selected'), 'the row is selected').toBe('true');

      const { after } = await expectExactUndo(b, () => {
        row()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
      });

      expect(rowIds(after)).toEqual(['r2']);
    });
  }
});
