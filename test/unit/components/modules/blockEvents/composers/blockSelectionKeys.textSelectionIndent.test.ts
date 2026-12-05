import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlockSelectionKeys } from '../../../../../../src/components/modules/blockEvents/composers/blockSelectionKeys';
import { resolveCrossBlockTextSelection } from '../../../../../../src/components/selection/cross-block-range';
import type { BlokModules } from '../../../../../../src/types-internal/blok-modules';
import type { Block } from '../../../../../../src/components/block';

/**
 * Tab / Shift+Tab over a TEXT selection that spans several blocks (a drag or
 * Shift+Arrow from mid-text). No block carries `selected`, yet the blocks the
 * range touches must indent / outdent like a block selection does (Notion).
 */

interface FakeBlockOptions {
  id: string;
  text?: string;
  name?: string;
  parentId?: string | null;
  depth?: number;
  ownsChildren?: boolean;
  acceptsChildren?: boolean;
  childTools?: { allow?: string[]; deny?: string[] };
  editable?: boolean;
}

interface FakeBlock {
  block: Block;
  input: HTMLElement;
  text: Text;
}

interface Tree {
  keys: BlockSelectionKeys;
  byId: Map<string, FakeBlock>;
  blocks: Block[];
  setBlockParent: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  transactMoves: ReturnType<typeof vi.fn>;
}

const makeBlock = (options: FakeBlockOptions): FakeBlock => {
  const holder = document.createElement('div');
  const input = document.createElement('div');
  const text = document.createTextNode(options.text ?? options.id);

  input.setAttribute('contenteditable', options.editable === false ? 'false' : 'true');
  input.appendChild(text);

  if ((options.name ?? 'paragraph') === 'list') {
    const marker = document.createElement('span');

    marker.setAttribute('data-list-depth', String(options.depth ?? 0));
    holder.appendChild(marker);
  }
  holder.appendChild(input);

  const block = {
    id: options.id,
    name: options.name ?? 'paragraph',
    holder,
    inputs: [input],
    parentId: options.parentId ?? null,
    contentIds: [] as string[],
    selected: false,
    call: vi.fn(),
    tool: {
      name: options.name ?? 'paragraph',
      ownsChildren: options.ownsChildren ?? false,
      acceptsChildren: options.acceptsChildren ?? true,
      childTools: options.childTools,
    },
    save: vi.fn(() => Promise.resolve({ id: options.id, tool: options.name ?? 'paragraph', data: { text: options.text ?? options.id } })),
  } as unknown as Block;

  return { block, input, text };
};

/**
 * A small editor: real DOM holders under one root, a BlockManager whose
 * setBlockParent re-inserts the holder (as the real one does, which collapses a
 * selection inside it), and the real cross-block selection resolver.
 */
const buildTree = (specs: FakeBlockOptions[], options: { readOnly?: boolean } = {}): Tree => {
  const root = document.createElement('div');

  document.body.appendChild(root);

  const fakes = specs.map(makeBlock);
  const byId = new Map(fakes.map((fake) => [fake.block.id, fake]));
  const blocks = fakes.map((fake) => fake.block);

  for (const fake of fakes) {
    root.appendChild(fake.block.holder);
    const { parentId } = fake.block;

    if (parentId !== null) {
      byId.get(parentId)?.block.contentIds.push(fake.block.id);
    }
  }

  const getBlockById = (id: string): Block | undefined => byId.get(id)?.block;

  const setBlockParent = vi.fn((block: Block, parentId: string | null) => {
    const oldParent = block.parentId === null ? undefined : getBlockById(block.parentId);

    if (oldParent !== undefined) {
      oldParent.contentIds = oldParent.contentIds.filter((id) => id !== block.id);
    }
    getBlockById(parentId ?? '')?.contentIds.push(block.id);
    // Block.parentId is a plain field on the fake.
    Object.assign(block, { parentId });

    const next = block.holder.nextSibling;

    block.holder.remove();
    root.insertBefore(block.holder, next);
  });
  const update = vi.fn((block: Block) => Promise.resolve(block));
  const transactMoves = vi.fn((fn: () => void) => fn());

  const blok = {
    BlockSelection: {
      anyBlockSelected: false,
      selectedBlocks: [],
      clearCache: vi.fn(),
    },
    BlockManager: {
      blocks,
      getBlockIndex: (block: Block) => blocks.indexOf(block),
      getBlockByIndex: (index: number) => blocks[index],
      getBlockById,
      getBlockByChildNode: (node: Node) => blocks.find((block) => block.holder.contains(node)),
      setBlockParent,
      update,
    },
    CrossBlockSelection: {
      get textSelection() {
        return resolveCrossBlockTextSelection(root, (node) => blocks.find((block) => block.holder.contains(node)));
      },
    },
    ReadOnly: { isEnabled: options.readOnly ?? false },
    YjsManager: { transactMoves },
  } as unknown as BlokModules;

  return { keys: new BlockSelectionKeys(blok), byId, blocks, setBlockParent, update, transactMoves };
};

