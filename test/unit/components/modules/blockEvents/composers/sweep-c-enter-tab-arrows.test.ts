import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bootExact, expectExactUndo, P, settle, snapshot, type Booted } from '../../../../undo-audit/helpers/exactness';
import type { OutputBlockData } from '../../../../../../types';

/**
 * Enter, Tab, Shift+Tab and arrows next to hidden or nested content.
 * Keys act on what the user sees: no content may vanish into a hidden body,
 * and the caret never lands in a hidden block.
 */

type Where = 'start' | 'end' | number;

const holder = (root: HTMLElement, id: string): HTMLElement => {
  const el = root.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);

  if (el === null) {
    throw new Error(`no holder for ${id}`);
  }

  return el;
};

const ownEditable = (root: HTMLElement, id: string): HTMLElement => {
  const own = holder(root, id);
  const editable = Array.from(own.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .find(element => element.closest('[data-blok-id]') === own);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }

  return editable;
};

const caretAt = (root: HTMLElement, id: string, where: Where): HTMLElement => {
  const editable = ownEditable(root, id);
  const range = document.createRange();

  editable.focus();
  if (typeof where === 'number') {
    const text = editable.firstChild ?? editable;

    range.setStart(text, where);
    range.collapse(true);
  } else {
    range.selectNodeContents(editable);
    range.collapse(where === 'start');
  }
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);

  return editable;
};

const press = async (booted: Booted, id: string, where: Where, key: string, init: KeyboardEventInit = {}): Promise<void> => {
  const editable = caretAt(booted.root, id, where);

  // Stands in for the debounced selectionchange that sets the current block in a browser.
  (booted.editor.module.blockManager as unknown as { setCurrentBlockByChildNode: (node: Node) => unknown })
    .setCurrentBlockByChildNode(editable);

  editable.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  await settle();
};

const ids = (saved: unknown[]): string[] => saved.map(block => (block as { id: string }).id);

/** Holder ids and parents in DOM order: an empty paragraph is not in save() output. */
const domIds = (dom: unknown[]): string[] => dom.map(entry => (entry as { id: string }).id);

const domParent = (dom: unknown[], id: string): string | null =>
  (dom.find(entry => (entry as { id: string }).id === id) as { parent: string | null } | undefined)?.parent ?? null;

const parentOf = (saved: unknown[], id: string): string | null => {
  const found = saved.find(block => (block as { id: string }).id === id) as { parent?: string } | undefined;

  return found?.parent ?? null;
};

/** Hidden by a `hidden` class or a `hidden` attribute anywhere up the DOM. */
const isHiddenInDom = (el: Element | null): boolean => {
  for (let cursor = el; cursor !== null; cursor = cursor.parentElement) {
    if (cursor instanceof HTMLElement && (cursor.hidden || cursor.classList.contains('hidden'))) {
      return true;
    }
  }

  return false;
};

const caretBlockId = (): string | null => {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

  return element?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null;
};

const currentBlockId = (booted: Booted): string | null => {
  const manager = (booted.editor.module as unknown as { blockManager: { currentBlock?: { id: string } } }).blockManager;

  return manager.currentBlock?.id ?? null;
};

const selectedIds = (root: HTMLElement): string[] =>
  Array.from(root.querySelectorAll('[data-blok-selected="true"]')).map(el => el.getAttribute('data-blok-id') ?? '');

/** Caret block, current block and selection are all visible, and the caret is in `id`. */
const expectCaretVisibleIn = (booted: Booted, id: string): void => {
  const { root } = booted;
  const caret = caretBlockId();

  expect(caret, 'caret block').toBe(id);
  expect(isHiddenInDom(caret === null ? null : holder(root, caret)), 'caret block hidden').toBe(false);
  expect(currentBlockId(booted), 'current block').toBe(id);
  for (const selected of selectedIds(root)) {
    expect(isHiddenInDom(holder(root, selected)), `selected ${selected} hidden`).toBe(false);
  }
};

const isOpen = (root: HTMLElement, id: string): string | null =>
  holder(root, id).querySelector('[data-blok-toggle-open]')?.getAttribute('data-blok-toggle-open') ?? null;

const visible = (root: HTMLElement, id: string): boolean => !isHiddenInDom(holder(root, id));

/** A no-op gesture: nothing changes and no undo step appears. */
const expectNoOp = async (booted: Booted, action: () => Promise<void>): Promise<void> => {
  const before = await snapshot(booted.editor, booted.root);

  await action();
  booted.editor.module.yjsManager.stopCapturing();
  const after = await snapshot(booted.editor, booted.root);

  expect(after).toEqual(before);
  expect(booted.editor.history.canUndo()).toBe(false);
};

const T = (id: string, text: string, content: string[], parent?: string): OutputBlockData =>
  ({ id, type: 'toggle', data: { text }, content, ...(parent === undefined ? {} : { parent }) });

const H = (id: string, text: string, content: string[], parent?: string): OutputBlockData =>
  ({ id, type: 'header', data: { text, level: 2, isToggleable: true }, content, ...(parent === undefined ? {} : { parent }) });

const columns = (prefix: string, left: string[], right: string[]): OutputBlockData[] => [
  { id: `${prefix}cl`, type: 'column_list', data: {}, content: [`${prefix}c1`, `${prefix}c2`] },
  { id: `${prefix}c1`, type: 'column', data: {}, parent: `${prefix}cl`, content: left },
  ...left.map(id => P(id, id, `${prefix}c1`)),
  { id: `${prefix}c2`, type: 'column', data: {}, parent: `${prefix}cl`, content: right },
  ...right.map(id => P(id, id, `${prefix}c2`)),
];

