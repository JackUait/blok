/**
 * RULES K23, K24: Tab and Shift+Tab on a block selection. `save()` resolving
 * is the placement check (the save gate throws under NODE_ENV=test).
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
    blockEvents: { keydown: (event: KeyboardEvent) => void };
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

const tab = (instance: TestEditor, shiftKey = false): void => {
  instance.module.blockEvents.keydown(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', keyCode: 9, shiftKey, bubbles: true, cancelable: true }));
};

const holderOf = (id: string): HTMLElement => {
  const element = holder?.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);

  if (element === null || element === undefined) {
    throw new Error(`no holder for ${id}`);
  }

  return element;
};

describe('Tab and Shift+Tab on a block selection', () => {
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

  it('K23: Tab nests the selection under the previous sibling and keeps it selected', async () => {
    const instance = await boot([P('a'), P('b'), P('c')]);

    select(instance, 'b', 'c');
    tab(instance);

    expect(flat(instance)).toEqual(['a^-', 'b^a', 'c^a']);
    expect(selectedIds(instance)).toEqual(['b', 'c']);
    await expect(instance.save()).resolves.toBeDefined();
  }, 30_000);

  it('K23: Tab under a closed toggle opens it, so the nested blocks stay in sight', async () => {
    const instance = await boot([T('t', ['c1'], undefined, false), P('c1', 't'), P('b')]);

    select(instance, 'b');
    tab(instance);

    expect(flat(instance)).toEqual(['t^-', 'c1^t', 'b^t']);
    expect(holderOf('b').classList.contains('hidden')).toBe(false);
    await expect(instance.save()).resolves.toBeDefined();
  }, 30_000);

  it('K24: Shift+Tab moves a child out after its parent and the following siblings become its children', async () => {
    const instance = await boot([T('t', ['c1', 'c2', 'c3']), P('c1', 't'), P('c2', 't'), P('c3', 't'), P('z')]);

    select(instance, 'c2');
    tab(instance, true);

    expect(flat(instance)).toEqual(['t^-', 'c1^t', 'c2^-', 'c3^c2', 'z^-']);
    await expect(instance.save()).resolves.toBeDefined();
  }, 30_000);
});