/** Select text from `from` (offset) to `to` (offset) across hosts, like a drag. */
const selectText = (from: FakeBlock, fromOffset: number, to: FakeBlock, toOffset: number): void => {
  const selection = document.getSelection();
  const range = document.createRange();

  range.setStart(from.text, fromOffset);
  range.setEnd(to.text, toOffset);
  selection?.removeAllRanges();
  selection?.addRange(range);
};

const fake = (tree: Tree, id: string): FakeBlock => {
  const found = tree.byId.get(id);

  if (found === undefined) {
    throw new Error(`no block ${id}`);
  }

  return found;
};

const tab = (shiftKey = false): KeyboardEvent => new KeyboardEvent('keydown', { key: 'Tab', shiftKey, cancelable: true });

const parentsOf = (tree: Tree): Record<string, string | null> =>
  Object.fromEntries(tree.blocks.map((block) => [block.id, block.parentId]));

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = '';
});

afterEach(() => {
  vi.restoreAllMocks();
  document.getSelection()?.removeAllRanges();
});

describe('BlockSelectionKeys — Tab over a cross-block text selection', () => {
  describe('Tab indents the blocks the text touches', () => {
    it('nests two list items under the item above (mid-text to mid-text)', () => {
      const tree = buildTree([
        { id: 'a', name: 'list', text: 'alpha' },
        { id: 'b', name: 'list', text: 'bravo' },
        { id: 'c', name: 'list', text: 'charlie' },
      ]);

      selectText(fake(tree, 'b'), 2, fake(tree, 'c'), 3);
      const event = tab();

      expect(tree.keys.handleIndent(event)).toBe(true);
      expect(parentsOf(tree)).toEqual({ a: null, b: 'a', c: 'a' });
      expect(event.defaultPrevented).toBe(true);
    });

    it('nests three paragraphs under the paragraph above', () => {
      const tree = buildTree([
        { id: 'p0', text: 'zero' },
        { id: 'p1', text: 'one' },
        { id: 'p2', text: 'two' },
        { id: 'p3', text: 'three' },
      ]);

      selectText(fake(tree, 'p1'), 1, fake(tree, 'p3'), 2);
      tree.keys.handleIndent(tab());

      expect(parentsOf(tree)).toEqual({ p0: null, p1: 'p0', p2: 'p0', p3: 'p0' });
    });

    it('nests a mixed run (paragraph, list, header) structurally, every kind alike', () => {
      const tree = buildTree([
        { id: 'top', text: 'top' },
        { id: 'para', text: 'para' },
        { id: 'item', name: 'list', text: 'item' },
        { id: 'head', name: 'header', text: 'head' },
      ]);

      selectText(fake(tree, 'para'), 0, fake(tree, 'head'), 4);
      tree.keys.handleIndent(tab());

      expect(parentsOf(tree)).toEqual({ top: null, para: 'top', item: 'top', head: 'top' });
      // Lists move by the tree, not by a flat depth bump.
      expect(tree.update).not.toHaveBeenCalled();
    });

    it('indents when the selection starts and ends exactly on block edges', () => {
      const tree = buildTree([
        { id: 'a', name: 'list', text: 'alpha' },
        { id: 'b', name: 'list', text: 'bravo' },
        { id: 'c', name: 'list', text: 'charlie' },
      ]);

      selectText(fake(tree, 'b'), 0, fake(tree, 'c'), 'charlie'.length);
      tree.keys.handleIndent(tab());

      expect(parentsOf(tree)).toEqual({ a: null, b: 'a', c: 'a' });
    });

    it('with no block above the first, nests the rest under the first', () => {
      const tree = buildTree([
        { id: 'a', name: 'list', text: 'alpha' },
        { id: 'b', name: 'list', text: 'bravo' },
        { id: 'c', name: 'list', text: 'charlie' },
      ]);

      selectText(fake(tree, 'a'), 2, fake(tree, 'c'), 2);
      tree.keys.handleIndent(tab());

      expect(parentsOf(tree)).toEqual({ a: null, b: 'a', c: 'a' });
    });

    it('moves only the selection\'s top level; a nested child rides with its parent', () => {
      const tree = buildTree([
        { id: 'a', name: 'list', text: 'alpha' },
        { id: 'b', name: 'list', text: 'bravo' },
        { id: 'b1', name: 'list', text: 'bravo child', parentId: 'b', depth: 1 },
        { id: 'c', name: 'list', text: 'charlie' },
      ]);

      selectText(fake(tree, 'b'), 1, fake(tree, 'c'), 1);
      tree.keys.handleIndent(tab());

      expect(parentsOf(tree)).toEqual({ a: null, b: 'a', b1: 'b', c: 'a' });
      expect(tree.setBlockParent).not.toHaveBeenCalledWith(fake(tree, 'b1').block, expect.anything());
    });

    it('indents already-nested items one level deeper', () => {
      const tree = buildTree([
        { id: 'p', name: 'list', text: 'parent' },
        { id: 'x', name: 'list', text: 'x-ray', parentId: 'p', depth: 1 },
        { id: 'y', name: 'list', text: 'yankee', parentId: 'p', depth: 1 },
        { id: 'z', name: 'list', text: 'zulu', parentId: 'p', depth: 1 },
      ]);

      selectText(fake(tree, 'y'), 1, fake(tree, 'z'), 2);
      tree.keys.handleIndent(tab());

      expect(parentsOf(tree)).toEqual({ p: null, x: 'p', y: 'x', z: 'x' });
    });

    it('lands as one undoable move group', () => {
      const tree = buildTree([
        { id: 'a', text: 'alpha' },
        { id: 'b', text: 'bravo' },
        { id: 'c', text: 'charlie' },
      ]);

      selectText(fake(tree, 'b'), 1, fake(tree, 'c'), 1);
      tree.keys.handleIndent(tab());

      expect(tree.transactMoves).toHaveBeenCalledTimes(1);
      // Every reparent happened inside that one group.
      const groupOrder = tree.transactMoves.mock.invocationCallOrder[0];

      expect(tree.setBlockParent.mock.invocationCallOrder.every((order) => order > groupOrder)).toBe(true);
    });
  });

  describe('blocks that cannot nest', () => {
    it('does not nest under a block that takes no children', () => {
      const tree = buildTree([
        { id: 'page', name: 'page', text: 'page', acceptsChildren: false },
        { id: 'b', text: 'bravo' },
        { id: 'c', text: 'charlie' },
      ]);

      selectText(fake(tree, 'b'), 1, fake(tree, 'c'), 1);
      tree.keys.handleIndent(tab());

      // The page is no target, so the run nests under its own first block.
      expect(parentsOf(tree)).toEqual({ page: null, b: null, c: 'b' });
      expect(tree.setBlockParent).not.toHaveBeenCalledWith(expect.anything(), 'page');
    });

    it('does nothing when the target refuses one of the tools (all or nothing)', () => {
      const tree = buildTree([
        { id: 'a', name: 'list', text: 'alpha', childTools: { allow: ['list'] } },
        { id: 'b', name: 'list', text: 'bravo' },
        { id: 'c', text: 'charlie' },
      ]);

      selectText(fake(tree, 'b'), 1, fake(tree, 'c'), 1);
      tree.keys.handleIndent(tab());

      expect(tree.setBlockParent).not.toHaveBeenCalled();
    });

    it('does not nest under a block that owns its children (a table)', () => {
      const tree = buildTree([
        { id: 'table', name: 'table', text: 'cell', ownsChildren: true },
        { id: 'b', text: 'bravo' },
        { id: 'c', text: 'charlie' },
      ]);

      selectText(fake(tree, 'b'), 1, fake(tree, 'c'), 1);
      tree.keys.handleIndent(tab());

      expect(tree.setBlockParent).not.toHaveBeenCalledWith(expect.anything(), 'table');
    });
  });

  describe('Shift+Tab outdents', () => {
    it('lifts nested list items to the root', () => {
      const tree = buildTree([
        { id: 'a', name: 'list', text: 'alpha' },
        { id: 'b', name: 'list', text: 'bravo', parentId: 'a', depth: 1 },
        { id: 'c', name: 'list', text: 'charlie', parentId: 'a', depth: 1 },
      ]);

      selectText(fake(tree, 'b'), 2, fake(tree, 'c'), 2);
      tree.keys.handleIndent(tab(true));

      expect(parentsOf(tree)).toEqual({ a: null, b: null, c: null });
    });

    it('lifts the nested item and leaves the root item in place (mixed depth)', () => {
      const tree = buildTree([
        { id: 'a', name: 'list', text: 'alpha' },
        { id: 'b', name: 'list', text: 'bravo', parentId: 'a', depth: 1 },
        { id: 'c', name: 'list', text: 'charlie' },
      ]);

      selectText(fake(tree, 'b'), 2, fake(tree, 'c'), 2);
      tree.keys.handleIndent(tab(true));

      expect(parentsOf(tree)).toEqual({ a: null, b: null, c: null });
    });

    it('lifts nested paragraphs to their grandparent', () => {
      const tree = buildTree([
        { id: 'p', text: 'parent' },
        { id: 'x', text: 'x-ray', parentId: 'p' },
        { id: 'y', text: 'yankee', parentId: 'p' },
      ]);

      selectText(fake(tree, 'x'), 1, fake(tree, 'y'), 1);
      tree.keys.handleIndent(tab(true));

      expect(parentsOf(tree)).toEqual({ p: null, x: null, y: null });
    });

    it('is a no-op at the top level, but still keeps focus in the editor', () => {
      const tree = buildTree([
        { id: 'a', name: 'list', text: 'alpha' },
        { id: 'b', name: 'list', text: 'bravo' },
      ]);

      selectText(fake(tree, 'a'), 1, fake(tree, 'b'), 1);
      const event = tab(true);

      expect(tree.keys.handleIndent(event)).toBe(true);
      expect(tree.setBlockParent).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(true);
    });
  });

  describe('the text selection survives', () => {
    it('restores the same characters after the holders are re-inserted', () => {
      const tree = buildTree([
        { id: 'a', name: 'list', text: 'alpha' },
        { id: 'b', name: 'list', text: 'bravo' },
        { id: 'c', name: 'list', text: 'charlie' },
      ]);

      selectText(fake(tree, 'b'), 2, fake(tree, 'c'), 3);
      tree.keys.handleIndent(tab());

      const range = document.getSelection()?.getRangeAt(0);

      expect(range?.collapsed).toBe(false);
      expect(range?.startContainer).toBe(fake(tree, 'b').text);
      expect(range?.startOffset).toBe(2);
      expect(range?.endContainer).toBe(fake(tree, 'c').text);
      expect(range?.endOffset).toBe(3);
      expect(tree.blocks.every((block) => !block.selected)).toBe(true);
    });

    it('keeps a backward selection backward', () => {
      const tree = buildTree([
        { id: 'a', text: 'alpha' },
        { id: 'b', text: 'bravo' },
        { id: 'c', text: 'charlie' },
      ]);

      selectText(fake(tree, 'b'), 1, fake(tree, 'c'), 4);
      document.getSelection()?.setBaseAndExtent(fake(tree, 'c').text, 4, fake(tree, 'b').text, 1);
      tree.keys.handleIndent(tab());

      const selection = document.getSelection();

      expect(selection?.anchorNode).toBe(fake(tree, 'c').text);
      expect(selection?.anchorOffset).toBe(4);
      expect(selection?.focusNode).toBe(fake(tree, 'b').text);
      expect(selection?.focusOffset).toBe(1);
    });

    it('opens a collapsed parent the blocks were nested into', () => {
      const tree = buildTree([
        { id: 'toggle', name: 'toggle', text: 'toggle' },
        { id: 'b', text: 'bravo' },
        { id: 'c', text: 'charlie' },
      ]);
      const toggle = fake(tree, 'toggle').block;

      fake(tree, 'toggle').input.setAttribute('data-blok-toggle-open', 'false');

      selectText(fake(tree, 'b'), 1, fake(tree, 'c'), 1);
      tree.keys.handleIndent(tab());

      expect(toggle.call).toHaveBeenCalledWith('expand');
    });
  });

  describe('when there is nothing to indent', () => {
    it('ignores a selection inside one block', () => {
      const tree = buildTree([
        { id: 'a', text: 'alpha' },
        { id: 'b', text: 'bravo' },
      ]);

      selectText(fake(tree, 'b'), 1, fake(tree, 'b'), 3);
      const event = tab();

      expect(tree.keys.handleIndent(event)).toBe(false);
      expect(event.defaultPrevented).toBe(false);
      expect(tree.setBlockParent).not.toHaveBeenCalled();
    });

    it('ignores a collapsed caret', () => {
      const tree = buildTree([
        { id: 'a', text: 'alpha' },
        { id: 'b', text: 'bravo' },
      ]);

      selectText(fake(tree, 'b'), 1, fake(tree, 'b'), 1);

      expect(tree.keys.handleIndent(tab())).toBe(false);
    });

    it('leaves Tab to the table when the text sits in a table cell', () => {
      const tree = buildTree([
        { id: 'a', text: 'alpha' },
        { id: 'b', text: 'bravo' },
      ]);
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell-blocks', '');
      fake(tree, 'a').block.holder.before(cell);
      cell.append(fake(tree, 'a').block.holder, fake(tree, 'b').block.holder);

      selectText(fake(tree, 'a'), 1, fake(tree, 'b'), 1);
      const event = tab();

      expect(tree.keys.handleIndent(event)).toBe(false);
      expect(event.defaultPrevented).toBe(false);
      expect(tree.setBlockParent).not.toHaveBeenCalled();
    });

    it('does nothing in read-only mode', () => {
      const tree = buildTree([
        { id: 'a', text: 'alpha' },
        { id: 'b', text: 'bravo' },
        { id: 'c', text: 'charlie' },
      ], { readOnly: true });

      selectText(fake(tree, 'b'), 1, fake(tree, 'c'), 1);
      const event = tab();

      expect(tree.keys.handleIndent(event)).toBe(false);
      expect(tree.setBlockParent).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(false);
    });

    it('does not move a read-only block', () => {
      const tree = buildTree([
        { id: 'a', text: 'alpha' },
        { id: 'b', text: 'bravo' },
        { id: 'c', text: 'charlie' },
      ]);

      Object.assign(fake(tree, 'c').block, { toolReadOnly: true });

      selectText(fake(tree, 'b'), 1, fake(tree, 'c'), 1);
      tree.keys.handleIndent(tab());

      expect(tree.setBlockParent).not.toHaveBeenCalled();
    });
  });
});
