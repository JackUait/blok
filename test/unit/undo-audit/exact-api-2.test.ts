import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData, OutputData } from '../../../types';
import { Paragraph, Table, Toggle } from '../../../src/tools';
import {
  ALL_TOOLS, bootExact, expectExactUndo, P, settle, sleep, snapshot,
  type Booted, type Snapshot,
} from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
  "API-41 renderFromHTML is one undo step back to the old document",
  "API-53 title.set record:false drops older recorded title steps; the rest still undo exactly",
  "API-60 agent block.delete box (tab)",
]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

/**
 * API part 2: transactions, document replacement, history handles, tracked
 * values, page fields, mode repaints, marks and agent commands must each undo
 * to the exact previous document, or (for fences and untracked writes) leave
 * history exactly as designed.
 */

type Fn = (...args: never[]) => unknown;
type AnyFn = (...args: unknown[]) => unknown;

interface AgentTurnLike {
  execute: (batch: { commands: Array<{ name: string; args: Record<string, unknown> }> }) => Promise<{ ok: boolean; [k: string]: unknown }>;
  end: () => void;
}

interface MarkSpecLike { tag: string; aliasTags?: string[] }

interface Rich {
  blocks: Record<string, Fn>;
  history: {
    undo: () => void;
    redo: () => void;
    canUndo: () => boolean;
    canRedo: () => boolean;
    clear: () => void;
    latestStep: () => Record<string, never> | undefined;
    undoStep: (step: Record<string, never>) => boolean;
    track: (key: string, cb: (value: unknown, change: { source: string }) => void) => {
      get: () => unknown;
      set: (value: unknown, options?: { typing?: boolean; record?: boolean }) => void;
    };
  };
  title: {
    get: () => string;
    set: (text: string, options?: { record?: boolean }) => void;
    icon: { get: () => unknown; set: (icon: unknown, options?: { record?: boolean }) => void };
    cover: { get: () => unknown; set: (cover: unknown, options?: { record?: boolean }) => void };
  };
  readOnly: { set: (state: boolean) => Promise<boolean> };
  i18n: { update: (options: { locale?: string }) => Promise<void> };
  theme: { set: (mode: 'light' | 'dark' | 'auto') => void };
  tokens: { set: (tokens: Record<string, string>) => void };
  marks: {
    apply: (spec: MarkSpecLike, state?: unknown, range?: Range) => HTMLElement[];
    remove: (spec: MarkSpecLike, range?: Range) => HTMLElement[];
    toggle: (spec: MarkSpecLike, state?: unknown, range?: Range) => boolean;
  };
  agent: { begin: (options: { agent: { id: string; name: string } }) => AgentTurnLike };
  save: () => Promise<OutputData>;
}

/** Tools that force the read-only fallback re-render. */
const notInPlace = (b: Booted): string[] =>
  (b.editor.module as unknown as Record<string, { toolsDontSupportInPlaceToggle?: string[] } | undefined>)
    .readOnly?.toolsDontSupportInPlaceToggle ?? ['<no readOnly module>'];

const rich = (b: Booted): Rich => b.editor as unknown as Rich;
const call = async (b: Booted, method: string, ...args: unknown[]): Promise<unknown> =>
  await (rich(b).blocks[method] as unknown as AnyFn)(...args);
const callSync = (b: Booted, method: string, ...args: unknown[]): unknown =>
  (rich(b).blocks[method] as unknown as AnyFn)(...args);
const snap = (b: Booted): Promise<Snapshot> => snapshot(b.editor, b.root);
const undo = async (b: Booted): Promise<void> => {
  b.editor.history.undo();
  await settle();
};
const redo = async (b: Booted): Promise<void> => {
  b.editor.history.redo();
  await settle();
};
const nextTask = (): Promise<void> => sleep(0);

const expectSame = (actual: Snapshot, expected: Snapshot, when: string): void => {
  expect(actual.saved, `${when}: saved`).toEqual(expected.saved);
  expect(actual.model, `${when}: model`).toEqual(expected.model);
  expect(actual.dom, `${when}: dom`).toEqual(expected.dom);
};

/** A fence: after `action`, nothing is undoable and undo/redo change nothing. */
const expectFence = async (b: Booted, action: () => Promise<unknown>): Promise<Snapshot> => {
  await action();
  await settle();
  const fenced = await snap(b);

  expect(b.editor.history.canUndo(), 'fence: history still holds a step').toBe(false);
  await undo(b);
  expectSame(await snap(b), fenced, 'undo after fence');
  await redo(b);
  expectSame(await snap(b), fenced, 'redo after fence');

  return fenced;
};

