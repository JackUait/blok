import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { DocumentStore } from '../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../src/components/modules/yjs/serializer';
import { mountChildBlocks } from '../../../src/tools/nested-blocks';
import {
  ALL_TOOLS, bootExact, expectExactUndo, P, settle, snapshot, type Booted,
} from './helpers/exactness';

// Open undo defects. Each runs again once its fix lands and its title leaves this list.
const OPEN_DEFECTS = new Set<string>([
]);
const exactIt = (title: string, ...rest: [() => Promise<void> | void, number?]): void => {
  (OPEN_DEFECTS.has(title) ? it.skip : it)(title, ...rest);
};

/** Host block tunes that store data, so tune writes can be undone. */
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

class FlagTune extends MarkTune {}

type BareData = {
  label: string;
  x?: number;
};

interface BareArgs {
  data?: Partial<BareData>;
  api: { blocks: { getChildren: (id: string) => { holder: HTMLElement }[] } };
  block: { id: string };
}

/** A container tool with no setData on its prototype: blocks.update recomposes it. */
class BareBox {
  private readonly data: BareData;
  private readonly api: BareArgs['api'];
  private readonly blockId: string;
  private slot: HTMLElement | null = null;

  constructor({ data, api, block }: BareArgs) {
    this.data = { label: data?.label ?? '', ...(data?.x === undefined ? {} : { x: data.x }) };
    this.api = api;
    this.blockId = block.id;
  }

  public render(): HTMLElement {
    const root = document.createElement('div');
    const label = document.createElement('div');
    const slot = document.createElement('div');

    label.textContent = `${this.data.label}:${this.data.x ?? ''}`;
    slot.setAttribute('data-blok-nested-blocks', '');
    root.append(label, slot);
    this.slot = slot;

    return root;
  }

  public rendered(): void {
    if (this.slot !== null) {
      mountChildBlocks(this.slot, this.api.blocks.getChildren(this.blockId));
    }
  }

  public save(): BareData {
    return { ...this.data };
  }
}

const CONFIG = { tools: { ...ALL_TOOLS, mark: MarkTune, flag: FlagTune, bare: BareBox }, tunes: ['mark', 'flag'] };

interface Context {
  name: string;
  container: string | null;
  blocks: OutputBlockData[];
}

const kids = (parent?: string): OutputBlockData[] => [P('c1', 'first', parent), P('c2', 'second', parent)];
const OUT = P('out', 'outside');

const CTX: Record<string, Context> = {
  top: { name: 'top', container: null, blocks: [...kids(), OUT] },
  toggle: {
    name: 'toggle',
    container: 'box',
    blocks: [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['c1', 'c2'] }, ...kids('box'), OUT],
  },
  callout: {
    name: 'callout',
    container: 'box',
    blocks: [
      { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['c1', 'c2'] },
      ...kids('box'),
      OUT,
    ],
  },
  column: {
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
  tab: {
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
  'header-toggle': {
    name: 'header-toggle',
    container: 'box',
    blocks: [
      { id: 'box', type: 'header', data: { text: 'Heading', level: 2, isToggleable: true, isOpen: true }, content: ['c1', 'c2'] },
      ...kids('box'),
      OUT,
    ],
  },
};

/** 2x2 table; cell c01 holds two blocks. */
const TABLE: OutputBlockData[] = (() => {
  const cells: OutputBlockData[] = [];
  const content = ['r1', 'r2'].map((rowId, r) => ['ca', 'cb'].map((colId, c) => {
    const ids = r === 0 && c === 1 ? ['c01', 'c01b'] : [`c${r}${c}`];

    for (const id of ids) {
      cells.push(P(id, `cell ${id}`, 'tbl'));
    }

    return { blocks: ids, id: colId, rowId };
  }));

  return [
    P('pre', 'before table'),
    { id: 'tbl', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content }, content: cells.map(k => k.id ?? '') },
    ...cells,
    OUT,
  ];
})();

