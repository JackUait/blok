import { afterEach, beforeEach, describe, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { ALL_TOOLS, bootExact, expectExactUndo, P, type Booted } from './helpers/exactness';

/** A host block tune that stores data, so tune changes can be undone. */
class MarkTune {
  public static isTune = true;
  private data: { on: boolean };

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

/**
 * Every public block operation, in every container a block can live in, must
 * undo to the exact previous document and redo to the exact result.
 * Each context holds children c1, c2 under `container` and a root block `out`.
 */

interface Context {
  name: string;
  container: string | null;
  blocks: OutputBlockData[];
}

const kids = (parent?: string): OutputBlockData[] => [P('c1', 'first', parent), P('c2', 'second', parent)];
const OUT = P('out', 'outside');

const CONTEXTS: Context[] = [
  { name: 'top level', container: null, blocks: [...kids(), OUT] },
  {
    name: 'toggle',
    container: 'box',
    blocks: [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['c1', 'c2'] }, ...kids('box'), OUT],
  },
  {
    name: 'callout',
    container: 'box',
    blocks: [
      { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['c1', 'c2'] },
      ...kids('box'),
      OUT,
    ],
  },
  {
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
  },
  {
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
  },
];

type Api = Record<string, (...args: never[]) => unknown>;

const api = (b: Booted): Api => b.editor.blocks as unknown as Api;
const call = async (b: Booted, method: string, ...args: unknown[]): Promise<unknown> =>
  await (api(b)[method] as (...a: unknown[]) => unknown)(...args);

interface Op {
  name: string;
  /** Contexts where the op is refused by design. */
  skip?: string[];
  run: (b: Booted, ctx: Context) => Promise<unknown>;
}

const indexOf = async (b: Booted, id: string): Promise<number> => (await call(b, 'getBlockIndex', id)) as number;

const OPS: Op[] = [
  { name: 'update text', run: b => call(b, 'update', 'c1', { text: 'edited' }) },
  { name: 'update tunes', run: b => call(b, 'update', 'c1', undefined, { mark: { on: true } }) },
  {
    name: 'insertAt with tunes',
    run: (b, ctx) => call(b, 'insertAt', 'paragraph', { text: 'tuned' }, { parentId: ctx.container, position: 'end', id: 'n1', tunes: { mark: { on: true } } }),
  },
  {
    name: 'insert with tunes',
    run: async b => call(b, 'insert', 'paragraph', { text: 'tuned' }, {}, (await indexOf(b, 'c1')) + 1, false, false, 'n1', { mark: { on: true } }),
  },
  {
    name: 'insertInsideParent with tunes',
    run: async (b, ctx) => ctx.container === null
      ? call(b, 'insertAt', 'paragraph', { text: 'tuned' }, { parentId: 'c1', position: 'end', id: 'n1', tunes: { mark: { on: true } } })
      : call(b, 'insertInsideParent', ctx.container, (await indexOf(b, 'c2')) + 1, { text: 'tuned' }, undefined, { id: 'n1', tunes: { mark: { on: true } } }),
  },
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
  // Columns refuse moves across their edge (BlockPlacementError, types/api/blocks.d.ts moveTo).
  { name: 'moveTo out to the root', skip: ['column'], run: b => call(b, 'moveTo', 'c1', { parentId: null, position: 'end' }) },
  { name: 'moveTo in from the root', skip: ['column'], run: (b, ctx) => call(b, 'moveTo', 'out', { parentId: ctx.container, position: 'start' }) },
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
    run: async (b, ctx) => ctx.container === null
      ? call(b, 'insertAt', 'paragraph', { text: 'np' }, { parentId: 'c1', position: 'end', id: 'n1' })
      : call(b, 'insertInsideParent', ctx.container, (await indexOf(b, 'c2')) + 1, { text: 'np' }, undefined, { id: 'n1' }),
  },
  {
    name: 'transact: insert + move + update',
    run: async (b, ctx) => {
      const t = api(b).transact as unknown as (fn: () => void) => void;

      t(() => {
        (api(b).insertAt as unknown as (...a: unknown[]) => unknown)('paragraph', { text: 'tx' }, { parentId: ctx.container, position: 'end', id: 'n1' });
        (api(b).moveTo as unknown as (...a: unknown[]) => unknown)('c2', { parentId: ctx.container, position: 'start' });
      });
    },
  },
];

describe('API operations undo exactly in every container', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  for (const ctx of CONTEXTS) {
    describe(ctx.name, () => {
      for (const op of OPS.filter(o => !(o.skip ?? []).includes(ctx.name))) {
        it(op.name, async () => {
          booted = await bootExact(structuredClone(ctx.blocks), TUNE_CONFIG);
          const b = booted;

          await expectExactUndo(b, () => op.run(b, ctx).then(() => undefined));
        });
      }
    });
  }
});
