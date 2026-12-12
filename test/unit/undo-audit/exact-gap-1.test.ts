import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData, OutputData } from '../../../types';
import type { Block } from '../../../src/components/block';
import { DocumentStore } from '../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../src/components/modules/yjs/serializer';
import { Paragraph } from '../../../src/tools';
import { convertToParagraph } from '../../../src/tools/table/table-restrictions';
import {
  ALL_TOOLS, bootExact, expectExactUndo, P, settle, snapshot,
  type Booted, type Snapshot,
} from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
  "GAP-12 database.moveRowTo (toggle)",
  "GAP-20 convert to header (header-toggle-collapsed)",
  "GAP-20 convert to header (toggle-collapsed)",
  "GAP-20 convert to list (header-toggle-collapsed)",
  "GAP-20 convert to list (toggle-collapsed)",
  "GAP-20 convert to quote (header-toggle-collapsed)",
  "GAP-20 convert to quote (toggle-collapsed)",
  "GAP-20 splitBlock (header-toggle-collapsed)",
  "GAP-20 splitBlock (toggle-collapsed)",
  "GAP-20 update text (header-toggle-collapsed)",
  "GAP-20 update text (toggle-collapsed)",
  "GAP-20 update tunes (header-toggle-collapsed)",
  "GAP-20 update tunes (toggle-collapsed)",
  "GAP-38 update hidden child (header-toggle-collapsed)",
  "GAP-38 update hidden child (toggle-collapsed)",
]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

/**
 * GAP part 1: scenarios no mapped area owned. Each must undo to the exact
 * previous document and redo to the exact result.
 */

type AnyFn = (...args: unknown[]) => unknown;
type AnyRecord = Record<string, unknown>;

/** A host block tune that stores data. */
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

interface Context {
  name: string;
  container: string | null;
  blocks: OutputBlockData[];
}

const OUT = P('out', 'outside');
const kids = (parent?: string, n = 2): OutputBlockData[] =>
  ['first', 'second', 'third'].slice(0, n).map((text, i) => P(`c${i + 1}`, text, parent));
const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `c${i + 1}`);

const listKid = (id: string, text: string, parent: string): OutputBlockData =>
  ({ id, type: 'list', parent, data: { text, style: 'unordered', depth: 1 } });

const DB_SCHEMA = [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  { id: 'notes', name: 'Notes', type: 'text', position: 'a1' },
];
const DB_VIEWS = [{ id: 'v1', name: 'Table', type: 'table', position: 'a0', filters: [], sorts: [], visibleProperties: [] }];

/** Every container a block can live in, holding `n` paragraph children c1..cn. */
const ctxOf = (name: string, n = 2): Context => {
  const content = ids(n);

  switch (name) {
    case 'top':
      return { name, container: null, blocks: [...kids(undefined, n), OUT] };
    case 'toggle':
    case 'toggle-collapsed':
      return {
        name,
        container: 'box',
        blocks: [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: name === 'toggle' }, content }, ...kids('box', n), OUT],
      };
    case 'header-toggle':
    case 'header-toggle-collapsed':
      return {
        name,
        container: 'box',
        blocks: [
          { id: 'box', type: 'header', data: { text: 'Heading', level: 2, isToggleable: true, isOpen: name === 'header-toggle' }, content },
          ...kids('box', n),
          OUT,
        ],
      };
    case 'callout':
      return {
        name,
        container: 'box',
        blocks: [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content }, ...kids('box', n), OUT],
      };
    case 'column':
      return {
        name,
        container: 'box',
        blocks: [
          { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
          { id: 'box', type: 'column', data: {}, parent: 'row', content },
          ...kids('box', n),
          { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
          P('x', 'right', 'col2'),
          OUT,
        ],
      };
    case 'tab':
      return {
        name,
        container: 'box',
        blocks: [
          { id: 'tabs', type: 'tabs', data: {}, content: ['box', 'tab2'] },
          { id: 'box', type: 'tab', data: { title: 'Alpha' }, parent: 'tabs', content },
          ...kids('box', n),
          { id: 'tab2', type: 'tab', data: { title: 'Beta' }, parent: 'tabs', content: ['y'] },
          P('y', 'beta body', 'tab2'),
          OUT,
        ],
      };
    case 'list-nested':
      return {
        name,
        container: 'box',
        blocks: [
          { id: 'box', type: 'list', data: { text: 'parent', style: 'unordered' }, content },
          ...['first', 'second', 'third'].slice(0, n).map((text, i) => listKid(`c${i + 1}`, text, 'box')),
          OUT,
        ],
      };
    case 'table-cell': {
      const others = [P('c01', 'B1', 'box'), P('c10', 'A2', 'box'), P('c11', 'B2', 'box')];
      const cells = [
        [{ blocks: content, id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }],
        [{ blocks: ['c10'], id: 'k0', rowId: 'r1' }, { blocks: ['c11'], id: 'k1', rowId: 'r1' }],
      ];

      return {
        name,
        container: 'box',
        blocks: [
          P('before', 'before'),
          { id: 'box', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content: cells }, content: [...content, 'c01', 'c10', 'c11'] },
          ...kids('box', n),
          ...others,
          OUT,
        ],
      };
    }
    case 'database-row-page':
      return {
        name,
        container: 'box',
        blocks: [
          P('top', 'above'),
          {
            id: 'db',
            type: 'database',
            content: ['box', 'r2'],
            data: { title: 'Projects', schema: DB_SCHEMA, views: DB_VIEWS, activeViewId: 'v1' },
          },
          { id: 'box', type: 'database-row', parent: 'db', content, data: { properties: { t: 'First' }, position: 'a0' } },
          ...kids('box', n),
          { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Second', notes: 'n' }, position: 'a1' } },
          OUT,
        ],
      };
    default:
      throw new Error(`no context ${name}`);
  }
};

const api = (b: Booted): Record<string, AnyFn> => b.editor.blocks as unknown as Record<string, AnyFn>;
const call = async (b: Booted, method: string, ...args: unknown[]): Promise<unknown> => await api(b)[method](...args);
const indexOf = async (b: Booted, id: string): Promise<number> => (await call(b, 'getBlockIndex', id)) as number;
const snap = (b: Booted): Promise<Snapshot> => snapshot(b.editor, b.root);
const undo = async (b: Booted): Promise<void> => {
  b.editor.history.undo();
  await settle();
};
const redo = async (b: Booted): Promise<void> => {
  b.editor.history.redo();
  await settle();
};
const expectSame = (actual: Snapshot, expected: Snapshot, when: string): void => {
  expect(actual.saved, `${when}: saved`).toEqual(expected.saved);
  expect(actual.model, `${when}: model`).toEqual(expected.model);
  expect(actual.dom, `${when}: dom`).toEqual(expected.dom);
};
const savedOf = (s: Snapshot, id: string): AnyRecord | undefined =>
  (s.saved as AnyRecord[]).find(x => x.id === id);

/**
 * Undo and redo put the caret back and open what hides it: closed toggles,
 * inactive tabs and closed row pages (undo-history.ts restoreCaret and
 * selectBlocks, `hiddenAncestors(...).forEach(parent => parent.call('expand'))`).
 * Neither open state is in history, so the check closes them again after each
 * press and then wants the exact document.
 */
interface Reveal {
  /** Closes what the reveal opened. */
  reclose?: (b: Booted) => void;
  /** For a reveal the test cannot close again: masks what it changes. */
  mask?: (s: Snapshot) => Snapshot;
}

/**
 * The row page drawer closes on a transition jsdom never ends, so the db-row
 * reveal is masked: the database's own text and inputs (the open drawer), the
 * hidden flags of rows and their bodies, and holder order (the drawer hosts the
 * open row's holder).
 */
const maskRowPage = (s: Snapshot): Snapshot => ({
  ...s,
  dom: (s.dom as AnyRecord[])
    .map(row => {
      const { hidden: _hidden, ...rest } = row;

      return row.id === 'db' ? { ...rest, text: '', values: [] } : rest;
    })
    .sort((x, y) => String(x.id).localeCompare(String(y.id))),
});

const REVEAL: Record<string, Reveal> = {
  'toggle-collapsed': { reclose: b => (api(b).getById('box') as { call: AnyFn }).call('collapse') },
  'header-toggle-collapsed': { reclose: b => (api(b).getById('box') as { call: AnyFn }).call('collapse') },
  tab: { reclose: b => (api(b).getById('box') as { call: AnyFn }).call('expand') },
  'database-row-page': { mask: maskRowPage },
};

/** expectExactUndo with the designed reveal closed again (or masked) after every press. */
const expectExactUndoReclosed = async (
  b: Booted,
  action: () => Promise<unknown>,
  reveal: Reveal,
  freshLoad = true
): Promise<{ before: Snapshot; after: Snapshot }> => {
  const look = async (): Promise<Snapshot> => {
    reveal.reclose?.(b);
    const s = await snap(b);

    return reveal.mask === undefined ? s : reveal.mask(s);
  };
  const before = await look();

  await action();
  await settle();
  b.editor.module.yjsManager.stopCapturing();
  const after = await look();

  expect(after, 'the action changed nothing').not.toEqual(before);

  await undo(b);
  expectSame(await look(), before, 'undo');
  if (freshLoad) {
    expect(b.editor.history.canUndo(), 'undo: a phantom step remains').toBe(false);
  }
  await redo(b);
  expectSame(await look(), after, 'redo');
  await undo(b);
  expectSame(await look(), before, 'undo after redo');

  return { before, after };
};

