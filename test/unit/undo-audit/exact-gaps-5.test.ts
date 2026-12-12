import { afterEach, beforeEach, describe, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { ALL_TOOLS, bootExact, expectExactUndo, P, type Booted } from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

/**
 * GAP-25: editor.save() runs between an API edit and its undo. save() runs every
 * tool's save(), and the table's save() repairs cell ownership, so a write there
 * could become its own step or join the wrong one. The save runs right after the
 * edit, inside the edit's capture window. Same shape as exact-api-matrix.test.ts.
 */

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
    name: 'table cell',
    container: 'box',
    blocks: [
      {
        id: 'box',
        type: 'table',
        data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['c1', 'c2'] }, { blocks: ['x'] }]] },
        content: ['c1', 'c2', 'x'],
      },
      ...kids('box'),
      P('x', 'right', 'box'),
      OUT,
    ],
  },
];

type Api = Record<string, (...args: never[]) => unknown>;

const api = (b: Booted): Api => b.editor.blocks as unknown as Api;
const call = async (b: Booted, method: string, ...args: unknown[]): Promise<unknown> =>
  await (api(b)[method] as (...a: unknown[]) => unknown)(...args);
const indexOf = async (b: Booted, id: string): Promise<number> => (await call(b, 'getBlockIndex', id)) as number;

interface Op {
  name: string;
  /** Contexts where the op is refused by design. */
  skip?: string[];
  run: (b: Booted, ctx: Context) => Promise<unknown>;
}

const OPS: Op[] = [
  { name: 'update text', run: b => call(b, 'update', 'c1', { text: 'edited' }) },
  { name: 'update tunes', run: b => call(b, 'update', 'c1', undefined, { mark: { on: true } }) },
  {
    name: 'insert after a child',
    run: async b => call(b, 'insert', 'paragraph', { text: 'new' }, {}, (await indexOf(b, 'c1')) + 1, false, false, 'n1'),
  },
  { name: 'delete a child', run: async b => call(b, 'delete', await indexOf(b, 'c1')) },
  // Columns and tables refuse moves across their edge (types/api/blocks.d.ts moveTo).
  { name: 'moveTo out to the root', skip: ['column', 'table cell'], run: b => call(b, 'moveTo', 'c1', { parentId: null, position: 'end' }) },
  // Table cells refuse headers (table-restrictions.ts DEFAULT_RESTRICTED_TOOLS).
  { name: 'convert to header', skip: ['table cell'], run: b => call(b, 'convert', 'c1', 'header') },
  { name: 'convert to list', run: b => call(b, 'convert', 'c1', 'list') },
  {
    name: 'splitBlock',
    run: async b => call(b, 'splitBlock', 'c1', { text: 'fi' }, 'paragraph', { text: 'rst' }, (await indexOf(b, 'c1')) + 1),
  },
];

describe('GAP-25 API operations undo exactly when save() ran between the edit and the undo', () => {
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
        exactIt(`GAP-25 ${op.name} then save() (${ctx.name})`, async () => {
          booted = await bootExact(structuredClone(ctx.blocks), TUNE_CONFIG);
          const b = booted;

          await expectExactUndo(b, async () => {
            // Not awaited: the save must start inside the edit's capture window.
            const edit = op.run(b, ctx);

            await b.editor.save();
            await edit;
            await b.editor.save();
          });
        });
      }
    });
  }
});
