import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../src/components/block';
import type { PropertyDefinition } from '../../../src/shared/database/types';
import { Database, Page } from '../../../src/tools';
import { DatabaseCommentTool } from '../../../src/tools/database-comment';
import type { OutputBlockData } from '../../../types';
import {
  ALL_TOOLS, bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted, type Snapshot,
} from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

/**
 * Area DB, part 5: templates, buttons, host and derived database writes,
 * the page title, the page block, page links and inline page references
 * must undo to the exact previous document, or stay out of undo by design.
 */

type Tool = Record<string, (...args: never[]) => unknown>;
type Fn = (...a: unknown[]) => unknown;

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
  (toolOf(b, id)[method] as unknown as Fn).call(toolOf(b, id), ...args);

const blockCall = (b: Booted, id: string, method: string, param?: unknown): unknown =>
  (b.editor.blocks.getById(id) as { call: (m: string, p?: unknown) => unknown }).call(method, param);

const api = (b: Booted): Record<string, Fn> => b.editor.blocks as unknown as Record<string, Fn>;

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

const ROWS = (): OutputBlockData[] => [
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta', s: 'o1', n: 2, txt: 'hello' }, position: 'a0' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', s: 'o2', n: 5, txt: '42' }, position: 'a1' } },
];

interface DbOptions {
  schema?: PropertyDefinition[];
  views?: Array<Record<string, unknown>>;
  rows?: OutputBlockData[];
}

const DB = (options: DbOptions = {}): OutputBlockData[] => {
  const views = options.views ?? [TABLE(), view('v2', 'board', 'a1', { groupBy: 's' })];
  const rows = options.rows ?? ROWS();

  return [
    {
      id: 'db', type: 'database',
      data: { title: 'Tasks', schema: options.schema ?? SCHEMA(), views, activeViewId: views[0].id },
      content: rows.filter(row => row.parent === 'db').map(row => row.id ?? ''),
    },
    ...rows,
  ];
};

const TOP = (inner: OutputBlockData[]): OutputBlockData[] => [P('c1', 'first'), ...inner, OUT];

const savedOf = (snap: Snapshot): OutputBlockData[] => snap.saved as OutputBlockData[];

const dataOf = (snap: Snapshot, id: string): Record<string, unknown> => {
  const found = savedOf(snap).find(block => block.id === id);

  if (found === undefined) {
    throw new Error(`no saved block ${id}`);
  }

  return found.data;
};

const propsOf = (snap: Snapshot, id: string): Record<string, unknown> => dataOf(snap, id).properties as Record<string, unknown>;
const rowIds = (snap: Snapshot, parent = 'db'): string[] =>
  savedOf(snap).filter(block => block.type === 'database-row' && block.parent === parent).map(block => block.id ?? '');
const idsOf = (snap: Snapshot): string[] => savedOf(snap).map(block => block.id ?? '');

const REPEAT = { frequency: 'daily', start: '2020-01-01T09:00:00.000Z' };

/** A template "tpl" with values, icon, cover, a reminder and one body paragraph; r3 is an empty row. */
const TEMPLATE_DB = (templateExtra: Record<string, unknown> = {}, defaultOn = false): OutputBlockData[] => {
  const schema = SCHEMA();

  if (defaultOn) {
    (schema[0] as PropertyDefinition & { defaultTemplateId?: string }).defaultTemplateId = 'tpl';
  }

  return DB({
    schema,
    rows: [
      ...ROWS(),
      { id: 'r3', type: 'database-row', parent: 'db', data: { properties: { t: '' }, position: 'a2' } },
      {
        id: 'tpl', type: 'database-row', parent: 'db', content: ['tb'],
        data: {
          properties: { t: 'Task', s: 'o2', n: 9, d: { start: '2031-02-03' } },
          position: 'a3',
          template: true,
          icon: '🔥',
          cover: 'https://example.com/c.png',
          reminders: { d: { remind: 'onDay' } },
          ...templateExtra,
        },
      },
      P('tb', 'template body', 'tpl'),
    ],
  });
};

/** A change that must not be an undo step: nothing becomes undoable and one undo leaves it in place. */
const expectNoStep = async (b: Booted, action: () => unknown): Promise<{ before: Snapshot; after: Snapshot }> => {
  const before = await snapshot(b.editor, b.root);

  await action();
  await settle();
  b.editor.module.yjsManager.stopCapturing();
  const after = await snapshot(b.editor, b.root);

  expect(after, 'the action changed nothing; the scenario tests nothing').not.toEqual(before);
  expect(b.editor.history.canUndo(), 'the untracked write made an undo step').toBe(false);
  b.editor.history.undo();
  await settle();
  expect((await snapshot(b.editor, b.root)).model, 'undo reverted the untracked write').toEqual(after.model);

  return { before, after };
};

