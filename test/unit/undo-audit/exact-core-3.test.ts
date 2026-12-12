import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import type { Block } from '../../../src/components/block';
import { DocumentStore } from '../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../src/components/modules/yjs/serializer';
import {
  ALL_TOOLS, bootExact, expectExactUndo, holderOf, P, settle, sleep, snapshot,
  type Booted, type Snapshot,
} from './helpers/exactness';

/**
 * Undo exactness, CORE part 3 (CORE-57..82): merges, splits, data writes,
 * transactions, duplicate, host values, render and a peer edit.
 */

type Fn = (...a: unknown[]) => unknown;
type AnyRecord = Record<string, unknown>;

const api = (b: Booted): Record<string, Fn> => b.editor.blocks as unknown as Record<string, Fn>;
const call = async (b: Booted, method: string, ...args: unknown[]): Promise<unknown> => await api(b)[method](...args);
const mod = (b: Booted): Record<string, AnyRecord> => b.editor.module;
const bm = (b: Booted): { getBlockById: (id: string) => Block | undefined; mergeBlocks: (a: Block, c: Block) => Promise<void>; currentBlock: Block | undefined } =>
  mod(b).blockManager as never;
const yjs = (b: Booted): Record<string, Fn> => mod(b).yjsManager as unknown as Record<string, Fn>;
const blockOf = (b: Booted, id: string): Block => {
  const block = bm(b).getBlockById(id);

  if (block === undefined) {
    throw new Error(`no block ${id}`);
  }

  return block;
};

/** Plain text of a saved/model text value (a string or a list of runs). */
const plain = (value: unknown): string => {
  if (Array.isArray(value)) {
    return value.map(run => plain((run as AnyRecord).text)).join('');
  }

  return typeof value === 'string' ? value : '';
};
const dataOf = (blocks: unknown[], id: string): AnyRecord =>
  ((blocks as Array<{ id: string; data: AnyRecord }>).find(x => x.id === id)?.data ?? {});
const textIn = (blocks: unknown[], id: string): string => plain(dataOf(blocks, id).text);

const withParent = (blocks: OutputBlockData[], parent: string): OutputBlockData[] =>
  blocks.map(x => (x.parent === undefined ? { ...x, parent } : x));
const topIds = (blocks: OutputBlockData[]): string[] => blocks.filter(x => x.parent === undefined).map(x => x.id ?? '');

