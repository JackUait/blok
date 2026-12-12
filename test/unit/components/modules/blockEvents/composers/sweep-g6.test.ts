import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../../../types';
import { DocumentStore } from '../../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../../src/components/modules/yjs/serializer';
import { bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted } from '../../../../undo-audit/helpers/exactness';

/**
 * Sweep G6: document edges, deep nesting, list levels, peers and read-only,
 * for Enter, Tab, Shift+Tab, arrows, Backspace and Delete.
 * Keys act on what the user sees, content never hides or leaves its
 * container unasked, and one undo restores the document exactly.
 */

type Block = OutputBlockData;
type Where = 'start' | 'end';

interface LiveBlock {
  id: string;
  name: string;
  parentId: string | null;
  holder: HTMLElement;
}

interface Rich {
  readOnly: { set: (state: boolean) => Promise<boolean> };
  blocks: Record<string, (...args: unknown[]) => unknown>;
  module: {
    blockManager: {
      blocks: LiveBlock[];
      currentBlock?: { id: string };
      getBlockById: (id: string) => LiveBlock | undefined;
      setCurrentBlockByChildNode: (node: Node) => unknown;
    };
    yjsManager: {
      applyRemoteUpdate: (update: Uint8Array, origin?: unknown) => void;
      encodeStateAsUpdate: (sv?: Uint8Array) => Uint8Array;
      getStateVector: () => Uint8Array;
      stopCapturing: () => void;
      toJSON: () => Block[];
    };
  };
}

const rich = (b: Booted): Rich => b.editor as unknown as Rich;

const at = (parent?: string): { parent?: string } => (parent === undefined ? {} : { parent });

const toggle = (id: string, text: string, content: string[], open: boolean, parent?: string): Block =>
  ({ id, type: 'toggle', data: { text, ...(open ? { isOpen: true } : {}) }, content, ...at(parent) });
const heading = (id: string, text: string, content: string[], parent?: string): Block =>
  ({ id, type: 'header', data: { text, level: 2, isToggleable: true }, content, ...at(parent) });
const callout = (id: string, content: string[], parent?: string): Block =>
  ({ id, type: 'callout', data: { emoji: '' }, content, ...at(parent) });
const item = (id: string, text: string, parent?: string, content?: string[]): Block =>
  ({ id, type: 'list', data: { text, style: 'unordered' }, ...at(parent), ...(content === undefined ? {} : { content }) });
const columns = (id: string, left: string[], right: string[], parent?: string): Block[] => [
  { id, type: 'column_list', data: {}, content: [`${id}1`, `${id}2`], ...at(parent) },
  { id: `${id}1`, type: 'column', data: {}, parent: id, content: left },
  { id: `${id}2`, type: 'column', data: {}, parent: id, content: right },
];
const tabs = (id: string, first: string[], second: string[], parent?: string): Block[] => [
  { id, type: 'tabs', data: {}, content: [`${id}1`, `${id}2`], ...at(parent) },
  { id: `${id}1`, type: 'tab', data: { title: 'Alpha' }, parent: id, content: first },
  { id: `${id}2`, type: 'tab', data: { title: 'Beta' }, parent: id, content: second },
];
/** A 1x2 table: the first cell holds `left`, the second `right`. */
const table = (id: string, left: string[], right: string[]): Block => ({
  id,
  type: 'table',
  data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: left }, { blocks: right }]] },
  content: [...left, ...right],
});
const database = (id: string, rows: Array<{ id: string; title: string; body?: string[] }>): Block[] => [
  {
    id,
    type: 'database',
    data: {
      schema: [{ id: 'nm', name: 'Name', type: 'title', position: 'a0' }],
      views: [
        { id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] },
        { id: 'v2', name: 'Board', type: 'board', position: 'a1', sorts: [], filters: [], visibleProperties: [] },
      ],
      activeViewId: 'v',
    },
    content: rows.map(row => row.id),
  },
  ...rows.map((row, index) => ({
    id: row.id,
    type: 'database-row',
    parent: id,
    data: { properties: { nm: row.title }, position: `a${index}` },
    ...(row.body === undefined ? {} : { content: row.body }),
  })),
];