/**
 * A tracked edit, then an untracked or derived write, then undo: the edit goes,
 * the derived write stays; redo brings the edit back over it.
 */
const expectSurvivesUndo = async (
  b: Booted,
  edit: () => unknown,
  derived: () => unknown,
  check: (snap: Snapshot) => void
): Promise<void> => {
  await edit();
  await settle();
  b.editor.module.yjsManager.stopCapturing();
  const edited = await snapshot(b.editor, b.root);

  await derived();
  await settle();
  b.editor.module.yjsManager.stopCapturing();
  const both = await snapshot(b.editor, b.root);

  expect(both, 'the derived write changed nothing').not.toEqual(edited);
  b.editor.history.undo();
  await settle();
  const undone = await snapshot(b.editor, b.root);

  check(undone);
  expect(b.editor.history.canUndo(), 'undo: a phantom step remains').toBe(false);
  b.editor.history.redo();
  await settle();
  const redone = await snapshot(b.editor, b.root);

  expect(redone.saved, 'redo: saved').toEqual(both.saved);
  expect(redone.model, 'redo: model').toEqual(both.model);
};

const cellEdit = (b: Booted, rowId: string, prop: string, value: unknown) =>
  onPress(b, 'db', () => callTool(b, 'db', 'commitTableCell', rowId, prop, value));

