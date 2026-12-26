import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DatabaseComment } from '../../../../../../src/tools';
import type { OutputBlockData } from '../../../../../../types';
import {
  ALL_TOOLS, bootExact, expectExactUndo, holderOf, P, settle, type Booted, type Snapshot,
} from '../../../../undo-audit/helpers/exactness';

/**
 * Cmd/Ctrl+Shift+Up/Down inside containers: the block stays in the visible
 * container the user aimed at, never lands in a hidden tab or a collapsed
 * toggle, and a real move undoes in one exact step. At a container edge the
 * key does nothing and leaves no undo step.
 */

if (typeof document.elementFromPoint !== 'function') {
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
}

type Saved = OutputBlockData & { parent?: string; content?: string[] };

interface Selection {
  selectBlock: (block: unknown) => void;
  clearSelection: () => void;
  anyBlockSelected: boolean;
  selectedBlocks: Array<{ id: string }>;
}

interface CurrentSetter { setCurrentBlockByChildNode: (node: Node) => unknown }

interface DragInternal {
  module: {
    blockManager: { getBlockById: (id: string) => unknown };
    dragManager: { real: {
      lazyInit: () => void;
      getHierarchyDescendants: (block: unknown) => unknown[];
      handleDrop: (source: unknown, sources: unknown[], target: unknown, edge: 'top' | 'bottom') => void;
    } };
  };
}

/** The row page may render outside the editor root, so look in the whole document. */
const anyHolder = (id: string): HTMLElement => {
  const holder = document.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);

  if (holder === null) {
    throw new Error(`no holder for ${id}`);
  }

  return holder;
};

const ownEditable = (id: string): HTMLElement => {
  const holder = anyHolder(id);
  const editable = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .find(element => element.closest('[data-blok-id]') === holder);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }

  return editable;
};

const caretIn = (b: Booted, id: string): HTMLElement => {
  const editable = ownEditable(id);
  const range = document.createRange();

  editable.focus();
  range.selectNodeContents(editable);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  // jsdom fires no selectionchange, so the current block is set the way BlockEvents would.
  (b.editor.module.blockManager as unknown as CurrentSetter).setCurrentBlockByChildNode(editable);

  return editable;
};

const press = async (b: Booted, id: string, key: 'ArrowUp' | 'ArrowDown'): Promise<void> => {
  const editable = caretIn(b, id);

  editable.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
  await settle();
};

const moveUp = (b: Booted, id: string): Promise<void> => press(b, id, 'ArrowUp');
const moveDown = (b: Booted, id: string): Promise<void> => press(b, id, 'ArrowDown');

const selectionOf = (b: Booted): Selection =>
  (b.editor.module as unknown as { blockSelection: Selection }).blockSelection;

const select = (b: Booted, blockIds: string[]): void => {
  for (const id of blockIds) {
    selectionOf(b).selectBlock(b.editor.module.blockManager.getBlockById(id));
  }
};

const pressOnDocument = async (key: 'ArrowUp' | 'ArrowDown'): Promise<void> => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
  await settle();
};

const ids = (saved: unknown[]): string[] => (saved as Saved[]).map(block => block.id ?? '');
const parentOf = (saved: unknown[], id: string): string | undefined =>
  (saved as Saved[]).find(block => block.id === id)?.parent;
const contentOf = (saved: unknown[], id: string): string[] | undefined =>
  (saved as Saved[]).find(block => block.id === id)?.content;

const hiddenIn = (snap: Snapshot, id: string): boolean | undefined =>
  (snap.dom as Array<{ id: string; hidden: boolean }>).find(entry => entry.id === id)?.hidden;

/** Hidden by itself or by any ancestor (collapsed toggle, inactive tab, hidden pool). */
const concealed = (id: string): boolean => {
  const holder = anyHolder(id);

  return holder.closest('.hidden, [hidden]') !== null || holder.style.display === 'none';
};