const EDITABLE = '[contenteditable="true"], [contenteditable="plaintext-only"]';

const ownEditable = (root: HTMLElement, id: string): HTMLElement => {
  const holder = holderOf(root, id);
  const editable = Array.from(holder.querySelectorAll<HTMLElement>(EDITABLE))
    .find(element => element.closest('[data-blok-id]') === holder);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }

  return editable;
};

/** The block's own text element, editable or not (read-only mode turns editing off). */
const ownTextHost = (root: HTMLElement, id: string): HTMLElement => {
  const holder = holderOf(root, id);
  const host = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable]'))
    .find(element => element.closest('[data-blok-id]') === holder);

  return host ?? holder;
};

const placeCaret = (target: HTMLElement, where: Where): void => {
  const range = document.createRange();

  target.focus();
  range.selectNodeContents(target);
  range.collapse(where === 'start');
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
};

const press = async (b: Booted, id: string, where: Where, key: string, init: KeyboardEventInit = {}): Promise<void> => {
  const editable = ownEditable(b.root, id);

  placeCaret(editable, where);
  // Stands in for the debounced selectionchange that sets the current block in a browser.
  rich(b).module.blockManager.setCurrentBlockByChildNode(editable);
  editable.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true, ...init }));
  await settle();
};

/** Puts the caret at the end of `id`, as a click would. */
const caretAtEnd = (b: Booted, id: string): void => {
  const editable = ownEditable(b.root, id);

  placeCaret(editable, 'end');
  rich(b).module.blockManager.setCurrentBlockByChildNode(editable);
};

const model = (b: Booted): Block[] => rich(b).module.yjsManager.toJSON();
const modelIds = (b: Booted): string[] => model(b).map(block => block.id ?? '');
const parentIn = (b: Booted, id: string): string | null => {
  const found = model(b).find(block => block.id === id);

  return typeof found?.parent === 'string' ? found.parent : null;
};
const textIn = (b: Booted, id: string): string => {
  const raw = model(b).find(block => block.id === id)?.data.text;

  if (Array.isArray(raw)) {
    return raw.map(run => (run as { text?: string }).text ?? '').join('');
  }

  return typeof raw === 'string' ? raw : '';
};

/** Hidden by a `hidden` class or attribute anywhere up the DOM. */
const isHiddenInDom = (el: Element | null): boolean => {
  for (let cursor = el; cursor !== null; cursor = cursor.parentElement) {
    if (cursor instanceof HTMLElement && (cursor.hidden || cursor.classList.contains('hidden'))) {
      return true;
    }
  }

  return false;
};

const visible = (b: Booted, id: string): boolean => !isHiddenInDom(holderOf(b.root, id));

const caretBlockId = (): string | null => {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

  return element?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null;
};

const currentBlockId = (b: Booted): string | null => rich(b).module.blockManager.currentBlock?.id ?? null;

const expectCaretVisibleIn = (b: Booted, id: string): void => {
  expect(caretBlockId(), 'caret block').toBe(id);
  expect(visible(b, id), 'caret block visible').toBe(true);
  expect(currentBlockId(b), 'current block').toBe(id);
};

/** Caret and current block are in a live, visible holder. */
const expectCaretNotHidden = (b: Booted): void => {
  const caret = caretBlockId();
  const current = currentBlockId(b);

  if (caret !== null) {
    expect(isHiddenInDom(b.root.querySelector(`[data-blok-id="${caret}"]`)), `caret block ${caret} hidden`).toBe(false);
  }
  const currentHolder = current === null ? null : b.root.querySelector(`[data-blok-id="${current}"]`);

  expect(current === null || currentHolder !== null, `current block ${String(current)} is gone`).toBe(true);
  expect(isHiddenInDom(currentHolder), `current block ${String(current)} hidden`).toBe(false);
};

/** A gesture that changes nothing and leaves no undo step. */
const expectNoOp = async (b: Booted, action: () => Promise<unknown>): Promise<void> => {
  const before = await snapshot(b.editor, b.root);

  await action();
  b.editor.module.yjsManager.stopCapturing();
  const after = await snapshot(b.editor, b.root);

  expect(after).toEqual(before);
  expect(b.editor.history.canUndo()).toBe(false);
};