describe('Area DB part 5: templates, host writes, page title and page blocks undo exactly', { timeout: 30_000 }, () => {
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
    window.getSelection()?.removeAllRanges();
    vi.restoreAllMocks();
  });

  // ─── Templates ───

  exactIt('DB-129 apply a template to an empty row (database-row-page)', async () => {
    const b = await boot(TOP(TEMPLATE_DB()));

    await setup(b, () => blockCall(b, 'db', 'openRow', { rowId: 'r3' }));
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => blockCall(b, 'db', 'applyTemplate', { rowId: 'r3', templateId: 'tpl' })));

    expect(propsOf(after, 'r3')).toMatchObject({ t: 'Task', s: 'o2', n: 9 });
    expect(dataOf(after, 'r3')).toMatchObject({ icon: '🔥', cover: 'https://example.com/c.png' });
    expect(savedOf(after).filter(block => block.parent === 'r3')).toHaveLength(1);
  });

  exactIt('DB-130 add a template (top)', async () => {
    const b = await boot(TOP(TEMPLATE_DB()));

    // An open page is screen state: redo brings the template back with its page closed
    // (test/playwright/tests/undo-audit/database-new-row-undo-closes-page.spec.ts), so close it here.
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => {
      callTool(b, 'db', 'addTemplate');
      (toolOf(b, 'db') as unknown as { cardDrawer: { close: () => void } }).cardDrawer.close();
    }));

    expect(savedOf(after).filter(block => (block.data as { template?: boolean }).template === true)).toHaveLength(2);
  });

  exactIt('DB-130 duplicate a template with its body (top)', async () => {
    const b = await boot(TOP(TEMPLATE_DB()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'duplicateTemplate', 'tpl')));

    expect(savedOf(after).filter(block => JSON.stringify(block.data).includes('template body'))).toHaveLength(2);
  });

  exactIt('DB-130 delete the default template clears the default (top)', async () => {
    const b = await boot(TOP(TEMPLATE_DB({}, true)));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'deleteTemplate', 'tpl')));

    expect(idsOf(after)).not.toContain('tpl');
    expect((dataOf(after, 'db').schema as Array<Record<string, unknown>>)[0]).not.toHaveProperty('defaultTemplateId');
  });

  exactIt('DB-131 set a template repeat (top)', async () => {
    const b = await boot(TOP(TEMPLATE_DB()));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setTemplateRepeat', 'tpl', { frequency: 'weekly', start: '2040-01-01T09:00:00.000Z' })));

    expect(dataOf(after, 'tpl')).toHaveProperty('repeat.frequency', 'weekly');
  });

  exactIt('DB-131 clear a template repeat (top)', async () => {
    const b = await boot(TOP(TEMPLATE_DB({ repeat: { frequency: 'weekly', start: '2040-01-01T09:00:00.000Z' } })));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'setTemplateRepeat', 'tpl', null)));

    expect(dataOf(after, 'tpl')).not.toHaveProperty('repeat');
  });

  exactIt('DB-132 host createRow for a due repeating template (top)', async () => {
    const offers: Array<{ createRow: () => string | null }> = [];
    const b = await boot(TOP(TEMPLATE_DB({ repeat: REPEAT })), {
      tools: { ...ALL_TOOLS, database: { class: Database, config: { templates: { onRepeatDue: (input: { createRow: () => string | null }) => offers.push(input) } } } },
    });

    expect(offers.length, 'the due template was offered').toBeGreaterThan(0);
    const made: Array<string | null> = [];
    const { after } = await expectExactUndo(b, () => {
      made.push(offers[0].createRow());
    });

    expect(made[0]).not.toBeNull();
    expect(dataOf(after, 'tpl')).toHaveProperty('repeat.lastRunAt');
    expect(idsOf(after)).toContain(made[0]);
  });



  // ─── Buttons ───

  const BUTTON_SCHEMA = (): PropertyDefinition[] => [
    ...SCHEMA(),
    {
      id: 'btn', name: 'Go', type: 'button', position: 'a5',
      button: {
        label: 'Go',
        buttonActions: [
          { id: 'a1', type: 'editProperty', propertyId: 's', value: 'o2' },
          { id: 'a2', type: 'editProperty', propertyId: 'n', value: 7 },
          { id: 'a3', type: 'insertBlocks', blocks: [{ id: 'ib1', type: 'paragraph', data: { text: 'from the button' } }] },
        ],
      },
    },
  ];

  exactIt('DB-133 press a Button property (top)', async () => {
    const b = await boot(TOP(DB({ schema: BUTTON_SCHEMA() })));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'pressButton', 'r1', 'btn')));

    expect(propsOf(after, 'r1')).toMatchObject({ s: 'o2', n: 7 });
    expect(savedOf(after).some(block => block.parent === 'r1' && JSON.stringify(block.data).includes('from the button'))).toBe(true);
  });

  exactIt('DB-133 press a Button property (database-row-page)', async () => {
    const b = await boot(TOP(DB({ schema: BUTTON_SCHEMA() })));

    await setup(b, () => blockCall(b, 'db', 'openRow', { rowId: 'r1' }));
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'pressButton', 'r1', 'btn')));

    expect(propsOf(after, 'r1')).toMatchObject({ s: 'o2', n: 7 });
  });

  // ─── Host and derived writes ───

  exactIt('DB-134 an automation value is not a step and survives undo of the edit before it (top)', async () => {
    const b = await boot(TOP(DB()));

    await expectSurvivesUndo(b, cellEdit(b, 'r1', 'txt', 'edited'), () => callTool(b, 'db', 'writeHostValues', 'r1', { n: 99 }), (snap) => {
      expect(propsOf(snap, 'r1').txt, 'undo: the edit is gone').toBe('hello');
      expect(propsOf(snap, 'r1').n, 'undo: the host value stays').toBe(99);
    });
  });

  exactIt('DB-134 an automation value alone adds no step (top)', async () => {
    const b = await boot(TOP(DB()));

    const { after } = await expectNoStep(b, () => callTool(b, 'db', 'writeHostValues', 'r1', { n: 99 }));

    expect(propsOf(after, 'r1').n).toBe(99);
  });

  exactIt('DB-134 an automation "Add page to" row is one step (top)', async () => {
    const b = await boot(TOP(DB()));

    const { after } = await expectExactUndo(b, () => callTool(b, 'db', 'addHostRow', { t: 'From host', n: 3 }));

    expect(rowIds(after)).toHaveLength(3);
  });

  const FEED_CONFIG = {
    tools: { ...ALL_TOOLS, database: { class: Database, config: { people: { list: () => Promise.resolve([]), me: () => 'u1' } } } },
  };

  exactIt('DB-135 a reaction is not a step and survives undo of the edit before it (top)', async () => {
    const b = await boot(TOP(DB({ views: [view('f', 'feed', 'a0'), TABLE({ position: 'a1' })] })), FEED_CONFIG);

    await expectSurvivesUndo(b, cellEdit(b, 'r1', 'txt', 'edited'), () => callTool(b, 'db', 'writeReaction', 'r1', 'u1', '👍', true), (snap) => {
      expect(propsOf(snap, 'r1').txt, 'undo: the edit is gone').toBe('hello');
      expect(JSON.stringify(dataOf(snap, 'r1')), 'undo: the reaction stays').toContain('👍');
    });
  });

  exactIt('DB-135 a reaction alone adds no step (top)', async () => {
    const b = await boot(TOP(DB({ views: [view('f', 'feed', 'a0'), TABLE({ position: 'a1' })] })), FEED_CONFIG);

    const { after } = await expectNoStep(b, () => callTool(b, 'db', 'writeReaction', 'r1', 'u1', '👍', true));

    expect(JSON.stringify(dataOf(after, 'r1'))).toContain('👍');
  });

  const COMMENT_CONFIG = { tools: { ...ALL_TOOLS, 'database-comment': DatabaseCommentTool } };
  const store = (b: Booted): Record<string, Fn> =>
    (toolOf(b, 'db') as unknown as { builtInComments: { store: Record<string, Fn> } }).builtInComments.store;
  const THREAD_ROWS = (): OutputBlockData[] => [
    { id: 'r1', type: 'database-row', parent: 'db', content: ['cm1'], data: { properties: { t: 'Beta', s: 'o1', n: 2, txt: 'hello' }, position: 'a0' } },
    { id: 'cm1', type: 'database-comment', parent: 'r1', content: ['cm2'], data: { text: 'thread', createdAt: 1 } },
    { id: 'cm2', type: 'database-comment', parent: 'cm1', data: { text: 'reply', createdAt: 2 } },
    { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', s: 'o2', n: 5, txt: '42' }, position: 'a1' } },
  ];

  const COMMENT_OPS: Array<[string, (b: Booted) => unknown]> = [
    ['add a thread', b => store(b).add('r2', 'new thread')],
    ['add a cell thread', b => store(b).add('r2', 'cell thread', 'txt')],
    ['reply', b => store(b).reply('cm1', 'another reply')],
    ['edit', b => store(b).edit('cm2', 'reply edited')],
    ['resolve', b => store(b).resolve('cm1', true)],
    ['delete', b => store(b).remove('cm2')],
  ];

  for (const [name, op] of COMMENT_OPS) {
    exactIt(`DB-136 comments: ${name} adds no step (top)`, async () => {
      const b = await boot(TOP(DB({ rows: THREAD_ROWS() })), COMMENT_CONFIG);

      await expectNoStep(b, () => op(b));
    });
  }

  exactIt('DB-136 comments: add a thread with the row page open adds no step (database-row-page)', async () => {
    const b = await boot(TOP(DB({ rows: THREAD_ROWS() })), COMMENT_CONFIG);

    await setup(b, () => blockCall(b, 'db', 'openRow', { rowId: 'r2' }));
    await expectNoStep(b, () => store(b).add('r2', 'new thread'));
  });

  exactIt('DB-136 comments: a comment survives undo of the edit before it (top)', async () => {
    const b = await boot(TOP(DB({ rows: THREAD_ROWS() })), COMMENT_CONFIG);

    await expectSurvivesUndo(b, cellEdit(b, 'r1', 'txt', 'edited'), () => store(b).add('r2', 'new thread'), (snap) => {
      expect(propsOf(snap, 'r1').txt, 'undo: the edit is gone').toBe('hello');
      expect(savedOf(snap).filter(block => block.parent === 'r2' && block.type === 'database-comment'), 'undo: the comment stays').toHaveLength(1);
    });
  });

  exactIt('DB-136 deleting a row with a thread and undoing brings the thread back exactly (top)', async () => {
    // A board: an undone row delete picks the row only in a table (index.ts:3700, landPick).
    const b = await boot(TOP(DB({ rows: THREAD_ROWS(), views: [view('v2', 'board', 'a0', { groupBy: 's' }), TABLE({ position: 'a1' })] })), COMMENT_CONFIG);

    const { after } = await expectExactUndo(b, async () => {
      await api(b).delete((await api(b).getBlockIndex('r1')));
    });

    expect(idsOf(after)).not.toContain('cm1');
  });

  exactIt('DB-137 a new row gets its unique ID; undo and redo keep the numbers exact (top)', async () => {
    const schema = [...SCHEMA(), { id: 'uid', name: 'ID', type: 'uniqueId', position: 'a5' }] as PropertyDefinition[];
    const b = await boot(TOP(DB({ schema, rows: [
      { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta', uid: 1 }, position: 'a0' } },
      { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', uid: 2 }, position: 'a1' } },
    ] })));

    // New opens the row's page; Notion keeps row pages out of undo (notion-run case 9).
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => blockCall(b, 'db', 'newRow')), { dataOnly: true });
    const made = rowIds(after).find(id => id !== 'r1' && id !== 'r2') ?? '';

    expect(propsOf(after, made).uid).toBe(3);
  });

  exactIt('DB-137 a row inserted below another gets its unique ID with no page opened; undo and redo keep the numbers exact (top)', async () => {
    const schema = [...SCHEMA(), { id: 'uid', name: 'ID', type: 'uniqueId', position: 'a5' }] as PropertyDefinition[];
    const b = await boot(TOP(DB({ schema, rows: [
      { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Beta', uid: 1 }, position: 'a0' } },
      { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', uid: 2 }, position: 'a1' } },
    ] })));

    const { after } = await expectExactUndo(b, onPress(b, 'db', () => callTool(b, 'db', 'addTableRow', null, 'r2')));
    const made = rowIds(after).find(id => id !== 'r1' && id !== 'r2') ?? '';

    expect(propsOf(after, made).uid).toBe(3);
  });

  exactIt('DB-138 a row whose title mirror differs heals with no step and keeps redo (top)', async () => {
    const b = await boot(TOP(DB({ rows: [
      { id: 'r1', type: 'database-row', parent: 'db', data: { title: 'A', properties: { t: 'B', txt: 'hello' }, position: 'a0' } },
      { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Alpha', txt: '42' }, position: 'a1' } },
    ] })));

    expect(b.editor.history.canUndo(), 'the load-time heal made an undo step').toBe(false);
    const { after } = await expectExactUndo(b, () => api(b).update('c1', { text: 'edited' }));

    expect(JSON.stringify(dataOf(after, 'c1'))).toContain('edited');
    expect(b.editor.history.canRedo(), 'the heal during undo replay cleared redo').toBe(true);
  });

  // ─── Timeline link and row page layout ───

  const TIMELINE = (): OutputBlockData[] => TOP(DB({ views: [view('tl', 'timeline', 'a0', { timelineBy: 'd' }), TABLE({ position: 'a1' })] }));

  const blockedByIn = (schema: PropertyDefinition[]): PropertyDefinition | undefined => schema.find(p => p.relation?.role === 'blockedBy');

  /** The view passes the relation its arrows show, and none while dependencies are off. */
  const drawLink = (b: Booted, from: string, to: string): void => {
    const { schema } = callTool(b, 'db', 'save', document.createElement('div')) as { schema: PropertyDefinition[] };
    const { link } = callTool(b, 'db', 'timelineLink', blockedByIn(schema)) as { link?: (from: string, to: string) => void };

    expect(link, 'the timeline offers a link').toBeDefined();
    link?.(from, to);
  };

  const turnDependenciesOn = async (b: Booted): Promise<void> => {
    drawLink(b, 'r1', 'r2');
    await settle();
    const button = document.querySelector<HTMLElement>('[data-blok-database-confirm-action="confirm"]');

    expect(button, 'the first link asks to turn on dependencies').not.toBeNull();
    button?.click();
    await settle();
  };

  const blockersOf = (snap: Snapshot, rowId: string): string => {
    const blockedBy = blockedByIn(dataOf(snap, 'db').schema as PropertyDefinition[]);

    expect(blockedBy, 'dependencies are on').toBeDefined();

    return JSON.stringify(propsOf(snap, rowId)[blockedBy?.id ?? ''] ?? []);
  };

  exactIt('DB-141 the first timeline link turns dependencies on, as one step without the link (top)', async () => {
    const b = await boot(TIMELINE());
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => turnDependenciesOn(b)));

    expect(blockersOf(after, 'r2')).toBe('[]');
  });

  exactIt('DB-141 a timeline link is one step once dependencies are on (top)', async () => {
    const b = await boot(TIMELINE());

    await setup(b, onPress(b, 'db', () => turnDependenciesOn(b)));
    const { after } = await expectExactUndo(b, onPress(b, 'db', () => drawLink(b, 'r1', 'r2')), { freshLoad: false });

    expect(blockersOf(after, 'r2')).toContain('r1');
  });

  const customize = (b: Booted): HTMLElement | undefined => Array.from(holderOf(b.root, 'db').querySelectorAll<HTMLElement>('button'))
    .find(button => button.textContent?.trim() === 'Customize layout');

  exactIt('DB-143 the page layout born on Customize layout adds no step (database-row-page)', async () => {
    const b = await boot(TOP(DB()));

    await setup(b, () => blockCall(b, 'db', 'openRow', { rowId: 'r1' }));
    const { after } = await expectNoStep(b, () => {
      const button = customize(b);

      expect(button, 'Customize layout shows').toBeDefined();
      button?.click();
    });

    expect((dataOf(after, 'db').schema as Array<Record<string, unknown>>)[0]).toHaveProperty('pageLayoutPlacements');
  });

  exactIt('DB-143 the page layout birth survives undo of the edit before it (database-row-page)', async () => {
    const b = await boot(TOP(DB()));

    await setup(b, () => blockCall(b, 'db', 'openRow', { rowId: 'r1' }));
    await expectSurvivesUndo(b, () => api(b).update('c1', { text: 'edited' }), () => customize(b)?.click(), (snap) => {
      expect(JSON.stringify(dataOf(snap, 'c1')), 'undo: the edit is gone').toContain('first');
      expect((dataOf(snap, 'db').schema as Array<Record<string, unknown>>)[0], 'undo: the birth stays').toHaveProperty('pageLayoutPlacements');
    });
  });

  // ─── Page title ───

  const titleEl = (b: Booted): HTMLElement => {
    const el = b.root.querySelector<HTMLElement>('[data-blok-page-title]');

    if (el === null) {
      throw new Error('no page title');
    }

    return el;
  };

  type TitleApi = {
    set: (t: string, o?: { record?: boolean }) => void;
    icon: { set: (i: unknown, o?: { record?: boolean }) => void };
    cover: { set: (c: unknown, o?: { record?: boolean }) => void };
  };
  const titleApi = (b: Booted): TitleApi => (b.editor as unknown as { title: TitleApi }).title;

  const bootTitled = async (text: string, blocks: OutputBlockData[] = [P('c1', 'first'), OUT]): Promise<Booted> => {
    const b = await boot(blocks, { pageTitle: { cover: true } });

    titleApi(b).set(text, { record: false });
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    expect(b.editor.history.canUndo(), 'the fixture title made a step').toBe(false);

    return b;
  };

  const caretIn = (el: HTMLElement, offset: number): void => {
    const text = el.firstChild;
    const range = document.createRange();

    if (text === null) {
      range.setStart(el, 0);
    } else {
      range.setStart(text, offset);
    }
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  };

  exactIt('DB-146 Enter mid-title splits it into a paragraph at index 0 (top)', async () => {
    const b = await bootTitled('Hello world');

    const { before, after } = await expectExactUndo(b, async () => {
      const el = titleEl(b);

      el.focus();
      caretIn(el, 5);
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true }));
      await settle();
    }, { afterUndo: () => expect(titleEl(b).textContent, 'undo: the title shows its text again').toBe('Hello world') });

    expect(before.model.page).toMatchObject({ title: 'Hello world' });
    expect(after.model.page).toMatchObject({ title: 'Hello' });
    expect(JSON.stringify(savedOf(after)[0].data)).toContain(' world');
  });

  exactIt('DB-147 Backspace at the start of the first block joins it into the title (top)', async () => {
    const b = await bootTitled('Title');

    const { after } = await expectExactUndo(b, async () => {
      const holder = holderOf(b.root, 'c1');
      const el = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable="true"]')).find(x => x.closest('[data-blok-id]') === holder);

      if (el === undefined) {
        throw new Error('no editable in c1');
      }
      (b.editor.module.blockManager as unknown as { currentBlock: Block }).currentBlock = blockOf(b, 'c1');
      el.focus();
      caretIn(el, 0);
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', keyCode: 8, bubbles: true, cancelable: true }));
      await settle();
    }, { afterUndo: () => expect(titleEl(b).textContent, 'undo: the title shows its text again').toBe('Title') });

    expect(after.model.page).toMatchObject({ title: 'Titlefirst' });
    expect(idsOf(after)).not.toContain('c1');
  });

  exactIt('DB-150 Add cover picks a gallery cover (top)', async () => {
    const b = await bootTitled('Title');

    const { after } = await expectExactUndo(b, () => {
      const add = b.root.querySelector<HTMLElement>('[data-blok-testid="page-header-add-cover"]');

      expect(add, 'Add cover shows').not.toBeNull();
      add?.click();
    });

    expect(after.model.page).toHaveProperty('cover.type', 'gallery');
  });

  exactIt('DB-150 Remove the cover (top)', async () => {
    const b = await bootTitled('Title');

    titleApi(b).cover.set({ type: 'gallery', id: 'blue' }, { record: false });
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const { after } = await expectExactUndo(b, async () => {
      b.root.querySelector<HTMLElement>('[data-blok-testid="page-cover-change"]')?.click();
      await settle();
      const remove = document.querySelector<HTMLElement>('[data-blok-testid="page-cover-remove"]');

      expect(remove, 'the picker shows Remove').not.toBeNull();
      remove?.click();
    });

    expect(after.model.page).not.toHaveProperty('cover');
  });

  exactIt('DB-150 Change the cover from the gallery (top)', async () => {
    const b = await bootTitled('Title');

    titleApi(b).cover.set({ type: 'gallery', id: 'blue' }, { record: false });
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const { after } = await expectExactUndo(b, async () => {
      b.root.querySelector<HTMLElement>('[data-blok-testid="page-cover-change"]')?.click();
      await settle();
      const tile = document.querySelector<HTMLElement>('[data-blok-testid="page-cover-gallery-red"]');

      expect(tile, 'the gallery shows red').not.toBeNull();
      tile?.click();
    });

    expect(after.model.page).toHaveProperty('cover.id', 'red');
  });

  const TITLE_API: Array<[string, (t: TitleApi, record: boolean) => void, (page: Record<string, unknown>) => void]> = [
    ['title.set', (t, record) => t.set('New', { record }), page => expect(page.title).toBe('New')],
    ['title.icon.set', (t, record) => t.icon.set({ type: 'emoji', value: '🍕' }, { record }), page => expect(page).toHaveProperty('icon.value', '🍕')],
    ['title.cover.set', (t, record) => t.cover.set({ type: 'gallery', id: 'green' }, { record }), page => expect(page).toHaveProperty('cover.id', 'green')],
  ];

  for (const [name, run, check] of TITLE_API) {
    exactIt(`DB-152 ${name} is one step (top)`, async () => {
      const b = await bootTitled('Old');

      const { after } = await expectExactUndo(b, () => run(titleApi(b), true));

      check(after.model.page);
    });

    exactIt(`DB-152 ${name} with record:false adds no step (top)`, async () => {
      const b = await bootTitled('Old');

      const { after } = await expectNoStep(b, () => run(titleApi(b), false));

      check(after.model.page);
    });
  }

  // ─── Page block ───

  const PAGE_CONTEXTS: Record<string, (kids: OutputBlockData[]) => OutputBlockData[]> = {
    top: kids => [P('c1', 'first'), ...kids, OUT],
    toggle: kids => [
      { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['c1', ...kids.map(k => k.id ?? '')] },
      P('c1', 'first', 'box'),
      ...kids.map(k => ({ ...k, parent: 'box' })),
      OUT,
    ],
    callout: kids => [
      { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['c1', ...kids.map(k => k.id ?? '')] },
      P('c1', 'first', 'box'),
      ...kids.map(k => ({ ...k, parent: 'box' })),
      OUT,
    ],
    column: kids => [
      { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
      { id: 'box', type: 'column', data: {}, parent: 'row', content: ['c1', ...kids.map(k => k.id ?? '')] },
      P('c1', 'first', 'box'),
      ...kids.map(k => ({ ...k, parent: 'box' })),
      { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
      P('x', 'right', 'col2'),
      OUT,
    ],
    tab: kids => [
      { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
      { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: ['c1', ...kids.map(k => k.id ?? '')] },
      P('c1', 'first', 'box'),
      ...kids.map(k => ({ ...k, parent: 'box' })),
      { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
      P('y', 'beta body', 'tab2'),
      OUT,
    ],
  };
  const parentOf = (ctx: string): string | null => (ctx === 'top' ? null : 'box');

  const pageConfig = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    tools: { ...ALL_TOOLS, page: { class: Page, config: { create: vi.fn().mockResolvedValue(undefined), open: vi.fn(), ...extra } } },
  });

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'tab']) {
    exactIt(`DB-153 insert a page block; its minted pageId comes back on redo (${ctx})`, async () => {
      const b = await boot(PAGE_CONTEXTS[ctx]([]), pageConfig());

      const { after } = await expectExactUndo(b, () => {
        api(b).insertAt('page', undefined, { parentId: parentOf(ctx), position: { after: 'c1' }, id: 'pg' });
      });
      const pageId = dataOf(after, 'pg').pageId;

      expect(typeof pageId === 'string' && pageId !== '', 'the page got an id').toBe(true);
    });
  }

  const PAGE_BLOCK: OutputBlockData = { id: 'pg', type: 'page', data: { pageId: 'p1' } };

  for (const ctx of ['top', 'toggle', 'column']) {
    exactIt(`DB-154 page block background color (${ctx})`, async () => {
      const b = await boot(PAGE_CONTEXTS[ctx]([PAGE_BLOCK]), pageConfig());

      const { after } = await expectExactUndo(b, onPress(b, 'pg', () => {
        const tunes = callTool(b, 'pg', 'colorTunes') as Array<{ children: { items: Array<{ element: HTMLElement }> } }>;
        const swatch = tunes[0].children.items[0].element.querySelector<HTMLElement>('[data-blok-testid="block-color-swatch-backgroundColor-blue"]');

        expect(swatch, 'the blue background swatch shows').not.toBeNull();
        swatch?.click();
      }));

      expect(dataOf(after, 'pg')).toHaveProperty('backgroundColor', 'blue');
    });
  }

  exactIt('DB-154 page block color back to default removes the key (top)', async () => {
    const b = await boot(PAGE_CONTEXTS.top([{ ...PAGE_BLOCK, data: { pageId: 'p1', textColor: 'red' } }]), pageConfig());

    const { after } = await expectExactUndo(b, onPress(b, 'pg', () => {
      const tunes = callTool(b, 'pg', 'colorTunes') as Array<{ children: { items: Array<{ element: HTMLElement }> } }>;
      const swatch = tunes[0].children.items[0].element.querySelector<HTMLElement>('[data-blok-testid="block-color-swatch-textColor-default"]');

      expect(swatch, 'the default text swatch shows').not.toBeNull();
      swatch?.click();
    }));

    expect(dataOf(after, 'pg')).not.toHaveProperty('textColor');
  });

  // ─── Page links ───

  const linkConfig = pageConfig({ resolve: () => Promise.resolve({ title: 'Plans' }) });

  for (const ctx of ['top', 'toggle']) {
    exactIt(`DB-155 insert a page-link (${ctx})`, async () => {
      const b = await boot(PAGE_CONTEXTS[ctx]([]), linkConfig);

      const { after } = await expectExactUndo(b, () => {
        api(b).insertAt('page-link', { pageId: 'p1' }, { parentId: parentOf(ctx), position: { after: 'c1' }, id: 'pl' });
      });

      expect(dataOf(after, 'pl')).toEqual({ pageId: 'p1' });
    });

    exactIt(`DB-155 delete a page-link (${ctx})`, async () => {
      const b = await boot(PAGE_CONTEXTS[ctx]([{ id: 'pl', type: 'page-link', data: { pageId: 'p1' } }]), linkConfig);

      const { after } = await expectExactUndo(b, async () => {
        await api(b).delete((await api(b).getBlockIndex('pl')));
      });

      expect(idsOf(after)).not.toContain('pl');
    });

    exactIt(`DB-155 move a page-link (${ctx})`, async () => {
      const b = await boot(PAGE_CONTEXTS[ctx]([{ id: 'pl', type: 'page-link', data: { pageId: 'p1' } }]), linkConfig);

      const { after } = await expectExactUndo(b, () => api(b).moveTo('pl', { parentId: parentOf(ctx), position: { before: 'c1' } }));

      expect(idsOf(after).indexOf('pl')).toBeLessThan(idsOf(after).indexOf('c1'));
    });
  }

  const CELL_TABLE = (cellA: string[]): OutputBlockData[] => [
    P('c1', 'first'),
    {
      id: 'tbl', type: 'table',
      data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: cellA }, { blocks: ['b'] }], [{ blocks: ['c'] }, { blocks: ['d'] }]] },
      content: [...cellA, 'b', 'c', 'd'],
    },
    ...cellA.map(id => (id === 'pl' ? { id: 'pl', type: 'page-link', data: { pageId: 'p1' }, parent: 'tbl' } : P(id, id.toUpperCase(), 'tbl'))),
    P('b', 'B', 'tbl'), P('c', 'C', 'tbl'), P('d', 'D', 'tbl'),
    OUT,
  ];

  exactIt('DB-155 delete a page-link in a table cell (table-cell)', async () => {
    const b = await boot(CELL_TABLE(['a', 'pl']), linkConfig);

    const { after } = await expectExactUndo(b, async () => {
      await api(b).delete((await api(b).getBlockIndex('pl')));
    });

    expect(idsOf(after)).not.toContain('pl');
  });

  // ─── Inline page references ───

  const REF = '<a data-blok-page-id="p1">Page</a>';
  const lateResolve = pageConfig({
    resolve: () => new Promise(resolve => {
      setTimeout(() => resolve({ title: 'Plans' }), 5);
    }),
  });

  exactIt('DB-156 a late page reference paint adds no step; editing its paragraph undoes exactly (top)', async () => {
    const b = await boot([P('c1', `see ${REF}`), OUT], lateResolve);

    expect(b.editor.history.canUndo(), 'the paint made a step').toBe(false);
    const { after } = await expectExactUndo(b, () => api(b).update('c1', { text: `see ${REF} now` }));

    expect(holderOf(b.root, 'c1').textContent).toContain('Plans');
    expect(JSON.stringify(after.saved)).toContain('now');
  });

  exactIt('DB-156 a late page reference paint in a table cell adds no step; editing the cell undoes exactly (table-cell)', async () => {
    const blocks = CELL_TABLE(['a']).map(block => (block.id === 'a' ? P('a', `cell ${REF}`, 'tbl') : block));
    const b = await boot(blocks, lateResolve);

    expect(b.editor.history.canUndo(), 'the paint made a step').toBe(false);
    const { after } = await expectExactUndo(b, () => api(b).update('a', { text: `cell ${REF} now` }));

    expect(holderOf(b.root, 'a').textContent).toContain('Plans');
    expect(JSON.stringify(after.saved)).toContain('now');
  });
});
