import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../../../types';
import { DocumentStore } from '../../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../../src/components/modules/yjs/serializer';
import { bootExact, holderOf, P, settle, snapshot, type Booted, type Snapshot } from '../../../../undo-audit/helpers/exactness';

/**
 * Undo, redo and visibility around collapsed toggles, toggle headings,
 * inactive tabs, database row pages and peers.
 *
 * Every row checks one invariant at each stage: a block is hidden exactly when
 * a collapsed toggle, an inactive tab or a closed row is above it.
 */

type Api = Record<string, (...args: unknown[]) => unknown>;

interface LiveBlock {
  id: string;
  name: string;
  parentId: string | null;
  holder: HTMLElement;
}

interface Rich {
  blocks: Api;
  readOnly: { set: (state: boolean) => Promise<boolean> };
  module: {
    blockManager: {
      blocks: LiveBlock[];
      getBlockById: (id: string) => LiveBlock | undefined;
      setCurrentBlockByChildNode: (node: Node) => unknown;
    };
    blockSelection: { selectBlock: (block: LiveBlock) => void };
    blockEvents: { keydown: (event: KeyboardEvent) => void };
    yjsManager: {
      applyRemoteUpdate: (update: Uint8Array, origin?: unknown) => void;
      encodeStateAsUpdate: (sv?: Uint8Array) => Uint8Array;
      getStateVector: () => Uint8Array;
      stopCapturing: () => void;
    };
  };
}

const rich = (b: Booted): Rich => b.editor as unknown as Rich;
const api = (b: Booted): Api => rich(b).blocks;

const ownEditable = (root: HTMLElement, id: string): HTMLElement => {
  const holder = holderOf(root, id);
  const editable = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .find(element => element.closest('[data-blok-id]') === holder);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }

  return editable;
};

/** Puts the caret in `id`'s own editable at `at` characters, or at the end. */
const caretIn = (root: HTMLElement, id: string, at: number | 'end'): HTMLElement => {
  const editable = ownEditable(root, id);
  const range = document.createRange();

  editable.focus();
  if (at === 'end') {
    range.selectNodeContents(editable);
    range.collapse(false);
  } else {
    const text = document.createTreeWalker(editable, NodeFilter.SHOW_TEXT).nextNode();

    if (text === null) {
      range.setStart(editable, 0);
    } else {
      range.setStart(text, at);
    }
    range.collapse(true);
  }
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);

  return editable;
};

// Core's keydown switch reads keyCode; Tab does nothing without it.
const KEY_CODES: Record<string, number> = { Backspace: 8, Tab: 9, Enter: 13, Delete: 46 };

const press = async (b: Booted, id: string, key: string, at: number | 'end'): Promise<void> => {
  const editable = caretIn(b.root, id, at);

  // A real click sets the current block; Tab reads it.
  rich(b).module.blockManager.setCurrentBlockByChildNode(editable);
  editable.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, keyCode: KEY_CODES[key], bubbles: true, cancelable: true }));
  await settle();
};

const pressOnSelected = async (b: Booted, id: string, key: string): Promise<void> => {
  const { blockManager, blockSelection, blockEvents } = rich(b).module;
  const block = blockManager.getBlockById(id);

  if (block === undefined) {
    throw new Error(`no block ${id}`);
  }
  blockSelection.selectBlock(block);
  blockEvents.keydown(new KeyboardEvent('keydown', { key, code: key, keyCode: KEY_CODES[key], bubbles: true, cancelable: true }));
  await settle();
};

const ownOpen = (holder: HTMLElement): string | null =>
  Array.from(holder.querySelectorAll('[data-blok-toggle-open]'))
    .find(element => element.closest('[data-blok-id]') === holder)
    ?.getAttribute('data-blok-toggle-open') ?? null;

const openState = (b: Booted, id: string): string | null => ownOpen(holderOf(b.root, id));

const hiddenEl = (el: HTMLElement): boolean => el.classList.contains('hidden') || el.hasAttribute('hidden');

/** True when the block or any element above it hides it. */
const concealedHolder = (holder: HTMLElement, root: HTMLElement): boolean => {
  for (let el: HTMLElement | null = holder; el !== null && el !== root; el = el.parentElement) {
    if (hiddenEl(el)) {
      return true;
    }
  }

  return false;
};

const concealed = (b: Booted, id: string): boolean => concealedHolder(holderOf(b.root, id), b.root);

// Their own `hidden` is tool state (the inactive tab, the closed row), not a parent's.
const OWN_VISIBILITY = new Set(['tab', 'database-row', 'database']);

const hiddenByAncestor = (b: Booted, block: LiveBlock): boolean => {
  const { blockManager } = rich(b).module;

  for (
    let parent = block.parentId === null ? undefined : blockManager.getBlockById(block.parentId);
    parent !== undefined;
    parent = parent.parentId === null ? undefined : blockManager.getBlockById(parent.parentId)
  ) {
    if (ownOpen(parent.holder) === 'false' || (OWN_VISIBILITY.has(parent.name) && hiddenEl(parent.holder))) {
      return true;
    }
  }

  return false;
};