const tabs = (prefix: string, first: string[], second: string[]): OutputBlockData[] => [
  { id: `${prefix}tb`, type: 'tabs', data: {}, content: [`${prefix}t1`, `${prefix}t2`] },
  { id: `${prefix}t1`, type: 'tab', data: { title: 'One' }, parent: `${prefix}tb`, content: first },
  ...first.map(id => P(id, id, `${prefix}t1`)),
  { id: `${prefix}t2`, type: 'tab', data: { title: 'Two' }, parent: `${prefix}tb`, content: second },
  ...second.map(id => P(id, id, `${prefix}t2`)),
];

const table = (prefix: string): OutputBlockData[] => [
  {
    id: `${prefix}tbl`,
    type: 'table',
    data: { withHeadings: false, content: [[{ blocks: [`${prefix}a`] }, { blocks: [`${prefix}b`] }]] },
    content: [`${prefix}a`, `${prefix}b`],
  },
  P(`${prefix}a`, 'A', `${prefix}tbl`),
  P(`${prefix}b`, 'B', `${prefix}tbl`),
];

const database = (): OutputBlockData[] => [
  {
    id: 'db',
    type: 'database',
    data: {
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v',
    },
    content: ['r1'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'One' }, position: 'a0' } },
];


/** A database whose row page layout keeps a tabs block in the hidden layout pool. */
const databaseWithLayoutTabs = (): OutputBlockData[] => [
  {
    id: 'db',
    type: 'database',
    data: {
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0', pageLayoutStructure: 'tabbed', pageLayoutTabsId: 'lt' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: [] }],
      activeViewId: 'v',
    },
    content: ['r1', 'lt'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'One' }, position: 'a0' } },
  { id: 'lt', type: 'tabs', parent: 'db', data: {}, content: ['tc', 'tv'] },
  { id: 'tc', type: 'tab', parent: 'lt', data: { title: '' }, content: ['lp'] },
  P('lp', 'pooled', 'tc'),
  { id: 'tv', type: 'tab', parent: 'lt', data: { title: 'Roadmap' }, content: ['lq'] },
  P('lq', 'pooled two', 'tv'),
];