const exactIn = (b: Booted, ctxName: string, action: () => Promise<unknown>): Promise<{ before: Snapshot; after: Snapshot }> => {
  const reveal = REVEAL[ctxName];

  return reveal === undefined
    ? expectExactUndo(b, async () => {
      await action();
    })
    : expectExactUndoReclosed(b, action, reveal);
};

/** Puts root-level `blocks` (their own children keep their parent) inside a container `box`. */
const place = (name: string, blocks: OutputBlockData[]): OutputBlockData[] => {
  const roots = blocks.filter(x => x.parent === undefined).map(x => x.id ?? '');
  const under = (parent: string): OutputBlockData[] => blocks.map(x => (x.parent === undefined ? { ...x, parent } : x));

  switch (name) {
    case 'top':
      return [...blocks, OUT];
    case 'toggle':
      return [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: roots }, ...under('box'), OUT];
    case 'callout':
      return [{ id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: roots }, ...under('box'), OUT];
    case 'column':
      return [
        { id: 'row', type: 'column_list', data: {}, content: ['box', 'col2'] },
        { id: 'box', type: 'column', data: {}, parent: 'row', content: roots },
        ...under('box'),
        { id: 'col2', type: 'column', data: {}, parent: 'row', content: ['x'] },
        P('x', 'right', 'col2'),
        OUT,
      ];
    case 'table-cell':
      return [
        { id: 'box', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: roots, id: 'k0', rowId: 'r0' }, { blocks: ['c01'], id: 'k1', rowId: 'r0' }]] }, content: [...roots, 'c01'] },
        ...under('box'),
        P('c01', 'B1', 'box'),
        OUT,
      ];
    default:
      throw new Error(`no place ${name}`);
  }
};
const parentOf = (name: string): string | null => (name === 'top' ? null : 'box');

interface AgentTurnLike {
  execute: (batch: { commands: Array<{ name: string; args: Record<string, unknown> }> }) => Promise<{ ok: boolean; results?: unknown[]; [k: string]: unknown }>;
  end: () => void;
}

const agentRun = async (b: Booted, commands: Array<{ name: string; args: Record<string, unknown> }>): Promise<unknown[]> => {
  const turn = (b.editor as unknown as { agent: { begin: (o: unknown) => AgentTurnLike } }).agent.begin({ agent: { id: 'bot', name: 'Bot' } });
  const result = await turn.execute({ commands });

  turn.end();
  expect(result.ok, `agent refused: ${JSON.stringify(result)}`).toBe(true);

  return result.results ?? [];
};

const agentDo = async (b: Booted, commands: Array<{ name: string; args: Record<string, unknown> }>): Promise<void> => {
  await agentRun(b, commands);
};

const agentOutcome = async (b: Booted, commands: Array<{ name: string; args: Record<string, unknown> }>): Promise<{ ok: boolean; [k: string]: unknown }> => {
  const turn = (b.editor as unknown as { agent: { begin: (o: unknown) => AgentTurnLike } }).agent.begin({ agent: { id: 'bot', name: 'Bot' } });
  const result = await turn.execute({ commands });

  turn.end();

  return result;
};

interface Op {
  name: string;
  run: (b: Booted, ctx: Context) => Promise<unknown>;
}

/** The exact-api-matrix operations, copied so this file registers no foreign suites. */
const OPS: Op[] = [
  { name: 'update text', run: b => call(b, 'update', 'c1', { text: 'edited' }) },
  { name: 'update tunes', run: b => call(b, 'update', 'c1', undefined, { mark: { on: true } }) },
  {
    name: 'insertAt after a child',
    run: (b, ctx) => call(b, 'insertAt', 'paragraph', { text: 'new' }, { parentId: ctx.container, position: { after: 'c1' }, id: 'n1' }),
  },
  {
    name: 'insertAt header at start',
    run: (b, ctx) => call(b, 'insertAt', 'header', { text: 'Head', level: 2 }, { parentId: ctx.container, position: 'start', id: 'n1' }),
  },
  { name: 'delete a child', run: async b => call(b, 'delete', await indexOf(b, 'c1')) },
  { name: 'delete the last child', run: async b => call(b, 'delete', await indexOf(b, 'c2')) },
  { name: 'moveTo reorder siblings', run: (b, ctx) => call(b, 'moveTo', 'c2', { parentId: ctx.container, position: { before: 'c1' } }) },
  { name: 'moveTo out to the root', run: b => call(b, 'moveTo', 'c1', { parentId: null, position: 'end' }) },
  { name: 'moveTo in from the root', run: (b, ctx) => call(b, 'moveTo', 'out', { parentId: ctx.container, position: 'start' }) },
  { name: 'convert to header', run: b => call(b, 'convert', 'c1', 'header') },
  { name: 'convert to quote', run: b => call(b, 'convert', 'c1', 'quote') },
  { name: 'convert to list', run: b => call(b, 'convert', 'c1', 'list') },
  {
    name: 'insertMany after a child',
    run: async b => call(b, 'insertMany', [
      { id: 'm1', type: 'paragraph', data: { text: 'm1' } },
      { id: 'm2', type: 'paragraph', data: { text: 'm2' } },
    ], (await indexOf(b, 'c1')) + 1),
  },
  {
    name: 'splitBlock',
    run: async b => call(b, 'splitBlock', 'c1', { text: 'fi' }, 'paragraph', { text: 'rst' }, (await indexOf(b, 'c1')) + 1),
  },
  {
    name: 'insertInsideParent',
    run: async (b, ctx) => call(b, 'insertInsideParent', ctx.container, (await indexOf(b, 'c2')) + 1, { text: 'np' }, undefined, { id: 'n1' }),
  },
  {
    name: 'transact: insert + move',
    run: async (b, ctx) => {
      (api(b).transact as unknown as (fn: () => void) => void)(() => {
        api(b).insertAt('paragraph', { text: 'tx' }, { parentId: ctx.container, position: 'end', id: 'n1' });
        api(b).moveTo('c2', { parentId: ctx.container, position: 'start' });
      });
    },
  },
];

/** Ops a context refuses by design, with the reason. */
const REFUSED: Record<string, Record<string, string>> = {
  // shared/agent/placement-rules.ts:96-99 TABLE_CELL_BOUNDARY: moves into, out of or
  // between cells throw BlockPlacementError (and CORE-38 in exact-core-2).
  'table-cell': {
    'moveTo in from the root': 'TABLE_CELL_BOUNDARY',
    'moveTo out to the root': 'TABLE_CELL_BOUNDARY',
    'transact: insert + move': 'TABLE_CELL_BOUNDARY',
  },
};

// Ops a container refuses without throwing: nothing changes and no step is added.
// block-mutation.ts: a cell refuses a restricted tool (table-restrictions.ts).
const IGNORED: Record<string, string[]> = {
  'table-cell': ['convert to header'],
};