/** A block is hidden exactly when a collapsed toggle, inactive tab or closed row is above it. */
const expectConsistent = (b: Booted, when: string): void => {
  const wrong = rich(b).module.blockManager.blocks
    .filter(block => !OWN_VISIBILITY.has(block.name))
    .filter(block => concealedHolder(block.holder, b.root) !== hiddenByAncestor(b, block))
    .map(block => `${block.id} should ${hiddenByAncestor(b, block) ? 'be hidden' : 'show'}`);

  expect(wrong, `${when}: visibility`).toEqual([]);
};

interface Cycle {
  before: Snapshot;
  after: Snapshot;
  undone: Snapshot;
  redone: Snapshot;
}

/**
 * Runs `action`, then undo, then redo. Checks the visibility invariant at each
 * stage, and that saved data and the Yjs model undo and redo exactly. With
 * `dom: true` the screen must undo and redo exactly too (open state included).
 */
const cycle = async (b: Booted, action: () => unknown, options: { dom: boolean }): Promise<Cycle> => {
  const { editor, root } = b;
  const before = await snapshot(editor, root);

  await action();
  await settle();
  editor.module.yjsManager.stopCapturing();
  const after = await snapshot(editor, root);

  expect(after, 'the action changed nothing; the scenario tests nothing').not.toEqual(before);
  expectConsistent(b, 'after');

  editor.history.undo();
  await settle();
  const undone = await snapshot(editor, root);

  expectConsistent(b, 'undo');
  expect(undone.saved, 'undo: saved').toEqual(before.saved);
  expect(undone.model, 'undo: model').toEqual(before.model);
  if (options.dom) {
    expect(undone.dom, 'undo: dom').toEqual(before.dom);
  }
  expect(editor.history.canUndo(), 'undo: a phantom step remains').toBe(false);

  editor.history.redo();
  await settle();
  const redone = await snapshot(editor, root);

  expectConsistent(b, 'redo');
  expect(redone.saved, 'redo: saved').toEqual(after.saved);
  expect(redone.model, 'redo: model').toEqual(after.model);
  if (options.dom) {
    expect(redone.dom, 'redo: dom').toEqual(after.dom);
  }

  return { before, after, undone, redone };
};

const EXACT = { dom: true };
/** The open state may differ: undo and redo leave a toggle open so the change shows (card 1). */
const DATA_EXACT = { dom: false };

const modelIds = (s: Snapshot): string[] => s.model.blocks.map(block => (block as { id: string }).id);
const modelParent = (s: Snapshot, id: string): string | undefined =>
  (s.model.blocks.find(block => (block as { id: string }).id === id) as { parent?: string } | undefined)?.parent;
const savedOf = (s: Snapshot, id: string): Record<string, unknown> | undefined =>
  s.saved.find(block => (block as { id: string }).id === id) as Record<string, unknown> | undefined;
const textOf = (s: Snapshot, id: string): string =>
  ((savedOf(s, id)?.data as { text?: Array<{ text: string }> } | undefined)?.text ?? []).map(run => run.text).join('');

const caretBlock = (): string | null => {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

  return element?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null;
};

const clickArrow = async (b: Booted, id: string): Promise<void> => {
  Array.from(holderOf(b.root, id).querySelectorAll<HTMLElement>('[data-blok-toggle-arrow]'))
    .find(element => element.closest('[data-blok-id]') === holderOf(b.root, id))
    ?.click();
  await settle();
};

const BASE_IDS = ['above', 't', 'k1', 'k2', 'below'];

const COLLAPSED_TOGGLE = (): OutputBlockData[] => [
  P('above', 'above'),
  { id: 't', type: 'toggle', data: { text: 'Title' }, content: ['k1', 'k2'] },
  P('k1', 'kid one', 't'),
  P('k2', 'kid two', 't'),
  P('below', 'below'),
];

const OPEN_TOGGLE = (): OutputBlockData[] => [
  { id: 't', type: 'toggle', data: { text: 'Title', isOpen: true }, content: ['k1', 'k2'] },
  P('k1', 'kid one', 't'),
  P('k2', 'kid two', 't'),
];

const COLLAPSED_HEADING = (): OutputBlockData[] => [
  P('above', 'above'),
  { id: 't', type: 'header', data: { text: 'Title', level: 2, isToggleable: true }, content: ['k1', 'k2'] },
  P('k1', 'kid one', 't'),
  P('k2', 'kid two', 't'),
  P('below', 'below'),
];

const NESTED_COLLAPSED = (): OutputBlockData[] => [
  { id: 'outer', type: 'toggle', data: { text: 'Outer' }, content: ['inner', 'o2'] },
  { id: 'inner', type: 'toggle', data: { text: 'Inner' }, parent: 'outer', content: ['deep'] },
  P('deep', 'deep', 'inner'),
  P('o2', 'outer kid', 'outer'),
  P('below', 'below'),
];