const DATABASE: OutputBlockData[] = [
  {
    id: 'db-1',
    type: 'database',
    data: {
      schema: [
        { id: 'prop-title', name: 'Title', type: 'title', position: 'a0' },
        {
          id: 'prop-status',
          name: 'Status',
          type: 'select',
          position: 'a1',
          config: {
            options: [
              { id: 'opt-todo', label: 'Todo', color: 'gray', position: 'a0' },
              { id: 'opt-done', label: 'Done', color: 'green', position: 'a1' },
            ],
          },
        },
      ],
      views: [
        { id: 'view-1', name: 'Board', type: 'board', position: 'a0', groupBy: 'prop-status', sorts: [], filters: [], visibleProperties: ['prop-title'] },
      ],
      activeViewId: 'view-1',
      title: 'Tasks',
    },
    content: ['row-1', 'row-2'],
  },
  { id: 'row-1', type: 'database-row', parent: 'db-1', data: { position: 'a0', properties: { 'prop-title': 'Card one', 'prop-status': 'opt-todo' } }, content: ['body1'] },
  P('body1', 'row body', 'row-1'),
  { id: 'row-2', type: 'database-row', parent: 'db-1', data: { position: 'a1', properties: { 'prop-title': 'Card two', 'prop-status': 'opt-done' } } },
  OUT,
];

const LIST_NESTED: OutputBlockData[] = [
  { id: 'l1', type: 'list', data: { text: 'Level one', style: 'unordered' }, content: ['l2'] },
  { id: 'l2', type: 'list', data: { text: 'Level two', style: 'unordered', depth: 1 }, parent: 'l1' },
  OUT,
];

type Api = Record<string, (...args: unknown[]) => unknown>;

const api = (b: Booted): Api => b.editor.blocks as unknown as Api;
const call = async (b: Booted, method: string, ...args: unknown[]): Promise<unknown> => await api(b)[method](...args);
const indexOf = async (b: Booted, id: string): Promise<number> => (await call(b, 'getBlockIndex', id)) as number;
const run = (fn: () => Promise<unknown>) => async (): Promise<void> => {
  await fn();
};