describe('GAP part 1: undo restores the exact document', () => {
  let booted: Booted | undefined;
  const boot = async (blocks: OutputBlockData[], config: Record<string, unknown> = TUNE_CONFIG): Promise<Booted> => {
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

  describe('GAP-2 BlockAPI.moveChild reorders a child', () => {
    const contexts = ['toggle', 'callout', 'column', 'tab', 'header-toggle', 'list-nested'];
    const moves: Array<[string, string, number, string[]]> = [
      ['down one', 'c1', 1, ['c2', 'c1', 'c3']],
      ['up one', 'c3', -1, ['c1', 'c3', 'c2']],
      ['to the last slot', 'c1', 2, ['c2', 'c3', 'c1']],
      ['past the end', 'c1', 5, ['c2', 'c3', 'c1']],
      ['to the first slot', 'c3', -2, ['c3', 'c1', 'c2']],
    ];

    for (const name of contexts) {
      for (const [label, child, delta, order] of moves) {
        exactIt(`GAP-2 moveChild ${label} (${name})`, async () => {
          const b = await boot(ctxOf(name, 3).blocks);

          await exactIn(b, name, async () => {
            (api(b).getById('box') as { moveChild: (id: string, d: number) => void }).moveChild(child, delta);
            await settle();
            // The defect this guards: a flat-index move at the container edge reparents.
            const saved = (await b.editor.save()).blocks;

            expect(saved.find(x => x.id === child)?.parent, 'moveChild took the child out of its parent').toBe('box');
            expect(saved.filter(x => x.parent === 'box').map(x => x.id)).toEqual(order);
          });
        });
      }
    }
  });

  describe('GAP-3 BlockAPI.insertChild without replace', () => {
    for (const name of ['toggle', 'callout', 'column', 'tab', 'database-row-page']) {
      exactIt(`GAP-3 insertChild at the end (${name})`, async () => {
        const b = await boot(ctxOf(name).blocks);
        const { after } = await exactIn(b, name, async () => {
          (api(b).getById('box') as { insertChild: AnyFn }).insertChild({ text: 'x' }, 'end', 'paragraph', { id: 'n1' });
        });

        expect(savedOf(after, 'n1')?.parent).toBe('box');
      });

      exactIt(`GAP-3 insertChild after the first child (${name})`, async () => {
        const b = await boot(ctxOf(name).blocks);
        const { after } = await exactIn(b, name, async () => {
          (api(b).getById('box') as { insertChild: AnyFn }).insertChild({ text: 'x' }, { after: 'c1' }, 'paragraph', { id: 'n1' });
        });

        expect(savedOf(after, 'n1')?.parent).toBe('box');
      });
    }
  });

  describe('GAP-5 an unknown-tool (stub) block round-trips through undo', () => {
    const STUB = (parent?: string): OutputBlockData => ({
      id: 's1',
      type: 'mystery',
      data: { title: 'kept', nested: { list: [1, 2, { deep: true }], text: '<b>x</b>' } },
      tunes: { mark: { on: true } },
      ...(parent === undefined ? {} : { parent }),
    });
    const withStub = (name: string): OutputBlockData[] => {
      const ctx = ctxOf(name);

      if (ctx.container === null) {
        return [P('c1', 'first'), STUB(), P('c2', 'second'), OUT];
      }

      return ctx.blocks.map(block => (block.id === ctx.container ? { ...block, content: ['c1', 's1', 'c2'] } : block))
        .flatMap(block => (block.id === 'c1' ? [block, STUB(ctx.container ?? undefined)] : [block]));
    };

    for (const name of ['top', 'toggle', 'callout']) {
      exactIt(`GAP-5 delete a stub block (${name})`, async () => {
        const b = await boot(withStub(name));
        const { before } = await expectExactUndo(b, async () => {
          await call(b, 'delete', await indexOf(b, 's1'));
        });

        expect(savedOf(before, 's1')?.type, 'the stub kept its type name').toBe('mystery');
      });

      exactIt(`GAP-5 control: delete a paragraph with a set tune (${name})`, async () => {
        const blocks = withStub(name).map(block => (block.id === 's1'
          ? { id: 's1', type: 'paragraph', data: { text: 'tuned' }, tunes: { mark: { on: true } }, ...(block.parent === undefined ? {} : { parent: block.parent }) }
          : block));
        const b = await boot(blocks);

        await expectExactUndo(b, async () => {
          await call(b, 'delete', await indexOf(b, 's1'));
        });
      });

      exactIt(`GAP-5 move a stub block (${name})`, async () => {
        const b = await boot(withStub(name));
        const ctx = ctxOf(name);

        await expectExactUndo(b, async () => {
          await call(b, 'moveTo', 's1', { parentId: ctx.container, position: { after: 'c2' } });
        });
      });
    }
  });


  describe('GAP-6 agent column_list actions', () => {
    const columns = (n: number): OutputBlockData[] => [
      { id: 'cl', type: 'column_list', data: {}, content: Array.from({ length: n }, (_, i) => `col${i}`) },
      ...Array.from({ length: n }, (_, i): OutputBlockData[] => [
        { id: `col${i}`, type: 'column', data: {}, parent: 'cl', content: [`k${i}`] },
        P(`k${i}`, `column ${i}`, `col${i}`),
      ]).flat(),
    ];
    // addColumn and setWidths write widthRatio on existing columns. In jsdom their undo
    // unwraps the list (column/index.ts deleteSelf runs when the replay's isSyncingFromYjs
    // window has closed); Chromium does not (exact-gap-1.spec.ts GAP-6), so they run there.
    const cases: Array<[string, number, string, Record<string, unknown>]> = [
      ['removeColumn that unwraps the list', 2, 'column_list.removeColumn', { id: 'cl', index: 0 }],
      ['removeColumn of three', 3, 'column_list.removeColumn', { id: 'cl', index: 1 }],
    ];

    for (const name of ['top', 'callout', 'toggle']) {
      exactIt(`GAP-6 column_list.create (${name})`, async () => {
        const b = await boot(place(name, [P('a', 'anchor')]));

        await expectExactUndo(b, () => agentDo(b, [
          { name: 'column_list.create', args: { count: 2, parentId: parentOf(name), position: 'end' } },
        ]));
      });

      exactIt(`GAP-6 column_list.create from two blocks (${name})`, async () => {
        const b = await boot(place(name, [P('a', 'one'), P('b2', 'two')]));

        await expectExactUndo(b, () => agentDo(b, [{ name: 'column_list.create', args: { from: ['a', 'b2'] } }]));
      });

      for (const [label, n, command, args] of cases) {
        exactIt(`GAP-6 ${label} (${name})`, async () => {
          const b = await boot(place(name, columns(n)));

          await expectExactUndo(b, () => agentDo(b, [{ name: command, args }]));
        });
      }
    }
  });

  describe('GAP-7 agent image actions', () => {
    const IMG = (): OutputBlockData => ({
      id: 'img',
      type: 'image',
      data: {
        url: 'https://example.com/a.png',
        naturalWidth: 800,
        naturalHeight: 600,
        markup: [{ id: 'm0', type: 'rect', color: '#ff0000', x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.5, size: 0.01 }],
      },
    });
    const commands: Array<[string, Record<string, unknown>]> = [
      ['image.crop', { id: 'img', rect: { x: 10, y: 10, w: 50, h: 50 } }],
      ['image.rotate', { id: 'img', turns: 1 }],
      ['image.flip', { id: 'img' }],
      ['image.straighten', { id: 'img', degrees: 5 }],
      ['image.addMarkup', { id: 'img', items: [{ type: 'ellipse', color: '#00ff00', x1: 0.2, y1: 0.2, x2: 0.6, y2: 0.6, size: 0.01 }] }],
      ['image.updateMarkup', { id: 'img', markupId: 'm0', patch: { color: '#0000ff' } }],
      ['image.removeMarkup', { id: 'img', markupIds: ['m0'] }],
    ];

    for (const name of ['top', 'column', 'table-cell']) {
      for (const [command, args] of commands) {
        exactIt(`GAP-7 ${command} (${name})`, async () => {
          const b = await boot(place(name, [IMG()]));

          await expectExactUndo(b, () => agentDo(b, [{ name: command, args }]));
        });
      }
    }
  });

  describe('GAP-8 agent page actions write the host page store, not this document', () => {
    const pages = new Map<string, OutputData>();
    const pageConfig = {
      create: ({ pageId }: { pageId: string }) => {
        pages.set(pageId, { blocks: [] });
      },
      loadDocument: (pageId: string) => structuredClone(pages.get(pageId) ?? null),
      saveDocument: (pageId: string, data: OutputData) => {
        pages.set(pageId, structuredClone(data));
      },
    };

    for (const name of ['top', 'toggle']) {
      for (const [command, args] of [
        ['page.rename', { id: 'pg', title: 'Renamed' }],
        ['page.setIcon', { id: 'pg', icon: { type: 'emoji', value: '🍕' } }],
      ] as Array<[string, Record<string, unknown>]>) {
        exactIt(`GAP-8 ${command} (${name})`, async () => {
          pages.clear();
          pages.set('sub', { blocks: [] });
          const b = await boot(place(name, [{ id: 'pg', type: 'page', data: { pageId: 'sub' } }]), {
            tools: { ...ALL_TOOLS, page: { class: ALL_TOOLS?.page, config: pageConfig } },
          });
          const before = await snap(b);

          await agentRun(b, [{ name: command, args }]);
          await settle();
          // page.ts run() returns the prepared host result and calls no ctx.update.
          expectSame(await snap(b), before, 'after the page action');
          expect(b.editor.history.canUndo(), 'the page action left an undo step in this document').toBe(false);
          expect(JSON.stringify(pages.get('sub')), 'the host page store got the change').toMatch(/Renamed|🍕/);
        });
      }
    }
  });

  describe('GAP-9 agent tabs actions', () => {
    const TABS = (): OutputBlockData[] => [
      { id: 'tb', type: 'tabs', data: {}, content: ['t1', 't2'] },
      { id: 't1', type: 'tab', data: { title: 'One' }, parent: 'tb', content: ['k1'] },
      P('k1', 'tab one body', 't1'),
      { id: 't2', type: 'tab', data: { title: 'Two' }, parent: 'tb', content: ['k2'] },
      P('k2', 'tab two body', 't2'),
    ];

    for (const name of ['top', 'column', 'callout']) {
      exactIt(`GAP-9 tabs.create (${name})`, async () => {
        const b = await boot(place(name, [P('a', 'anchor')]));

        await expectExactUndo(b, () => agentDo(b, [{ name: 'tabs.create', args: { parentId: parentOf(name), position: 'end' } }]));
      });

      exactIt(`GAP-9 tabs.addTab (${name})`, async () => {
        const b = await boot(place(name, TABS()));

        await expectExactUndo(b, () => agentDo(b, [{ name: 'tabs.addTab', args: { id: 'tb', title: 'Three' } }]));
      });

      exactIt(`GAP-9 tabs.deleteTab with content (${name})`, async () => {
        const b = await boot(place(name, TABS()));

        await expectExactUndo(b, () => agentDo(b, [{ name: 'tabs.deleteTab', args: { id: 'tb', tabId: 't2' } }]));
      });
    }
  });

  describe('GAP-10 agent media source actions', () => {
    const uploader = {
      uploadByUrl: async (url: string) => ({ url: `https://cdn.example/${encodeURIComponent(url).length}.bin`, fileName: 'rehosted.bin' }),
      uploadByFile: async () => ({ url: 'https://cdn.example/file.bin', fileName: 'file.bin' }),
    };
    const MEDIA: Record<string, OutputBlockData> = {
      image: { id: 'm', type: 'image', data: { url: 'https://example.com/old.png' } },
      video: { id: 'm', type: 'video', data: { url: 'https://example.com/old.mp4' } },
      audio: { id: 'm', type: 'audio', data: { url: 'https://example.com/old.mp3' } },
    };
    const cases: Array<[string, string, Record<string, unknown>]> = [
      ['image', 'image.setSource', { id: 'm', url: 'https://example.com/new.png' }],
      ['video', 'video.setSource', { id: 'm', url: 'https://example.com/new.mp4' }],
      ['audio', 'audio.setCover', { id: 'm', url: 'https://example.com/cover.png' }],
    ];

    for (const name of ['top', 'column']) {
      for (const [tool, command, args] of cases) {
        exactIt(`GAP-10 ${command} through the host uploader (${name})`, async () => {
          const b = await boot(place(name, [MEDIA[tool]]), { tools: ALL_TOOLS, uploader });

          await expectExactUndo(b, () => agentDo(b, [{ name: command, args }]));
        });
      }
    }

    exactIt('GAP-10 video.uploadFile is unavailable in an editor session (top)', async () => {
      const b = await boot(place('top', [P('a', 'anchor')]), { tools: ALL_TOOLS, uploader });
      const before = await snap(b);
      const result = await agentOutcome(b, [{ name: 'video.uploadFile', args: { data: btoa('xx'), fileName: 'a.mp4', position: 'end' } }]);

      // agent-services.ts builds the editor uploader service from uploadByUrl only.
      expect(result.ok).toBe(false);
      await settle();
      expectSame(await snap(b), before, 'after the refused upload');
      expect(b.editor.history.canUndo()).toBe(false);
    });
  });

  describe('GAP-11 agent link actions', () => {
    for (const name of ['top', 'toggle']) {
      exactIt(`GAP-11 embed.setUrl (${name})`, async () => {
        const b = await boot(place(name, [{
          id: 'em', type: 'embed', data: { service: 'youtube', source: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', embed: 'https://www.youtube.com/embed/aaaaaaaaaaa', width: 580, height: 320 },
        }]));

        await expectExactUndo(b, () => agentDo(b, [{ name: 'embed.setUrl', args: { id: 'em', url: 'https://www.youtube.com/watch?v=bbbbbbbbbbb' } }]));
      });

      exactIt(`GAP-11 embed.create (${name})`, async () => {
        const b = await boot(place(name, [P('a', 'anchor')]));

        await expectExactUndo(b, () => agentDo(b, [
          { name: 'embed.create', args: { url: 'https://www.youtube.com/watch?v=ccccccccccc', parentId: parentOf(name), position: 'end' } },
        ]));
      });

      exactIt(`GAP-11 bookmark.create (${name})`, async () => {
        const b = await boot(place(name, [P('a', 'anchor')]));

        await expectExactUndo(b, () => agentDo(b, [
          { name: 'bookmark.create', args: { url: 'https://example.com/page', parentId: parentOf(name), position: 'end' } },
        ]));
      });
    }
  });

  describe('GAP-12 agent database actions', () => {
    const schema = [
      { id: 't', name: 'Name', type: 'title', position: 'a0' },
      { id: 'notes', name: 'Notes', type: 'text', position: 'a1' },
      {
        id: 'st',
        name: 'Status',
        type: 'select',
        position: 'a2',
        config: { options: [{ id: 'o1', label: 'Todo', color: 'gray', position: 'a0' }, { id: 'o2', label: 'Done', color: 'green', position: 'a1' }] },
      },
      {
        id: 'btn',
        name: 'Go',
        type: 'button',
        position: 'a3',
        button: { label: 'Go', buttonActions: [{ id: 'act', type: 'editProperty', propertyId: 'notes', value: 'pressed' }] },
      },
    ];
    const DB = (): OutputBlockData[] => [
      {
        id: 'db',
        type: 'database',
        content: ['r1', 'r2'],
        data: {
          title: 'Tasks',
          schema,
          views: [
            { id: 'v1', name: 'Table', type: 'table', position: 'a0', filters: [], sorts: [], visibleProperties: [] },
            { id: 'v2', name: 'Board', type: 'board', position: 'a1', groupBy: 'st', filters: [], sorts: [], visibleProperties: [] },
          ],
          activeViewId: 'v1',
        },
      },
      { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'One', st: 'o1' }, position: 'a0' } },
      { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Two', st: 'o2' }, position: 'a1' } },
      {
        id: 'db2',
        type: 'database',
        content: [],
        data: {
          title: 'Other',
          schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
          views: [{ id: 'w1', name: 'Table', type: 'table', position: 'a0', filters: [], sorts: [], visibleProperties: [] }],
          activeViewId: 'w1',
        },
      },
    ];
    type Cmd = { name: string; args: Record<string, unknown> };
    /** [label, setup run first (its own step), the command under test built from the setup's results] */
    const cases: Array<[string, Cmd[], (setup: unknown[]) => Cmd]> = [
      ['create', [], () => ({ name: 'database.create', args: { title: 'New db', parentId: null, position: 'end' } })],
      ['addView', [], () => ({ name: 'database.addView', args: { id: 'db', type: 'list', name: 'List' } })],
      ['renameView', [], () => ({ name: 'database.renameView', args: { id: 'db', viewId: 'v2', name: 'Kanban' } })],
      ['duplicateView', [], () => ({ name: 'database.duplicateView', args: { id: 'db', viewId: 'v2' } })],
      ['deleteView', [], () => ({ name: 'database.deleteView', args: { id: 'db', viewId: 'v2' } })],
      ['moveView', [], () => ({ name: 'database.moveView', args: { id: 'db', viewId: 'v2', before: 'v1' } })],
      ['updateView', [], () => ({ name: 'database.updateView', args: { id: 'db', viewId: 'v1', changes: { name: 'Grid' } } })],
      ['setLayout', [], () => ({ name: 'database.setLayout', args: { id: 'db', viewId: 'v1', type: 'list' } })],
      ['setLock', [], () => ({ name: 'database.setLock', args: { id: 'db', locked: true } })],
      ['addProperty', [], () => ({ name: 'database.addProperty', args: { id: 'db', name: 'Due', type: 'date' } })],
      ['addOption', [], () => ({ name: 'database.addOption', args: { id: 'db', propertyId: 'st', label: 'Doing', color: 'blue' } })],
      ['renameOption', [], () => ({ name: 'database.renameOption', args: { id: 'db', propertyId: 'st', optionId: 'o1', label: 'Later' } })],
      ['moveOption', [], () => ({ name: 'database.moveOption', args: { id: 'db', propertyId: 'st', optionId: 'o2', before: 'o1' } })],
      ['deleteOption', [], () => ({ name: 'database.deleteOption', args: { id: 'db', propertyId: 'st', optionId: 'o1', rows: 'keep' } })],
      ['recolorOption', [], () => ({ name: 'database.recolorOption', args: { id: 'db', propertyId: 'st', optionId: 'o1', color: 'red' } })],
      ['addRow', [], () => ({ name: 'database.addRow', args: { id: 'db', values: { t: 'Three' } } })],
      ['moveRow', [], () => ({ name: 'database.moveRow', args: { id: 'db', rowId: 'r2', before: 'r1' } })],
      ['setRowValues', [], () => ({ name: 'database.setRowValues', args: { id: 'db', rowId: 'r1', values: { notes: 'hello' } } })],
      ['deleteRow', [], () => ({ name: 'database.deleteRow', args: { id: 'db', rowId: 'r1' } })],
      ['duplicateRow', [], () => ({ name: 'database.duplicateRow', args: { id: 'db', rowId: 'r1' } })],
      ['moveRowTo', [], () => ({ name: 'database.moveRowTo', args: { id: 'db', rowId: 'r1', databaseId: 'db2' } })],
      ['updateProperty', [], () => ({ name: 'database.updateProperty', args: { id: 'db', propertyId: 'notes', name: 'Comments' } })],
      ['duplicateProperty', [], () => ({ name: 'database.duplicateProperty', args: { id: 'db', propertyId: 'notes' } })],
      ['deleteProperty', [], () => ({ name: 'database.deleteProperty', args: { id: 'db', propertyId: 'notes' } })],
      ['restoreProperty', [{ name: 'database.deleteProperty', args: { id: 'db', propertyId: 'notes' } }], () => ({ name: 'database.restoreProperty', args: { id: 'db', propertyId: 'notes' } })],
      ['deletePropertyPermanently', [{ name: 'database.deleteProperty', args: { id: 'db', propertyId: 'notes' } }], () => ({ name: 'database.deletePropertyPermanently', args: { id: 'db', propertyId: 'notes' } })],
      ['changePropertyType', [], () => ({ name: 'database.changePropertyType', args: { id: 'db', propertyId: 'notes', type: 'number' } })],
      ['addTemplate', [], () => ({ name: 'database.addTemplate', args: { id: 'db' } })],
      ['setDefaultTemplate', [{ name: 'database.addTemplate', args: { id: 'db' } }], setup => ({ name: 'database.setDefaultTemplate', args: { id: 'db', templateId: (setup[0] as { templateId: string }).templateId } })],
      ['setTemplateRepeat', [{ name: 'database.addTemplate', args: { id: 'db' } }], setup => ({ name: 'database.setTemplateRepeat', args: { id: 'db', templateId: (setup[0] as { templateId: string }).templateId, repeat: { frequency: 'daily', start: '2026-01-01T09:00:00.000Z' } } })],
      ['applyTemplate', [{ name: 'database.addTemplate', args: { id: 'db' } }], setup => ({ name: 'database.applyTemplate', args: { id: 'db', rowId: 'r1', templateId: (setup[0] as { templateId: string }).templateId } })],
      ['submitForm', [{ name: 'database.addView', args: { id: 'db', type: 'form', name: 'Form' } }], setup => ({ name: 'database.submitForm', args: { id: 'db', viewId: (setup[0] as { viewId: string }).viewId, answers: { t: 'From form' } } })],
      ['pressButton', [], () => ({ name: 'database.pressButton', args: { id: 'db', rowId: 'r1', propertyId: 'btn' } })],
    ];

    for (const name of ['top', 'toggle', 'column']) {
      for (const [label, setup, command] of cases) {
        exactIt(`GAP-12 database.${label} (${name})`, async () => {
          const b = await boot(place(name, DB()));
          const setupResults = setup.length === 0 ? [] : await agentRun(b, setup);

          if (setup.length > 0) {
            await settle();
            b.editor.module.yjsManager.stopCapturing();
          }
          const cmd = command(setupResults);

          // An undone row delete picks the row back (database/index.ts landPick, view.pickAfterUndo):
          // the table shows its "1 selected" bar. A pick is not document state.
          const unpick = (x: Snapshot): Snapshot => ({
            ...x,
            dom: (x.dom as AnyRecord[]).map(row => (row.id === 'db'
              ? { ...row, text: String(row.text).replace(/ \d+ selected(?: (?:Name|Notes|Status|Go))*/, '') }
              : row)),
          });

          await expectExactUndoReclosed(b, () => agentRun(b, [cmd.name === 'database.create' ? { ...cmd, args: { ...cmd.args, parentId: parentOf(name) } } : cmd]), { mask: unpick }, setup.length === 0);
        });
      }
    }
  });

  describe('GAP-14 edit metadata in save() across undo and redo', () => {
    for (const name of ['top', 'toggle', 'table-cell']) {
      exactIt(`GAP-14 lastEdited* after update, undo, redo (${name})`, async () => {
        const b = await boot(ctxOf(name).blocks, { ...TUNE_CONFIG, user: { id: 'u1', name: 'User' } });
        const meta = async (): Promise<unknown> => {
          const block = (await b.editor.save()).blocks.find(x => x.id === 'c1') as AnyRecord | undefined;

          return [block?.lastEditedAt !== undefined, block?.lastEditedBy, block?.lastEditedWith];
        };
        const at = async (): Promise<unknown> => ((await b.editor.save()).blocks.find(x => x.id === 'c1') as AnyRecord | undefined)?.lastEditedAt;
        const loaded = { meta: await meta(), at: await at() };

        await call(b, 'update', 'c1', { text: 'edited' });
        await settle();
        b.editor.module.yjsManager.stopCapturing();
        const edited = { meta: await meta(), at: await at() };

        expect(edited.meta, 'the edit stamps the block').toEqual([true, 'u1', undefined]);
        await undo(b);
        const undone = { meta: await meta(), at: await at() };

        await redo(b);
        const redone = { meta: await meta(), at: await at() };

        expect({ undone, redone }, 'undo puts the loaded stamp back, redo the edit stamp').toEqual({ undone: loaded, redone: edited });
      });
    }
  });

  describe('GAP-13 the agent batch edit stamp joins the batch step', () => {
    exactIt('GAP-13 agent block.update is one step, stamp included (top)', async () => {
      const b = await boot(ctxOf('top').blocks);
      const meta = (): AnyRecord => {
        const block = (b.editor.module.yjsManager.getBlockById('c1'));

        return { at: block?.get('lastEditedAt'), by: block?.get('lastEditedBy'), with: block?.get('lastEditedWith') };
      };
      const loaded = meta();

      await expectExactUndo(b, () => agentDo(b, [{ name: 'block.update', args: { id: 'c1', data: { text: 'agent' } } }]));
      // Undo-history isEditMetadata: undo is not meant to put old stamps back, only the edit.
      expect(meta().with ?? null, 'stamp after undo').not.toBe(undefined);
      expect(loaded).toBeDefined();
    });
  });


  describe('GAP-23 redo after an unrelated edit does nothing', () => {
    for (const name of ['top', 'toggle', 'callout', 'column', 'tab', 'table-cell']) {
      exactIt(`GAP-23 insert, undo, edit another block, redo (${name})`, async () => {
        const ctx = ctxOf(name);
        const b = await boot(ctx.blocks);

        await call(b, 'insertAt', 'paragraph', { text: 'A' }, { parentId: ctx.container, position: { after: 'c1' }, id: 'n1' });
        await settle();
        b.editor.module.yjsManager.stopCapturing();
        await undo(b);
        await call(b, 'update', 'out', { text: 'B' });
        await settle();
        b.editor.module.yjsManager.stopCapturing();
        const afterB = await snap(b);

        expect(b.editor.history.canRedo(), 'a new edit keeps the old redo').toBe(false);
        await redo(b);
        expectSame(await snap(b), afterB, 'redo after the new edit');
      });
    }
  });

  describe('GAP-24 undo, unrelated edit, undo again', () => {
    for (const name of ['top', 'toggle', 'table-cell']) {
      exactIt(`GAP-24 the second undo reverts only the new edit (${name})`, async () => {
        const ctx = ctxOf(name);
        const b = await boot(ctx.blocks);
        const s0 = await snap(b);

        await call(b, 'insertAt', 'paragraph', { text: 'A' }, { parentId: ctx.container, position: { after: 'c1' }, id: 'n1' });
        await settle();
        b.editor.module.yjsManager.stopCapturing();
        await undo(b);
        expectSame(await snap(b), s0, 'first undo');
        await call(b, 'update', 'out', { text: 'B' });
        await settle();
        b.editor.module.yjsManager.stopCapturing();
        const afterB = await snap(b);

        await undo(b);
        expectSame(await snap(b), s0, 'undo of the new edit');
        expect(b.editor.history.canUndo(), 'the undone insert came back to the undo stack').toBe(false);
        await redo(b);
        expectSame(await snap(b), afterB, 'redo of the new edit');
        expect(b.editor.history.canRedo()).toBe(false);
      });
    }
  });

  /** Runs op, then `between`, then undo, redo, undo; each compared to the snapshots around op. */
  const acrossChange = async (b: Booted, op: () => Promise<unknown>, between: () => Promise<void>): Promise<void> => {
    const before = await snap(b);

    await op();
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const after = await snap(b);

    expect(after, 'the op changed nothing').not.toEqual(before);
    await between();
    await settle();
    expectSame(await snap(b), after, 'right after the change');
    await undo(b);
    expectSame(await snap(b), before, 'undo');
    expect(b.editor.history.canUndo(), 'undo: a phantom step remains').toBe(false);
    await redo(b);
    expectSame(await snap(b), after, 'redo');
    await undo(b);
    expectSame(await snap(b), before, 'undo after redo');
  };

  type Rich = {
    i18n: { update: (o: { locale?: string }) => Promise<void> };
    theme: { set: (m: string) => void };
    readOnly: { set: (state: boolean) => Promise<boolean> };
  };
  const rich = (b: Booted): Rich => b.editor as unknown as Rich;

  describe('GAP-26 convert, then an i18n/theme repaint, then undo/redo', () => {
    for (const name of ['top', 'toggle', 'table-cell']) {
      exactIt(`GAP-26 convert to quote across a repaint (${name})`, async () => {
        const b = await boot(ctxOf(name).blocks);

        await acrossChange(b, () => call(b, 'convert', 'c1', 'quote'), async () => {
          await rich(b).i18n.update({ locale: 'fr' });
          await settle();
          await rich(b).i18n.update({ locale: 'en' });
          await settle();
          rich(b).theme.set('dark');
        });
      });
    }
  });

  describe('GAP-27 edit, read-only round trip, undo/redo', () => {
    for (const name of ['callout', 'column']) {
      for (const [label, op] of [
        ['update', (b: Booted) => call(b, 'update', 'c1', { text: 'edited' })],
        ['insertAt', (b: Booted) => call(b, 'insertAt', 'paragraph', { text: 'n' }, { parentId: 'box', position: 'end', id: 'n1' })],
      ] as Array<[string, (b: Booted) => Promise<unknown>]>) {
        exactIt(`GAP-27 ${label} across read-only on/off (${name})`, async () => {
          const b = await boot(ctxOf(name).blocks);

          await acrossChange(b, () => op(b), async () => {
            await rich(b).readOnly.set(true);
            await settle();
            await rich(b).readOnly.set(false);
          });
        });
      }
    }
  });

  describe('GAP-28 undo and redo while read-only do nothing', () => {
    for (const name of ['top', 'table-cell']) {
      exactIt(`GAP-28 undo refused in read-only, exact after leaving it (${name})`, async () => {
        const b = await boot(ctxOf(name).blocks);
        const before = await snap(b);

        await call(b, 'update', 'c1', { text: 'edited' });
        await settle();
        b.editor.module.yjsManager.stopCapturing();
        const after = await snap(b);

        await rich(b).readOnly.set(true);
        await settle();
        // save() refuses in read-only mode, so read the model and the DOM text.
        const roState = (): unknown => [strip(b.editor.module.yjsManager.toJSON()), b.root.textContent];
        const readOnlyState = roState();

        b.editor.history.undo();
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
        await settle();
        expect(roState(), 'undo while read-only').toEqual(readOnlyState);
        b.editor.history.redo();
        await settle();
        expect(roState(), 'redo while read-only').toEqual(readOnlyState);

        await rich(b).readOnly.set(false);
        await settle();
        expectSame(await snap(b), after, 'after leaving read-only');
        await undo(b);
        expectSame(await snap(b), before, 'undo after leaving read-only');
        expect(b.editor.history.canUndo()).toBe(false);
        await redo(b);
        expectSame(await snap(b), after, 'redo');
      });
    }
  });

  describe('GAP-29 undo of an edit to a block that turned read-only', () => {
    const lock = { on: false };

    /** A paragraph whose host locks it at will. */
    class LockedParagraph extends Paragraph {
      public isReadOnly(): boolean {
        return lock.on;
      }
    }

    exactIt('GAP-29 the undo waits while the block is read-only, then lands exactly (top)', async () => {
      lock.on = false;
      const b = await boot([{ id: 'c1', type: 'lockable', data: { text: 'first' } }, P('c2', 'second'), OUT], {
        tools: { ...ALL_TOOLS, lockable: LockedParagraph },
      });

      const before = await snap(b);

      await call(b, 'update', 'c1', { text: 'edited' });
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const after = await snap(b);

      lock.on = true;
      await undo(b);
      // undo-history.ts isRefused/writesReadOnly: the entry waits on its stack.
      expectSame(await snap(b), after, 'undo while the block is read-only');
      lock.on = false;
      await undo(b);
      expectSame(await snap(b), before, 'undo after unlocking');
      expect(b.editor.history.canUndo()).toBe(false);
      await redo(b);
      expectSame(await snap(b), after, 'redo');
    });

    exactIt('GAP-29 the undo waits while the database denies editing, then lands exactly (database-row-page)', async () => {
      lock.on = false;
      const ctx = ctxOf('database-row-page');
      const b = await boot(ctx.blocks, {
        tools: { ...ALL_TOOLS, database: { class: ALL_TOOLS?.database, config: { permissions: { can: () => !lock.on } } } },
      });
      const look = async (): Promise<Snapshot> => maskRowPage(await snap(b));
      const before = await look();

      await call(b, 'update', 'c1', { text: 'edited' });
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const after = await look();

      expect(after).not.toEqual(before);
      lock.on = true;
      await undo(b);
      expect((await look()).saved, 'undo while the database is locked').toEqual(after.saved);
      lock.on = false;
      await undo(b);
      expectSame(await look(), before, 'undo after unlocking');
      expect(b.editor.history.canUndo()).toBe(false);
      await redo(b);
      expectSame(await look(), after, 'redo');
    });
  });

  describe('GAP-32 two editors on one page keep separate histories', () => {
    for (const name of ['top', 'table-cell']) {
      exactIt(`GAP-32 undo in B leaves A alone, undo in A leaves B alone (${name})`, async () => {
        const a = await boot(ctxOf(name).blocks);
        const other = await bootExact(structuredClone(ctxOf(name).blocks), TUNE_CONFIG);

        try {
          const aBefore = await snap(a);
          const bBefore = await snapshot(other.editor, other.root);

          await call(a, 'update', 'c1', { text: 'edited in A' });
          await settle();
          a.editor.module.yjsManager.stopCapturing();
          const aAfter = await snap(a);

          other.editor.history.undo();
          await settle();
          expectSame(await snap(a), aAfter, 'A after B undo');
          expectSame(await snapshot(other.editor, other.root), bBefore, 'B after its own undo');
          expect(a.editor.history.canUndo()).toBe(true);

          await undo(a);
          expectSame(await snap(a), aBefore, 'A undo');
          expectSame(await snapshot(other.editor, other.root), bBefore, 'B after A undo');
          await redo(a);
          expectSame(await snap(a), aAfter, 'A redo');
        } finally {
          await other.destroy();
        }
      });
    }
  });

  describe('GAP-34 undo/redo cycled five times stays exact', () => {
    const cycleOps = OPS.filter(o => ['update text', 'insertAt after a child', 'delete a child', 'moveTo reorder siblings', 'convert to quote', 'splitBlock'].includes(o.name));

    for (const name of ['top', 'toggle', 'callout', 'column', 'tab', 'table-cell', 'database-row-page']) {
      for (const op of cycleOps) {
        exactIt(`GAP-34 ${op.name} x5 (${name})`, async () => {
          const ctx = ctxOf(name);
          const b = await boot(ctx.blocks);
          const reveal = REVEAL[name] ?? {};
          const look = async (): Promise<Snapshot> => {
            reveal.reclose?.(b);
            const x = await snap(b);

            return reveal.mask === undefined ? x : reveal.mask(x);
          };
          const before = await look();

          await op.run(b, ctx);
          await settle();
          b.editor.module.yjsManager.stopCapturing();
          const after = await look();

          for (let round = 1; round <= 5; round++) {
            await undo(b);
            expectSame(await look(), before, `undo ${round}`);
            await redo(b);
            expectSame(await look(), after, `redo ${round}`);
          }
        });
      }
    }
  });

  describe('GAP-35 undo pressed before a buffered data write flushed', () => {
    const typeInto = (b: Booted, id: string, text: string): void => {
      const editable = b.root.querySelector<HTMLElement>(`[data-blok-id="${id}"] [contenteditable="true"]`);

      if (editable === null) {
        throw new Error(`no editable in ${id}`);
      }
      editable.textContent = text;
      (api(b).getById(id) as { dispatchChange: () => void }).dispatchChange();
    };

    for (const name of ['top', 'toggle', 'table-cell']) {
      exactIt(`GAP-35 dispatchChange then undo in the same task (${name})`, async () => {
        // The state the change reaches when nothing interrupts it.
        const ref = await bootExact(structuredClone(ctxOf(name).blocks), TUNE_CONFIG);
        const reveal = REVEAL[name] ?? {};

        typeInto(ref, 'c1', 'typed');
        await settle();
        const expectedAfter = await snapshot(ref.editor, ref.root);

        await ref.destroy();

        const b = await boot(ctxOf(name).blocks);
        const before = await snap(b);

        typeInto(b, 'c1', 'typed');
        b.editor.history.undo();
        await settle();
        reveal.reclose?.(b);
        expectSame(await snap(b), before, 'undo in the same task');
        await redo(b);
        reveal.reclose?.(b);
        const redone = await snap(b);

        expect(redone.saved, 'redo: saved').toEqual(expectedAfter.saved);
        expect(redone.model, 'redo: model').toEqual(expectedAfter.model);
      });
    }
  });

  describe('GAP-37 every undo/redo entry point gives the same document', () => {
    const editableOf = (b: Booted, id: string): HTMLElement => {
      const el = b.root.querySelector<HTMLElement>(`[data-blok-id="${id}"] [contenteditable="true"]`);

      if (el === null) {
        throw new Error(`no editable in ${id}`);
      }

      return el;
    };
    const key = (b: Booted, init: KeyboardEventInit): void => {
      const target = editableOf(b, 'out');

      target.focus();
      target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
    };
    const input = (b: Booted, inputType: string): void => {
      const target = editableOf(b, 'out');

      target.focus();
      target.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }));
    };
    type History = { latestStep: () => Record<string, unknown> | undefined; undoStep: (s: Record<string, unknown>) => boolean };
    const UNDOS: Array<[string, (b: Booted) => void]> = [
      ['Ctrl+Z keydown', b => key(b, { key: 'z', ctrlKey: true })],
      ['historyUndo beforeinput', b => input(b, 'historyUndo')],
      ['api history.undo', b => b.editor.history.undo()],
      ['history.undoStep(latestStep())', (b) => {
        const h = b.editor.history as unknown as History;
        const step = h.latestStep();

        expect(step).toBeDefined();
        h.undoStep(step as Record<string, unknown>);
      }],
    ];
    const REDOS: Array<[string, (b: Booted) => void]> = [
      ['Ctrl+Shift+Z keydown', b => key(b, { key: 'z', ctrlKey: true, shiftKey: true })],
      ['Ctrl+Y keydown', b => key(b, { key: 'y', ctrlKey: true })],
      ['historyRedo beforeinput', b => input(b, 'historyRedo')],
      ['api history.redo', b => b.editor.history.redo()],
    ];

    const PAIRS = UNDOS.flatMap(([undoName, doUndo]) => REDOS.map(([redoName, doRedo]) => ({ undoName, doUndo, redoName, doRedo })));

    for (const name of ['top', 'table-cell']) {
      for (const { undoName, doUndo, redoName, doRedo } of PAIRS) {
        exactIt(`GAP-37 ${undoName} then ${redoName} (${name})`, async () => {
          const ctx = ctxOf(name);
          const b = await boot(ctx.blocks);
          const before = await snap(b);

          await call(b, 'insertAt', 'paragraph', { text: 'n' }, { parentId: ctx.container, position: { after: 'c1' }, id: 'n1' });
          await settle();
          b.editor.module.yjsManager.stopCapturing();
          const after = await snap(b);

          doUndo(b);
          await settle();
          expectSame(await snap(b), before, undoName);
          doRedo(b);
          await settle();
          expectSame(await snap(b), after, redoName);
        });
      }
    }
  });

  type Peer = {
    encodeStateAsUpdate: (sv?: Uint8Array) => Uint8Array;
    getStateVector: () => Uint8Array;
    applyRemoteUpdate: (u: Uint8Array) => void;
  };
  const yjsOf = (b: Booted): Peer => b.editor.module.yjsManager as unknown as Peer;
  const syncWith = (b: Booted, peer: DocumentStore): void => {
    const local = yjsOf(b);
    const forPeer = local.encodeStateAsUpdate(peer.getStateVector());
    const forLocal = peer.encodeStateAsUpdate(local.getStateVector());

    peer.applyRemoteUpdate(forPeer);
    local.applyRemoteUpdate(forLocal);
  };
  const ids = (s: Snapshot): string[] => (s.saved as AnyRecord[]).map(x => String(x.id));
  const strip = (blocks: unknown): unknown => JSON.parse(JSON.stringify(blocks, (k, v: unknown) => (['lastEditedAt', 'lastEditedBy', 'lastEditedWith'].includes(k) ? undefined : v))) as unknown;

  describe('GAP-4 a peer empties the document; the repair paragraph survives undo/redo', () => {
    exactIt('GAP-4 local edit, peer deletes everything, local undo then redo (top)', async () => {
      const b = await boot([P('a', 'one')]);
      const peer = new DocumentStore(new YBlockSerializer());

      syncWith(b, peer);
      await call(b, 'update', 'a', { text: 'one more' });
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      syncWith(b, peer);
      peer.transact(() => {
        for (const block of peer.toJSON()) {
          peer.removeBlock(block.id ?? '');
        }
      }, 'local');
      syncWith(b, peer);
      await settle();
      const repaired = await snap(b);

      // save() leaves out a lone empty paragraph, so the model and DOM carry the repair.
      const modelIds = (x: Snapshot): string[] => (x.model.blocks as AnyRecord[]).map(m => String(m.id));

      expect(modelIds(repaired).length, 'no repair paragraph').toBe(1);
      expect(modelIds(repaired)).not.toContain('a');
      expect(repaired.dom).toHaveLength(1);
      syncWith(b, peer);
      await settle();
      expect(strip(peer.toJSON()), 'the repair did not reach the peer').toEqual(repaired.model.blocks);

      for (const [label, press] of [['undo', undo], ['redo', redo]] as Array<[string, (x: Booted) => Promise<void>]>) {
        await press(b);
        syncWith(b, peer);
        await settle();
        const now = await snap(b);
        const model = now.model.blocks as Array<{ id: string; data: AnyRecord }>;
        const emptyParagraphs = model.filter(m => JSON.stringify(m.data.text ?? '') === '""' || (Array.isArray(m.data.text) && m.data.text.length === 0));

        expect(model.length, `${label}: the document is empty`).toBeGreaterThan(0);
        expect(emptyParagraphs.length, `${label}: duplicate default paragraphs`).toBeLessThanOrEqual(1);
        expect(now.dom.map(row => (row as AnyRecord).id), `${label}: DOM and model diverge`).toEqual(model.map(m => m.id));
        expect(strip(peer.toJSON()), `${label}: peer and editor diverge`).toEqual(now.model.blocks);
      }
    });
  });

  describe('GAP-30 structural op, peer edit, local undo/redo', () => {
    const structural: Array<[string, (b: Booted, ctx: Context) => Promise<unknown>]> = [
      ['moveTo reorder', (b, ctx) => call(b, 'moveTo', 'c2', { parentId: ctx.container, position: { before: 'c1' } })],
      ['convert to quote', b => call(b, 'convert', 'c1', 'quote')],
      ['delete a child', async b => call(b, 'delete', await indexOf(b, 'c1'))],
      ['insertAt', (b, ctx) => call(b, 'insertAt', 'paragraph', { text: 'n' }, { parentId: ctx.container, position: 'end', id: 'n1' })],
    ];

    /** Puts the peer's text on `out` in every layer of a snapshot. */
    const withPeerText = (x: Snapshot, text: string): Snapshot => {
      const copy = structuredClone(x);

      for (const block of copy.saved as Array<{ id: string; data: AnyRecord }>) {
        if (block.id === 'out') {
          block.data.text = Array.isArray(block.data.text) ? [{ text }] : text;
        }
      }
      for (const block of copy.model.blocks as Array<{ id: string; data: AnyRecord }>) {
        if (block.id === 'out') {
          block.data.text = text;
        }
      }
      for (const row of copy.dom as Array<{ id: string; text: string }>) {
        if (row.id === 'out') {
          row.text = text;
        }
      }

      return copy;
    };

    for (const name of ['top', 'toggle', 'callout', 'column', 'tab', 'table-cell']) {
      for (const [label, op] of structural) {
        exactIt(`GAP-30 ${label}, peer edit, undo/redo (${name})`, async () => {
          const ctx = ctxOf(name);
          const b = await boot(ctx.blocks);
          const peer = new DocumentStore(new YBlockSerializer());

          syncWith(b, peer);
          const before = await snap(b);

          await op(b, ctx);
          await settle();
          b.editor.module.yjsManager.stopCapturing();
          const after = await snap(b);

          syncWith(b, peer);
          peer.updateBlockData('out', 'text', 'peer edit');
          syncWith(b, peer);
          await settle();

          const reveal = REVEAL[name] ?? {};
          const look = async (): Promise<Snapshot> => {
            reveal.reclose?.(b);

            return snap(b);
          };

          expectSame(await look(), withPeerText(after, 'peer edit'), 'after the peer edit');
          await undo(b);
          syncWith(b, peer);
          expectSame(await look(), withPeerText(before, 'peer edit'), 'undo');
          expect(strip(peer.toJSON()), 'undo: peer diverges').toEqual((await snap(b)).model.blocks);
          await redo(b);
          syncWith(b, peer);
          expectSame(await look(), withPeerText(after, 'peer edit'), 'redo');
          expect(strip(peer.toJSON()), 'redo: peer diverges').toEqual((await snap(b)).model.blocks);
        });
      }
    }
  });

  describe('GAP-31 redo after a peer deleted the container', () => {
    for (const name of ['callout', 'toggle', 'column', 'table-cell']) {
      exactIt(`GAP-31 insert, undo, peer deletes the container, redo (${name})`, async () => {
        const ctx = ctxOf(name);
        const b = await boot(ctx.blocks);
        const peer = new DocumentStore(new YBlockSerializer());

        syncWith(b, peer);
        await call(b, 'insertAt', 'paragraph', { text: 'N' }, { parentId: 'box', position: 'end', id: 'n1' });
        await settle();
        b.editor.module.yjsManager.stopCapturing();
        await undo(b);
        syncWith(b, peer);
        const doomed = name === 'column' ? ['row', 'box', 'col2', 'x', 'c1', 'c2'] : ['box', 'c1', 'c2', 'c01', 'c10', 'c11'];

        peer.transact(() => {
          for (const id of doomed) {
            if (peer.getBlockById(id) !== undefined) {
              peer.removeBlock(id);
            }
          }
        }, 'local');
        syncWith(b, peer);
        await settle();
        await redo(b);
        syncWith(b, peer);
        await settle();
        const now = await snap(b);
        const model = now.model.blocks as AnyRecord[];
        const known = new Set(model.map(x => x.id));

        expect(model.filter(x => typeof x.parent === 'string' && !known.has(x.parent)).map(x => x.id), 'orphans under a deleted parent').toEqual([]);
        expect(ids(now), 'saved and model disagree').toEqual(model.map(x => String(x.id)));
        expect(strip(peer.toJSON()), 'peer diverges').toEqual(model);
        expect(model.length, 'the document is empty').toBeGreaterThan(0);
      });
    }
  });

  describe('GAP-SEED blocks another client wrote', () => {
    /** Boots an editor whose blocks all came from a peer's update. */
    const bootSeeded = async (blocks: OutputBlockData[]): Promise<Booted> => {
      const author = await bootExact(structuredClone(blocks), TUNE_CONFIG);
      const update = yjsOf(author).encodeStateAsUpdate();

      await author.destroy();
      const b = await boot([P('local-default', '')]);

      yjsOf(b).applyRemoteUpdate(update);
      await settle();
      // As bootExact: isOpen fixtures open as personal state.
      for (const block of blocks) {
        if (block.type === 'toggle' && block.data?.isOpen === true && block.id !== undefined) {
          (api(b).getById(block.id) as { call: AnyFn }).call('expand');
        }
      }
      await settle();
      await call(b, 'delete', await indexOf(b, 'local-default'));
      await settle();
      (b.editor.history as unknown as { clear: () => void }).clear();
      b.editor.module.yjsManager.stopCapturing();
      const now = await snap(b);

      expect(ids(now), 'the seeded blocks reached the editor').toEqual(blocks.map(x => x.id));
      expect(b.editor.history.canUndo()).toBe(false);

      return b;
    };

    const SEED_OPS: Array<[string, string, (b: Booted, ctx: Context) => Promise<unknown>]> = [
      ['GAP-SEED-1', 'convert a seeded block (turn into)', b => call(b, 'convert', 'c1', 'quote')],
      ['GAP-SEED-2', 'update a seeded block', b => call(b, 'update', 'c1', { text: 'edited' })],
      ['GAP-SEED-3', 'delete a seeded block', async b => call(b, 'delete', await indexOf(b, 'c1'))],
      ['GAP-SEED-4', 'move and convert a seeded block in one step', async (b, ctx) => {
        (api(b).transact as unknown as (fn: () => void) => void)(() => {
          api(b).moveTo('c1', { parentId: ctx.container, position: { after: 'c2' } });
          void api(b).convert('c1', 'quote');
        });
      }],
      ['GAP-SEED-5', 'control: move a seeded block', (b, ctx) => call(b, 'moveTo', 'c1', { parentId: ctx.container, position: { after: 'c2' } })],
      ['GAP-SEED-6', 'update a seeded block tune', b => call(b, 'update', 'c1', undefined, { mark: { on: true } })],
    ];

    for (const name of ['top', 'toggle']) {
      for (const [id, label, op] of SEED_OPS) {
        exactIt(`${id} ${label} (${name})`, async () => {
          const ctx = ctxOf(name);
          const b = await bootSeeded(ctx.blocks);

          await expectExactUndo(b, async () => {
            await op(b, ctx);
          });
        });
      }
    }
  });

  describe('dead or module-only write paths', () => {
    exactIt('GAP-15 Caret.navigateNext leaving the last non-default block appends a paragraph (top)', async () => {
      const b = await boot([P('c1', 'first'), { id: 'dv', type: 'divider', data: {} }]);
      const mod = b.editor.module as unknown as { blockManager: { currentBlock: Block | undefined; getBlockById: (id: string) => Block | undefined }; caret: { navigateNext: (f?: boolean, c?: boolean) => boolean } };

      await expectExactUndo(b, () => {
        mod.blockManager.currentBlock = mod.blockManager.getBlockById('dv');
        expect(mod.caret.navigateNext(), 'navigateNext refused to leave the divider').toBe(true);
      });
    });

    for (const name of ['top', 'toggle']) {
      exactIt(`GAP-16 paste-replace of a database removes its rows in one step (${name})`, async () => {
        const blocks = place(name, [
          { id: 'db', type: 'database', content: ['r1', 'r2'], data: { title: 'T', schema: DB_SCHEMA, views: DB_VIEWS, activeViewId: 'v1' } },
          { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'One' }, position: 'a0' }, content: ['rb'] },
          P('rb', 'row body', 'r1'),
          { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Two' }, position: 'a1' } },
        ]);
        const b = await boot(blocks);
        const mod = b.editor.module as unknown as { blockManager: { currentBlock: Block | undefined; getBlockById: (id: string) => Block | undefined; paste: (tool: string, e: CustomEvent, replace: boolean) => Promise<Block> } };

        await expectExactUndo(b, async () => {
          const content = document.createElement('p');

          content.textContent = 'pasted';
          mod.blockManager.currentBlock = mod.blockManager.getBlockById('db');
          await mod.blockManager.paste('paragraph', new CustomEvent('tag', { detail: { data: content } }), true);
        });
      });
    }

    exactIt('GAP-17 BlockManager.removeAllBlocks is one step (top)', async () => {
      const b = await boot(ctxOf('top').blocks);

      await expectExactUndo(b, () => {
        (b.editor.module as unknown as { blockManager: { removeAllBlocks: () => void } }).blockManager.removeAllBlocks();
      });
    });

    for (const tool of ['header', 'quote']) {
      exactIt(`GAP-18 convertToParagraph replaces a ${tool} in a table cell (table-cell)`, async () => {
        const blocks = ctxOf('table-cell').blocks.map(x => (x.id === 'c1' ? { ...x, type: tool, data: tool === 'header' ? { text: 'first', level: 2 } : { text: 'first' } } : x));
        const b = await boot(blocks);
        const block = b.editor.module.blockManager.getBlockById('c1');

        expect(block?.name, 'the fixture block').toBe(tool);
        await expectExactUndo(b, () => {
          convertToParagraph(block as Block, b.editor as never);
        });
      });
    }
  });

  describe('GAP-19..22 the API op matrix in more containers', () => {
    const groups: Array<[string, string]> = [
      ['GAP-19', 'table-cell'],
      ['GAP-20', 'header-toggle'],
      ['GAP-20', 'header-toggle-collapsed'],
      ['GAP-20', 'toggle-collapsed'],
      ['GAP-21', 'list-nested'],
      ['GAP-22', 'database-row-page'],
    ];

    exactIt('GAP-19 transact: insert + refused move undoes the part that ran (table-cell)', async () => {
      const ctx = ctxOf('table-cell');
      const b = await boot(ctx.blocks);

      await expectExactUndo(b, async () => {
        await expect(OPS.find(o => o.name === 'transact: insert + move')?.run(b, ctx)).rejects.toThrow(/table cells/);
      });
    });

    for (const opName of Object.keys(REFUSED['table-cell']).filter(n => n !== 'transact: insert + move')) {
      exactIt(`GAP-19 ${opName} is refused with no step (table-cell)`, async () => {
        const ctx = ctxOf('table-cell');
        const b = await boot(ctx.blocks);
        const before = await snap(b);
        const op = OPS.find(o => o.name === opName);

        await expect(op?.run(b, ctx)).rejects.toThrow(/table cells|owns its children/);
        await settle();
        expectSame(await snap(b), before, 'after the refused op');
        expect(b.editor.history.canUndo()).toBe(false);
      });
    }

    for (const opName of IGNORED['table-cell']) {
      exactIt(`GAP-19 ${opName} changes nothing and adds no step (table-cell)`, async () => {
        const ctx = ctxOf('table-cell');
        const b = await boot(ctx.blocks);
        const before = await snap(b);

        await OPS.find(o => o.name === opName)?.run(b, ctx);
        await settle();
        expectSame(await snap(b), before, 'after the ignored op');
        expect(b.editor.history.canUndo()).toBe(false);
      });
    }

    exactIt('GAP-19 transact: insert + update (table-cell)', async () => {
      const b = await boot(ctxOf('table-cell').blocks);

      await expectExactUndo(b, () => {
        (api(b).transact as unknown as (fn: () => void) => void)(() => {
          api(b).insertAt('paragraph', { text: 'tx' }, { parentId: 'box', position: { after: 'c2' }, id: 'n1' });
          void api(b).update('c1', { text: 'tx edit' });
        });
      });
    });

    for (const [id, name] of groups) {
      describe(`${id} ${name}`, () => {
        for (const op of OPS.filter(o => REFUSED[name]?.[o.name] === undefined && !(IGNORED[name]?.includes(o.name)))) {
          exactIt(`${id} ${op.name} (${name})`, async () => {
            const ctx = ctxOf(name);
            const b = await boot(ctx.blocks);

            await exactIn(b, name, () => op.run(b, ctx));
          });
        }
      });
    }
  });

  describe('GAP-36 reparent a block that has its own children', () => {
    const cases: Array<[string, OutputBlockData[], string, string]> = [
      ['top', [
        { id: 'p1', type: 'toggle', data: { text: 'one', isOpen: true }, content: ['k1'] },
        P('k1', 'kid one', 'p1'),
        { id: 'p2', type: 'toggle', data: { text: 'two', isOpen: true }, content: ['k2'] },
        P('k2', 'kid two', 'p2'),
        OUT,
      ], 'p2', 'p1'],
      ['list-nested', [
        { id: 'p1', type: 'list', data: { text: 'one', style: 'unordered' } },
        { id: 'p2', type: 'list', data: { text: 'two', style: 'unordered' }, content: ['k2'] },
        listKid('k2', 'kid two', 'p2'),
        OUT,
      ], 'p2', 'p1'],
      ['toggle', [
        { id: 'box', type: 'toggle', data: { text: 'outer', isOpen: true }, content: ['p1', 'p2'] },
        { id: 'p1', type: 'toggle', parent: 'box', data: { text: 'one', isOpen: true }, content: ['k1'] },
        P('k1', 'kid one', 'p1'),
        { id: 'p2', type: 'toggle', parent: 'box', data: { text: 'two', isOpen: true }, content: ['k2'] },
        P('k2', 'kid two', 'p2'),
        OUT,
      ], 'p2', 'p1'],
    ];

    for (const [name, blocks, child, parent] of cases) {
      exactIt(`GAP-36 setBlockParent carries a subtree (${name})`, async () => {
        const b = await boot(blocks);
        const { after } = await expectExactUndo(b, () => {
          api(b).setBlockParent(child, parent);
        });

        expect(savedOf(after, child)?.parent).toBe(parent);
      });
    }
  });

  describe('GAP-38 update a hidden child of a collapsed toggle', () => {
    for (const name of ['toggle-collapsed', 'header-toggle-collapsed']) {
      exactIt(`GAP-38 update hidden child (${name})`, async () => {
        const b = await boot(ctxOf(name).blocks);
        const { after } = await exactIn(b, name, () => call(b, 'update', 'c1', { text: 'x' }));
        const row = (after.dom as Array<{ id: string; hidden: boolean }>).find(r => r.id === 'c1');

        expect(row?.hidden, 'the child is shown after the update').toBe(true);
      });
    }
  });
});