const TABS = (): OutputBlockData[] => [
  { id: 'tb', type: 'tabs', data: {}, content: ['t1', 't2'] },
  { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['a1'] },
  P('a1', 'alpha body', 't1'),
  { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tb', content: ['b1'] },
  P('b1', 'beta body', 't2'),
  P('below', 'below'),
];

const DATABASE = (): OutputBlockData[] => [
  {
    id: 'db',
    type: 'database',
    data: {
      schema: [{ id: 'tt', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [], openPagesIn: 'side' }],
      activeViewId: 'v',
    },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', content: ['c1', 'c2'], data: { properties: { tt: 'One' }, position: 'a0' } },
  P('c1', 'first', 'r1'),
  P('c2', 'second', 'r1'),
  { id: 'r2', type: 'database-row', parent: 'db', content: ['d1'], data: { properties: { tt: 'Two' }, position: 'a1' } },
  P('d1', 'other row body', 'r2'),
  P('out', 'outside'),
];

const openRow = async (b: Booted, rowId: string): Promise<void> => {
  b.root.querySelector(`[data-row-id="${rowId}"] [data-blok-database-table-open]`)
    ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle();
};

const drawerRow = (b: Booted): string | null => {
  const drawer = b.root.querySelector('[data-blok-database-drawer]') ?? document.querySelector('[data-blok-database-drawer]');

  return drawer?.querySelector('[data-blok-id]')?.closest('[data-blok-element]')?.getAttribute('data-blok-id') ?? null;
};

describe('sweep F: undo, redo and visibility', () => {
  let booted: Booted | undefined;
  const peers: DocumentStore[] = [];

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

  describe('collapsed toggle', () => {
    it('F-api-delete: deleting a collapsed toggle deletes its children too; undo brings them back hidden and keeps it collapsed', async () => {
      booted = await bootExact(COLLAPSED_TOGGLE());
      const b = booted;

      const { after } = await cycle(b, () => api(b).delete(api(b).getBlockIndex('t')), EXACT);

      expect(modelIds(after)).toEqual(['above', 'below']);
    });

    it('F-backspace-title-start: Backspace at the start of a collapsed toggle\'s title turns it into a paragraph whose children show', async () => {
      booted = await bootExact(COLLAPSED_TOGGLE());
      const b = booted;

      const { after } = await cycle(b, () => press(b, 't', 'Backspace', 0), EXACT);

      expect(savedOf(after, 't')?.type).toBe('paragraph');
      expect(modelParent(after, 'k1')).toBe('t');
      expect(concealed(b, 'k1')).toBe(false);
      expect(concealed(b, 'k2')).toBe(false);
    });

    it('F-enter-title-end: Enter at the end of a collapsed toggle\'s title adds a visible line below the whole toggle', async () => {
      booted = await bootExact(COLLAPSED_TOGGLE());
      const b = booted;

      const { after } = await cycle(b, () => press(b, 't', 'Enter', 'end'), EXACT);
      const added = modelIds(after).filter(id => !BASE_IDS.includes(id));

      expect(added).toHaveLength(1);
      expect(modelIds(after)).toEqual(['above', 't', 'k1', 'k2', added[0], 'below']);
      expect(modelParent(after, added[0])).toBeUndefined();
      expect(concealed(b, added[0])).toBe(false);
      expect(openState(b, 't')).toBe('false');
    });

    it('F-enter-title-middle: Enter in the middle of a collapsed toggle\'s title keeps its children under it and adds a visible block after them', async () => {
      booted = await bootExact(COLLAPSED_TOGGLE());
      const b = booted;

      const { after } = await cycle(b, () => press(b, 't', 'Enter', 2), EXACT);
      const added = modelIds(after).filter(id => !BASE_IDS.includes(id));

      expect(added).toHaveLength(1);
      expect(modelParent(after, 'k1')).toBe('t');
      expect(modelParent(after, 'k2')).toBe('t');
      expect(modelParent(after, added[0])).toBeUndefined();
      expect(modelIds(after)).toEqual(['above', 't', 'k1', 'k2', added[0], 'below']);
      expect(concealed(b, added[0])).toBe(false);
    });

    it('F-delete-title-end: Delete at the end of a collapsed toggle\'s title acts on the visible line below, never the hidden child', async () => {
      booted = await bootExact(COLLAPSED_TOGGLE());
      const b = booted;
      const before = await snapshot(b.editor, b.root);

      await press(b, 't', 'Delete', 'end');
      const after = await snapshot(b.editor, b.root);
      const caret = caretBlock();

      expect(caret === null ? false : concealed(b, caret), `the caret landed in hidden ${caret}`).toBe(false);
      expect(savedOf(after, 'k1')).toEqual(savedOf(before, 'k1'));
      expect(savedOf(after, 'k2')).toEqual(savedOf(before, 'k2'));
      expect(textOf(after, 't') === 'Titlebelow' || caret === 'below').toBe(true);
      expectConsistent(b, 'after');
    });

    it('F-delete-before-toggle: Delete at the end of the line above a collapsed toggle joins its title; its children stay outside, visible', async () => {
      booted = await bootExact(COLLAPSED_TOGGLE());
      const b = booted;

      const { after } = await cycle(b, () => press(b, 'above', 'Delete', 'end'), EXACT);

      expect(textOf(after, 'above')).toBe('aboveTitle');
      expect(modelIds(after)).toEqual(['above', 'k1', 'k2', 'below']);
      expect(modelParent(after, 'k1')).toBeUndefined();
      expect(modelParent(after, 'k2')).toBeUndefined();
      expect(concealed(b, 'k1')).toBe(false);
    });

    it('F-move-child-out: moving a hidden child out of a collapsed toggle shows it; undo puts it back and opens the toggle', async () => {
      booted = await bootExact(COLLAPSED_TOGGLE());
      const b = booted;

      const { after } = await cycle(b, () => api(b).moveTo('k1', { parentId: null, position: { after: 'below' } }), DATA_EXACT);

      expect(modelIds(after)).toEqual(['above', 't', 'k2', 'below', 'k1']);
      // Lab 3 answer 4 (USER, 2026-12-12): undo of an API change opens the toggle so k1 shows.
      b.editor.history.undo();
      await settle();
      expect(openState(b, 't')).toBe('true');
      expect(concealed(b, 'k1')).toBe(false);
    });

    it('F-setparent-child-out: setBlockParent(null) on a hidden child shows it; undo puts it back and opens the toggle (lab 3 answer 4)', async () => {
      booted = await bootExact(COLLAPSED_TOGGLE());
      const b = booted;

      const { after } = await cycle(b, () => api(b).setBlockParent('k2', null), DATA_EXACT);

      expect(modelParent(after, 'k2')).toBeUndefined();
      expect(after.dom).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'k2', hidden: false }),
        expect.objectContaining({ id: 'k1', hidden: true }),
      ]));
      // Lab 3 answer 4 (USER, 2026-12-12): undo of an API change opens the toggle so k2 shows.
      b.editor.history.undo();
      await settle();
      expect(openState(b, 't')).toBe('true');
      expect(concealed(b, 'k2')).toBe(false);
    });

    it('F-move-into-collapsed: moving a line into a collapsed toggle hides it there; redo opens the toggle', async () => {
      booted = await bootExact(COLLAPSED_TOGGLE());
      const b = booted;

      const { before, after, undone } = await cycle(b, () => api(b).moveTo('below', { parentId: 't', position: 'end' }), DATA_EXACT);

      expect(modelParent(after, 'below')).toBe('t');
      expect(after.dom).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'below', hidden: true })]));
      expect(undone.dom).toEqual(before.dom);
      // Card 1: redo leaves the toggle open so the change shows.
      expect(openState(b, 't')).toBe('true');
    });

    it('F-tab-into-collapsed: Tab on the line after a collapsed toggle nests it and opens the toggle so the line stays visible', async () => {
      booted = await bootExact(COLLAPSED_TOGGLE());
      const b = booted;

      const { after } = await cycle(b, () => press(b, 'below', 'Tab', 0), DATA_EXACT);

      expect(modelParent(after, 'below')).toBe('t');
      expect(after.dom).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'below', hidden: false })]));
      b.editor.history.undo();
      await settle();
      // Card 1: undo leaves the toggle open so the change shows.
      expect(openState(b, 't')).toBe('true');
    });

    it('F-convert-to-heading: converting a collapsed toggle to a plain heading shows its children; undo restores it collapsed', async () => {
      booted = await bootExact(COLLAPSED_TOGGLE());
      const b = booted;

      const { after } = await cycle(b, () => api(b).convert('t', 'header', { level: 2 }), EXACT);

      expect(savedOf(after, 't')?.type).toBe('header');
      expect(concealed(b, 'k1')).toBe(false);
    });

    it('F-collapse-no-step: collapsing a toggle is not an undo step', async () => {
      booted = await bootExact(OPEN_TOGGLE());
      const b = booted;

      expect(concealed(b, 'k1')).toBe(false);
      await clickArrow(b, 't');

      expect(openState(b, 't')).toBe('false');
      expect(concealed(b, 'k1')).toBe(true);
      expect(b.editor.history.canUndo()).toBe(false);
      expectConsistent(b, 'after collapse');
    });

    it('F-undo-hidden-edit: undo of an edit in a child, after the toggle was collapsed, never changes text the user cannot see', async () => {
      booted = await bootExact(OPEN_TOGGLE());
      const b = booted;

      await api(b).update('k1', { text: 'kid ONE' });
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      await clickArrow(b, 't');
      expect(concealed(b, 'k1')).toBe(true);

      b.editor.history.undo();
      await settle();

      const reverted = ownEditable(b.root, 'k1').textContent === 'kid one';

      expect(reverted && concealed(b, 'k1'), 'undo changed k1 while it stays hidden').toBe(false);
      expectConsistent(b, 'undo');
    });

    it('F-select-backspace: Backspace on a selected collapsed toggle removes it with its children; undo brings all back collapsed', async () => {
      booted = await bootExact(COLLAPSED_TOGGLE());
      const b = booted;

      const { after, undone } = await cycle(b, () => pressOnSelected(b, 't', 'Backspace'), EXACT);

      expect(modelIds(after)).toEqual(['above', 'below']);
      expect(undone.dom).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'k1', hidden: true })]));
    });

    it('F-select-delete: Delete on a selected collapsed toggle removes it with its children; undo brings all back collapsed', async () => {
      booted = await bootExact(COLLAPSED_TOGGLE());
      const b = booted;

      const { after, undone } = await cycle(b, () => pressOnSelected(b, 't', 'Delete'), EXACT);

      expect(modelIds(after)).toEqual(['above', 'below']);
      expect(undone.dom).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'k1', hidden: true })]));
    });
  });

  describe('nested collapsed toggles', () => {
    it('F-nested-delete-outer: deleting the outer collapsed toggle deletes the inner one and every child', async () => {
      booted = await bootExact(NESTED_COLLAPSED());
      const b = booted;

      const { after } = await cycle(b, () => api(b).delete(api(b).getBlockIndex('outer')), EXACT);

      expect(modelIds(after)).toEqual(['below']);
    });

    it('F-nested-expand-outer: opening the outer toggle shows the inner one and keeps its child hidden', async () => {
      booted = await bootExact(NESTED_COLLAPSED());
      const b = booted;

      await clickArrow(b, 'outer');

      expect(openState(b, 'outer')).toBe('true');
      expect(concealed(b, 'inner')).toBe(false);
      expect(concealed(b, 'o2')).toBe(false);
      expect(concealed(b, 'deep')).toBe(true);
      expectConsistent(b, 'after open');
    });

    it('F-nested-move-deep-out: moving the inner toggle\'s child to the root shows it while both toggles stay collapsed', async () => {
      booted = await bootExact(NESTED_COLLAPSED());
      const b = booted;

      const { after } = await cycle(b, () => api(b).moveTo('deep', { parentId: null, position: 'end' }), DATA_EXACT);

      expect(modelIds(after)).toEqual(['outer', 'inner', 'o2', 'below', 'deep']);
      expect(after.dom).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'deep', hidden: false })]));
      b.editor.history.undo();
      await settle();
      // Lab 3 answer 4 (USER, 2026-12-12): undo of an API change opens both toggles so deep shows.
      expect(openState(b, 'outer')).toBe('true');
      expect(openState(b, 'inner')).toBe('true');
    });

    it('F-nested-delete-inner: deleting the hidden inner toggle deletes its child; the outer one stays collapsed, through undo and redo', async () => {
      booted = await bootExact(NESTED_COLLAPSED());
      const b = booted;

      const { after } = await cycle(b, () => api(b).delete(api(b).getBlockIndex('inner')), EXACT);

      expect(modelIds(after)).toEqual(['outer', 'o2', 'below']);
      expect(openState(b, 'outer')).toBe('false');
    });
  });

  describe('collapsed toggle heading', () => {
    it('F-heading-backspace-empty: Backspace in an empty collapsed toggle heading makes it a plain heading whose children show', async () => {
      booted = await bootExact(COLLAPSED_HEADING().map(block => (block.id === 't' ? { ...block, data: { ...block.data, text: '' } } : block)));
      const b = booted;

      const { after } = await cycle(b, () => press(b, 't', 'Backspace', 0), EXACT);

      expect(savedOf(after, 't')?.type).toBe('header');
      expect((savedOf(after, 't')?.data as { isToggleable?: boolean }).isToggleable ?? false).toBe(false);
      expect(concealed(b, 'k1')).toBe(false);
      expect(concealed(b, 'k2')).toBe(false);
    });

    it('F-heading-untoggle-api: turning off isToggleable on a collapsed heading shows its children; undo restores it collapsed', async () => {
      booted = await bootExact(COLLAPSED_HEADING());
      const b = booted;

      // cycle's exact DOM check covers "undo restores it collapsed". After redo
      // the heading is not toggleable, so it has no open state to read.
      await cycle(b, () => api(b).update('t', { isToggleable: false }), EXACT);
    });

    it('F-heading-enter-end: Enter at the end of a collapsed toggle heading adds a visible line below the whole heading', async () => {
      booted = await bootExact(COLLAPSED_HEADING());
      const b = booted;
      let caret: string | null = null;

      const { after } = await cycle(b, async () => {
        await press(b, 't', 'Enter', 'end');
        caret = caretBlock();
      }, EXACT);
      const added = modelIds(after).filter(id => !BASE_IDS.includes(id));

      expect(added).toHaveLength(1);
      expect(modelIds(after)).toEqual(['above', 't', 'k1', 'k2', added[0], 'below']);
      expect(modelParent(after, added[0])).toBeUndefined();
      expect(caret).toBe(added[0]);
    });

    it('F-heading-enter-middle: Enter in the middle of a collapsed toggle heading keeps its children under it and adds a visible heading after them', async () => {
      booted = await bootExact(COLLAPSED_HEADING());
      const b = booted;

      const { after } = await cycle(b, () => press(b, 't', 'Enter', 2), EXACT);
      const added = modelIds(after).filter(id => !BASE_IDS.includes(id));

      expect(added).toHaveLength(1);
      expect(modelParent(after, 'k1')).toBe('t');
      expect(modelParent(after, 'k2')).toBe('t');
      expect(modelParent(after, added[0])).toBeUndefined();
      expect(modelIds(after)).toEqual(['above', 't', 'k1', 'k2', added[0], 'below']);
    });

    it('F-heading-backspace-after: Backspace at the start of the line after a collapsed toggle heading joins the title; undo keeps it collapsed', async () => {
      booted = await bootExact(COLLAPSED_HEADING());
      const b = booted;

      const { after } = await cycle(b, () => press(b, 'below', 'Backspace', 0), EXACT);

      expect(textOf(after, 't')).toBe('Titlebelow');
      expect(textOf(after, 'k2')).toBe('kid two');
      expect(modelIds(after)).toEqual(['above', 't', 'k1', 'k2']);
      expect(openState(b, 't')).toBe('false');
    });

    it('F-heading-delete-title-end: Delete at the end of a collapsed toggle heading acts on the visible line below, never the hidden child', async () => {
      booted = await bootExact(COLLAPSED_HEADING());
      const b = booted;
      const before = await snapshot(b.editor, b.root);

      await press(b, 't', 'Delete', 'end');
      const after = await snapshot(b.editor, b.root);
      const caret = caretBlock();

      expect(caret === null ? false : concealed(b, caret), `the caret landed in hidden ${caret}`).toBe(false);
      expect(savedOf(after, 'k1')).toEqual(savedOf(before, 'k1'));
      expect(textOf(after, 't') === 'Titlebelow' || caret === 'below').toBe(true);
      expectConsistent(b, 'after');
    });

    // Neighbour Lab 3, answer 5 (USER, 2026-12-12): a toggle heading goes with everything inside it.
    it('F-heading-api-delete: deleting a collapsed toggle heading deletes its children too', async () => {
      booted = await bootExact(COLLAPSED_HEADING());
      const b = booted;

      const { after } = await cycle(b, () => api(b).delete(api(b).getBlockIndex('t')), EXACT);

      expect(modelIds(after)).toEqual(['above', 'below']);
    });
  });

  describe('callout around a collapsed toggle', () => {
    it('F-callout-delete: deleting a callout deletes its collapsed toggle and the toggle\'s child', async () => {
      booted = await bootExact([
        { id: 'co', type: 'callout', data: {}, content: ['t'] },
        { id: 't', type: 'toggle', data: { text: 'T' }, parent: 'co', content: ['k'] },
        P('k', 'kid', 't'),
        P('below', 'below'),
      ]);
      const b = booted;

      const { after } = await cycle(b, () => api(b).delete(api(b).getBlockIndex('co')), EXACT);

      expect(modelIds(after)).toEqual(['below']);
    });
  });

  describe('tabs', () => {
    it('F-tabs-backspace-after: Backspace on an empty line after tabs keeps the open tab open and the other hidden; undo is exact', async () => {
      booted = await bootExact([...TABS().slice(0, 5), P('below', '')]);
      const b = booted;

      await cycle(b, () => press(b, 'below', 'Backspace', 0), EXACT);

      expect(concealed(b, 'a1')).toBe(false);
      expect(concealed(b, 'b1')).toBe(true);
    });

    it('F-tabs-delete-active: deleting the open tab shows the next tab; undo brings the first tab back open', async () => {
      booted = await bootExact(TABS());
      const b = booted;

      await api(b).delete(api(b).getBlockIndex('t1'));
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      expect(concealed(b, 'b1')).toBe(false);

      b.editor.history.undo();
      await settle();

      expect(concealed(b, 'a1'), 'undo left the restored tab hidden').toBe(false);
      expect(concealed(b, 'b1')).toBe(true);
      expectConsistent(b, 'undo');
    });

    it('F-tabs-move-out-of-inactive: moving a block out of a hidden tab shows it; undo puts it back and switches to that tab', async () => {
      booted = await bootExact(TABS());
      const b = booted;

      const { after } = await cycle(b, () => api(b).moveTo('b1', { parentId: null, position: 'end' }), DATA_EXACT);

      expect(modelParent(after, 'b1')).toBeUndefined();
      b.editor.history.undo();
      await settle();
      // Lab 3 answer 4 (USER, 2026-12-12): undo of an API change switches to Beta so b1 shows.
      expect(concealed(b, 'b1')).toBe(false);
      expect(concealed(b, 'a1')).toBe(true);
    });

    it('F-tabs-update-in-inactive: an API edit of a line in a hidden tab; undo reverts it and switches to that tab (lab 3 answer 4)', async () => {
      booted = await bootExact(TABS());
      const b = booted;

      await cycle(b, () => api(b).update('b1', { text: 'edited' }), DATA_EXACT);
      b.editor.history.undo();
      await settle();

      expect(textOf(await snapshot(b.editor, b.root), 'b1')).toBe('beta body');
      // Lab 3 answer 4 (USER, 2026-12-12): undo of an API change switches to Beta so b1 shows.
      expect(concealed(b, 'b1')).toBe(false);
      expect(concealed(b, 'a1')).toBe(true);
      expectConsistent(b, 'undo');
    });

    it('F-tabs-update-in-inactive-caret-in-open-tab: with the caret in the open tab, undo of an API edit in the hidden tab still shows that tab (lab 3 answer 4)', async () => {
      booted = await bootExact(TABS());
      const b = booted;

      caretIn(b.root, 'a1', 'end');
      rich(b).module.blockManager.setCurrentBlockByChildNode(ownEditable(b.root, 'a1'));
      await api(b).update('b1', { text: 'edited' });
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      expect(concealed(b, 'b1')).toBe(true);

      b.editor.history.undo();
      await settle();

      expect(textOf(await snapshot(b.editor, b.root), 'b1')).toBe('beta body');
      expect(concealed(b, 'b1')).toBe(false);
      expect(concealed(b, 'a1')).toBe(true);
      const caret = caretBlock();

      expect(caret === null ? false : concealed(b, caret), `the caret stayed in hidden ${caret}`).toBe(false);
      expectConsistent(b, 'undo');
    });

    it('F-tabs-delete-inactive-child: deleting a block in a hidden tab undoes back hidden', async () => {
      booted = await bootExact(TABS());
      const b = booted;

      const { undone } = await cycle(b, () => api(b).delete(api(b).getBlockIndex('b1')), EXACT);

      expect(modelIds(undone)).toContain('b1');
      expect(undone.dom).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'b1', parent: 't2' })]));
    });

    it('F-tabs-collapsed-toggle-in-inactive-tab: a collapsed toggle\'s child in a hidden tab moved to the root shows', async () => {
      booted = await bootExact([
        { id: 'tb', type: 'tabs', data: {}, content: ['t1', 't2'] },
        { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['a1'] },
        P('a1', 'alpha body', 't1'),
        { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tb', content: ['tg'] },
        { id: 'tg', type: 'toggle', data: { text: 'T' }, parent: 't2', content: ['k'] },
        P('k', 'kid', 'tg'),
        P('below', 'below'),
      ]);
      const b = booted;

      const { after } = await cycle(b, () => api(b).moveTo('k', { parentId: null, position: 'end' }), DATA_EXACT);

      expect(modelParent(after, 'k')).toBeUndefined();
      b.editor.history.undo();
      await settle();
      // Lab 3 answer 4 (USER, 2026-12-12): undo of an API change switches to Beta and opens the toggle.
      expect(openState(b, 'tg')).toBe('true');
      expect(concealed(b, 'k')).toBe(false);
    });
  });

  describe('database row page', () => {
    it('F-db-closed-row-child-delete: deleting a closed row\'s body block undoes back into the hidden pool', async () => {
      booted = await bootExact(DATABASE());
      const b = booted;

      const { undone } = await cycle(b, () => api(b).delete(api(b).getBlockIndex('d1')), EXACT);

      expect(undone.dom).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'd1', parent: 'r2' })]));
    });

    it('F-db-peek-child-edit: an edit in an open row page undoes and redoes with the page still open on that row', async () => {
      booted = await bootExact(DATABASE());
      const b = booted;

      await openRow(b, 'r1');
      expect(concealed(b, 'c1'), 'the row page opened').toBe(false);

      await cycle(b, () => api(b).update('c1', { text: 'edited' }), EXACT);

      expect(concealed(b, 'c1')).toBe(false);
      expect(concealed(b, 'd1')).toBe(true);
      expect(drawerRow(b) === null || drawerRow(b) === 'r1').toBe(true);
    });

    it('F-db-peek-backspace-join: Backspace joining two lines in an open row page undoes with both lines back in the page', async () => {
      booted = await bootExact(DATABASE());
      const b = booted;

      await openRow(b, 'r1');
      expect(concealed(b, 'c2'), 'the row page opened').toBe(false);

      const { after } = await cycle(b, () => press(b, 'c2', 'Backspace', 0), EXACT);

      expect(textOf(after, 'c1')).toBe('firstsecond');
      expect(concealed(b, 'c1')).toBe(false);
      expect(concealed(b, 'd1')).toBe(true);
    });

    it('F-db-peek-child-delete: deleting a block in an open row page undoes back into the open page', async () => {
      booted = await bootExact(DATABASE());
      const b = booted;

      await openRow(b, 'r1');
      expect(concealed(b, 'c2'), 'the row page opened').toBe(false);

      const { undone } = await cycle(b, () => api(b).delete(api(b).getBlockIndex('c2')), EXACT);

      expect(undone.dom).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'c2', parent: 'r1', hidden: false })]));
    });
  });

  describe('read-only mode', () => {
    it('F-readonly-roundtrip: turning read-only on and off keeps toggles collapsed and their children hidden', async () => {
      booted = await bootExact(NESTED_COLLAPSED());
      const b = booted;

      await rich(b).readOnly.set(true);
      await settle();
      expect(openState(b, 'outer')).toBe('false');
      expect(concealed(b, 'inner')).toBe(true);
      expectConsistent(b, 'read-only on');

      await rich(b).readOnly.set(false);
      await settle();
      expect(openState(b, 'outer')).toBe('false');
      expect(openState(b, 'inner')).toBe('false');
      expect(concealed(b, 'deep')).toBe(true);
      expect(b.editor.history.canUndo()).toBe(false);
      expectConsistent(b, 'read-only off');
    });

    it('F-readonly-open-then-edit: a toggle opened in read-only keeps showing its children after read-only ends', async () => {
      booted = await bootExact(COLLAPSED_TOGGLE());
      const b = booted;

      await rich(b).readOnly.set(true);
      await settle();
      await clickArrow(b, 't');
      expect(openState(b, 't')).toBe('true');
      expect(concealed(b, 'k1')).toBe(false);

      await rich(b).readOnly.set(false);
      await settle();
      expect(openState(b, 't')).toBe('true');
      expect(concealed(b, 'k1')).toBe(false);
      expectConsistent(b, 'read-only off');
    });
  });

  describe('peer changes', () => {
    const withPeer = async (blocks: OutputBlockData[]): Promise<{ b: Booted; peer: DocumentStore; push: () => Promise<void> }> => {
      booted = await bootExact(blocks);
      const b = booted;
      const peer = new DocumentStore(new YBlockSerializer());
      const yjs = rich(b).module.yjsManager;

      peers.push(peer);
      peer.applyRemoteUpdate(yjs.encodeStateAsUpdate(peer.getStateVector()));

      return {
        b,
        peer,
        push: async () => {
          yjs.applyRemoteUpdate(peer.encodeStateAsUpdate(yjs.getStateVector()), 'peer');
          await settle();
        },
      };
    };

    it('F-peer-move-child-out: a peer moving a hidden child out of a collapsed toggle shows it here', async () => {
      const { b, peer, push } = await withPeer(COLLAPSED_TOGGLE());

      peer.moveBlockTo('k1', { parentId: null, afterId: 'below' });
      await push();

      expect(concealed(b, 'k1')).toBe(false);
      expect(concealed(b, 'k2')).toBe(true);
      expect(openState(b, 't')).toBe('false');
      expectConsistent(b, 'after peer');
    });

    it('F-peer-delete-toggle: a peer deleting a collapsed toggle shows its children here', async () => {
      const { b, peer, push } = await withPeer(COLLAPSED_TOGGLE());

      peer.transact(() => {
        peer.moveBlockTo('k1', { parentId: null, afterId: 't' });
        peer.moveBlockTo('k2', { parentId: null, afterId: 'k1' });
        peer.removeBlock('t');
      }, 'local');
      await push();

      expect((await b.editor.save()).blocks.map(block => block.id)).toEqual(['above', 'k1', 'k2', 'below']);
      expect(concealed(b, 'k1')).toBe(false);
      expect(concealed(b, 'k2')).toBe(false);
      expectConsistent(b, 'after peer');
    });

    it('F-peer-add-child: a peer adding a child to a collapsed toggle keeps it collapsed and the new child hidden', async () => {
      const { b, peer, push } = await withPeer(COLLAPSED_TOGGLE());

      peer.addBlockAt({ id: 'k3', type: 'paragraph', data: { text: 'kid three' } }, { parentId: 't', afterId: 'k2' });
      await push();

      expect(openState(b, 't')).toBe('false');
      expect(concealed(b, 'k3')).toBe(true);
      expectConsistent(b, 'after peer');
    });

    it('F-peer-delete-inner: a peer deleting the inner toggle of a collapsed outer one keeps its child hidden here', async () => {
      const { b, peer, push } = await withPeer(NESTED_COLLAPSED());

      peer.transact(() => {
        peer.moveBlockTo('deep', { parentId: 'outer', afterId: 'inner' });
        peer.removeBlock('inner');
      }, 'local');
      await push();

      expect(openState(b, 'outer')).toBe('false');
      expect(concealed(b, 'deep')).toBe(true);
      expectConsistent(b, 'after peer');
    });

    it('F-peer-remove-inner: a peer removing the inner toggle of a collapsed outer one keeps its promoted child hidden here', async () => {
      const { b, peer, push } = await withPeer(NESTED_COLLAPSED());

      // A Blok peer lifts the child one level before it removes the toggle.
      peer.moveBlockTo('deep', { parentId: 'outer', afterId: 'inner' });
      peer.removeBlock('inner');
      await push();

      expect(rich(b).module.blockManager.getBlockById('deep')?.parentId).toBe('outer');
      expect(openState(b, 'outer')).toBe('false');
      expect(concealed(b, 'deep')).toBe(true);
      expectConsistent(b, 'after peer');
    });

    it('F-peer-untoggle-heading: a peer turning off a collapsed heading\'s toggle shows its children here', async () => {
      const { b, peer, push } = await withPeer(COLLAPSED_HEADING());

      peer.updateBlockData('t', 'isToggleable', false);
      await push();

      expect(concealed(b, 'k1')).toBe(false);
      expect(concealed(b, 'k2')).toBe(false);
      expectConsistent(b, 'after peer');
    });

    it('F-peer-convert-toggle: a peer turning a collapsed toggle into a paragraph shows its children here', async () => {
      const { b, peer, push } = await withPeer(COLLAPSED_TOGGLE());

      peer.replaceBlockContent('t', 'paragraph', { text: 'Title' });
      await push();

      expect(concealed(b, 'k1')).toBe(false);
      expect(concealed(b, 'k2')).toBe(false);
      expectConsistent(b, 'after peer');
    });

    it('F-peer-edit-then-local-undo: a local join into a collapsed toggle undoes exactly after a peer edits a hidden child', async () => {
      const { b, peer, push } = await withPeer(COLLAPSED_TOGGLE());

      await press(b, 'below', 'Backspace', 0);
      b.editor.module.yjsManager.stopCapturing();
      peer.applyRemoteUpdate(rich(b).module.yjsManager.encodeStateAsUpdate(peer.getStateVector()));
      peer.updateBlockData('k1', 'text', 'peer edit');
      await push();

      b.editor.history.undo();
      await settle();

      expect((await b.editor.save()).blocks.map(block => block.id)).toEqual(['above', 't', 'k1', 'k2', 'below']);
      expect(concealed(b, 'below')).toBe(false);
      expect(openState(b, 't')).toBe('false');
      expect(ownEditable(b.root, 'k1').textContent).toBe('peer edit');
      expectConsistent(b, 'undo');
    });
  });
});