describe('API part 1: undo restores the exact document', () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
    booted = await bootExact(structuredClone(blocks), CONFIG);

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

  const FIVE = ['top', 'toggle', 'callout', 'column', 'tab'];

  for (const name of FIVE) {
    exactIt(`API-1 insert at a flat index (${name})`, async () => {
      const b = await boot(CTX[name].blocks);

      await expectExactUndo(b, run(async () => call(b, 'insert', 'paragraph', { text: 'new' }, {}, await indexOf(b, 'c2'), false, false, 'n1')));
    });
  }

  for (const name of ['top', 'toggle', 'callout']) {
    exactIt(`API-2 insert with replace swaps the block (${name})`, async () => {
      const b = await boot(CTX[name].blocks);

      await expectExactUndo(b, run(async () => call(b, 'insert', 'header', { text: 'H', level: 2 }, {}, await indexOf(b, 'c1'), false, true, 'n1')));
    });
  }

  for (const name of ['toggle', 'callout', 'column', 'tab']) {
    exactIt(`API-3 insert with parentId (${name})`, async () => {
      const b = await boot(CTX[name].blocks);

      await expectExactUndo(b, run(async () => call(b, 'insert', 'paragraph', { text: 'n' }, {}, (await indexOf(b, 'c2')) + 1, false, false, 'n1', undefined, 'api', 'box')));
    });
  }

  exactIt('API-4 insert of a restricted tool at a table cell index (table-cell)', async () => {
    const b = await boot(TABLE);

    await expectExactUndo(b, run(async () => call(b, 'insert', 'header', { text: 'h' }, {}, await indexOf(b, 'c00'), false, false, 'n1')));
  });

  exactIt('API-5 insertAt at the root end with select:true (top)', async () => {
    const b = await boot(CTX.top.blocks);

    await expectExactUndo(b, run(async () => call(b, 'insertAt', 'paragraph', { text: 'new' }, { position: 'end', id: 'n1', select: true })));
  });

  exactIt('API-5 insertAt before a root block (top)', async () => {
    const b = await boot(CTX.top.blocks);

    await expectExactUndo(b, run(async () => call(b, 'insertAt', 'paragraph', { text: 'new' }, { position: { before: 'c2' }, id: 'n1' })));
  });

  exactIt('API-6 insertAt with parentId into a table (table-cell)', async () => {
    const b = await boot(TABLE);

    await expectExactUndo(b, run(async () => call(b, 'insertAt', 'paragraph', { text: 'new' }, { parentId: 'tbl', position: { after: 'c00' }, id: 'n1' })));
  });

  exactIt('API-6 insertAt with parentId into a database row page (database-row-page)', async () => {
    const b = await boot(DATABASE);

    await expectExactUndo(b, run(async () => call(b, 'insertAt', 'paragraph', { text: 'new' }, { parentId: 'row-1', position: { after: 'body1' }, id: 'n1' })));
  });

  for (const name of FIVE) {
    exactIt(`API-7 insertAt with replace (${name})`, async () => {
      const b = await boot(CTX[name].blocks);

      await expectExactUndo(b, run(async () => call(b, 'insertAt', 'quote', { text: 'q' }, { replace: 'c1', id: 'n1' })));
    });
  }

  exactIt('API-8 insertAt with anonymous:true (top)', async () => {
    const b = await boot(CTX.top.blocks);

    await expectExactUndo(b, run(async () => call(b, 'insertAt', 'paragraph', { text: 'a' }, { anonymous: true, id: 'n1' })));
  });

  for (const name of FIVE) {
    exactIt(`API-9 create awaits prepareInsert then inserts (${name})`, async () => {
      const ctx = CTX[name];
      const b = await boot(ctx.blocks);

      await expectExactUndo(b, run(async () => call(b, 'create', 'paragraph', { data: { text: 'x' }, parentId: ctx.container, position: 'end', id: 'n1' })));
    });
  }

  exactIt('API-10 update text of a table cell block (table-cell)', async () => {
    const b = await boot(TABLE);

    await expectExactUndo(b, run(async () => call(b, 'update', 'c00', { text: 'edited' })));
  });

  exactIt('API-10 update text of a nested list item (list-nested)', async () => {
    const b = await boot(LIST_NESTED);

    await expectExactUndo(b, run(async () => call(b, 'update', 'l2', { text: 'edited' })));
  });

  const bareIn = (name: string): OutputBlockData[] => {
    const parent = CTX[name].container ?? undefined;
    const bare: OutputBlockData = { id: 'bare', type: 'bare', data: { label: 'B' }, content: ['k1', 'k2'], ...(parent === undefined ? {} : { parent }) };
    const kidsOfBare = [P('k1', 'kid one', 'bare'), P('k2', 'kid two', 'bare')];

    if (name === 'top') {
      return [bare, ...kidsOfBare, OUT];
    }
    const [box] = CTX[name].blocks;

    return [{ ...box, content: ['bare'] }, bare, ...kidsOfBare, OUT];
  };

  for (const name of ['top', 'toggle', 'callout']) {
    exactIt(`API-11 update recomposes a tool without setData (${name})`, async () => {
      const b = await boot(bareIn(name));

      await expectExactUndo(b, run(async () => call(b, 'update', 'bare', { x: 1 })));
    });
  }

  for (const name of ['top', 'toggle', 'callout']) {
    exactIt(`API-12 update writes two tunes as one step (${name})`, async () => {
      const b = await boot(CTX[name].blocks);

      await expectExactUndo(b, run(async () => call(b, 'update', 'c1', undefined, { mark: { on: true }, flag: { on: true } })));
    });
  }

  const headerIn = (name: string, data: Record<string, unknown>): OutputBlockData[] => (name === 'top'
    ? [{ id: 'h', type: 'header', data }, OUT]
    : [{ id: 'box', type: 'toggle', data: { text: 'Toggle', isOpen: true }, content: ['h'] }, { id: 'h', type: 'header', data, parent: 'box' }, OUT]);

  // Load normalizes data, so the odd key is written straight into the model after boot.
  const plant = async (b: Booted, id: string, key: string, value: unknown): Promise<void> => {
    const yjs = b.editor.module.yjsManager as unknown as { updateBlockData: (i: string, k: string, v: unknown) => boolean };

    b.editor.module.yjsManager.transactWithoutCapture(() => {
      yjs.updateBlockData(id, key, value);
    });
    await settle();
    b.editor.module.yjsManager.stopCapturing();
  };

  /**
   * The normalization of a legacy shape is written untracked by design
   * (block-mutation.ts writeNormalization doc): undo restores the patch and
   * keeps the normalized keys. Everything else must match exactly.
   */
  const expectUndoKeepsNormalization = async (b: Booted, normalize: (data: Record<string, unknown>) => Record<string, unknown>): Promise<void> => {
    const before = await snapshot(b.editor, b.root);

    await call(b, 'update', 'h', { text: 'x' });
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const after = await snapshot(b.editor, b.root);
    const expected = {
      ...before.model,
      blocks: (before.model.blocks as OutputBlockData[]).map(blk => (blk.id === 'h' ? { ...blk, data: normalize(blk.data) } : blk)),
    };

    b.editor.history.undo();
    const undone = await snapshot(b.editor, b.root);

    expect(undone.saved, 'undo: saved').toEqual(before.saved);
    expect(undone.model, 'undo: model').toEqual(expected);
    expect(undone.dom, 'undo: dom').toEqual(before.dom);
    expect(b.editor.history.canUndo(), 'undo: a phantom step remains').toBe(false);

    b.editor.history.redo();
    expect(await snapshot(b.editor, b.root), 'redo').toEqual(after);
  };

  for (const name of ['top', 'toggle']) {
    exactIt(`API-13 update of a header whose model has a stale key (${name})`, async () => {
      const b = await boot(headerIn(name, { text: 'Head', level: 2 }));

      await plant(b, 'h', 'stale', 'old');
      expect(JSON.stringify((await snapshot(b.editor, b.root)).model), 'the stale key is in the model').toContain('"stale":"old"');
      await expectUndoKeepsNormalization(b, ({ stale: _stale, ...rest }) => rest);
    });

    exactIt(`API-13 update of a header whose model lacks its level (${name})`, async () => {
      const b = await boot(headerIn(name, { text: 'Head', level: 2 }));

      await plant(b, 'h', 'level', undefined);
      expect(JSON.stringify((await snapshot(b.editor, b.root)).model), 'the model lacks the level').not.toContain('"level"');
      await expectUndoKeepsNormalization(b, data => ({ ...data, level: 2 }));
    });
  }

  type DerivedScope = (fn: () => void, o: { derivedFrom: string; from: string[] }) => void;

  exactIt('API-14 derived update joins the step that wrote a plain source key (top)', async () => {
    const b = await boot([{ id: 'h', type: 'header', data: { text: 'Head', level: 2 } }, ...CTX.top.blocks]);
    const scope = api(b).transactWithoutCapture as unknown as DerivedScope;

    await expectExactUndo(b, async () => {
      await call(b, 'update', 'h', { level: 3 });
      scope(() => {
        void call(b, 'update', 'c2', { text: 'derived' });
      }, { derivedFrom: 'h', from: ['level'] });
    });
  });

  exactIt('API-14 derived update joins the step that wrote a header text key (top)', async () => {
    const b = await boot([{ id: 'h', type: 'header', data: { text: 'Head', level: 2 } }, ...CTX.top.blocks]);
    const scope = api(b).transactWithoutCapture as unknown as DerivedScope;

    await expectExactUndo(b, async () => {
      await call(b, 'update', 'h', { text: 'src' });
      scope(() => {
        void call(b, 'update', 'c2', { text: 'derived' });
      }, { derivedFrom: 'h', from: ['text'] });
    });
  });

  exactIt('API-14 derived update joins the step that wrote a text source key (top)', async () => {
    const b = await boot(CTX.top.blocks);
    const scope = api(b).transactWithoutCapture as unknown as DerivedScope;

    await expectExactUndo(b, async () => {
      await call(b, 'update', 'c1', { text: 'src' });
      scope(() => {
        void call(b, 'update', 'c2', { text: 'derived' });
      }, { derivedFrom: 'c1', from: ['text'] });
    });
  });

  exactIt('API-15 update while a peer changes another key undoes only the local key (top)', async () => {
    const b = await boot(CTX.top.blocks);
    const yjs = b.editor.module.yjsManager as unknown as {
      encodeStateAsUpdate: (sv?: Uint8Array) => Uint8Array;
      getStateVector: () => Uint8Array;
      applyRemoteUpdate: (u: Uint8Array) => void;
      toJSON: () => OutputBlockData[];
    };
    const peer = new DocumentStore(new YBlockSerializer());

    peer.applyRemoteUpdate(yjs.encodeStateAsUpdate());
    const dataOf = (): Record<string, unknown> => yjs.toJSON().find(blk => blk.id === 'c1')?.data ?? {};
    const pending = call(b, 'update', 'c1', { text: 'x' });

    peer.transact(() => {
      peer.updateBlockData('c1', 'backgroundColor', 'yellow');
    }, 'local');
    yjs.applyRemoteUpdate(peer.encodeStateAsUpdate(yjs.getStateVector()));
    expect(dataOf(), 'the peer key reached this editor').toEqual(expect.objectContaining({ backgroundColor: 'yellow' }));
    await pending;
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    expect(dataOf(), 'the local update kept the peer key').toEqual(expect.objectContaining({ text: 'x', backgroundColor: 'yellow' }));

    b.editor.history.undo();
    await settle();
    expect(dataOf(), 'undo: local text back, peer key kept').toEqual(expect.objectContaining({ text: 'first', backgroundColor: 'yellow' }));
    expect(b.editor.history.canUndo(), 'undo: a phantom step remains').toBe(false);

    b.editor.history.redo();
    await settle();
    expect(dataOf(), 'redo').toEqual(expect.objectContaining({ text: 'x', backgroundColor: 'yellow' }));
  });

  exactIt('API-16 delete a nested list item (list-nested)', async () => {
    const b = await boot(LIST_NESTED);

    await expectExactUndo(b, run(async () => call(b, 'delete', await indexOf(b, 'l2'))));
  });

  exactIt('API-16 delete the only child of a column (column)', async () => {
    const b = await boot(CTX.column.blocks);

    await expectExactUndo(b, run(async () => call(b, 'delete', await indexOf(b, 'x'))));
  });

  exactIt('API-16 delete with setCaret=false (top)', async () => {
    const b = await boot(CTX.top.blocks);

    await expectExactUndo(b, run(async () => call(b, 'delete', await indexOf(b, 'c1'), false)));
  });

  exactIt('API-17 delete of the only block re-adds a default block (top)', async () => {
    const b = await boot([P('a', 'alpha')]);

    await expectExactUndo(b, run(async () => call(b, 'delete', 0)));
  });

  for (const name of ['toggle', 'callout', 'header-toggle']) {
    exactIt(`API-18 delete a container promotes its children (${name})`, async () => {
      const b = await boot(CTX[name].blocks);

      await expectExactUndo(b, run(async () => call(b, 'delete', await indexOf(b, 'box'))));
    });
  }

  exactIt('API-19 delete a column_list removes its subtree (column)', async () => {
    const b = await boot(CTX.column.blocks);

    await expectExactUndo(b, run(async () => call(b, 'delete', await indexOf(b, 'row'))));
  });

  exactIt('API-19 delete a tabs block removes its subtree (tab)', async () => {
    const b = await boot(CTX.tab.blocks);

    await expectExactUndo(b, run(async () => call(b, 'delete', await indexOf(b, 'tabs'))));
  });

  exactIt('API-19 delete a database removes its rows (database-row-page)', async () => {
    const b = await boot(DATABASE);

    await expectExactUndo(b, run(async () => call(b, 'delete', await indexOf(b, 'db-1'))));
  });

  exactIt('API-20 delete one of two blocks in a table cell (table-cell)', async () => {
    const b = await boot(TABLE);

    await expectExactUndo(b, run(async () => call(b, 'delete', await indexOf(b, 'c01b'))));
  });

  exactIt('API-20 delete the only block of a table cell (table-cell)', async () => {
    const b = await boot(TABLE);

    await expectExactUndo(b, run(async () => call(b, 'delete', await indexOf(b, 'c00'))));
  });

  for (const name of ['top', 'toggle', 'callout']) {
    exactIt(`API-21 move by flat index (${name})`, async () => {
      const b = await boot(CTX[name].blocks);

      await expectExactUndo(b, run(async () => call(b, 'move', await indexOf(b, 'c2'), await indexOf(b, 'c1'))));
    });
  }

  exactIt('API-21 refused move of a restricted tool into a table cell adds no step (table-cell)', async () => {
    const b = await boot([{ id: 'hd', type: 'header', data: { text: 'Head', level: 2 } }, ...TABLE]);
    const before = await snapshot(b.editor, b.root);

    await call(b, 'move', await indexOf(b, 'c00'), await indexOf(b, 'hd'));
    await settle();
    expect(await snapshot(b.editor, b.root), 'refused move changed the document').toEqual(before);
    expect(b.editor.history.canUndo(), 'refused move added an undo step').toBe(false);
  });

  exactIt('API-22 moveTo right after a tracked update undoes only the move (top)', async () => {
    const b = await boot(CTX.top.blocks);

    await call(b, 'update', 'out', { text: 'changed' });
    await settle();
    const mid = await snapshot(b.editor, b.root);

    await call(b, 'moveTo', 'c2', { parentId: null, position: { before: 'c1' } });
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    const after = await snapshot(b.editor, b.root);

    expect(after).not.toEqual(mid);
    b.editor.history.undo();
    expect(await snapshot(b.editor, b.root), 'one undo must revert the move only').toEqual(mid);
    b.editor.history.redo();
    expect(await snapshot(b.editor, b.root), 'redo').toEqual(after);
  });

  exactIt('API-23 moveTo a nested list item out to the root (list-nested)', async () => {
    const b = await boot(LIST_NESTED);

    await expectExactUndo(b, run(async () => call(b, 'moveTo', 'l2', { parentId: null, position: 'end' })));
  });

  exactIt('API-23 moveTo a root block under a list item (list-nested)', async () => {
    const b = await boot(LIST_NESTED);

    await expectExactUndo(b, run(async () => call(b, 'moveTo', 'out', { parentId: 'l1', position: 'start' })));
  });

  exactIt('API-25 convert unordered list item to ordered keeps depth/start (top)', async () => {
    const b = await boot([{ id: 'li', type: 'list', data: { text: 'item', style: 'unordered', start: 3 } }, OUT]);

    await expectExactUndo(b, run(async () => call(b, 'convert', 'li', 'list', { style: 'ordered' })));
  });

  exactIt('API-25 convert header level 2 to level 3 (top)', async () => {
    const b = await boot([{ id: 'h', type: 'header', data: { text: 'Head', level: 2, anchor: 'head' } }, OUT]);

    await expectExactUndo(b, run(async () => call(b, 'convert', 'h', 'header', { level: 3 })));
  });

  exactIt('API-25 convert nested list item to ordered (list-nested)', async () => {
    const b = await boot(LIST_NESTED);

    await expectExactUndo(b, run(async () => call(b, 'convert', 'l2', 'list', { style: 'ordered' })));
  });

  exactIt('API-26 convert paragraph into a callout (top)', async () => {
    const b = await boot(CTX.top.blocks);

    await expectExactUndo(b, run(async () => call(b, 'convert', 'c1', 'callout')));
  });

  exactIt('API-26 convert callout into a paragraph (callout)', async () => {
    const b = await boot(CTX.callout.blocks);

    await expectExactUndo(b, run(async () => call(b, 'convert', 'box', 'paragraph')));
  });

  exactIt('API-27 convert colored paragraph to a tool that keeps colors (top)', async () => {
    const b = await boot([{ id: 'c1', type: 'paragraph', data: { text: 'tint', backgroundColor: 'yellow', textColor: 'red' } }, OUT]);

    await expectExactUndo(b, run(async () => call(b, 'convert', 'c1', 'callout')));
  });

  exactIt('API-27 convert colored paragraph to a tool that drops colors (top)', async () => {
    const b = await boot([{ id: 'c1', type: 'paragraph', data: { text: 'tint', backgroundColor: 'yellow', textColor: 'red' } }, OUT]);

    await expectExactUndo(b, run(async () => call(b, 'convert', 'c1', 'code')));
  });

  exactIt('API-28 convert toggle heading to toggle (header-toggle)', async () => {
    const b = await boot(CTX['header-toggle'].blocks);

    await expectExactUndo(b, run(async () => call(b, 'convert', 'box', 'toggle')));
  });

  exactIt('API-28 convert toggle to heading (header-toggle)', async () => {
    const b = await boot(CTX.toggle.blocks);

    await expectExactUndo(b, run(async () => call(b, 'convert', 'box', 'header')));
  });

  exactIt('API-30 insertMany a table with its cell children (table-cell)', async () => {
    const b = await boot(CTX.top.blocks);
    const content = [[{ blocks: ['t00'] }, { blocks: ['t01'] }]];

    await expectExactUndo(b, run(async () => call(b, 'insertMany', [
      { id: 'tn', type: 'table', data: { withHeadings: false, withHeadingColumn: false, content } },
      { id: 't00', type: 'paragraph', data: { text: 'A' } },
      { id: 't01', type: 'paragraph', data: { text: 'B' } },
    ], await indexOf(b, 'out'))));
  });

  exactIt('API-30 insertMany a toggle with its children (toggle)', async () => {
    const b = await boot(CTX.top.blocks);

    await expectExactUndo(b, run(async () => call(b, 'insertMany', [
      { id: 'tg', type: 'toggle', data: { text: 'T', isOpen: true }, content: ['g1', 'g2'] },
      { id: 'g1', type: 'paragraph', data: { text: 'g one' }, parent: 'tg' },
      { id: 'g2', type: 'paragraph', data: { text: 'g two' }, parent: 'tg' },
    ], await indexOf(b, 'out'))));
  });

  exactIt('API-30 insertMany a root block at an index inside a container subtree (top)', async () => {
    const b = await boot(CTX.toggle.blocks);

    await expectExactUndo(b, run(async () => call(b, 'insertMany', [
      { id: 'm1', type: 'paragraph', data: { text: 'm1' } },
    ], await indexOf(b, 'c2'))));
  });

  exactIt('API-31 splitBlock in a table cell (table-cell)', async () => {
    const b = await boot(TABLE);

    await expectExactUndo(b, run(async () => call(b, 'splitBlock', 'c00', { text: 'ce' }, 'paragraph', { text: 'll c00' }, (await indexOf(b, 'c00')) + 1)));
  });

  exactIt('API-32 insertInsideParent into a table (table-cell)', async () => {
    const b = await boot(TABLE);

    await expectExactUndo(b, run(async () => call(b, 'insertInsideParent', 'tbl', (await indexOf(b, 'c00')) + 1, { text: 'np' }, undefined, { id: 'n1' })));
  });

  exactIt('API-32 insertInsideParent into a database row page (database-row-page)', async () => {
    const b = await boot(DATABASE);

    // Redo opens the row page; Notion keeps row pages out of undo (notion-run case 9).
    await expectExactUndo(b, run(async () => call(b, 'insertInsideParent', 'row-1', (await indexOf(b, 'body1')) + 1, { text: 'np' }, undefined, { id: 'n1' })), { dataOnly: true });
  });

  for (const name of ['toggle', 'callout', 'column']) {
    exactIt(`API-33 setBlockParent a root block into the container (${name})`, async () => {
      const b = await boot(CTX[name].blocks);

      await expectExactUndo(b, run(async () => call(b, 'setBlockParent', 'out', 'box')));
    });

    exactIt(`API-33 setBlockParent a child to the root (${name})`, async () => {
      const b = await boot(CTX[name].blocks);

      await expectExactUndo(b, run(async () => call(b, 'setBlockParent', 'c1', null)));
    });
  }
});