const withId = (entries: unknown[], id: string): unknown =>
  entries.find(entry => (entry as { id?: string }).id === id);

/** `base` with the entries of `ids` taken from `from`, in every layer. */
const patched = (base: Snapshot, from: Snapshot, ids: string[]): Snapshot => {
  const swap = (list: unknown[], source: unknown[]): unknown[] =>
    list.map(entry => {
      const id = (entry as { id?: string }).id;

      return id !== undefined && ids.includes(id) ? withId(source, id) : entry;
    });

  return {
    saved: swap(base.saved, from.saved),
    model: { blocks: swap(base.model.blocks, from.model.blocks), page: base.model.page },
    dom: swap(base.dom, from.dom),
  };
};

/** A block's saved text as plain text (save() may hand back segments). */
const savedText = async (b: Booted, id: string): Promise<string> => {
  const text: unknown = (await rich(b).save()).blocks.find(block => block.id === id)?.data.text;

  return Array.isArray(text) ? text.map(seg => String((seg as { text?: string }).text ?? '')).join('') : String(text);
};

interface Context {
  name: string;
  container: string | null;
  blocks: OutputBlockData[];
}

const kids = (parent?: string): OutputBlockData[] => [P('c1', 'first', parent), P('c2', 'second', parent)];
const OUT = P('out', 'outside');