/** Puts `kids` (blocks with no parent; their own children keep theirs) inside a container. */
const CONTAINERS: Record<string, (kids: OutputBlockData[]) => OutputBlockData[]> = {
  top: kids => [...kids, P('out', 'outside')],
  toggle: kids => [
    { id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  callout: kids => [
    { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  'header-toggle': kids => [
    { id: 'box', type: 'header', data: { text: 'Section', level: 2, isToggleable: true, isOpen: true }, content: topIds(kids) },
    ...withParent(kids, 'box'),
    P('out', 'outside'),
  ],
  column: kids => [
    { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
    { id: 'box', type: 'column', data: {}, parent: 'row', content: topIds(kids) },
    ...withParent(kids, 'box'),
    { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
    P('x', 'right', 'col2'),
    P('out', 'outside'),
  ],
  tab: kids => [
    { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
    { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content: topIds(kids) },
    ...withParent(kids, 'box'),
    { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
    P('y', 'beta body', 'tab2'),
    P('out', 'outside'),
  ],
  // All kids in cell (0,0) of a 2x2 table.
  'table-cell': kids => {
    const others = [P('c01', 'B1', 'tbl'), P('c10', 'A2', 'tbl'), P('c11', 'B2', 'tbl')];
    const content = [
      [{ blocks: topIds(kids), id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
      [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
    ];

    return [
      P('before', 'before'),
      {
        id: 'tbl',
        type: 'table',
        data: { withHeadings: false, withHeadingColumn: false, content },
        content: [...topIds(kids), ...others.map(o => o.id ?? '')],
      },
      ...withParent(kids, 'tbl'),
      ...others,
      P('out', 'outside'),
    ];
  },
};

const parentIn = (ctx: string): string | null => {
  if (ctx === 'top') {
    return null;
  }

  return ctx === 'table-cell' ? 'tbl' : 'box';
};

const merge = async (b: Booted, target: string, source: string): Promise<void> => {
  yjs(b).beginGesture('discrete');
  await bm(b).mergeBlocks(blockOf(b, target), blockOf(b, source));
};

/** A custom tool whose save() reads fields a test sets, then reports with dispatchChange. */
interface CounterData { n: number; text?: string; words?: number }
class Counter {
  public static instances = new Map<string, Counter>();
  public data: CounterData;
  public block: { id: string; dispatchChange: (o?: unknown) => void };
  private el: HTMLElement | null = null;

  constructor({ data, block }: { data: CounterData; block: Counter['block'] }) {
    this.data = { ...data };
    this.block = block;
    Counter.instances.set(block.id, this);
  }

  public render(): HTMLElement {
    this.el = document.createElement('div');
    this.paint();

    return this.el;
  }

  public save(): CounterData {
    return { ...this.data };
  }

  public setData(data: CounterData): void {
    this.data = { ...data };
    this.paint();
  }

  public paint(): void {
    if (this.el !== null) {
      this.el.textContent = `${this.data.text ?? ''}#${this.data.n}${this.data.words === undefined ? '' : `/${this.data.words}`}`;
    }
  }
}

const COUNTER_CONFIG = { tools: { ...ALL_TOOLS, counter: Counter } };
const counter = (id: string): Counter => {
  const inst = Counter.instances.get(id);

  if (inst === undefined) {
    throw new Error(`no counter ${id}`);
  }

  return inst;
};

describe('undo exactness, CORE part 3', () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[], config = {}): Promise<Booted> => {
    booted = await bootExact(structuredClone(blocks), config);

    return booted;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    Counter.instances.clear();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  for (const ctx of ['top', 'toggle', 'callout', 'column', 'table-cell']) {
    it(`CORE-57 merge two paragraphs (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('a', 'Alpha'), P('b', 'Beta')]));
      const { after } = await expectExactUndo(b, () => merge(b, 'a', 'b'));

      expect(after.saved).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: 'b' })]));
    });
  }

  for (const ctx of ['top', 'toggle', 'callout']) {
    it(`CORE-58 merge a header into the paragraph above (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('a', 'Alpha'), { id: 'h', type: 'header', data: { text: 'Beta', level: 2 } }]));
      const { after } = await expectExactUndo(b, () => merge(b, 'a', 'h'));

      expect(after.saved).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: 'h' })]));
    });
  }

  const nestedKids: Record<string, OutputBlockData[]> = {
    top: [P('a', 'Alpha'), { ...P('b', 'Beta'), content: ['k'] }, P('k', 'kid', 'b')],
    toggle: [P('a', 'Alpha'), { ...P('b', 'Beta'), content: ['k'] }, P('k', 'kid', 'b')],
    'list-nested': [
      { id: 'a', type: 'list', data: { text: 'Alpha', style: 'unordered' } },
      { id: 'b', type: 'list', data: { text: 'Beta', style: 'unordered' }, content: ['k'] },
      { id: 'k', type: 'list', data: { text: 'kid', style: 'unordered' }, parent: 'b' },
    ],
  };

  for (const ctx of ['top', 'list-nested', 'toggle']) {
    it(`CORE-59 merge a block that has nested children (${ctx})`, async () => {
      const kids = nestedKids[ctx];
      const b = await boot(ctx === 'toggle' ? CONTAINERS.toggle(kids) : CONTAINERS.top(kids));
      const { after } = await expectExactUndo(b, () => merge(b, 'a', 'b'));

      expect(after.saved).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'k', parent: 'a' })]));
    });
  }

  it('CORE-64 api.blocks.splitBlock (table-cell)', async () => {
    const b = await boot(CONTAINERS['table-cell']([P('a', 'Alpha'), P('b', 'Beta')]));
    const index = (await call(b, 'getBlockIndex', 'a')) as number;
    const { after } = await expectExactUndo(b, async () => {
      await call(b, 'splitBlock', 'a', { text: 'Al' }, 'paragraph', { text: 'pha' }, index + 1);
    });

    expect((after.saved as Array<{ data: AnyRecord }>).map(x => plain(x.data.text))).toContain('pha');
  });

  for (const ctx of ['top', 'toggle']) {
    it(`CORE-68 dispatchChange() is a tracked edit (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([{ id: 'x', type: 'counter', data: { n: 1 } }, P('z', 'zed')]), COUNTER_CONFIG);
      const { after } = await expectExactUndo(b, () => {
        const c = counter('x');

        c.data.n = 2;
        c.paint();
        c.block.dispatchChange();
      });

      expect(after.saved).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'x', data: { n: 2 } })]));
    });
  }

  it('CORE-69 dispatchChange({edit:false}) is an undo step', async () => {
    const b = await boot([{ id: 'x', type: 'counter', data: { n: 1 } }, P('z', 'zed')], COUNTER_CONFIG);
    const { after } = await expectExactUndo(b, () => {
      const c = counter('x');

      c.data.n = 5;
      c.paint();
      c.block.dispatchChange({ edit: false });
    });

    expect(after.saved).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'x', data: { n: 5 } })]));
  });

  const derivedContexts: Record<string, OutputBlockData[]> = {
    top: [{ id: 'x', type: 'counter', data: { n: 1, text: 'one', words: 1 } }, P('z', 'zed')],
    'database-row-page': [
      {
        id: 'db1',
        type: 'database',
        data: {
          title: 'Tasks',
          schema: [{ id: 'p-title', name: 'Name', type: 'title', position: 'a0' }],
          views: [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
          activeViewId: 'v1',
        },
        content: ['r1'],
      },
      { id: 'r1', type: 'database-row', parent: 'db1', data: { position: 'a0', properties: { 'p-title': 'Row' } }, content: ['x'] },
      { id: 'x', type: 'counter', data: { n: 1, text: 'one', words: 1 }, parent: 'r1' },
    ],
  };

  for (const ctx of ['top', 'database-row-page']) {
    it(`CORE-70 derived dispatchChange joins the step that wrote its source (${ctx})`, async () => {
      const b = await boot(derivedContexts[ctx], COUNTER_CONFIG);

      expect(bm(b).getBlockById('x'), 'the block is not rendered in this context').toBeDefined();
      const { after } = await expectExactUndo(b, async () => {
        await call(b, 'update', 'x', { text: 'one two three' });
        await settle();
        const c = counter('x');

        c.data.words = (c.data.text ?? '').split(' ').length;
        c.paint();
        c.block.dispatchChange({ derived: true, from: ['text'] });
      });

      expect(after.saved).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'x', data: { n: 1, text: 'one two three', words: 3 } }),
      ]));
    });
  }

  // Control for CORE-70: the same derived write, worked out from a key that is
  // replaced whole (not a Y.Text edited in place).
  it('CORE-70 derived dispatchChange from a non-text key (top)', async () => {
    const b = await boot(derivedContexts.top, COUNTER_CONFIG);

    await expectExactUndo(b, async () => {
      await call(b, 'update', 'x', { n: 4 });
      await settle();
      const c = counter('x');

      c.data.words = c.data.n * 10;
      c.paint();
      c.block.dispatchChange({ derived: true, from: ['n'] });
    });
  });

  for (const ctx of ['top', 'table-cell']) {
    it(`CORE-71 transactWithoutCapture write is not an undo step (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('a', 'Alpha'), P('b', 'Beta')]));
      const before = await snapshot(b.editor, b.root);

      (api(b).transactWithoutCapture as (fn: () => void) => void)(() => {
        void call(b, 'update', 'a', { text: 'fix' });
      });
      await settle();
      const after = await snapshot(b.editor, b.root);

      expect(after.saved).not.toEqual(before.saved);
      expect(textIn(after.saved, 'a')).toBe('fix');
      expect(b.editor.history.canUndo(), 'an untracked repair became an undo step').toBe(false);
    });
  }

  // Control for CORE-71: a synchronous op inside the same scope.
  it('CORE-71 transactWithoutCapture around a sync insertAt is not an undo step (top)', async () => {
    const b = await boot(CONTAINERS.top([P('a', 'Alpha'), P('b', 'Beta')]));

    (api(b).transactWithoutCapture as (fn: () => void) => void)(() => {
      (api(b).insertAt)('paragraph', { text: 'fix' }, { parentId: null, position: { after: 'a' }, id: 'n1' });
    });
    await settle();
    const after = await snapshot(b.editor, b.root);

    expect(textIn(after.saved, 'n1')).toBe('fix');
    expect(b.editor.history.canUndo()).toBe(false);
  });

  const unnormalized: Record<string, OutputBlockData[]> = {
    top: [
      { id: 'q', type: 'quote', data: { text: 'quote' } },
      { id: 'l', type: 'list', data: { text: 'todo', style: 'checklist' } },
      { id: 'c', type: 'callout', data: { emoji: '' } },
    ],
    callout: CONTAINERS.callout([
      { id: 'q', type: 'quote', data: { text: 'quote' } },
      { id: 'l', type: 'list', data: { text: 'todo', style: 'checklist' } },
    ]),
    'table-cell': CONTAINERS['table-cell']([
      { id: 'q', type: 'quote', data: { text: 'quote' } },
      { id: 'l', type: 'list', data: { text: 'todo', style: 'checklist' } },
    ]),
  };

  for (const ctx of ['top', 'callout', 'table-cell']) {
    it(`CORE-72 load-time normalisation is not an undo step (${ctx})`, async () => {
      const b = await boot(unnormalized[ctx]);

      expect(b.editor.history.canUndo(), 'loading left an undo step').toBe(false);
    });
  }

  for (const [tool, data] of [['quote', { text: 'q' }], ['code', { code: 'let x' }]] as const) {
    for (const ctx of ['top', 'toggle']) {
      it(`CORE-73 insert of a ${tool} whose first save adds defaults (${ctx})`, async () => {
        const b = await boot(CONTAINERS[ctx]([P('a', 'Alpha'), P('b', 'Beta')]));
        const { after } = await expectExactUndo(b, async () => {
          await call(b, 'insertAt', tool, data, { parentId: parentIn(ctx), position: { after: 'a' }, id: 'n1' });
        });

        expect(after.saved).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'n1', type: tool })]));
        // The key save() adds, so the first save really materialized defaults.
        expect(Object.keys(dataOf(after.model.blocks, 'n1'))).toContain(tool === 'quote' ? 'size' : 'language');
      });
    }
  }

  for (const ctx of ['top', 'callout']) {
    it(`CORE-74 clearing a colour the tool emitted is a tracked prune (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([{ id: 'a', type: 'paragraph', data: { text: 'Alpha', textColor: 'red' } }, P('b', 'Beta')]));
      const { before, after } = await expectExactUndo(b, async () => {
        await call(b, 'update', 'a', { textColor: null });
      });

      expect(dataOf(before.saved, 'a').textColor).toBe('red');
      expect(dataOf(after.saved, 'a')).not.toHaveProperty('textColor');
    });
  }

  it('CORE-75 a block placed into a table cell resyncs the table (table-cell)', async () => {
    const b = await boot(CONTAINERS['table-cell']([P('a', 'Alpha')]));
    const { after } = await expectExactUndo(b, async () => {
      await call(b, 'insertAt', 'paragraph', { text: 'new' }, { parentId: 'tbl', position: { after: 'a' }, id: 'n1' });
    });

    expect(after.saved).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'n1', parent: 'tbl' })]));
    // The table's own data took the block: the parent resync ran.
    const table = dataOf(after.saved, 'tbl') as { content: Array<Array<{ blocks: string[] }>> };

    expect(table.content[0][0].blocks).toContain('n1');
  });

  for (const ctx of ['callout', 'header-toggle']) {
    it(`CORE-75 a child placed under a container resyncs its parent (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('a', 'Alpha')]));
      const { after } = await expectExactUndo(b, async () => {
        await call(b, 'insertAt', 'paragraph', { text: 'new' }, { parentId: 'box', position: 'end', id: 'n1' });
      });

      expect(after.saved).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'n1', parent: 'box' })]));
    });
  }

  for (const ctx of ['top', 'table-cell']) {
    it(`CORE-77 begin/endTransaction across async work is one step (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('a', 'Alpha'), P('b', 'Beta')]));
      const { after } = await expectExactUndo(b, async () => {
        (api(b).beginTransaction)();
        await call(b, 'insertAt', 'paragraph', { text: 'tx' }, { parentId: parentIn(ctx), position: { after: 'a' }, id: 'n1' });
        // Longer than CAPTURE_TIMEOUT_MS (709): the group must hold anyway.
        await sleep(800);
        await call(b, 'update', 'n1', { text: 'tx later' });
        await settle();
        (api(b).endTransaction)();
      });

      expect(textIn(after.saved, 'n1')).toBe('tx later');
    });
  }

  const duplicateCtx: Record<string, OutputBlockData[]> = {
    top: CONTAINERS.top([P('a', 'Alpha'), P('b', 'Beta')]),
    toggle: CONTAINERS.toggle([P('a', 'Alpha'), P('b', 'Beta')]),
    callout: CONTAINERS.callout([P('a', 'Alpha'), P('b', 'Beta')]),
    column: CONTAINERS.column([P('a', 'Alpha'), P('b', 'Beta')]),
    'callout-with-children': [
      { id: 'a', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['k1', 'k2'] },
      P('k1', 'kid one', 'a'),
      P('k2', 'kid two', 'a'),
      P('out', 'outside'),
    ],
  };

  for (const ctx of Object.keys(duplicateCtx)) {
    it(`CORE-78 Cmd+D duplicates the current block (${ctx})`, async () => {
      const b = await boot(duplicateCtx[ctx]);
      const { before, after } = await expectExactUndo(b, async () => {
        bm(b).currentBlock = blockOf(b, 'a');
        const holder = holderOf(b.root, 'a');
        const editable = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
          .find(el => el.closest('[data-blok-id]') === holder) ?? holder;

        editable.focus();
        editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', code: 'KeyD', keyCode: 68, metaKey: true, ctrlKey: true, bubbles: true, cancelable: true }));
        await settle();
        await settle();
      });

      expect(after.saved.length).toBeGreaterThan(before.saved.length);
    });
  }

  it('CORE-79 setPageField(title) is one undo step', async () => {
    const b = await boot([P('a', 'Alpha')]);
    const { after } = await expectExactUndo(b, () => {
      yjs(b).beginGesture('discrete');
      yjs(b).setPageField('title', 'New title');
    });

    expect(after.model.page).toEqual(expect.objectContaining({ title: 'New title' }));
  });

  it('CORE-80 history.track(key).set is one undo step', async () => {
    const b = await boot([P('a', 'Alpha')]);
    const changes: unknown[] = [];
    const history = b.editor.history as unknown as { track: (k: string, cb: (v: unknown) => void) => { get: () => unknown; set: (v: unknown) => void } };
    const v = history.track('k', value => changes.push(value));
    const before = await snapshot(b.editor, b.root);

    v.set({ a: 1 });
    await settle();
    (b.editor.module.yjsManager.stopCapturing)();
    const after = await snapshot(b.editor, b.root);

    expect(v.get()).toEqual({ a: 1 });
    b.editor.history.undo();
    await settle();
    expect(v.get(), 'undo: tracked value').toBeUndefined();
    expect(changes.at(-1), 'undo: onChange').toBeUndefined();
    expect(await snapshot(b.editor, b.root), 'undo: document').toEqual(before);
    expect(b.editor.history.canUndo(), 'undo: a phantom step remains').toBe(false);

    b.editor.history.redo();
    await settle();
    expect(v.get(), 'redo: tracked value').toEqual({ a: 1 });
    expect(changes.at(-1), 'redo: onChange').toEqual({ a: 1 });
    expect(await snapshot(b.editor, b.root), 'redo: document').toEqual(after);

    b.editor.history.undo();
    await settle();
    expect(v.get(), 'undo after redo: tracked value').toBeUndefined();
  });

  it('CORE-81 blocks.render replaces the document and fences history', async () => {
    const b = await boot([P('a', 'Alpha'), P('b', 'Beta')]);

    await call(b, 'update', 'a', { text: 'edited' });
    await settle();
    expect(b.editor.history.canUndo()).toBe(true);
    await call(b, 'render', { blocks: [P('z', 'new')] });
    await settle();
    const rendered = await snapshot(b.editor, b.root);

    expect(rendered.saved.map(x => (x as AnyRecord).id)).toEqual(['z']);
    expect(b.editor.history.canUndo(), 'render left an undo step').toBe(false);
    b.editor.history.undo();
    await settle();
    expect(await snapshot(b.editor, b.root), 'an undo after render changed the document').toEqual(rendered);
  });

  /** Replaces a block's text in every layer of a snapshot. */
  const withText = (snap: Snapshot, id: string, text: string): Snapshot => {
    const copy = structuredClone(snap);
    const patch = (blocks: unknown[]): void => {
      for (const block of blocks as Array<{ id: string; data: AnyRecord }>) {
        if (block.id === id) {
          block.data.text = Array.isArray(block.data.text) ? [{ text }] : text;
        }
      }
    };

    patch(copy.saved);
    patch(copy.model.blocks);
    for (const row of copy.dom as Array<{ id: string; text: string }>) {
      if (row.id === id) {
        row.text = text;
      }
    }

    return copy;
  };

  for (const ctx of ['top', 'toggle']) {
    it(`CORE-82 local undo/redo keeps a peer's edit to another block (${ctx})`, async () => {
      const b = await boot(CONTAINERS[ctx]([P('a', 'Alpha'), P('b', 'Beta')]));
      const manager = yjs(b) as unknown as {
        encodeStateAsUpdate: (sv?: Uint8Array) => Uint8Array;
        getStateVector: () => Uint8Array;
        applyRemoteUpdate: (u: Uint8Array) => void;
      };
      const peer = new DocumentStore(new YBlockSerializer());
      const sync = (): void => {
        const forPeer = manager.encodeStateAsUpdate(peer.getStateVector());
        const forLocal = peer.encodeStateAsUpdate(manager.getStateVector());

        peer.applyRemoteUpdate(forPeer);
        manager.applyRemoteUpdate(forLocal);
      };

      sync();
      const before = await snapshot(b.editor, b.root);

      await call(b, 'update', 'a', { text: 'local edit' });
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      sync();
      const stored = dataOf(peer.toJSON(), 'b').text;

      peer.updateBlockData('b', 'text', Array.isArray(stored) ? [{ text: 'peer edit' }] : 'peer edit');
      sync();
      await settle();
      const after = await snapshot(b.editor, b.root);

      expect(textIn(after.saved, 'b')).toBe('peer edit');
      expect(textIn(after.saved, 'a')).toBe('local edit');
      const expectedUndo = withText(before, 'b', 'peer edit');

      b.editor.history.undo();
      await settle();
      expect(await snapshot(b.editor, b.root), 'undo').toEqual(expectedUndo);
      expect(b.editor.history.canUndo(), 'undo: a phantom step remains').toBe(false);

      b.editor.history.redo();
      await settle();
      expect(await snapshot(b.editor, b.root), 'redo').toEqual(after);

      b.editor.history.undo();
      await settle();
      expect(await snapshot(b.editor, b.root), 'undo after redo').toEqual(expectedUndo);
    });
  }
});