const isOpen = (b: Booted, id: string): string | null => {
  const holder = holderOf(b.root, id);

  return Array.from(holder.querySelectorAll('[data-blok-toggle-open]'))
    .find(element => element.closest('[data-blok-id]') === holder)
    ?.getAttribute('data-blok-toggle-open') ?? null;
};

const openSecondTab = async (b: Booted): Promise<void> => {
  const pill = Array.from(b.root.querySelectorAll<HTMLElement>('[role="tab"]')).find(element => element.textContent?.includes('Beta'));

  pill?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle();
  b.editor.module.yjsManager.stopCapturing();
};

const openRow = async (b: Booted, rowId: string, bodyId: string): Promise<void> => {
  expect(visible(b, bodyId), 'the row page starts closed').toBe(false);
  b.root.querySelector(`[data-row-id="${rowId}"] [data-blok-database-table-open]`)
    ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle();
  b.editor.module.yjsManager.stopCapturing();
  expect(visible(b, bodyId), 'the row page opened').toBe(true);
};

/** The table's cell lists, read from the model. */
const cellsIn = (b: Booted, tableId: string): string[][] => {
  const data = model(b).find(block => block.id === tableId)?.data as { content?: Array<Array<{ blocks?: string[] }>> } | undefined;

  return (data?.content ?? []).flat().map(cell => cell.blocks ?? []);
};

