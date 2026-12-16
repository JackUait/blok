/**
 * RULES K25, K26: Cmd+Shift+Up/Down on a block selection move the blocks one
 * drop slot, and container edges are slots. `save()` resolving is the
 * placement check (the save gate throws under NODE_ENV=test).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import type { Block } from '../../../../../src/components/block';
import { validateTreeOrder } from '../../../../../src/components/utils/hierarchy-invariant';
import { Paragraph } from '../../../../../src/tools/paragraph';
import { ToggleItem } from '../../../../../src/tools/toggle';
import { ColumnList } from '../../../../../src/tools/column-list';
import { Column } from '../../../../../src/tools/column';
import type { API, OutputBlockData, OutputData } from '../../../../../types';
import { storeToggleOpenState } from '../../../../helpers/view-state';

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  blocks: API['blocks'];
  caret: API['caret'];
  history: { undo: () => void; redo: () => void };
  module: {
    blockManager: {
      blocks: Block[];
      currentBlockIndex: number;
      moveCurrentBlockUp: () => void;
      moveCurrentBlockDown: () => void;
    };
    blockSelection: { selectBlock: (block: Block) => void; selectedBlocks: Block[] };
    yjsManager: { stopCapturing: () => void; toJSON: () => OutputBlockData[] };
  };
}

const P = (id: string, parent?: string): OutputBlockData => ({
  id,
  type: 'paragraph',
  data: { text: id },
  ...(parent !== undefined ? { parent } : {}),
});

const T = (id: string, content: string[], parent?: string, isOpen = true): OutputBlockData => ({
  id,
  type: 'toggle',
  data: { text: id, isOpen },
  content,
  ...(parent !== undefined ? { parent } : {}),
});

const settle = (): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, 0);
});

let editor: TestEditor | undefined;
let holder: HTMLDivElement | undefined;

const boot = async (blocks: OutputBlockData[]): Promise<TestEditor> => {
  storeToggleOpenState('doc', blocks);

  const instance = new Blok({
    holder,
    dataModel: 'hierarchical',
    tools: {
      paragraph: Paragraph,
      toggle: ToggleItem,
      column_list: ColumnList,
      column: Column,
    },
    data: { id: 'doc', blocks },
  }) as unknown as TestEditor;

  editor = instance;
  await instance.isReady;
  await settle();
  instance.module.yjsManager.stopCapturing();

  return instance;
};

/** `id^parent` for every block, in flat order. */
const flat = (instance: TestEditor): string[] =>
  instance.module.blockManager.blocks.map(block => `${block.id}^${block.parentId ?? '-'}`);

const select = (instance: TestEditor, ...ids: string[]): void => {
  for (const id of ids) {
    const block = instance.module.blockManager.blocks.find(candidate => candidate.id === id);

    if (block === undefined) {
      throw new Error(`no block ${id}`);
    }

    instance.module.blockSelection.selectBlock(block);
  }
};

const selectedIds = (instance: TestEditor): string[] => instance.module.blockSelection.selectedBlocks.map(block => block.id);

const TOGGLE = (isOpen = true): OutputBlockData[] => [P('a'), T('t', ['c1', 'c2'], undefined, isOpen), P('c1', 't'), P('c2', 't'), P('b')];

const COLUMNS = (): OutputBlockData[] => [
  P('p'),
  { id: 'cl', type: 'column_list', data: {}, content: ['L', 'R'] },
  { id: 'L', type: 'column', data: {}, parent: 'cl', content: ['l1', 'l2'] },
  P('l1', 'L'),
  P('l2', 'L'),
  { id: 'R', type: 'column', data: {}, parent: 'cl', content: ['r1'] },
  P('r1', 'R'),
  P('q'),
];

describe('Cmd+Shift+Arrow on a block selection moves one drop slot', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NODE_ENV', 'test');
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(() => {
    const blocks = editor?.module.blockManager.blocks ?? [];

    expect(validateTreeOrder(blocks).map(drift => drift.message)).toEqual([]);
    editor?.destroy();
    holder?.remove();
    editor = undefined;
    holder = undefined;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('a first child goes out above its container, and stays selected', async () => {
    const instance = await boot(TOGGLE());

    select(instance, 'c1');
    instance.module.blockManager.moveCurrentBlockUp();

    expect(flat(instance)).toEqual(['a^-', 'c1^-', 't^-', 'c2^t', 'b^-']);
    expect(selectedIds(instance)).toEqual(['c1']);
    await expect(instance.save()).resolves.toBeDefined();
  }, 30_000);

  it('a last child goes out below its container', async () => {
    const instance = await boot(TOGGLE());

    select(instance, 'c2');
    instance.module.blockManager.moveCurrentBlockDown();

    expect(flat(instance)).toEqual(['a^-', 't^-', 'c1^t', 'c2^-', 'b^-']);
    await expect(instance.save()).resolves.toBeDefined();
  }, 30_000);

  it('the block above an open toggle goes in as its first child', async () => {
    const instance = await boot(TOGGLE());

    select(instance, 'a');
    instance.module.blockManager.moveCurrentBlockDown();

    expect(flat(instance)).toEqual(['t^-', 'a^t', 'c1^t', 'c2^t', 'b^-']);
    await expect(instance.save()).resolves.toBeDefined();
  }, 30_000);

  it('the block below an open toggle goes in as its last child', async () => {
    const instance = await boot(TOGGLE());

    select(instance, 'b');
    instance.module.blockManager.moveCurrentBlockUp();

    expect(flat(instance)).toEqual(['a^-', 't^-', 'c1^t', 'c2^t', 'b^t']);
    await expect(instance.save()).resolves.toBeDefined();
  }, 30_000);

  it('a closed toggle is hopped over', async () => {
    const instance = await boot(TOGGLE(false));

    select(instance, 'a');
    instance.module.blockManager.moveCurrentBlockDown();

    expect(flat(instance)).toEqual(['t^-', 'c1^t', 'c2^t', 'a^-', 'b^-']);
    await expect(instance.save()).resolves.toBeDefined();
  }, 30_000);

  it('the left column\'s last block moves to the top of the right column', async () => {
    const instance = await boot(COLUMNS());

    select(instance, 'l2');
    instance.module.blockManager.moveCurrentBlockDown();

    expect(flat(instance)).toEqual(['p^-', 'cl^-', 'L^cl', 'l1^L', 'R^cl', 'l2^R', 'r1^R', 'q^-']);
    await expect(instance.save()).resolves.toBeDefined();
  }, 30_000);

  it('K26: a non-adjacent set gathers after its last block', async () => {
    const instance = await boot([P('a'), P('b'), P('c'), P('d')]);

    select(instance, 'a', 'c');
    instance.module.blockManager.moveCurrentBlockDown();

    expect(flat(instance)).toEqual(['b^-', 'a^-', 'c^-', 'd^-']);
    expect(selectedIds(instance)).toEqual(['a', 'c']);
    await expect(instance.save()).resolves.toBeDefined();
  }, 30_000);

  it('one undo puts a move out of a container back', async () => {
    const instance = await boot(TOGGLE());

    select(instance, 'c1', 'c2');
    instance.module.blockManager.moveCurrentBlockDown();
    expect(flat(instance)).toEqual(['a^-', 't^-', 'c1^-', 'c2^-', 'b^-']);

    instance.module.yjsManager.stopCapturing();
    instance.history.undo();
    await settle();

    expect(flat(instance)).toEqual(['a^-', 't^-', 'c1^t', 'c2^t', 'b^-']);
    await expect(instance.save()).resolves.toBeDefined();
  }, 30_000);
});