describe('Sweep C: Enter, Tab, Shift+Tab and arrows near hidden or nested content', () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
    booted = await bootExact(blocks);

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

  describe('Tab', () => {
    it('C-tab-after-collapsed-toggle: the line goes into the toggle; undo and redo restore the tree in one step', async () => {
      const b = await boot([T('t', 'T', ['k']), P('k', 'kid', 't'), P('x', 'x')]);
      const before = await snapshot(b.editor, b.root);

      await press(b, 'x', 'end', 'Tab');
      b.editor.module.yjsManager.stopCapturing();
      const after = await snapshot(b.editor, b.root);

      expect(ids(after.saved)).toEqual(['t', 'k', 'x']);
      expect(parentOf(after.saved, 'x')).toBe('t');
      // The toggle's open state is checked in the undo-leaves-open tests.
      b.editor.history.undo();
      const undone = await snapshot(b.editor, b.root);

      expect(undone.saved).toEqual(before.saved);
      expect(undone.model).toEqual(before.model);
      expect(b.editor.history.canUndo()).toBe(false);
      b.editor.history.redo();
      const redone = await snapshot(b.editor, b.root);

      expect(redone.saved).toEqual(after.saved);
      expect(redone.model).toEqual(after.model);
      expect(visible(b.root, 'x')).toBe(true);
    });

    it('C-tab-after-collapsed-toggle-visible: right after Tab the line is visible with the caret in it', async () => {
      const b = await boot([T('t', 'T', ['k']), P('k', 'kid', 't'), P('x', 'x')]);

      await press(b, 'x', 'end', 'Tab');

      expect(parentOf((await snapshot(b.editor, b.root)).saved, 'x')).toBe('t');
      expect(visible(b.root, 'x')).toBe(true);
      expectCaretVisibleIn(b, 'x');
    });

    /** Data undoes and redoes exactly; the toggle the Tab opened stays open on undo (card 1). */
    const expectTabUndoLeavesOpen = async (b: Booted, toggle: string): Promise<void> => {
      const before = await snapshot(b.editor, b.root);

      await press(b, 'x', 'end', 'Tab');
      b.editor.module.yjsManager.stopCapturing();
      const after = await snapshot(b.editor, b.root);

      expect(parentOf(after.saved, 'x')).toBe(toggle);
      b.editor.history.undo();
      const undone = await snapshot(b.editor, b.root);

      expect(isOpen(b.root, toggle)).toBe('true');
      expect(visible(b.root, 'k')).toBe(true);
      expect(visible(b.root, 'x')).toBe(true);
      expect(undone.saved).toEqual(before.saved);
      expect(undone.model).toEqual(before.model);
      expect(b.editor.history.canUndo()).toBe(false);
      b.editor.history.redo();
      expect(await snapshot(b.editor, b.root)).toEqual(after);
      b.editor.history.undo();
      const undoneAgain = await snapshot(b.editor, b.root);

      expect(undoneAgain.saved).toEqual(before.saved);
      expect(undoneAgain.model).toEqual(before.model);
      expect(isOpen(b.root, toggle)).toBe('true');
    };

    it('C-tab-after-collapsed-toggle-undo-leaves-open: undo and redo of the Tab are exact, the toggle stays open so the change shows', async () => {
      const b = await boot([T('t', 'T', ['k']), P('k', 'kid', 't'), P('x', 'x')]);

      await expectTabUndoLeavesOpen(b, 't');
    });

    it('C-tab-after-collapsed-toggle-heading-undo-leaves-open: undo and redo of the Tab are exact, the heading stays open so the change shows', async () => {
      const b = await boot([H('h', 'Head', ['k']), P('k', 'kid', 'h'), P('x', 'x')]);

      await expectTabUndoLeavesOpen(b, 'h');
    });

    it('C-tab-after-collapsed-toggle-heading: the line goes into the heading and stays visible', async () => {
      const b = await boot([H('h', 'Head', ['k']), P('k', 'kid', 'h'), P('x', 'x')]);

      await press(b, 'x', 'end', 'Tab');

      expect(parentOf((await snapshot(b.editor, b.root)).saved, 'x')).toBe('h');
      expect(visible(b.root, 'x')).toBe(true);
      expectCaretVisibleIn(b, 'x');
    });

    it('C-tab-after-empty-collapsed-toggle: a childless collapsed toggle takes the line visibly', async () => {
      const b = await boot([T('t', 'T', []), P('x', 'x')]);

      await press(b, 'x', 'end', 'Tab');

      expect(parentOf((await snapshot(b.editor, b.root)).saved, 'x')).toBe('t');
      expect(visible(b.root, 'x')).toBe(true);
      expectCaretVisibleIn(b, 'x');
    });

    it('C-tab-line-with-children-after-collapsed-toggle: the line and its children go in and stay visible', async () => {
      const b = await boot([
        T('t', 'T', ['k']), P('k', 'kid', 't'),
        { id: 'x', type: 'paragraph', data: { text: 'x' }, content: ['m'] }, P('m', 'milk', 'x'),
      ]);

      await press(b, 'x', 'end', 'Tab');
      const { saved } = await snapshot(b.editor, b.root);

      expect(parentOf(saved, 'x')).toBe('t');
      expect(parentOf(saved, 'm')).toBe('x');
      expect(visible(b.root, 'x')).toBe(true);
      expect(visible(b.root, 'm')).toBe(true);
    });

    it('C-tab-after-nested-collapsed-toggle-in-open-toggle: the line goes into the inner toggle visibly', async () => {
      const b = await boot([
        { ...T('o', 'Outer', ['t', 'x']), data: { text: 'Outer', isOpen: true } },
        T('t', 'T', ['k'], 'o'), P('k', 'kid', 't'), P('x', 'x', 'o'),
      ]);

      await press(b, 'x', 'end', 'Tab');

      expect(parentOf((await snapshot(b.editor, b.root)).saved, 'x')).toBe('t');
      expect(visible(b.root, 'x')).toBe(true);
      expectCaretVisibleIn(b, 'x');
    });

    it('C-tab-in-callout-after-collapsed-toggle: the line goes into the toggle visibly', async () => {
      const b = await boot([
        { id: 'co', type: 'callout', data: {}, content: ['t', 'x'] },
        T('t', 'T', ['k'], 'co'), P('k', 'kid', 't'), P('x', 'x', 'co'),
      ]);

      await press(b, 'x', 'end', 'Tab');

      expect(parentOf((await snapshot(b.editor, b.root)).saved, 'x')).toBe('t');
      expect(visible(b.root, 'x')).toBe(true);
    });

    it('C-tab-after-callout: the line becomes the callout\'s last child, one undo step', async () => {
      const b = await boot([{ id: 'co', type: 'callout', data: {}, content: ['a'] }, P('a', 'a', 'co'), P('x', 'x')]);
      const { after } = await expectExactUndo(b, () => press(b, 'x', 'end', 'Tab'));

      expect(after.saved).toEqual([
        expect.objectContaining({ id: 'co', content: ['a', 'x'] }),
        expect.objectContaining({ id: 'a', parent: 'co' }),
        expect.objectContaining({ id: 'x', parent: 'co' }),
      ]);
    });

    it('C-tab-after-columns: no-op', async () => {
      const b = await boot([...columns('', ['l1'], ['r1']), P('x', 'x')]);

      await expectNoOp(b, () => press(b, 'x', 'end', 'Tab'));
    });

    it('C-tab-after-tabs: no-op', async () => {
      const b = await boot([...tabs('', ['a1'], ['b1']), P('x', 'x')]);

      await expectNoOp(b, () => press(b, 'x', 'end', 'Tab'));
    });

    it('C-tab-after-table: no-op', async () => {
      const b = await boot([...table(''), P('x', 'x')]);

      await expectNoOp(b, () => press(b, 'x', 'end', 'Tab'));
    });

    it('C-tab-after-database: no-op', async () => {
      const b = await boot([...database(), P('x', 'x')]);

      await expectNoOp(b, () => press(b, 'x', 'end', 'Tab'));
    });

    it('C-tab-after-database-with-layout-tabs: no-op', async () => {
      const b = await boot([...databaseWithLayoutTabs(), P('x', 'x')]);

      expect(b.root.querySelector('[data-blok-database-layout-pool] [data-blok-id="lp"]')).not.toBeNull();
      await expectNoOp(b, () => press(b, 'x', 'end', 'Tab'));
    });
  });

  describe('Shift+Tab', () => {
    it('C-shift-tab-in-open-toggle-with-following: the line leaves with its followers, all visible, one undo step', async () => {
      const b = await boot([
        { ...T('o', 'Outer', ['a', 'x', 'c']), data: { text: 'Outer', isOpen: true } },
        P('a', 'a', 'o'), P('x', 'x', 'o'), P('c', 'c', 'o'),
      ]);
      const { after } = await expectExactUndo(b, () => press(b, 'x', 'end', 'Tab', { shiftKey: true }));

      expect(ids(after.saved)).toEqual(['o', 'a', 'x', 'c']);
      expect(parentOf(after.saved, 'x')).toBeNull();
      expect(parentOf(after.saved, 'c')).toBe('x');
      expect(visible(b.root, 'c')).toBe(true);
    });

    it('C-shift-tab-collapsed-toggle-with-following: followers go inside the toggle and it opens, so they stay visible', async () => {
      const b = await boot([
        { ...T('o', 'Outer', ['t', 'y']), data: { text: 'Outer', isOpen: true } },
        T('t', 'T', ['k'], 'o'), P('k', 'kid', 't'), P('y', 'follower', 'o'),
      ]);

      await press(b, 't', 'end', 'Tab', { shiftKey: true });
      const saved = (await snapshot(b.editor, b.root)).saved;

      expect(isOpen(b.root, 't')).toBe('true');
      expect(visible(b.root, 'y')).toBe(true);
      expect(parentOf(saved, 't')).toBeNull();
      expect(parentOf(saved, 'y')).toBe('t');
      expectCaretVisibleIn(b, 't');
    });

    it('C-shift-tab-collapsed-toggle-heading-with-following: followers go inside the heading and it opens', async () => {
      const b = await boot([
        { ...T('o', 'Outer', ['h', 'y']), data: { text: 'Outer', isOpen: true } },
        H('h', 'Head', ['k'], 'o'), P('k', 'kid', 'h'), P('y', 'follower', 'o'),
      ]);

      await press(b, 'h', 'end', 'Tab', { shiftKey: true });
      const saved = (await snapshot(b.editor, b.root)).saved;

      expect(isOpen(b.root, 'h')).toBe('true');
      expect(visible(b.root, 'y')).toBe(true);
      expect(parentOf(saved, 'h')).toBeNull();
      expect(parentOf(saved, 'y')).toBe('h');
    });

    it('C-shift-tab-collapsed-toggle-under-paragraph-with-following: followers go inside the toggle and it opens', async () => {
      const b = await boot([
        { id: 'p', type: 'paragraph', data: { text: 'p' }, content: ['t', 'y'] },
        T('t', 'T', ['k'], 'p'), P('k', 'kid', 't'), P('y', 'follower', 'p'),
      ]);

      await press(b, 't', 'end', 'Tab', { shiftKey: true });
      const saved = (await snapshot(b.editor, b.root)).saved;

      expect(isOpen(b.root, 't')).toBe('true');
      expect(visible(b.root, 'y')).toBe(true);
      expect(parentOf(saved, 't')).toBeNull();
      expect(parentOf(saved, 'y')).toBe('t');
    });

    it('C-shift-tab-in-callout-with-following: the line leaves the callout with its followers, visible, one undo step', async () => {
      const b = await boot([
        { id: 'co', type: 'callout', data: {}, content: ['a', 'x', 'c'] },
        P('a', 'a', 'co'), P('x', 'x', 'co'), P('c', 'c', 'co'),
      ]);
      const { after } = await expectExactUndo(b, () => press(b, 'x', 'end', 'Tab', { shiftKey: true }));

      expect(parentOf(after.saved, 'x')).toBeNull();
      expect(visible(b.root, 'x')).toBe(true);
      expect(visible(b.root, 'c')).toBe(true);
    });

    it('C-shift-tab-under-paragraph-with-following: followers become its children, one undo step', async () => {
      const b = await boot([
        { id: 'p', type: 'paragraph', data: { text: 'p' }, content: ['x', 'c'] },
        P('x', 'x', 'p'), P('c', 'c', 'p'),
      ]);
      const { after } = await expectExactUndo(b, () => press(b, 'x', 'end', 'Tab', { shiftKey: true }));

      expect(ids(after.saved)).toEqual(['p', 'x', 'c']);
      expect(parentOf(after.saved, 'x')).toBeNull();
      expect(parentOf(after.saved, 'c')).toBe('x');
    });

    it('C-shift-tab-in-callout-after-collapsed-toggle: the line leaves the callout and the toggle stays as it was', async () => {
      const b = await boot([
        { id: 'co', type: 'callout', data: {}, content: ['t', 'x'] },
        T('t', 'T', ['k'], 'co'), P('k', 'kid', 't'), P('x', 'x', 'co'),
      ]);
      const { after } = await expectExactUndo(b, () => press(b, 'x', 'end', 'Tab', { shiftKey: true }));

      expect(ids(after.saved)).toEqual(['co', 't', 'k', 'x']);
      expect(parentOf(after.saved, 'x')).toBeNull();
      expect(isOpen(b.root, 't')).toBe('false');
    });

    it('C-shift-tab-in-column: no-op', async () => {
      const b = await boot([...columns('', ['l1', 'l2'], ['r1'])]);

      await expectNoOp(b, () => press(b, 'l1', 'end', 'Tab', { shiftKey: true }));
    });

    it('C-shift-tab-in-tab: no-op', async () => {
      const b = await boot([...tabs('', ['a1', 'a2'], ['b1'])]);

      await expectNoOp(b, () => press(b, 'a1', 'end', 'Tab', { shiftKey: true }));
    });
  });

  describe('Enter', () => {
    it('C-enter-end-collapsed-toggle: a new toggle comes after the whole toggle, visible, one undo step', async () => {
      const b = await boot([T('t', 'T', ['k']), P('k', 'kid', 't'), P('x', 'x')]);
      const { after } = await expectExactUndo(b, () => press(b, 't', 'end', 'Enter'));
      const created = ids(after.saved).find(id => !['t', 'k', 'x'].includes(id)) ?? '';

      expect(ids(after.saved)).toEqual(['t', 'k', created, 'x']);
      expect(parentOf(after.saved, created)).toBeNull();
      expect(isOpen(b.root, 't')).toBe('false');
      await b.editor.history.redo();
      await settle();
      expect(visible(b.root, created)).toBe(true);
    });

    it('C-enter-end-collapsed-toggle-caret: the caret lands in the new visible line', async () => {
      const b = await boot([T('t', 'T', ['k']), P('k', 'kid', 't'), P('x', 'x')]);

      await press(b, 't', 'end', 'Enter');
      const created = ids((await snapshot(b.editor, b.root)).saved).find(id => !['t', 'k', 'x'].includes(id)) ?? '';

      expectCaretVisibleIn(b, created);
    });

    it('C-enter-start-collapsed-toggle: an empty line comes above, the caret stays in the title, one undo step', async () => {
      const b = await boot([P('a', 'a'), T('t', 'T', ['k']), P('k', 'kid', 't')]);
      const { after } = await expectExactUndo(b, () => press(b, 't', 'start', 'Enter'));
      const created = domIds(after.dom).find(id => !['a', 't', 'k'].includes(id)) ?? '';

      expect(domIds(after.dom)).toEqual(['a', created, 't', 'k']);
      expect(domParent(after.dom, created)).toBeNull();
      expect(isOpen(b.root, 't')).toBe('false');
    });

    it('C-enter-middle-collapsed-toggle: the head keeps the hidden children, the tail is a new empty toggle after it, one undo step', async () => {
      // Card 12: the first half keeps the children.
      const b = await boot([T('t', 'Title', ['k']), P('k', 'kid', 't'), P('x', 'x')]);
      const { after } = await expectExactUndo(b, () => press(b, 't', 2, 'Enter'));
      const created = ids(after.saved).find(id => !['t', 'k', 'x'].includes(id)) ?? '';

      expect(ids(after.saved)).toEqual(['t', 'k', created, 'x']);
      const tail = (after.saved as Array<{ id?: string; type?: string; content?: string[] }>).find(block => block.id === created);

      expect(tail?.type).toBe('toggle');
      expect(tail?.content ?? []).toEqual([]);
      expect(parentOf(after.saved, 'k')).toBe('t');
      expect(parentOf(after.saved, created)).toBeNull();
      expect(JSON.stringify(after.saved)).toContain('"text":"Ti"');
      expect(JSON.stringify(after.saved)).toContain('"text":"tle"');
      await b.editor.history.redo();
      await settle();
      expect(visible(b.root, created)).toBe(true);
    });

    it('C-enter-end-collapsed-toggle-heading: a new line comes after the whole heading, visible, one undo step', async () => {
      const b = await boot([H('h', 'Head', ['k']), P('k', 'kid', 'h'), P('x', 'x')]);
      const { after } = await expectExactUndo(b, () => press(b, 'h', 'end', 'Enter'));
      const created = domIds(after.dom).find(id => !['h', 'k', 'x'].includes(id)) ?? '';

      expect(domIds(after.dom)).toEqual(['h', 'k', created, 'x']);
      expect(domParent(after.dom, created)).toBeNull();
      expect(isOpen(b.root, 'h')).toBe('false');
      await b.editor.history.redo();
      await settle();
      expect(visible(b.root, created)).toBe(true);
    });

    it('C-enter-start-collapsed-toggle-heading: an empty line comes above, one undo step', async () => {
      const b = await boot([P('a', 'a'), H('h', 'Head', ['k']), P('k', 'kid', 'h')]);
      const { after } = await expectExactUndo(b, () => press(b, 'h', 'start', 'Enter'));
      const created = domIds(after.dom).find(id => !['a', 'h', 'k'].includes(id)) ?? '';

      expect(domIds(after.dom)).toEqual(['a', created, 'h', 'k']);
      expect(domParent(after.dom, created)).toBeNull();
      expect(isOpen(b.root, 'h')).toBe('false');
    });

    it('C-enter-middle-collapsed-toggle-heading: the head keeps the hidden children, the tail is a new visible sibling, one undo step', async () => {
      // Card 12: the first half keeps the children.
      const b = await boot([H('h', 'Heading', ['k']), P('k', 'kid', 'h'), P('x', 'x')]);
      const { after } = await expectExactUndo(b, () => press(b, 'h', 3, 'Enter'));
      const created = ids(after.saved).find(id => !['h', 'k', 'x'].includes(id)) ?? '';

      expect(ids(after.saved)).toEqual(['h', 'k', created, 'x']);
      expect(parentOf(after.saved, 'k')).toBe('h');
      expect(parentOf(after.saved, created)).toBeNull();
      expect(JSON.stringify(after.saved)).toContain('"text":"Hea"');
      expect(JSON.stringify(after.saved)).toContain('"text":"ding"');
      await b.editor.history.redo();
      await settle();
      expect(visible(b.root, created)).toBe(true);
    });

    it('C-enter-empty-last-in-callout: the line leaves the callout, visible, one undo step', async () => {
      const b = await boot([
        { id: 'co', type: 'callout', data: {}, content: ['a', 'e'] }, P('a', 'a', 'co'), P('e', '', 'co'),
      ]);
      const { after } = await expectExactUndo(b, () => press(b, 'e', 'end', 'Enter'));

      expect(parentOf(after.saved, 'e')).toBeNull();
      expect(visible(b.root, 'e')).toBe(true);
    });

    it('C-enter-empty-last-in-open-toggle: a new line comes inside the toggle, visible', async () => {
      const b = await boot([
        { ...T('o', 'Outer', ['a', 'e']), data: { text: 'Outer', isOpen: true } }, P('a', 'a', 'o'), P('e', '', 'o'),
      ]);

      await press(b, 'e', 'end', 'Enter');
      const { dom } = await snapshot(b.editor, b.root);
      const created = domIds(dom).find(id => !['o', 'a', 'e'].includes(id)) ?? '';

      expect(domParent(dom, created)).toBe('o');
      expectCaretVisibleIn(b, created);
    });

    it('C-enter-end-in-column: a new line comes in the same column', async () => {
      const b = await boot([...columns('', ['l1'], ['r1'])]);

      await press(b, 'l1', 'end', 'Enter');
      const { dom } = await snapshot(b.editor, b.root);
      const created = domIds(dom).find(id => !['cl', 'c1', 'c2', 'l1', 'r1'].includes(id)) ?? '';

      expect(domParent(dom, created)).toBe('c1');
      expectCaretVisibleIn(b, created);
    });

    it('C-enter-empty-last-in-column: a new line comes in the same column, visible', async () => {
      const b = await boot([
        { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['l1', 'e'] }, P('l1', 'l1', 'c1'), P('e', '', 'c1'),
        { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['r1'] }, P('r1', 'r1', 'c2'),
      ]);

      await press(b, 'e', 'end', 'Enter');
      const { dom } = await snapshot(b.editor, b.root);
      const created = domIds(dom).find(id => !['cl', 'c1', 'c2', 'l1', 'e', 'r1'].includes(id)) ?? '';

      expect(domParent(dom, 'e')).toBe('c1');
      expect(domParent(dom, created)).toBe('c1');
      expectCaretVisibleIn(b, created);
    });

    it('C-enter-empty-last-in-tab: a new line comes in the same tab, visible', async () => {
      const b = await boot([
        { id: 'tb', type: 'tabs', data: {}, content: ['t1', 't2'] },
        { id: 't1', type: 'tab', data: { title: 'One' }, parent: 'tb', content: ['a1', 'e'] }, P('a1', 'a1', 't1'), P('e', '', 't1'),
        { id: 't2', type: 'tab', data: { title: 'Two' }, parent: 'tb', content: ['b1'] }, P('b1', 'b1', 't2'),
      ]);

      await press(b, 'e', 'end', 'Enter');
      const { dom } = await snapshot(b.editor, b.root);
      const created = domIds(dom).find(id => !['tb', 't1', 't2', 'a1', 'e', 'b1'].includes(id)) ?? '';

      expect(domParent(dom, 'e')).toBe('t1');
      expect(domParent(dom, created)).toBe('t1');
      expectCaretVisibleIn(b, created);
    });

    it('C-enter-empty-last-in-open-toggle-heading: a new line comes inside the heading, visible', async () => {
      const b = await boot([
        { ...H('h', 'Head', ['a', 'e']), data: { text: 'Head', level: 2, isToggleable: true, isOpen: true } },
        P('a', 'a', 'h'), P('e', '', 'h'),
      ]);

      await press(b, 'e', 'end', 'Enter');
      const { dom } = await snapshot(b.editor, b.root);
      const created = domIds(dom).find(id => !['h', 'a', 'e'].includes(id)) ?? '';

      expect(domParent(dom, created)).toBe('h');
      expectCaretVisibleIn(b, created);
    });

    it('C-enter-empty-only-child-of-callout: a new line comes after the callout, visible, one undo step', async () => {
      const b = await boot([{ id: 'co', type: 'callout', data: {}, content: ['e'] }, P('e', '', 'co'), P('z', 'z')]);
      const { after } = await expectExactUndo(b, () => press(b, 'e', 'end', 'Enter'));
      const created = domIds(after.dom).find(id => !['co', 'e', 'z'].includes(id)) ?? '';

      expect(domIds(after.dom)).toEqual(['co', 'e', created, 'z']);
      expect(domParent(after.dom, 'e')).toBe('co');
      expect(domParent(after.dom, created)).toBeNull();
    });

    it('C-enter-empty-only-child-of-callout-in-column: the new line stays in the column, after the callout', async () => {
      const b = await boot([
        { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['co'] },
        { id: 'co', type: 'callout', data: {}, parent: 'c1', content: ['e'] }, P('e', '', 'co'),
        { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['r1'] }, P('r1', 'r1', 'c2'),
      ]);
      const { after } = await expectExactUndo(b, () => press(b, 'e', 'end', 'Enter'));
      const created = domIds(after.dom).find(id => !['cl', 'c1', 'co', 'e', 'c2', 'r1'].includes(id)) ?? '';

      expect(domIds(after.dom)).toEqual(['cl', 'c1', 'co', 'e', created, 'c2', 'r1']);
      expect(domParent(after.dom, created)).toBe('c1');
    });

    it('C-enter-empty-nested-under-paragraph: the empty line steps out one level, one undo step', async () => {
      const b = await boot([
        { id: 'p', type: 'paragraph', data: { text: 'p' }, content: ['a', 'e', 'c'] }, P('a', 'a', 'p'), P('e', '', 'p'), P('c', 'c', 'p'),
      ]);
      const { after } = await expectExactUndo(b, () => press(b, 'e', 'end', 'Enter'));

      // A Tab-nested holder is not inside its parent's holder, so the tree is read from the model.
      expect(ids(after.model.blocks)).toEqual(['p', 'a', 'e', 'c']);
      expect(parentOf(after.model.blocks, 'e')).toBeNull();
      expect(parentOf(after.model.blocks, 'c')).toBe('e');
    });

    it('C-enter-end-in-active-tab: a new line comes in the same tab, visible', async () => {
      const b = await boot([...tabs('', ['a1'], ['b1'])]);

      await press(b, 'a1', 'end', 'Enter');
      const { dom } = await snapshot(b.editor, b.root);
      const created = domIds(dom).find(id => !['tb', 't1', 't2', 'a1', 'b1'].includes(id)) ?? '';

      expect(domParent(dom, created)).toBe('t1');
      expectCaretVisibleIn(b, created);
    });

    it('C-enter-end-before-collapsed-toggle: the new line sits between, visible', async () => {
      const b = await boot([P('a', 'a'), T('t', 'T', ['k']), P('k', 'kid', 't')]);
      const { after } = await expectExactUndo(b, () => press(b, 'a', 'end', 'Enter'));
      const created = domIds(after.dom).find(id => !['a', 't', 'k'].includes(id)) ?? '';

      expect(domIds(after.dom)).toEqual(['a', created, 't', 'k']);
    });

    it('C-enter-end-open-toggle: the new line is the first child, visible', async () => {
      const b = await boot([
        { ...T('o', 'Outer', ['a']), data: { text: 'Outer', isOpen: true } }, P('a', 'a', 'o'),
      ]);

      await press(b, 'o', 'end', 'Enter');
      const { dom } = await snapshot(b.editor, b.root);
      const created = domIds(dom).find(id => !['o', 'a'].includes(id)) ?? '';

      expect(domIds(dom)).toEqual(['o', created, 'a']);
      expect(domParent(dom, created)).toBe('o');
      expectCaretVisibleIn(b, created);
    });

    it('C-enter-end-paragraph-with-children: the new line is the first child, like in an open toggle, and the document still saves', async () => {
      const b = await boot([
        { id: 'p', type: 'paragraph', data: { text: 'p' }, content: ['m'] }, P('m', 'milk', 'p'), P('z', 'z'),
      ]);

      await press(b, 'p', 'end', 'Enter');
      const flat = b.editor.module.blockManager.blocks.map(block => block.id);
      const holders = Array.from(b.root.querySelectorAll('[data-blok-id]'))
        .map(el => el.getAttribute('data-blok-id') ?? '')
        .filter(id => flat.includes(id));
      const created = flat.find(id => !['p', 'm', 'z'].includes(id)) ?? '';
      const { saved } = await snapshot(b.editor, b.root);

      // Card 16: the new line goes first among the nested lines.
      expect(ids(saved)).toEqual(['p', created, 'm', 'z']);
      expect(parentOf(saved, created)).toBe('p');
      expect(flat).toEqual(holders);
      expectCaretVisibleIn(b, created);
    });

    it('C-enter-end-last-in-callout-before-collapsed-toggle: the new line stays in the callout', async () => {
      const b = await boot([
        { id: 'co', type: 'callout', data: {}, content: ['a'] }, P('a', 'a', 'co'), T('t', 'T', ['k']), P('k', 'kid', 't'),
      ]);

      await press(b, 'a', 'end', 'Enter');
      const { dom } = await snapshot(b.editor, b.root);
      const created = domIds(dom).find(id => !['co', 'a', 't', 'k'].includes(id)) ?? '';

      expect(domIds(dom)).toEqual(['co', 'a', created, 't', 'k']);
      expect(domParent(dom, created)).toBe('co');
      expectCaretVisibleIn(b, created);
    });
  });

  describe('arrows', () => {
    const afterCollapsed = (): OutputBlockData[] => [T('t', 'T', ['k']), P('k', 'kid', 't'), P('x', 'x')];

    it('C-up-empty-line-after-collapsed-toggle: lands in the toggle title', async () => {
      const b = await boot([T('t', 'T', ['k']), P('k', 'kid', 't'), P('x', '')]);

      await press(b, 'x', 'start', 'ArrowUp');
      expectCaretVisibleIn(b, 't');
    });

    it('C-up-after-collapsed-toggle: lands in the toggle title', async () => {
      const b = await boot(afterCollapsed());

      await press(b, 'x', 'start', 'ArrowUp');
      expectCaretVisibleIn(b, 't');
    });

    it('C-left-after-collapsed-toggle: lands in the toggle title', async () => {
      const b = await boot(afterCollapsed());

      await press(b, 'x', 'start', 'ArrowLeft');
      expectCaretVisibleIn(b, 't');
    });

    it('C-down-from-collapsed-toggle: skips the hidden child', async () => {
      const b = await boot(afterCollapsed());

      await press(b, 't', 'end', 'ArrowDown');
      expectCaretVisibleIn(b, 'x');
    });

    it('C-right-from-collapsed-toggle: skips the hidden child', async () => {
      const b = await boot(afterCollapsed());

      await press(b, 't', 'end', 'ArrowRight');
      expectCaretVisibleIn(b, 'x');
    });

    it('C-up-after-collapsed-toggle-heading: lands in the heading', async () => {
      const b = await boot([H('h', 'Head', ['k']), P('k', 'kid', 'h'), P('x', 'x')]);

      await press(b, 'x', 'start', 'ArrowUp');
      expectCaretVisibleIn(b, 'h');
    });

    it('C-down-from-collapsed-toggle-heading: skips the hidden child', async () => {
      const b = await boot([H('h', 'Head', ['k']), P('k', 'kid', 'h'), P('x', 'x')]);

      await press(b, 'h', 'end', 'ArrowDown');
      expectCaretVisibleIn(b, 'x');
    });

    it('C-up-from-column-after-collapsed-toggle: lands in the toggle title, not its hidden child', async () => {
      const b = await boot([T('t', 'T', ['k']), P('k', 'kid', 't'), ...columns('', ['l1'], ['r1'])]);

      await press(b, 'l1', 'start', 'ArrowUp');
      expectCaretVisibleIn(b, 't');
    });

    it('C-left-from-column-after-collapsed-toggle: lands in the toggle title, not its hidden child', async () => {
      const b = await boot([T('t', 'T', ['k']), P('k', 'kid', 't'), ...columns('', ['l1'], ['r1'])]);

      await press(b, 'l1', 'start', 'ArrowLeft');
      expectCaretVisibleIn(b, 't');
    });

    it('C-up-from-column-after-collapsed-toggle-heading: lands in the heading, not its hidden child', async () => {
      const b = await boot([H('h', 'Head', ['k']), P('k', 'kid', 'h'), ...columns('', ['l1'], ['r1'])]);

      await press(b, 'l1', 'start', 'ArrowUp');
      expectCaretVisibleIn(b, 'h');
    });

    it('C-up-from-tab-after-collapsed-toggle: lands in the toggle title, not its hidden child', async () => {
      const b = await boot([T('t', 'T', ['k']), P('k', 'kid', 't'), ...tabs('', ['a1'], ['b1'])]);

      await press(b, 'a1', 'start', 'ArrowUp');
      expectCaretVisibleIn(b, 't');
    });

    it('C-left-from-tab-after-collapsed-toggle: lands in the toggle title, not its hidden child', async () => {
      const b = await boot([T('t', 'T', ['k']), P('k', 'kid', 't'), ...tabs('', ['a1'], ['b1'])]);

      await press(b, 'a1', 'start', 'ArrowLeft');
      expectCaretVisibleIn(b, 't');
    });

    it('C-up-from-callout-after-collapsed-toggle: lands in the toggle title, not its hidden child', async () => {
      const b = await boot([
        T('t', 'T', ['k']), P('k', 'kid', 't'),
        { id: 'co', type: 'callout', data: {}, content: ['a'] }, P('a', 'a', 'co'),
      ]);

      await press(b, 'a', 'start', 'ArrowUp');
      expectCaretVisibleIn(b, 't');
    });

    it('C-left-from-callout-after-collapsed-toggle: lands in the toggle title, not its hidden child', async () => {
      const b = await boot([
        T('t', 'T', ['k']), P('k', 'kid', 't'),
        { id: 'co', type: 'callout', data: {}, content: ['a'] }, P('a', 'a', 'co'),
      ]);

      await press(b, 'a', 'start', 'ArrowLeft');
      expectCaretVisibleIn(b, 't');
    });

    it('C-up-from-open-toggle-first-child: lands in the toggle title', async () => {
      const b = await boot([
        P('z', 'z'),
        { ...T('o', 'Outer', ['a']), data: { text: 'Outer', isOpen: true } }, P('a', 'a', 'o'),
      ]);

      await press(b, 'a', 'start', 'ArrowUp');
      expectCaretVisibleIn(b, 'o');
    });

    it('C-left-from-open-toggle-first-child: lands in the toggle title', async () => {
      const b = await boot([
        P('z', 'z'),
        { ...T('o', 'Outer', ['a']), data: { text: 'Outer', isOpen: true } }, P('a', 'a', 'o'),
      ]);

      await press(b, 'a', 'start', 'ArrowLeft');
      expectCaretVisibleIn(b, 'o');
    });

    it('C-up-from-open-toggle-child-after-collapsed-toggle: lands in the open toggle title', async () => {
      const b = await boot([
        T('t', 'T', ['k']), P('k', 'kid', 't'),
        { ...T('o', 'Outer', ['a']), data: { text: 'Outer', isOpen: true } }, P('a', 'a', 'o'),
      ]);

      await press(b, 'a', 'start', 'ArrowUp');
      expectCaretVisibleIn(b, 'o');
    });

    it('C-left-from-table-cell-after-collapsed-toggle: never lands in the hidden child', async () => {
      const b = await boot([T('t', 'T', ['k']), P('k', 'kid', 't'), ...table('')]);

      await press(b, 'a', 'start', 'ArrowLeft');
      expect(caretBlockId()).not.toBe('k');
      expect(currentBlockId(b)).not.toBe('k');
    });

    it('C-up-from-table-cell-after-collapsed-toggle: never lands in the hidden child', async () => {
      const b = await boot([T('t', 'T', ['k']), P('k', 'kid', 't'), ...table('')]);

      await press(b, 'a', 'start', 'ArrowUp');
      expect(caretBlockId()).not.toBe('k');
      expect(currentBlockId(b)).not.toBe('k');
    });

    it('C-up-after-tabs: lands in the active tab, not the inactive one', async () => {
      const b = await boot([...tabs('', ['a1'], ['b1']), P('x', 'x')]);

      await press(b, 'x', 'start', 'ArrowUp');
      expectCaretVisibleIn(b, 'a1');
    });

    it('C-left-after-tabs: lands in the active tab, not the inactive one', async () => {
      const b = await boot([...tabs('', ['a1'], ['b1']), P('x', 'x')]);

      await press(b, 'x', 'start', 'ArrowLeft');
      expectCaretVisibleIn(b, 'a1');
    });

    it('C-down-from-active-tab: leaves the tabs, skipping the inactive tab', async () => {
      const b = await boot([...tabs('', ['a1'], ['b1']), P('x', 'x')]);

      await press(b, 'a1', 'end', 'ArrowDown');
      expectCaretVisibleIn(b, 'x');
    });

    it('C-right-from-active-tab: leaves the tabs, skipping the inactive tab', async () => {
      const b = await boot([...tabs('', ['a1'], ['b1']), P('x', 'x')]);

      await press(b, 'a1', 'end', 'ArrowRight');
      expectCaretVisibleIn(b, 'x');
    });

    it('C-down-before-tabs: lands in the active tab', async () => {
      const b = await boot([P('x', 'x'), ...tabs('', ['a1'], ['b1'])]);

      await press(b, 'x', 'end', 'ArrowDown');
      expect(caretBlockId()).not.toBe('b1');
      expect(currentBlockId(b)).not.toBe('b1');
      expect(isHiddenInDom(holder(b.root, currentBlockId(b) ?? 'x'))).toBe(false);
    });

    it('C-down-from-column-last-line: leaves the columns to the next line', async () => {
      const b = await boot([...columns('', ['l1'], ['r1']), T('t', 'T', ['k']), P('k', 'kid', 't')]);

      await press(b, 'r1', 'end', 'ArrowDown');
      expectCaretVisibleIn(b, 't');
    });

    it('C-up-after-database: never lands in a hidden row', async () => {
      const b = await boot([...database(), P('x', 'x')]);

      await press(b, 'x', 'start', 'ArrowUp');
      expect(currentBlockId(b)).not.toBe('r1');
      expect(isHiddenInDom(holder(b.root, currentBlockId(b) ?? 'x'))).toBe(false);
      for (const selected of selectedIds(b.root)) {
        expect(isHiddenInDom(holder(b.root, selected))).toBe(false);
      }
    });

    it('C-up-after-database-with-layout-tabs: never lands in the hidden layout pool', async () => {
      const b = await boot([...databaseWithLayoutTabs(), P('x', 'x')]);

      expect(b.root.querySelector('[data-blok-database-layout-pool] [data-blok-id="lp"]')).not.toBeNull();
      await press(b, 'x', 'start', 'ArrowUp');
      expect(caretBlockId()).not.toBe('lp');
      expect(isHiddenInDom(holder(b.root, currentBlockId(b) ?? 'x'))).toBe(false);
    });

    it('C-left-after-database-with-layout-tabs: never lands in the hidden layout pool', async () => {
      const b = await boot([...databaseWithLayoutTabs(), P('x', 'x')]);

      await press(b, 'x', 'start', 'ArrowLeft');
      expect(caretBlockId()).not.toBe('lp');
      expect(isHiddenInDom(holder(b.root, currentBlockId(b) ?? 'x'))).toBe(false);
    });

    // ArrowDown/ArrowRight into the pool: jsdom places a caret inside display:none,
    // a browser does not. Covered by the C-pw-*-before-database rows in sweep-c-enter-tab-arrows.spec.ts.
  });
});