describe('sweep G6: document edges, deep nesting, lists, peers and read-only', () => {
  let booted: Booted | undefined;
  const peers: DocumentStore[] = [];

  const boot = async (blocks: Block[]): Promise<Booted> => {
    booted = await bootExact(blocks);

    return booted;
  };

  const withPeer = async (blocks: Block[]): Promise<{ b: Booted; peer: DocumentStore; push: () => Promise<void> }> => {
    const b = await boot(blocks);
    const peer = new DocumentStore(new YBlockSerializer());
    const yjs = rich(b).module.yjsManager;

    peers.push(peer);
    peer.applyRemoteUpdate(yjs.encodeStateAsUpdate(peer.getStateVector()));

    return {
      b,
      peer,
      push: async () => {
        peer.applyRemoteUpdate(yjs.encodeStateAsUpdate(peer.getStateVector()));
        yjs.applyRemoteUpdate(peer.encodeStateAsUpdate(yjs.getStateVector()), 'peer');
        await settle();
      },
    };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    peers.splice(0).forEach(peer => peer.destroy());
    vi.restoreAllMocks();
  });

  describe('document edges', () => {
    it('G6-up-first-line-callout-first: ArrowUp on the first line of a callout that starts the document keeps the caret and changes nothing', async () => {
      const b = await boot([callout('co', ['a', 'a2']), P('a', 'alpha', 'co'), P('a2', 'beta', 'co'), P('x', 'after')]);

      await expectNoOp(b, () => press(b, 'a', 'start', 'ArrowUp'));
      expectCaretVisibleIn(b, 'a');
    });

    it('G6-down-last-collapsed-toggle: ArrowDown on a collapsed toggle that ends the document never enters its hidden child', async () => {
      const b = await boot([P('z', 'before'), toggle('t', 'Title', ['k'], false), P('k', 'kid', 't')]);

      await expectNoOp(b, () => press(b, 't', 'end', 'ArrowDown'));
      expect(caretBlockId()).not.toBe('k');
      expect(currentBlockId(b)).not.toBe('k');
      expectCaretNotHidden(b);
    });

    it('G6-down-last-collapsed-heading: ArrowDown on a collapsed heading that ends the document never enters its hidden child', async () => {
      const b = await boot([P('z', 'before'), heading('h', 'Head', ['k']), P('k', 'kid', 'h')]);

      await expectNoOp(b, () => press(b, 'h', 'end', 'ArrowDown'));
      expect(caretBlockId()).not.toBe('k');
      expect(currentBlockId(b)).not.toBe('k');
      expectCaretNotHidden(b);
    });

    it('G6-right-last-collapsed-toggle: ArrowRight at the end of a collapsed toggle that ends the document never enters its hidden child', async () => {
      const b = await boot([P('z', 'before'), toggle('t', 'Title', ['k'], false), P('k', 'kid', 't')]);

      await expectNoOp(b, () => press(b, 't', 'end', 'ArrowRight'));
      expect(caretBlockId()).not.toBe('k');
      expect(currentBlockId(b)).not.toBe('k');
      expectCaretNotHidden(b);
    });

    it('G6-delete-end-last-child-open-toggle-doc-end: Delete at the end of the last line, the last child of an open toggle, changes nothing', async () => {
      const b = await boot([P('z', 'before'), toggle('o', 'Outer', ['a', 'e'], true), P('a', 'alpha', 'o'), P('e', 'end', 'o')]);

      await expectNoOp(b, () => press(b, 'e', 'end', 'Delete'));
      expectCaretVisibleIn(b, 'e');
    });

    it('G6-backspace-only-collapsed-toggle: Backspace at the start of a collapsed toggle that is the only block keeps its children, visible, one undo step', async () => {
      const b = await boot([toggle('t', 'Title', ['k1', 'k2'], false), P('k1', 'kid one', 't'), P('k2', 'kid two', 't')]);

      await expectExactUndo(b, () => press(b, 't', 'start', 'Backspace'));
      b.editor.history.redo();
      await settle();

      expect(modelIds(b)).toEqual(expect.arrayContaining(['k1', 'k2']));
      expect(textIn(b, 'k1')).toBe('kid one');
      expect(textIn(b, 'k2')).toBe('kid two');
      expect(visible(b, 'k1')).toBe(true);
      expect(visible(b, 'k2')).toBe(true);
    });
  });

  describe('Enter in deep containers', () => {
    it('G6-enter-empty-last-callout-in-toggle-in-column: the empty line leaves the callout one level, into the toggle, visible, one undo step', async () => {
      const b = await boot([
        ...columns('cl', ['o'], ['r']),
        toggle('o', 'Outer', ['co'], true, 'cl1'),
        callout('co', ['a', 'e'], 'o'),
        P('a', 'alpha', 'co'),
        P('e', '', 'co'),
        P('r', 'right', 'cl2'),
      ]);

      await expectExactUndo(b, () => press(b, 'e', 'end', 'Enter'));
      b.editor.history.redo();
      await settle();

      expect(parentIn(b, 'e')).toBe('o');
      expect(modelIds(b)).toEqual(['cl', 'cl1', 'o', 'co', 'a', 'e', 'cl2', 'r']);
      expect(visible(b, 'e')).toBe(true);
    });

    it('G6-enter-empty-last-in-table-cell: a new line comes in the same cell, visible, one undo step', async () => {
      const b = await boot([table('tbl', ['a', 'e'], ['c']), P('a', 'A', 'tbl'), P('e', '', 'tbl'), P('c', 'C', 'tbl'), P('x', 'after')]);

      await expectExactUndo(b, () => press(b, 'e', 'end', 'Enter'));
      b.editor.history.redo();
      await settle();

      const [first, second] = cellsIn(b, 'tbl');
      const created = first.find(id => !['a', 'e'].includes(id));

      expect(created, 'a new line in the first cell').toBeDefined();
      expect(first.slice(0, 2)).toEqual(['a', 'e']);
      expect(second).toEqual(['c']);
      expect(parentIn(b, created ?? '')).toBe('tbl');
      expect(visible(b, created ?? '')).toBe(true);
      expectCaretVisibleIn(b, created ?? '');
    });

    it('G6-enter-empty-body-line-row-page: in an open row page a new line stays in the row, visible, one undo step', async () => {
      const b = await boot([
        ...database('db', [{ id: 'r1', title: 'One', body: ['b1', 'b2'] }, { id: 'r2', title: 'Two' }]),
        P('b1', 'first', 'r1'),
        P('b2', '', 'r1'),
        P('x', 'after'),
      ]);

      await openRow(b, 'r1', 'b1');
      await expectExactUndo(b, () => press(b, 'b2', 'end', 'Enter'));
      b.editor.history.redo();
      await settle();

      const created = modelIds(b).find(id => !['db', 'r1', 'r2', 'b1', 'b2', 'x'].includes(id)) ?? '';

      expect(created).not.toBe('');
      expect(parentIn(b, created)).toBe('r1');
      expect(parentIn(b, 'b2')).toBe('r1');
      expect(visible(b, created)).toBe(true);
    });
  });

  describe('Tab and Shift+Tab', () => {
    it('G6-tab-first-in-column: Tab on the first line of a column changes nothing', async () => {
      const b = await boot([...columns('cl', ['l1', 'l2'], ['r']), P('l1', 'one', 'cl1'), P('l2', 'two', 'cl1'), P('r', 'right', 'cl2')]);

      await expectNoOp(b, () => press(b, 'l1', 'end', 'Tab'));
    });

    it('G6-tab-first-in-table-cell: Tab on the first line of a cell nests nothing; the caret stays in the table', async () => {
      const b = await boot([table('tbl', ['a', 'a2'], ['c']), P('a', 'A', 'tbl'), P('a2', 'A2', 'tbl'), P('c', 'C', 'tbl')]);

      await expectNoOp(b, () => press(b, 'a', 'end', 'Tab'));
      expect(['a', 'a2', 'c']).toContain(caretBlockId());
    });

    it('G6-tab-after-callout-in-active-tab: the line becomes the callout\'s last child inside the same tab, visible, one undo step', async () => {
      const b = await boot([
        ...tabs('tb', ['co', 'x'], ['z']),
        callout('co', ['a'], 'tb1'),
        P('a', 'alpha', 'co'),
        P('x', 'line', 'tb1'),
        P('z', 'beta', 'tb2'),
      ]);

      await expectExactUndo(b, () => press(b, 'x', 'end', 'Tab'));
      b.editor.history.redo();
      await settle();

      expect(parentIn(b, 'x')).toBe('co');
      expect(parentIn(b, 'co')).toBe('tb1');
      expect(visible(b, 'x')).toBe(true);
      expect(visible(b, 'z')).toBe(false);
    });

    it('G6-shift-tab-list-depth-3-in-callout: the item outdents one level and stays in the callout, one undo step', async () => {
      const b = await boot([
        callout('co', ['l1']),
        item('l1', 'one', 'co', ['l2']),
        item('l2', 'two', 'l1', ['l3']),
        item('l3', 'three', 'l2'),
      ]);

      await expectExactUndo(b, () => press(b, 'l3', 'end', 'Tab', { shiftKey: true }));
      b.editor.history.redo();
      await settle();

      expect(parentIn(b, 'l3')).toBe('l1');
      expect(parentIn(b, 'l1')).toBe('co');
      expect(modelIds(b)).toEqual(['co', 'l1', 'l2', 'l3']);
      expect(visible(b, 'l3')).toBe(true);
    });

    it('G6-shift-tab-list-depth-2-under-last-child-of-open-toggle: the item lands in the toggle after its parent, visible, one undo step', async () => {
      const b = await boot([
        toggle('o', 'Outer', ['p1', 'l1'], true),
        P('p1', 'first', 'o'),
        item('l1', 'one', 'o', ['l2']),
        item('l2', 'two', 'l1'),
        P('x', 'after'),
      ]);

      await expectExactUndo(b, () => press(b, 'l2', 'end', 'Tab', { shiftKey: true }));
      b.editor.history.redo();
      await settle();

      expect(parentIn(b, 'l2')).toBe('o');
      expect(parentIn(b, 'x')).toBeNull();
      expect(modelIds(b)).toEqual(['o', 'p1', 'l1', 'l2', 'x']);
      expect(visible(b, 'l2')).toBe(true);
    });

    it('G6-tab-list-after-item-ending-in-collapsed-toggle: the item nests under the previous item, not into the hidden toggle, one undo step', async () => {
      const b = await boot([
        item('l1', 'one', undefined, ['t']),
        toggle('t', 'Title', ['k'], false, 'l1'),
        P('k', 'kid', 't'),
        item('l2', 'two'),
      ]);

      await expectExactUndo(b, () => press(b, 'l2', 'end', 'Tab'));
      b.editor.history.redo();
      await settle();

      expect(parentIn(b, 'l2')).toBe('l1');
      expect(modelIds(b)).toEqual(['l1', 't', 'k', 'l2']);
      expect(visible(b, 'l2')).toBe(true);
      expect(isOpen(b, 't')).toBe('false');
    });

    it('G6-shift-tab-first-in-table-cell: Shift+Tab on the first line of the first cell changes nothing; the caret stays in the cell', async () => {
      const b = await boot([table('tbl', ['a', 'a2'], ['c']), P('a', 'A', 'tbl'), P('a2', 'A2', 'tbl'), P('c', 'C', 'tbl'), P('x', 'after')]);

      await expectNoOp(b, () => press(b, 'a', 'end', 'Tab', { shiftKey: true }));
      expect(['a', 'a2', 'c']).toContain(caretBlockId());
    });
  });

  describe('Backspace deep inside tabs in a column', () => {
    const deep = (first: string): Block[] => [
      ...columns('cl', ['tb'], ['r']),
      ...tabs('tb', ['co'], ['z'], 'cl1'),
      callout('co', ['a', 'b2'], 'tb1'),
      P('a', first, 'co'),
      P('b2', 'second', 'co'),
      P('z', 'beta', 'tb2'),
      P('r', 'right', 'cl2'),
    ];

    it('G6-backspace-first-callout-line-in-tab-in-column: a first line with text stays put', async () => {
      const b = await boot(deep('alpha'));

      await expectNoOp(b, () => press(b, 'a', 'start', 'Backspace'));
      expectCaretVisibleIn(b, 'a');
    });

    it('G6-backspace-empty-first-callout-line-in-tab-in-column: an empty first line goes; the caret moves to the next line in the callout, one undo step', async () => {
      const b = await boot(deep(''));

      await expectExactUndo(b, () => press(b, 'a', 'start', 'Backspace'));
      b.editor.history.redo();
      await settle();

      expect(modelIds(b)).not.toContain('a');
      expect(parentIn(b, 'b2')).toBe('co');
      expect(parentIn(b, 'co')).toBe('tb1');
      expect(visible(b, 'z')).toBe(false);
    });
  });

  describe('peer edits', () => {
    it('G6-peer-insert-inactive-tab-then-local-enter-undo: undo removes only the local line; the peer block stays in the hidden tab', async () => {
      const { b, peer, push } = await withPeer([...tabs('tb', ['a1'], ['b1']), P('a1', 'alpha', 'tb1'), P('b1', 'beta', 'tb2')]);

      peer.addBlockAt({ id: 'pb', type: 'paragraph', data: { text: 'peer' } }, { parentId: 'tb2', afterId: 'b1' });
      await push();
      expect(visible(b, 'pb')).toBe(false);

      const { after } = await expectExactUndo(b, () => press(b, 'a1', 'end', 'Enter'));
      const created = (after.model.blocks as Block[]).map(block => block.id ?? '')
        .find(id => !['tb', 'tb1', 'a1', 'tb2', 'b1', 'pb'].includes(id)) ?? '';

      b.editor.history.redo();
      await settle();
      expect(parentIn(b, created)).toBe('tb1');
      expect(visible(b, created)).toBe(true);
      b.editor.history.undo();
      await settle();
      expect(parentIn(b, 'pb')).toBe('tb2');
      expect(visible(b, 'pb')).toBe(false);
      expect(visible(b, 'a1')).toBe(true);
    });

    it('G6-peer-deletes-caret-column: the caret leaves the removed block, nothing local is undoable, and a later local edit undoes exactly', async () => {
      const { b, peer, push } = await withPeer([
        ...columns('cl', ['l1'], ['r1']), P('l1', 'left', 'cl1'), P('r1', 'right', 'cl2'), P('x', 'after'),
      ]);

      caretAtEnd(b, 'l1');
      peer.transact(() => {
        peer.removeBlock('l1');
        peer.removeBlock('cl1');
      }, 'local');
      await push();

      expect(modelIds(b)).not.toContain('l1');
      expect(b.root.querySelector('[data-blok-id="l1"]')).toBeNull();
      expect(currentBlockId(b)).not.toBe('l1');
      expect(b.editor.history.canUndo()).toBe(false);

      await expectExactUndo(b, () => press(b, 'x', 'end', 'Enter'));
    });

    it('G6-peer-moves-caret-block-into-collapsed-toggle (current, question): visibility stays consistent and nothing is lost', async () => {
      const { b, peer, push } = await withPeer([toggle('t', 'Title', ['k'], false), P('k', 'kid', 't'), P('x', 'mine')]);

      caretAtEnd(b, 'x');
      peer.moveBlockTo('x', { parentId: 't', afterId: 'k' });
      await push();

      expect(parentIn(b, 'x')).toBe('t');
      expect(textIn(b, 'x')).toBe('mine');
      const hiddenNow = !visible(b, 'x');

      expect(hiddenNow).toBe(isOpen(b, 't') === 'false');
      expect(b.editor.history.canUndo()).toBe(false);
    });

    it('G6-peer-deletes-row-under-open-peek (current, question): the row is gone here, nothing local is undoable', async () => {
      const { b, peer, push } = await withPeer([
        ...database('db', [{ id: 'r1', title: 'One', body: ['b1'] }, { id: 'r2', title: 'Two' }]),
        P('b1', 'first', 'r1'),
        P('x', 'after'),
      ]);

      await openRow(b, 'r1', 'b1');
      peer.transact(() => {
        peer.removeBlock('b1');
        peer.removeBlock('r1');
      }, 'local');
      await push();

      expect(modelIds(b)).not.toContain('r1');
      expect(b.root.querySelector('[data-blok-id="b1"]')).toBeNull();
      expect(b.editor.history.canUndo()).toBe(false);
    });

    it('G6-peer-switches-view-under-open-peek (current, question): the row body is kept', async () => {
      const { b, peer, push } = await withPeer([
        ...database('db', [{ id: 'r1', title: 'One', body: ['b1'] }, { id: 'r2', title: 'Two' }]),
        P('b1', 'first', 'r1'),
        P('x', 'after'),
      ]);

      await openRow(b, 'r1', 'b1');
      peer.updateBlockData('db', 'activeViewId', 'v2');
      await push();

      expect(parentIn(b, 'b1')).toBe('r1');
      expect(textIn(b, 'b1')).toBe('first');
      expect(b.editor.history.canUndo()).toBe(false);
    });

    it('G6-peer-adds-cell-child-then-local-backspace-join: the join and its undo leave the peer line in the cell', async () => {
      const { b, peer, push } = await withPeer([
        table('tbl', ['a', 'a2'], ['c']), P('a', 'A', 'tbl'), P('a2', 'B', 'tbl'), P('c', 'C', 'tbl'),
      ]);

      // Keep each cell's id and rowId, as a Blok peer does: only the first cell's list grows.
      const peerTable = peer.toJSON().find(block => block.id === 'tbl')?.data as { content: Array<Array<{ blocks: string[] }>> };
      const grown = peerTable.content.map((row, r) => row.map((cell, c) => (r === 0 && c === 0 ? { ...cell, blocks: [...cell.blocks, 'pn'] } : cell)));

      peer.transact(() => {
        peer.addBlockAt({ id: 'pn', type: 'paragraph', data: { text: 'peer' } }, { parentId: 'tbl', afterId: 'a2' });
        peer.updateBlockData('tbl', 'content', grown);
      }, 'local');
      await push();
      expect(cellsIn(b, 'tbl')).toEqual([['a', 'a2', 'pn'], ['c']]);

      await expectExactUndo(b, () => press(b, 'a2', 'start', 'Backspace'));
      b.editor.history.redo();
      await settle();

      expect(textIn(b, 'a')).toBe('AB');
      expect(cellsIn(b, 'tbl')).toEqual([['a', 'pn'], ['c']]);
      expect(visible(b, 'pn')).toBe(true);
    });

    it('G6-local-edit-in-tab-peer-edit-elsewhere-undo: undo keeps the same tab open and keeps the peer edit', async () => {
      const { b, peer, push } = await withPeer([
        ...tabs('tb', ['a1'], ['b1']), P('a1', 'alpha', 'tb1'), P('b1', 'beta', 'tb2'), P('x', 'outside'),
      ]);

      await openSecondTab(b);
      expect(visible(b, 'b1')).toBe(true);
      await press(b, 'b1', 'end', 'Enter');
      b.editor.module.yjsManager.stopCapturing();
      const created = modelIds(b).find(id => !['tb', 'tb1', 'a1', 'tb2', 'b1', 'x'].includes(id)) ?? '';

      expect(parentIn(b, created)).toBe('tb2');
      peer.updateBlockData('x', 'text', 'peer edit');
      await push();

      b.editor.history.undo();
      await settle();

      expect(modelIds(b)).toEqual(['tb', 'tb1', 'a1', 'tb2', 'b1', 'x']);
      expect(textIn(b, 'x')).toBe('peer edit');
      expect(visible(b, 'b1')).toBe(true);
      expect(visible(b, 'a1')).toBe(false);
    });
  });

  describe('read-only mode', () => {
    const fixture = (): Block[] => [
      ...tabs('tb', ['a1', 'a2'], ['z']),
      P('a1', 'alpha', 'tb1'),
      P('a2', 'alpha two', 'tb1'),
      P('z', 'beta', 'tb2'),
      table('tbl', ['c1', 'c2'], ['d']),
      P('c1', 'cell one', 'tbl'),
      P('c2', 'cell two', 'tbl'),
      P('d', 'D', 'tbl'),
      P('x', 'after'),
    ];

    const pressReadOnly = async (b: Booted, id: string, where: Where, init: KeyboardEventInit): Promise<void> => {
      const host = ownTextHost(b.root, id);

      placeCaret(host, where);
      rich(b).module.blockManager.setCurrentBlockByChildNode(host);
      host.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
      await settle();
    };

    // [name, caret place, key, block in the tab, block in the cell]: each edits the document when not read-only.
    const GESTURES: Array<[string, Where, KeyboardEventInit, string, string]> = [
      ['Backspace', 'start', { key: 'Backspace', code: 'Backspace' }, 'a2', 'c2'],
      ['Delete', 'end', { key: 'Delete', code: 'Delete' }, 'a1', 'c1'],
      ['Enter', 'end', { key: 'Enter', code: 'Enter' }, 'a2', 'c2'],
      ['Ctrl+Shift+Up', 'start', { key: 'ArrowUp', code: 'ArrowUp', ctrlKey: true, shiftKey: true }, 'a2', 'c2'],
      ['Meta+Shift+Up', 'start', { key: 'ArrowUp', code: 'ArrowUp', metaKey: true, shiftKey: true }, 'a2', 'c2'],
      ['Meta+Shift+Down', 'start', { key: 'ArrowDown', code: 'ArrowDown', metaKey: true, shiftKey: true }, 'a1', 'c1'],
      ['Meta+D', 'start', { key: 'd', code: 'KeyD', metaKey: true }, 'a2', 'c2'],
    ];

    for (const [name, where, init, inTab, inCell] of GESTURES) {
      for (const id of [inTab, inCell]) {
        it(`G6-readonly-${name}-${id === inTab ? 'active-tab' : 'table-cell'}: ${name} changes nothing`, async () => {
          const b = await boot(fixture());

          await rich(b).readOnly.set(true);
          await settle();
          // save() refuses in read-only mode: compare the model and what the page shows.
          const look = (): unknown => ({
            model: JSON.stringify(model(b)),
            dom: Array.from(b.root.querySelectorAll('[data-blok-id]')).map(el => [
              el.getAttribute('data-blok-id'),
              el.parentElement?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null,
              isHiddenInDom(el),
              el.textContent,
            ]),
          });
          const before = look();

          await pressReadOnly(b, id, where, init);
          b.editor.module.yjsManager.stopCapturing();

          expect(look()).toEqual(before);
          expect(b.editor.history.canUndo()).toBe(false);
        });
      }
    }
  });
});