const TOP: Context = { name: 'top', container: null, blocks: [...kids(), OUT] };
const TOGGLE: Context = {
  name: 'toggle',
  container: 'box',
  blocks: [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['c1', 'c2'] }, ...kids('box'), OUT],
};
const CALLOUT: Context = {
  name: 'callout',
  container: 'box',
  blocks: [
    { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['c1', 'c2'] },
    ...kids('box'),
    OUT,
  ],
};
const COLUMN: Context = {
  name: 'column',
  container: 'box',
  blocks: [
    { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
    { id: 'box', type: 'column', data: {}, parent: 'row', content: ['c1', 'c2'] },
    ...kids('box'),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
    P('x', 'right', 'col2'),
    OUT,
  ],
};
const TAB: Context = {
  name: 'tab',
  container: 'box',
  blocks: [
    { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
    { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: ['c1', 'c2'] },
    ...kids('box'),
    { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
    P('y', 'beta body', 'tab2'),
    OUT,
  ],
};
const TABLE_CELL: Context = {
  name: 'table-cell',
  container: 'tbl',
  blocks: [
    {
      id: 'tbl',
      type: 'table',
      data: {
        withHeadings: false,
        withHeadingColumn: false,
        content: [[{ blocks: ['c1'], id: 'k0', rowId: 'r0' }, { blocks: ['c2'], id: 'k1', rowId: 'r0' }]],
      },
      content: ['c1', 'c2'],
    },
    ...kids('tbl'),
    OUT,
  ],
};
const DB_SCHEMA = [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  { id: 'notes', name: 'Notes', type: 'text', position: 'a1' },
];
/** A database whose first row holds a page body (c1, c2). */
const DATABASE_ROW_PAGE: Context = {
  name: 'database-row-page',
  container: 'r1',
  blocks: [
    P('top', 'above'),
    {
      id: 'db',
      type: 'database',
      content: ['r1', 'r2'],
      data: {
        title: 'Projects',
        schema: DB_SCHEMA,
        views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', filters: [], sorts: [], visibleProperties: [] }],
        activeViewId: 'v1',
      },
    },
    { id: 'r1', type: 'database-row', parent: 'db', content: ['c1', 'c2'], data: { properties: { t: 'First' }, position: 'a0' } },
    ...kids('r1'),
    { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Second', notes: 'n' }, position: 'a1' } },
    OUT,
  ],
};

/** A host block tune that stores data, so tune writes can be undone. */
class MarkTune {
  public static isTune = true;
  private readonly data: { on: boolean };

  constructor({ data }: { data?: { on: boolean } }) {
    this.data = data ?? { on: false };
  }

  public render(): HTMLElement {
    return document.createElement('div');
  }

  public save(): { on: boolean } {
    return this.data;
  }
}

const TUNE_CONFIG = { tools: { ...ALL_TOOLS, mark: MarkTune }, tunes: ['mark'] };

const boot = (ctx: Context, config: Record<string, unknown> = {}): Promise<Booted> =>
  bootExact(structuredClone(ctx.blocks), config);

const agentRun = async (b: Booted, commands: Array<{ name: string; args: Record<string, unknown> }>): Promise<void> => {
  const turn = rich(b).agent.begin({ agent: { id: 'bot', name: 'Bot' } });
  const result = await turn.execute({ commands });

  turn.end();
  expect(result.ok, `agent refused: ${JSON.stringify(result)}`).toBe(true);
};

const holderEditable = (b: Booted, id: string): HTMLElement => {
  const editable = b.root.querySelector<HTMLElement>(`[data-blok-id="${id}"] [contenteditable="true"]`);

  if (editable === null) {
    throw new Error(`no editable in ${id}`);
  }

  return editable;
};

/** The first text node of a block's editable. */
const textNodeOf = (b: Booted, id: string): Text => {
  const holder = b.root.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);
  const editable = holder?.querySelector<HTMLElement>('[contenteditable="true"]');
  const walker = document.createTreeWalker(editable ?? document.body, NodeFilter.SHOW_TEXT);
  const node = walker.nextNode();

  if (!(node instanceof Text)) {
    throw new Error(`no text in ${id}`);
  }

  return node;
};

const rangeOver = (b: Booted, id: string, start: number, end: number): Range => {
  const range = document.createRange();
  const node = textNodeOf(b, id);

  range.setStart(node, start);
  range.setEnd(node, end);

  return range;
};

describe('API part 2: undo exactness', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  describe('API-34 blocks.transact groups insert, move, update and delete into one step', () => {
    for (const ctx of [TOP, TOGGLE, CALLOUT, COLUMN, TAB]) {
      exactIt(`API-34 transact insert+move+update+delete (${ctx.name})`, async () => {
        booted = await boot(ctx);
        const b = booted;

        const { after } = await expectExactUndo(b, () => {
          callSync(b, 'transact', () => {
            callSync(b, 'insertAt', 'paragraph', { text: 'tx' }, { parentId: ctx.container, position: 'end', id: 'n1' });
            callSync(b, 'moveTo', 'c2', { parentId: ctx.container, position: 'start' });
            void call(b, 'update', 'c1', { text: 'edited' });
            callSync(b, 'delete', callSync(b, 'getBlockIndex', 'out'));
          });
        });
        const ids = after.saved.map(block => (block as { id?: string }).id);

        expect(JSON.stringify(withId(after.saved, 'c1'))).toContain('edited');
        expect(ids).toContain('n1');
        expect(ids).not.toContain('out');
        expect(ids.indexOf('c2')).toBeLessThan(ids.indexOf('c1'));
      });
    }
  });

  exactIt('API-35 beginTransaction/endTransaction spans async work longer than the capture window', async () => {
    booted = await boot(TOP);
    const b = booted;

    const { after } = await expectExactUndo(b, async () => {
      callSync(b, 'beginTransaction');
      await call(b, 'update', 'c1', { text: 'edited' });
      await sleep(800);
      callSync(b, 'insertAt', 'paragraph', { text: 'late' }, { position: 'end', id: 'n1' });
      callSync(b, 'endTransaction');
    });

    expect(JSON.stringify(after.saved)).toContain('edited');
    expect(JSON.stringify(after.saved)).toContain('late');
  });

  exactIt('API-36 transactWithoutCapture writes untracked; undo of an earlier edit keeps it', async () => {
    booted = await boot(TOP);
    const b = booted;
    const s0 = await snap(b);

    await call(b, 'update', 'c1', { text: 'edited' });
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    callSync(b, 'transactWithoutCapture', () => {
      callSync(b, 'insertAt', 'paragraph', { text: 'repair' }, { position: 'end', id: 'n1' });
    });
    await settle();
    const s2 = await snap(b);

    expect(JSON.stringify(s2.saved)).toContain('repair');
    await undo(b);
    expectSame(await snap(b), patched(s2, s0, ['c1']), 'undo of the tracked edit');
    expect(b.editor.history.canUndo(), 'the untracked insert became a step').toBe(false);
    await redo(b);
    expectSame(await snap(b), s2, 'redo');
  });

  describe('API-37 blocks.clear removes every block and is one step', () => {
    for (const ctx of [TOP, TOGGLE, TABLE_CELL, DATABASE_ROW_PAGE]) {
      exactIt(`API-37 clear (${ctx.name})`, async () => {
        booted = await boot(ctx);
        const b = booted;

        await expectExactUndo(b, () => call(b, 'clear').then(() => undefined));
      });
    }

    exactIt('API-37 clear right after an update undoes only the clear', async () => {
      booted = await boot(TOP);
      const b = booted;

      await call(b, 'update', 'c1', { text: 'edited' });
      // A new task: writes in one task are one step by design.
      await nextTask();
      await call(b, 'clear');
      await settle();
      await undo(b);

      expect(await savedText(b, 'c1'), 'one undo also reverted the update before the clear').toBe('edited');
      expect((await rich(b).save()).blocks.map(block => block.id)).toEqual(['c1', 'c2', 'out']);
    });
  });

  exactIt('API-38 blocks.render replaces the document and fences history', async () => {
    booted = await boot(TOP);
    const b = booted;

    await call(b, 'update', 'c1', { text: 'edited' });
    await settle();
    await expectFence(b, () => call(b, 'render', {
      blocks: [
        P('n1', 'fresh'),
        { id: 'co', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null } },
        { id: 'tb', type: 'table', data: { withHeadings: false, content: [['a', 'b']] } },
        { id: 'cl', type: 'column_list', data: {} },
      ],
    }));
  });

  exactIt('API-39 an echo render with a new title keeps the earlier edit undoable; the title stays', async () => {
    booted = await boot(TOP, { pageTitle: true });
    const b = booted;
    const s0 = await snap(b);

    await call(b, 'update', 'c1', { text: 'edited' });
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    await call(b, 'render', { ...(await rich(b).save()), title: 'New' });
    await settle();
    const s2 = await snap(b);

    expect(s2.model.page.title).toBe('New');
    expect(b.editor.history.canUndo(), 'the echo render dropped the edit from history').toBe(true);
    await undo(b);
    expectSame(await snap(b), { ...s0, model: { ...s0.model, page: s2.model.page } }, 'undo of the edit');
    await redo(b);
    expectSame(await snap(b), s2, 'redo');
  });

  exactIt('API-40 render({blocks: []}) leaves one default block and fences history', async () => {
    booted = await bootExact([P('old', 'Old')]);
    const b = booted;

    await call(b, 'update', 'old', { text: 'Older' });
    await settle();
    const fenced = await expectFence(b, () => call(b, 'render', { blocks: [] }));

    expect(fenced.model.blocks).toHaveLength(1);
  });

  exactIt('API-41 renderFromHTML is one undo step back to the old document', async () => {
    booted = await boot(TOP);
    const b = booted;

    const { after } = await expectExactUndo(b, () => call(b, 'renderFromHTML', '<h2>T</h2><p>x</p>').then(() => undefined));

    expect(JSON.stringify(after.saved)).toContain('header');
  });

  exactIt('API-42 importMarkdown replaces the content and fences history', async () => {
    booted = await boot(TOP);
    const b = booted;

    await call(b, 'update', 'c1', { text: 'edited' });
    await settle();
    const fenced = await expectFence(b, () => call(b, 'importMarkdown', '# A\n\ntext'));

    expect(JSON.stringify(fenced.saved)).toContain('text');
  });

  exactIt('API-43 importMarkdown with title:true sets title and icon without a step', async () => {
    booted = await boot(TOP, { pageTitle: true });
    const b = booted;

    await call(b, 'update', 'c1', { text: 'edited' });
    await settle();
    const fenced = await expectFence(b, () => call(b, 'importMarkdown', '# 🍕 Title\n\nbody', { title: true }));

    expect(fenced.model.page.title).toBe('Title');
  });

  exactIt('API-44 composeBlockData writes nothing for container tools', async () => {
    booted = await boot(TOP);
    const b = booted;
    const before = await snap(b);

    for (const tool of ['table', 'callout', 'column_list', 'database', 'toggle', 'tabs']) {
      await call(b, 'composeBlockData', tool);
    }
    await settle();
    await settle();
    expectSame(await snap(b), before, 'after composeBlockData');
    expect(b.editor.history.canUndo(), 'the probe wrote a step').toBe(false);
  });

  describe('API-46 history.undoStep(latestStep()) undoes the newest step exactly', () => {
    for (const ctx of [TOP, DATABASE_ROW_PAGE]) {
      exactIt(`API-46 undoStep (${ctx.name})`, async () => {
        booted = await boot(ctx);
        const b = booted;
        const h = rich(b).history;
        const before = await snap(b);

        await call(b, 'update', 'c1', { text: 'edited' });
        await settle();
        b.editor.module.yjsManager.stopCapturing();
        const after = await snap(b);
        const step = h.latestStep();

        expect(step).toBeDefined();
        expect(h.undoStep(step ?? {})).toBe(true);
        await settle();
        expectSame(await snap(b), before, 'undoStep');
        expect(h.canUndo()).toBe(false);
        await redo(b);
        expectSame(await snap(b), after, 'redo');

        // A stale handle: a newer step sits on top.
        const stale = h.latestStep();

        await call(b, 'update', 'c2', { text: 'newer' });
        await settle();
        b.editor.module.yjsManager.stopCapturing();
        const newer = await snap(b);

        expect(h.undoStep(stale ?? {})).toBe(false);
        await settle();
        expectSame(await snap(b), newer, 'stale undoStep');
      });
    }
  });

  exactIt('API-47 history.clear empties both stacks and keeps the document', async () => {
    booted = await boot(TOP);
    const b = booted;

    await call(b, 'update', 'c1', { text: 'edited' });
    await call(b, 'update', 'c2', { text: 'also' });
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    await undo(b);
    const kept = await snap(b);

    rich(b).history.clear();
    await settle();
    expect(b.editor.history.canUndo()).toBe(false);
    expect(b.editor.history.canRedo()).toBe(false);
    expectSame(await snap(b), kept, 'after clear');
    await undo(b);
    expectSame(await snap(b), kept, 'undo after clear');
    await redo(b);
    expectSame(await snap(b), kept, 'redo after clear');
  });

  exactIt('API-48 history.track set is one step; undo and redo restore the value and report the source', async () => {
    booted = await boot(TOP);
    const b = booted;
    const seen: Array<[unknown, string]> = [];
    const v = rich(b).history.track('k', (value, change) => seen.push([value, change.source]));
    const before = await snap(b);

    v.set('a');
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    expect(v.get()).toBe('a');
    expect(b.editor.history.canUndo()).toBe(true);

    await undo(b);
    expect(v.get()).toBeUndefined();
    expect(seen.at(-1)).toEqual([undefined, 'undo']);
    expect(b.editor.history.canUndo()).toBe(false);
    expectSame(await snap(b), before, 'undo');

    await redo(b);
    expect(v.get()).toBe('a');
    expect(seen.at(-1)).toEqual(['a', 'redo']);
    expectSame(await snap(b), before, 'redo');

    await undo(b);
    expect(v.get()).toBeUndefined();
  });

  exactIt('API-49 track set with typing:true continues one typing run', async () => {
    booted = await boot(TOP);
    const b = booted;
    const v = rich(b).history.track('k', () => undefined);

    for (const value of ['B', 'Bl', 'Blo']) {
      v.set(value, { typing: true });
      await nextTask();
    }
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    await undo(b);
    expect(v.get()).toBeUndefined();
    expect(b.editor.history.canUndo(), 'the typing run split into steps').toBe(false);
    await redo(b);
    expect(v.get()).toBe('Blo');
  });

  exactIt('API-50 track set with record:false is untracked; undo of an earlier edit keeps it', async () => {
    booted = await boot(TOP);
    const b = booted;
    const v = rich(b).history.track('k', () => undefined);
    const s0 = await snap(b);

    await call(b, 'update', 'c1', { text: 'edited' });
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    v.set('x', { record: false });
    await settle();
    const s2 = await snap(b);

    await undo(b);
    expect(v.get()).toBe('x');
    expect(b.editor.history.canUndo()).toBe(false);
    expectSame(await snap(b), patched(s2, s0, ['c1']), 'undo');
    await redo(b);
    expect(v.get()).toBe('x');
    expectSame(await snap(b), s2, 'redo');
  });

  exactIt('API-51 track set and blocks.insertAt in one task are one step', async () => {
    booted = await boot(TOP);
    const b = booted;
    const v = rich(b).history.track('k', () => undefined);

    await expectExactUndo(b, () => {
      v.set('t');
      callSync(b, 'insertAt', 'paragraph', { text: 'with value' }, { position: 'end', id: 'n1' });
    }, { afterUndo: () => expect(v.get(), 'undo left the value').toBeUndefined() });
    expect(v.get()).toBeUndefined();
    await redo(b);
    expect(v.get()).toBe('t');
  });

  describe('API-52 title, icon and cover set from the host are one exact step each', () => {
    const cases: Array<[string, (r: Rich) => void]> = [
      ['title.set', r => r.title.set('Plans')],
      ['icon.set', r => r.title.icon.set({ type: 'emoji', value: '🍕' })],
      ['cover.set', r => r.title.cover.set({ type: 'gallery', id: 'blue' })],
    ];

    for (const [name, run] of cases) {
      exactIt(`API-52 ${name}`, async () => {
        booted = await boot(TOP, { pageTitle: true });
        const b = booted;

        await expectExactUndo(b, () => run(rich(b)));
      });
    }
  });

  exactIt('API-53 title.set record:false drops older recorded title steps; the rest still undo exactly', async () => {
    booted = await boot(TOP, { pageTitle: true });
    const b = booted;
    const t = rich(b).title;
    const s0 = await snap(b);

    t.set('A');
    await nextTask();
    t.set('Host', { record: false });
    await settle();
    const host = await snap(b);

    expect(b.editor.history.canUndo()).toBe(false);
    t.set('C');
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const c = await snap(b);

    await undo(b);
    expectSame(await snap(b), host, 'first undo');
    await undo(b);
    expect(t.get()).toBe('');
    expectSame(await snap(b), s0, 'second undo');
    expect(b.editor.history.canUndo()).toBe(false);
    await redo(b);
    await redo(b);
    expectSame(await snap(b), c, 'redo twice');
  });

  const historyAcross = async (b: Booted, change: () => Promise<void>): Promise<void> => {
    const s0 = await snap(b);

    await call(b, 'update', 'c1', { text: 'edited' });
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    await call(b, 'update', 'c2', { text: 'changed' });
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const s2 = await snap(b);

    await undo(b);
    const s1 = await snap(b);

    await change();
    await settle();
    expectSame(await snap(b), s1, 'right after the change');
    expect(b.editor.history.canUndo()).toBe(true);
    expect(b.editor.history.canRedo()).toBe(true);
    await redo(b);
    expectSame(await snap(b), s2, 'redo after the change');
    await undo(b);
    expectSame(await snap(b), s1, 'undo after the change');
    await undo(b);
    expectSame(await snap(b), s0, 'second undo after the change');
    expect(b.editor.history.canUndo()).toBe(false);
  };

  describe('API-54 readOnly in-place toggle keeps both stacks exact', () => {
    for (const ctx of [TOP, TABLE_CELL, TOGGLE]) {
      exactIt(`API-54 readOnly on/off (${ctx.name})`, async () => {
        // Only tools with setReadOnly, so the toggle takes the in-place path (readonly.ts:81-83).
        booted = await boot(ctx, { tools: { paragraph: Paragraph, table: Table, toggle: Toggle } });
        const b = booted;

        expect(notInPlace(b), 'the in-place path is off').toEqual([]);

        await historyAcross(b, async () => {
          await rich(b).readOnly.set(true);
          await settle();
          await rich(b).readOnly.set(false);
        });
      });
    }
  });

  exactIt('API-55 readOnly fallback re-render (tool without setReadOnly) keeps history exact', async () => {
    /** A read-only capable block with no setReadOnly: forces the save/clear/render path. */
    class Plain {
      public static isReadOnlySupported = true;
      private readonly text: string;

      constructor({ data }: { data?: { text?: string } }) {
        this.text = data?.text ?? '';
      }

      public render(): HTMLElement {
        const el = document.createElement('div');

        el.textContent = this.text;

        return el;
      }

      public save(): { text: string } {
        return { text: this.text };
      }
    }

    booted = await bootExact([...structuredClone(TOP.blocks), { id: 'pl', type: 'plain', data: { text: 'plain' } }], {
      tools: { ...ALL_TOOLS, plain: Plain },
    });
    const b = booted;

    expect(notInPlace(b)).toContain('plain');
    await historyAcross(b, async () => {
      await rich(b).readOnly.set(true);
      await settle();
      await rich(b).readOnly.set(false);
    });
  });

  describe('API-56 i18n.update, theme.set and tokens.set repaint without touching history', () => {
    for (const ctx of [TOP, TABLE_CELL, DATABASE_ROW_PAGE]) {
      exactIt(`API-56 repaint (${ctx.name})`, async () => {
        booted = await boot(ctx);
        const b = booted;

        await historyAcross(b, async () => {
          // Back to English, so UI labels read the same as the snapshots.
          await rich(b).i18n.update({ locale: 'fr' });
          await settle();
          await rich(b).i18n.update({ locale: 'en' });
          await settle();
          rich(b).theme.set('dark');
          rich(b).tokens.set({ '--blok-text-primary': '#111111' });
        });
      });
    }
  });

  describe('API-57 marks.apply / remove / toggle on a range', () => {
    // A re-render after undo writes <strong>, so <b> is only an alias.
    const BOLD = { tag: 'b', aliasTags: ['strong'] };

    for (const ctx of [TOP, TOGGLE, TABLE_CELL]) {
      exactIt(`API-57 marks.apply (${ctx.name})`, async () => {
        booted = await boot(ctx);
        const b = booted;

        const { after } = await expectExactUndo(b, () => {
          rich(b).marks.apply(BOLD, undefined, rangeOver(b, 'c1', 0, 3));
        });

        expect(JSON.stringify(after.saved)).toMatch(/bold|<b>/);
      });
    }

    exactIt('API-57 marks.toggle then remove (top)', async () => {
      booted = await boot(TOP);
      const b = booted;

      rich(b).marks.apply(BOLD, undefined, rangeOver(b, 'c1', 0, 5));
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const whole = (): Range => {
        const range = document.createRange();

        range.selectNodeContents(holderEditable(b, 'c1'));

        return range;
      };

      await expectExactUndo(b, () => {
        expect(rich(b).marks.toggle(BOLD, undefined, whole())).toBe(false);
      }, { freshLoad: false });
      await expectExactUndo(b, () => {
        rich(b).marks.remove(BOLD, whole());
      }, { freshLoad: false });
    });

    exactIt('API-57 marks.apply right after an update undoes only the mark', async () => {
      booted = await boot(TOP);
      const b = booted;

      await call(b, 'update', 'c2', { text: 'changed' });
      // A new task: writes in one task are one step by design.
      await nextTask();
      rich(b).marks.apply(BOLD, undefined, rangeOver(b, 'c1', 0, 3));
      await settle();
      await undo(b);

      expect(await savedText(b, 'c2'), 'one undo also reverted the update before the mark').toBe('changed');
      expect(JSON.stringify(await savedText(b, 'c1'))).not.toMatch(/bold|<b>/);
    });
  });

  describe('API-58 agent block.insert at a normal parent', () => {
    for (const ctx of [TOP, TOGGLE, CALLOUT]) {
      exactIt(`API-58 agent block.insert (${ctx.name})`, async () => {
        booted = await boot(ctx);
        const b = booted;

        await expectExactUndo(b, () => agentRun(b, [
          { name: 'block.insert', args: { id: 'n1', type: 'paragraph', parentId: ctx.container, position: 'end', data: { text: 'agent' } } },
        ]));
      });
    }
  });

  describe('API-59 agent block.insert under a column or tab, with children and tunes', () => {
    for (const ctx of [COLUMN, TAB]) {
      exactIt(`API-59 agent insert tree (${ctx.name})`, async () => {
        booted = await boot(ctx, TUNE_CONFIG);
        const b = booted;

        await expectExactUndo(b, () => agentRun(b, [
          {
            name: 'block.insert',
            args: {
              id: 'n1',
              type: 'toggle',
              parentId: ctx.container,
              position: 'end',
              data: { text: 'agent toggle' },
              tunes: { mark: { on: true } },
              children: [{ id: 'n2', type: 'paragraph', data: { text: 'kid' }, tunes: { mark: { on: true } } }],
            },
          },
        ]));
      });
    }
  });

  describe('API-60 agent block.delete with promotion or withChildren', () => {
    const cases: Array<[Context, string]> = [
      [TOGGLE, 'box'], [CALLOUT, 'box'], [COLUMN, 'box'], [TAB, 'box'], [TABLE_CELL, 'c1'],
    ];

    for (const [ctx, target] of cases) {
      exactIt(`API-60 agent block.delete ${target} (${ctx.name})`, async () => {
        booted = await boot(ctx);
        const b = booted;

        await expectExactUndo(b, () => agentRun(b, [{ name: 'block.delete', args: { id: target } }]));
      });
    }
  });

  describe('API-61 agent block.move', () => {
    for (const ctx of [TOP, TOGGLE, CALLOUT, COLUMN, TAB]) {
      exactIt(`API-61 agent block.move within (${ctx.name})`, async () => {
        booted = await boot(ctx);
        const b = booted;

        await expectExactUndo(b, () => agentRun(b, [
          { name: 'block.move', args: { id: 'c2', parentId: ctx.container, position: 'start' } },
        ]));
      });
    }

    for (const ctx of [TOGGLE, CALLOUT]) {
      exactIt(`API-61 agent block.move in from the root (${ctx.name})`, async () => {
        booted = await boot(ctx);
        const b = booted;

        await expectExactUndo(b, () => agentRun(b, [
          { name: 'block.move', args: { id: 'out', parentId: ctx.container, position: 'start' } },
        ]));
      });

      exactIt(`API-61 agent block.move out to the root (${ctx.name})`, async () => {
        booted = await boot(ctx);
        const b = booted;

        await expectExactUndo(b, () => agentRun(b, [
          { name: 'block.move', args: { id: 'c1', parentId: null, position: 'end' } },
        ]));
      });
    }
  });

  describe('API-62 agent block.update with null deleting a key', () => {
    for (const ctx of [TOP, TABLE_CELL]) {
      exactIt(`API-62 agent block.update null key (${ctx.name})`, async () => {
        const blocks = structuredClone(ctx.blocks).map(block =>
          (block.id === 'c1' ? { ...block, type: 'callout', data: { emoji: '💡', textColor: 'red', backgroundColor: null } } : block));

        booted = await bootExact(ctx === TOP ? blocks : structuredClone(ctx.blocks));
        const b = booted;
        const target = ctx === TOP
          ? { id: 'c1', data: { emoji: null, textColor: null } }
          : { id: 'c1', data: { text: 'x' } };

        await expectExactUndo(b, () => agentRun(b, [{ name: 'block.update', args: target }]));
      });
    }
  });

  describe('API-63 agent text.* commands', () => {
    const LIST_NESTED: Context = {
      name: 'list-nested',
      container: 'l0',
      blocks: [
        { id: 'l0', type: 'list', data: { text: 'parent', style: 'unordered' }, content: ['c1'] },
        // depth is what save() writes for a nested item; see the no-depth case below.
        { id: 'c1', type: 'list', parent: 'l0', data: { text: 'first', style: 'unordered', depth: 1 } },
        OUT,
      ],
    };
    const commands: Array<[string, Record<string, unknown>]> = [
      ['text.insert', { id: 'c1', at: 0, text: 'pre ' }],
      ['text.delete', { id: 'c1', range: { start: 0, end: 2 } }],
      ['text.replace', { id: 'c1', range: 'all', with: 'swapped' }],
      ['text.format', { id: 'c1', range: { start: 0, end: 3 }, set: { bold: true } }],
    ];

    exactIt('API-63 agent text.insert (list-nested, loaded without depth)', async () => {
      const noDepth = structuredClone(LIST_NESTED.blocks).map(block =>
        (block.id === 'c1' ? { ...block, data: { text: 'first', style: 'unordered' } } : block));

      booted = await bootExact(noDepth);
      const b = booted;

      await expectExactUndo(b, () => agentRun(b, [{ name: 'text.insert', args: { id: 'c1', at: 0, text: 'pre ' } }]));
    });

    for (const ctx of [TOP, TOGGLE, TABLE_CELL, LIST_NESTED]) {
      for (const [name, args] of commands) {
        exactIt(`API-63 agent ${name} (${ctx.name})`, async () => {
          booted = await boot(ctx);
          const b = booted;

          await expectExactUndo(b, () => agentRun(b, [{ name, args }]));
        });
      }
    }
  });

  describe('API-64 agent block.update with tunes', () => {
    for (const ctx of [TOP, TOGGLE]) {
      exactIt(`API-64 agent tunes (${ctx.name})`, async () => {
        booted = await boot(ctx, TUNE_CONFIG);
        const b = booted;

        await expectExactUndo(b, () => agentRun(b, [{ name: 'block.update', args: { id: 'c1', tunes: { mark: { on: true } } } }]));
      });
    }
  });

  describe('API-65 agent block.convert', () => {
    const HEADER_TOGGLE: Context = {
      name: 'header-toggle',
      container: 'h',
      blocks: [
        { id: 'h', type: 'header', data: { text: 'Head', level: 2, isToggleable: true, isOpen: true }, content: ['c1'] },
        P('c1', 'first', 'h'),
        OUT,
      ],
    };
    const cases: Array<[Context, string, string, Record<string, unknown>?]> = [
      [TOP, 'c1', 'callout'],
      [CALLOUT, 'box', 'paragraph'],
      [TOGGLE, 'box', 'header', { level: 2 }],
      [HEADER_TOGGLE, 'h', 'paragraph'],
    ];

    for (const [ctx, id, type, data] of cases) {
      exactIt(`API-65 agent convert ${id} to ${type} (${ctx.name})`, async () => {
        booted = await boot(ctx);
        const b = booted;

        await expectExactUndo(b, () => agentRun(b, [{ name: 'block.convert', args: { id, type, ...(data === undefined ? {} : { data }) } }]));
      });
    }
  });

  describe('API-66 agent block.duplicate, markdown.insert, html.insert', () => {
    for (const ctx of [TOP, TOGGLE, COLUMN]) {
      exactIt(`API-66 agent block.duplicate (${ctx.name})`, async () => {
        booted = await boot(ctx);
        const b = booted;

        await expectExactUndo(b, () => agentRun(b, [{ name: 'block.duplicate', args: { id: 'c1', position: { after: 'c1' } } }]));
      });

      exactIt(`API-66 agent markdown.insert (${ctx.name})`, async () => {
        booted = await boot(ctx);
        const b = booted;

        await expectExactUndo(b, () => agentRun(b, [
          { name: 'markdown.insert', args: { markdown: '## Md\n\n- one\n- two', parentId: ctx.container, position: 'end' } },
        ]));
      });

      exactIt(`API-66 agent html.insert (${ctx.name})`, async () => {
        booted = await boot(ctx);
        const b = booted;

        await expectExactUndo(b, () => agentRun(b, [
          { name: 'html.insert', args: { html: '<h3>Html</h3><p>para</p>', parentId: ctx.container, position: 'end' } },
        ]));
      });
    }
  });
});