const openState = (root: HTMLElement, id: string): string | null =>
  holderOf(root, id).querySelector('[data-blok-toggle-open]')?.getAttribute('data-blok-toggle-open') ?? null;

/** The key at a container edge: nothing changes, nothing is undoable, the block stays where it is. */
const expectNoOp = async (b: Booted, id: string, action: () => Promise<void>): Promise<void> => {
  const { editor } = b;
  const before = (await editor.save()).blocks;

  expect(editor.history.canUndo(), 'setup left an undo step').toBe(false);
  await action();
  await settle();
  editor.module.yjsManager.stopCapturing();
  const after = (await editor.save()).blocks;

  expect(ids(after)).toEqual(ids(before));
  expect(parentOf(after, id)).toBe(parentOf(before, id));
  expect(after).toEqual(before);
  expect(concealed(id), `${id} became hidden`).toBe(false);
  expect(editor.history.canUndo(), 'a no-op left an undo step').toBe(false);
};

const TABS: OutputBlockData[] = [
  P('pre', 'above'),
  { id: 'tabs', type: 'tabs', data: {}, content: ['ta', 'tb', 'tc'] },
  { id: 'ta', type: 'tab', data: { title: 'A' }, parent: 'tabs', content: ['a1', 'a2'] },
  P('a1', 'alpha one', 'ta'),
  P('a2', 'alpha two', 'ta'),
  { id: 'tb', type: 'tab', data: { title: 'B' }, parent: 'tabs', content: ['b1', 'b2'] },
  P('b1', 'beta one', 'tb'),
  P('b2', 'beta two', 'tb'),
  { id: 'tc', type: 'tab', data: { title: 'C' }, parent: 'tabs', content: ['c1'] },
  P('c1', 'gamma one', 'tc'),
  P('post', 'below'),
];

/** Shows tab B, then drops the switch from history so the move is the only step. */
const showTabB = async (b: Booted): Promise<void> => {
  (b.editor.module.blockManager.getBlockById('tabs') as unknown as { toolInstance: { activate: (id: string) => void } })
    .toolInstance.activate('tb');
  await settle();
  b.editor.module.yjsManager.stopCapturing();
  expect(concealed('b1'), 'tab B opened').toBe(false);
  expect(concealed('a1'), 'tab A hid').toBe(true);
};

const TABLE: OutputBlockData[] = [
  P('pre', 'above'),
  {
    id: 'tbl',
    type: 'table',
    data: { withHeadings: false, content: [[{ blocks: ['x', 'y'] }, { blocks: ['q', 'r'] }]] },
    content: ['x', 'y', 'q', 'r'],
  },
  P('x', 'x line', 'tbl'),
  P('y', 'y line', 'tbl'),
  P('q', 'q line', 'tbl'),
  P('r', 'r line', 'tbl'),
  P('post', 'below'),
];

const cellOf = (b: Booted, id: string): Element | null =>
  holderOf(b.root, id).parentElement?.closest('[data-blok-table-cell-blocks]') ?? null;

describe('sweep G5: move shortcuts inside containers', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  describe('tabs', () => {
    it('G5-1: Cmd+Shift+Up on the first line of the open second tab does not move it into the hidden first tab', async () => {
      booted = await bootExact(structuredClone(TABS));
      const b = booted;

      await showTabB(b);
      await expectNoOp(b, 'b1', () => moveUp(b, 'b1'));

      expect(contentOf((await b.editor.save()).blocks, 'ta')).toEqual(['a1', 'a2']);
      expect(contentOf((await b.editor.save()).blocks, 'tb')).toEqual(['b1', 'b2']);
      expect(concealed('a1')).toBe(true);
    });

    it('G5-1b: Cmd+Shift+Up on the second line of the open tab swaps it with the first, inside the tab, in one undo step', async () => {
      booted = await bootExact(structuredClone(TABS));
      const b = booted;

      await showTabB(b);
      const { after } = await expectExactUndo(b, () => moveUp(b, 'b2'));

      expect(contentOf(after.saved, 'tb')).toEqual(['b2', 'b1']);
      expect(contentOf(after.saved, 'ta')).toEqual(['a1', 'a2']);
      expect(hiddenIn(after, 'b2')).toBe(false);
    });

    it('G5-2: Cmd+Shift+Down on the last line of the open tab does not move it into the hidden next tab', async () => {
      booted = await bootExact(structuredClone(TABS));
      const b = booted;

      await showTabB(b);
      await expectNoOp(b, 'b2', () => moveDown(b, 'b2'));

      expect(contentOf((await b.editor.save()).blocks, 'tc')).toEqual(['c1']);
      expect(concealed('c1')).toBe(true);
    });
  });

  describe('table cells', () => {
    it('G5-3: Cmd+Shift+Up on the first line of a cell stays in that cell, with no undo step', async () => {
      booted = await bootExact(structuredClone(TABLE));
      const b = booted;
      const cell = cellOf(b, 'q');

      expect(cell, 'q sits in a cell').not.toBeNull();
      expect(cellOf(b, 'y')).not.toBe(cell);

      await expectNoOp(b, 'q', () => moveUp(b, 'q'));

      expect(cellOf(b, 'q')).toBe(cell);
      expect(cellOf(b, 'r')).toBe(cell);
    });

    it('G5-4: Cmd+Shift+Down on the last line of a cell stays in that cell, with no undo step', async () => {
      booted = await bootExact(structuredClone(TABLE));
      const b = booted;
      const cell = cellOf(b, 'y');

      expect(cell, 'y sits in a cell').not.toBeNull();

      await expectNoOp(b, 'y', () => moveDown(b, 'y'));

      expect(cellOf(b, 'y')).toBe(cell);
      expect(cellOf(b, 'x')).toBe(cell);
    });
  });

  describe('toggles and nesting', () => {
    it('G5-5: Cmd+Shift+Up on the first child of an open toggle stays put, not into the collapsed toggle above', async () => {
      booted = await bootExact([
        { id: 'tc', type: 'toggle', data: { text: 'closed' }, content: ['tck'] },
        P('tck', 'hidden kid', 'tc'),
        { id: 'to', type: 'toggle', data: { text: 'open', isOpen: true }, content: ['o1', 'o2'] },
        P('o1', 'first', 'to'),
        P('o2', 'second', 'to'),
      ]);
      const b = booted;

      expect(openState(b.root, 'to')).toBe('true');
      await expectNoOp(b, 'o1', () => moveUp(b, 'o1'));

      expect(openState(b.root, 'tc')).toBe('false');
      expect(contentOf((await b.editor.save()).blocks, 'tc')).toEqual(['tck']);
    });

    it('G5-6: Cmd+Shift+Up on a depth-2 list item past a sibling with sub-items lands before it, not among its sub-items', async () => {
      const L = (id: string, text: string, parent?: string, content?: string[]): OutputBlockData => ({
        id, type: 'list', data: { text, style: 'unordered' }, ...(parent === undefined ? {} : { parent }), ...(content === undefined ? {} : { content }),
      });

      booted = await bootExact([
        L('a', 'root item', undefined, ['m']),
        L('m', 'depth one', 'a', ['s', 't']),
        L('s', 'sibling', 'm', ['s1', 's2']),
        L('s1', 'sub one', 's'),
        L('s2', 'sub two', 's'),
        L('t', 'mover', 'm'),
      ]);
      const b = booted;

      const { after } = await expectExactUndo(b, () => moveUp(b, 't'));

      expect(parentOf(after.saved, 't')).toBe('m');
      expect(contentOf(after.saved, 'm')).toEqual(['t', 's']);
      expect(contentOf(after.saved, 's')).toEqual(['s1', 's2']);
      expect(contentOf(after.saved, 't') ?? []).toEqual([]);
      expect(ids(after.saved)).toEqual(['a', 'm', 't', 's', 's1', 's2']);
    });

    it('G5-7: Cmd+Shift+Down on a depth-3 line past a collapsed toggle sibling lands after its hidden child, visible', async () => {
      booted = await bootExact([
        { id: 'a', type: 'paragraph', data: { text: 'one' }, content: ['b'] },
        { id: 'b', type: 'paragraph', data: { text: 'two' }, parent: 'a', content: ['c'] },
        { id: 'c', type: 'paragraph', data: { text: 'three' }, parent: 'b', content: ['x', 't'] },
        P('x', 'mover', 'c'),
        { id: 't', type: 'toggle', data: { text: 'closed' }, parent: 'c', content: ['tk'] },
        P('tk', 'hidden kid', 't'),
        P('z', 'after'),
      ]);
      const b = booted;

      const { after } = await expectExactUndo(b, async () => {
        await moveDown(b, 'x');
        expect(openState(b.root, 't'), 'the toggle stays collapsed').toBe('false');
      });

      expect(contentOf(after.saved, 'c')).toEqual(['t', 'x']);
      expect(contentOf(after.saved, 't')).toEqual(['tk']);
      expect(ids(after.saved)).toEqual(['a', 'b', 'c', 't', 'tk', 'x', 'z']);
      expect(hiddenIn(after, 'x')).toBe(false);
      expect(hiddenIn(after, 'tk')).toBe(true);
    });

    // RULES K25 (containers.md rule 13, Notion live): a first child goes out above its container.
    it('G5-8: Cmd+Shift+Up on a selected callout at the top of an open toggle in a column goes out above the toggle, in the column', async () => {
      booted = await bootExact([
        { id: 'cl', type: 'column_list', data: {}, content: ['k1', 'k2'] },
        { id: 'k1', type: 'column', data: {}, parent: 'cl', content: ['above', 'tg'] },
        P('above', 'above', 'k1'),
        { id: 'tg', type: 'toggle', data: { text: 'open', isOpen: true }, parent: 'k1', content: ['co', 'after'] },
        { id: 'co', type: 'callout', data: {}, parent: 'tg', content: ['co1'] },
        P('co1', 'in callout', 'co'),
        P('after', 'after', 'tg'),
        { id: 'k2', type: 'column', data: {}, parent: 'cl', content: ['r'] },
        P('r', 'right', 'k2'),
      ]);
      const b = booted;
      let selectedAfterMove: string[] = [];

      const { after } = await expectExactUndo(b, async () => {
        select(b, ['co']);
        await pressOnDocument('ArrowUp');
        selectedAfterMove = selectionOf(b).selectedBlocks.map(block => block.id);
        selectionOf(b).clearSelection();
      });

      expect(contentOf(after.saved, 'k1')).toEqual(['above', 'co', 'tg']);
      expect(contentOf(after.saved, 'tg')).toEqual(['after']);
      expect(contentOf(after.saved, 'co')).toEqual(['co1']);
      expect(selectedAfterMove).toContain('co');
    });

    it('G5-8b: Cmd+Shift+Down on that callout swaps it with the next line inside the toggle, in one undo step', async () => {
      booted = await bootExact([
        { id: 'cl', type: 'column_list', data: {}, content: ['k1', 'k2'] },
        { id: 'k1', type: 'column', data: {}, parent: 'cl', content: ['above', 'tg'] },
        P('above', 'above', 'k1'),
        { id: 'tg', type: 'toggle', data: { text: 'open', isOpen: true }, parent: 'k1', content: ['co', 'after'] },
        { id: 'co', type: 'callout', data: {}, parent: 'tg', content: ['co1'] },
        P('co1', 'in callout', 'co'),
        P('after', 'after', 'tg'),
        { id: 'k2', type: 'column', data: {}, parent: 'cl', content: ['r'] },
        P('r', 'right', 'k2'),
      ]);
      const b = booted;

      const { after } = await expectExactUndo(b, async () => {
        select(b, ['co']);
        await pressOnDocument('ArrowDown');
        selectionOf(b).clearSelection();
      });

      expect(contentOf(after.saved, 'tg')).toEqual(['after', 'co']);
      expect(contentOf(after.saved, 'co')).toEqual(['co1']);
      expect(hiddenIn(after, 'co1')).toBe(false);
    });
  });

  describe('document edges', () => {
    it('G5-9: Cmd+Shift+Down on the last block of the document does nothing and leaves no undo step', async () => {
      booted = await bootExact([P('a', 'one'), P('z', 'last')]);
      const b = booted;

      await expectNoOp(b, 'z', () => moveDown(b, 'z'));
    });

    it('G5-9b: Cmd+Shift+Down on the last child of an open toggle that ends the document stays in the toggle', async () => {
      booted = await bootExact([
        P('a', 'one'),
        { id: 'tg', type: 'toggle', data: { text: 'open', isOpen: true }, content: ['k1', 'k2'] },
        P('k1', 'kid one', 'tg'),
        P('k2', 'kid two', 'tg'),
      ]);
      const b = booted;

      await expectNoOp(b, 'k2', () => moveDown(b, 'k2'));
    });

    it('G5-10: Cmd+Shift+Up on the first block of the document does nothing and leaves no undo step', async () => {
      booted = await bootExact([P('a', 'first'), P('z', 'two')]);
      const b = booted;

      await expectNoOp(b, 'a', () => moveUp(b, 'a'));
    });
  });

  describe('block selections', () => {
    // RULES K25 (containers.md rule 13, Notion live): a column's first block goes out above the column list.
    it('G5-11: Cmd+Shift+Up on two selected lines whose top is the first in a column goes out above the column list and keeps the selection', async () => {
      booted = await bootExact([
        P('pre', 'above'),
        { id: 'cl', type: 'column_list', data: {}, content: ['k1', 'k2'] },
        { id: 'k1', type: 'column', data: {}, parent: 'cl', content: ['l1', 'l2', 'l3'] },
        P('l1', 'one', 'k1'),
        P('l2', 'two', 'k1'),
        P('l3', 'three', 'k1'),
        { id: 'k2', type: 'column', data: {}, parent: 'cl', content: ['r'] },
        P('r', 'right', 'k2'),
      ]);
      const b = booted;
      let selectedAfterMove: string[] = [];

      const { after } = await expectExactUndo(b, async () => {
        select(b, ['l1', 'l2']);
        await pressOnDocument('ArrowUp');
        selectedAfterMove = selectionOf(b).selectedBlocks.map(block => block.id);
        selectionOf(b).clearSelection();
      });

      const roots = (after.saved as Saved[]).filter(block => block.parent === undefined).map(block => block.id);

      expect(roots).toEqual(['pre', 'l1', 'l2', 'cl']);
      expect(contentOf(after.saved, 'k1')).toEqual(['l3']);
      expect(selectedAfterMove).toEqual(['l1', 'l2']);
    });

    it('G5-12: Cmd+Shift+Down on a selected collapsed toggle and the line after it moves both, toggle still collapsed', async () => {
      booted = await bootExact([
        { id: 't', type: 'toggle', data: { text: 'closed' }, content: ['tk'] },
        P('tk', 'hidden kid', 't'),
        P('x', 'line', undefined),
        P('y', 'next', undefined),
      ]);
      const b = booted;
      let selectedBeforeMove: string[] = [];

      const { after } = await expectExactUndo(b, async () => {
        select(b, ['t', 'x']);
        selectedBeforeMove = selectionOf(b).selectedBlocks.map(block => block.id);
        await pressOnDocument('ArrowDown');
        expect(openState(b.root, 't'), 'the toggle stays collapsed').toBe('false');
        selectionOf(b).clearSelection();
      });

      expect(selectedBeforeMove).toEqual(expect.arrayContaining(['t', 'x']));
      expect(ids(after.saved)).toEqual(['y', 't', 'tk', 'x']);
      expect(contentOf(after.saved, 't')).toEqual(['tk']);
      expect(hiddenIn(after, 'tk')).toBe(true);
      expect(hiddenIn(after, 'x')).toBe(false);
    });
  });

  describe('drag', () => {
    it('G5-19: a callout holding a collapsed toggle dragged into a column keeps the toggle collapsed through undo and redo', async () => {
      booted = await bootExact([
        { id: 'cl', type: 'column_list', data: {}, content: ['k1', 'k2'] },
        { id: 'k1', type: 'column', data: {}, parent: 'cl', content: ['l'] },
        P('l', 'left', 'k1'),
        { id: 'k2', type: 'column', data: {}, parent: 'cl', content: ['r'] },
        P('r', 'right', 'k2'),
        P('mid', 'middle'),
        { id: 'co', type: 'callout', data: {}, content: ['t'] },
        { id: 't', type: 'toggle', data: { text: 'closed' }, parent: 'co', content: ['tk'] },
        P('tk', 'hidden kid', 't'),
        P('z', 'end'),
      ]);
      const b = booted;
      const { blockManager, dragManager: { real: dragManager } } = (b.editor as unknown as DragInternal).module;

      const { after } = await expectExactUndo(b, async () => {
        dragManager.lazyInit();
        const co = blockManager.getBlockById('co');

        // What onMouseUp does for a block dragged by its handle: it and its descendants.
        dragManager.handleDrop(co, [co, ...dragManager.getHierarchyDescendants(co)], blockManager.getBlockById('l'), 'bottom');
        await settle();
        selectionOf(b).clearSelection();
      });

      expect(openState(b.root, 't'), 'the toggle stays collapsed').toBe('false');
      expect(contentOf(after.saved, 'k1')).toEqual(['l', 'co']);
      expect(contentOf(after.saved, 'co')).toEqual(['t']);
      expect(contentOf(after.saved, 't')).toEqual(['tk']);
      expect(hiddenIn(after, 'tk')).toBe(true);
    });
  });

  describe('row page body', () => {
    it('G5-13: Cmd+Shift+Up on a row page line past a comment thread moves it above the line the user sees', async () => {
      booted = await bootExact([
        {
          id: 'db',
          type: 'database',
          data: {
            title: 'Tasks',
            schema: [{ id: 'tt', name: 'Name', type: 'title', position: 'a0' }],
            views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['tt'], openPagesIn: 'side' }],
            activeViewId: 'v',
          },
          content: ['r1'],
        },
        { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { tt: 'Row' }, position: 'a0' }, content: ['b1', 'c1', 'b2'] },
        P('b1', 'one', 'r1'),
        { id: 'c1', type: 'database-comment', parent: 'r1', data: { text: 'a comment', createdAt: 1 } },
        P('b2', 'two', 'r1'),
        P('out', 'outside'),
      ], { tools: { ...ALL_TOOLS, 'database-comment': DatabaseComment } });
      const b = booted;

      b.root.querySelector<HTMLElement>('[data-row-id="r1"] [data-blok-database-table-open]')?.click();
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      expect(concealed('b2'), 'the row page opened').toBe(false);
      expect(b.editor.history.canUndo(), 'opening the page left an undo step').toBe(false);

      await moveUp(b, 'b2');
      b.editor.module.yjsManager.stopCapturing();
      const saved = (await b.editor.save()).blocks;
      const body = (contentOf(saved, 'r1') ?? []).filter(id => id !== 'c1');

      expect(body, 'the visible order changed').toEqual(['b2', 'b1']);
      expect(contentOf(saved, 'r1')).toContain('c1');
      expect(parentOf(saved, 'b2')).toBe('r1');
      expect(concealed('b2')).toBe(false);

      b.editor.history.undo();
      await settle();
      expect(contentOf((await b.editor.save()).blocks, 'r1')).toEqual(['b1', 'c1', 'b2']);
      expect(b.editor.history.canUndo(), 'the move took more than one undo step').toBe(false);
    });
  });
});
