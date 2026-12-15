import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../../types';
import { bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted, type ExactOptions, type Snapshot } from '../../../undo-audit/helpers/exactness';

/**
 * Block operations that move or re-home blocks next to and inside containers:
 * move shortcuts, convert, duplicate, delete, paste, API insert/move.
 * Each one must keep content visible unless it sits in a collapsed parent,
 * keep it in the container the user aimed at, and undo in one exact step.
 */

type Api = Record<string, (...args: unknown[]) => unknown>;
type Saved = OutputBlockData & { parent?: string; content?: string[] };

const api = (b: Booted): Api => b.editor.blocks as unknown as Api;

const ownEditable = (root: HTMLElement, id: string): HTMLElement => {
  const holder = holderOf(root, id);
  const editable = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .find(element => element.closest('[data-blok-id]') === holder);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }

  return editable;
};

interface CurrentSetter { setCurrentBlockByChildNode: (node: Node) => unknown }

const caretIn = (b: Booted, id: string, atEnd = false): HTMLElement => {
  const { root } = b;
  const editable = ownEditable(root, id);
  const range = document.createRange();

  editable.focus();
  range.selectNodeContents(editable);
  range.collapse(!atEnd);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  // jsdom fires no selectionchange, so the current block is set the way BlockEvents would.
  (b.editor.module.blockManager as unknown as CurrentSetter).setCurrentBlockByChildNode(editable);

  return editable;
};

const press = async (b: Booted, id: string, init: KeyboardEventInit): Promise<void> => {
  const editable = caretIn(b, id);

  editable.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  await settle();
};

const moveUp = (b: Booted, id: string): Promise<void> =>
  press(b, id, { key: 'ArrowUp', code: 'ArrowUp', ctrlKey: true, shiftKey: true });
const moveDown = (b: Booted, id: string): Promise<void> =>
  press(b, id, { key: 'ArrowDown', code: 'ArrowDown', ctrlKey: true, shiftKey: true });

const ids = (saved: unknown[]): string[] => (saved as Saved[]).map(block => block.id ?? '');
const parentOf = (saved: unknown[], id: string): string | undefined =>
  (saved as Saved[]).find(block => block.id === id)?.parent;
const contentOf = (saved: unknown[], id: string): string[] | undefined =>
  (saved as Saved[]).find(block => block.id === id)?.content;
const typeOf = (saved: unknown[], id: string): string | undefined =>
  (saved as Saved[]).find(block => block.id === id)?.type;

const isHidden = (root: HTMLElement, id: string): boolean => {
  const holder = holderOf(root, id);

  return holder.classList.contains('hidden') || holder.hasAttribute('hidden') || holder.closest('.hidden, [hidden]') !== null;
};

const openState = (root: HTMLElement, id: string): string | null =>
  holderOf(root, id).querySelector('[data-blok-toggle-open]')?.getAttribute('data-blok-toggle-open') ?? null;

/** Hidden flag of a block in a snapshot's dom layer. */
const hiddenIn = (snap: Snapshot, id: string): boolean | undefined =>
  (snap.dom as Array<{ id: string; hidden: boolean }>).find(entry => entry.id === id)?.hidden;

/** Open state of every toggle right after the action, before the harness undoes it. */
const exactWithLook = async (
  b: Booted,
  action: () => Promise<unknown>,
  /** Runs right after the action, so its defect fails before any undo check. */
  check?: () => Promise<void>,
  options?: ExactOptions
): Promise<{ before: Snapshot; after: Snapshot; open: (id: string) => string | null }> => {
  const states = new Map<string, string | null>();
  const result = await expectExactUndo(b, async () => {
    await action();
    await settle();
    await check?.();
    b.root.querySelectorAll<HTMLElement>('[data-blok-id]').forEach(holder => {
      const id = holder.getAttribute('data-blok-id') ?? '';

      states.set(id, openState(b.root, id));
    });
  }, options);

  return { ...result, open: (id: string) => states.get(id) ?? null };
};

const COLLAPSED_TOGGLE = (id = 't', parent?: string): OutputBlockData[] => [
  { id, type: 'toggle', data: { text: 'T' }, content: [`${id}k`], ...(parent === undefined ? {} : { parent }) },
  P(`${id}k`, 'kid', id),
];

const COLLAPSED_HEADING = (id = 'h', parent?: string): OutputBlockData[] => [
  { id, type: 'header', data: { text: 'H', level: 2, isToggleable: true }, content: [`${id}k`], ...(parent === undefined ? {} : { parent }) },
  P(`${id}k`, 'kid', id),
];

const COLUMNS: OutputBlockData[] = [
  { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
  { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['l'] },
  P('l', 'left', 'c1'),
  { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['r'] },
  P('r', 'right', 'c2'),
];

const TABS: OutputBlockData[] = [
  { id: 'tabs', type: 'tabs', data: {}, content: ['ta', 'tb'] },
  { id: 'ta', type: 'tab', data: { title: 'A' }, parent: 'tabs', content: ['a1'] },
  P('a1', 'alpha', 'ta'),
  { id: 'tb', type: 'tab', data: { title: 'B' }, parent: 'tabs', content: ['b1'] },
  P('b1', 'beta', 'tb'),
];

const CALLOUT: OutputBlockData[] = [
  { id: 'co', type: 'callout', data: {}, content: ['co1', 'co2'] },
  P('co1', 'one', 'co'),
  P('co2', 'two', 'co'),
];

const DATABASE: OutputBlockData[] = [
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 'tt', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['tt'] }],
      activeViewId: 'v',
    },
    content: ['r1', 'r2'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { tt: 'Beta' }, position: 'a0' } },
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { tt: 'Alpha' }, position: 'a1' } },
];

interface Selection {
  selectBlock: (block: unknown) => void;
  clearSelection: () => void;
}

const selectionOf = (b: Booted): Selection =>
  (b.editor.module as unknown as { blockSelection: Selection }).blockSelection;

/** The toggle tool's own open/close, as its arrow runs them. */
const toggleTool = (b: Booted, id: string): { expand: () => void; collapse: () => void } =>
  (b.editor.module.blockManager.getBlockById(id) as unknown as { toolInstance: { expand: () => void; collapse: () => void } }).toolInstance;

const textOf = (saved: unknown[], id: string): unknown =>
  ((saved as Saved[]).find(block => block.id === id)?.data as { text?: unknown } | undefined)?.text;

describe('sweep D: structure operations next to containers', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  describe('move shortcuts (Ctrl/Cmd+Shift+Arrow)', () => {
    it('D-move-up-past-collapsed-toggle: a line below a collapsed toggle hops over the whole toggle and stays visible at root', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      const { after, open } = await exactWithLook(b, () => moveUp(b, 'x'));

      expect(ids(after.saved)).toEqual(['x', 't', 'tk']);
      expect(parentOf(after.saved, 'x')).toBeUndefined();
      expect(hiddenIn(after, 'x')).toBe(false);
      expect(open('t')).toBe('false');
      expect(hiddenIn(after, 'tk')).toBe(true);
    });

    it('D-move-down-past-collapsed-toggle: a line above a collapsed toggle lands after its hidden children, at root, visible', async () => {
      booted = await bootExact([P('x', 'x'), ...COLLAPSED_TOGGLE()]);
      const b = booted;

      const { after } = await exactWithLook(b, () => moveDown(b, 'x'));

      expect(ids(after.saved)).toEqual(['t', 'tk', 'x']);
      expect(parentOf(after.saved, 'x')).toBeUndefined();
      expect(hiddenIn(after, 'x')).toBe(false);
      expect(hiddenIn(after, 'tk')).toBe(true);
    });

    it('D-move-up-past-collapsed-heading: a line below a collapsed toggle heading hops over it', async () => {
      booted = await bootExact([...COLLAPSED_HEADING(), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, () => moveUp(b, 'x'));

      expect(ids(after.saved)).toEqual(['x', 'h', 'hk']);
      expect(hiddenIn(after, 'x')).toBe(false);
      expect(hiddenIn(after, 'hk')).toBe(true);
    });

    it('D-move-down-past-collapsed-heading: a line above a collapsed toggle heading lands after it', async () => {
      booted = await bootExact([P('x', 'x'), ...COLLAPSED_HEADING()]);
      const b = booted;

      const { after } = await exactWithLook(b, () => moveDown(b, 'x'));

      expect(ids(after.saved)).toEqual(['h', 'hk', 'x']);
      expect(parentOf(after.saved, 'x')).toBeUndefined();
      expect(hiddenIn(after, 'x')).toBe(false);
    });

    it('D-move-collapsed-toggle-down: a collapsed toggle moved down keeps its children hidden and stays collapsed', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      const { after, open } = await exactWithLook(b, () => moveDown(b, 't'));

      expect(ids(after.saved)).toEqual(['x', 't', 'tk']);
      expect(parentOf(after.saved, 'tk')).toBe('t');
      expect(open('t')).toBe('false');
      expect(hiddenIn(after, 'tk')).toBe(true);
    });

    it('D-move-up-past-columns: a line below columns hops over the whole column list, not into a column', async () => {
      booted = await bootExact([...structuredClone(COLUMNS), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, () => moveUp(b, 'x'));

      expect(ids(after.saved)[0]).toBe('x');
      expect(parentOf(after.saved, 'x')).toBeUndefined();
      expect(contentOf(after.saved, 'c1')).toEqual(['l']);
      expect(contentOf(after.saved, 'c2')).toEqual(['r']);
    });

    it('D-move-down-past-columns: a line above columns lands after the whole column list', async () => {
      booted = await bootExact([P('x', 'x'), ...structuredClone(COLUMNS)]);
      const b = booted;

      const { after } = await exactWithLook(b, () => moveDown(b, 'x'));

      expect(ids(after.saved).at(-1)).toBe('x');
      expect(parentOf(after.saved, 'x')).toBeUndefined();
    });

    it('D-move-up-past-tabs: a line below tabs hops over the tabs block, not into the hidden tab', async () => {
      booted = await bootExact([...structuredClone(TABS), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, () => moveUp(b, 'x'));

      expect(ids(after.saved)[0]).toBe('x');
      expect(parentOf(after.saved, 'x')).toBeUndefined();
      expect(contentOf(after.saved, 'tb')).toEqual(['b1']);
      expect(hiddenIn(after, 'x')).toBe(false);
    });

    it('D-move-down-past-tabs: a line above tabs lands after the tabs block', async () => {
      booted = await bootExact([P('x', 'x'), ...structuredClone(TABS)]);
      const b = booted;

      const { after } = await exactWithLook(b, () => moveDown(b, 'x'));

      expect(ids(after.saved).at(-1)).toBe('x');
      expect(parentOf(after.saved, 'x')).toBeUndefined();
      expect(hiddenIn(after, 'x')).toBe(false);
    });

    it('D-move-up-past-table: a line below a table hops over it, not into a cell', async () => {
      booted = await bootExact([
        { id: 'tbl', type: 'table', data: { withHeadings: false, content: [['a', 'b']] } },
        P('x', 'x'),
      ]);
      const b = booted;

      const { after } = await exactWithLook(b, () => moveUp(b, 'x'));

      expect(ids(after.saved)[0]).toBe('x');
      expect(parentOf(after.saved, 'x')).toBeUndefined();
    });

    it('D-move-down-past-table: a line above a table lands after it, not into a cell', async () => {
      booted = await bootExact([
        P('x', 'x'),
        { id: 'tbl', type: 'table', data: { withHeadings: false, content: [['a', 'b']] } },
      ]);
      const b = booted;

      const { after } = await exactWithLook(b, () => moveDown(b, 'x'));

      expect(ids(after.saved).at(-1)).toBe('x');
      expect(parentOf(after.saved, 'x')).toBeUndefined();
    });

    it('D-move-up-first-in-callout: the first line of a callout does not leave it on move up', async () => {
      booted = await bootExact([P('pre', 'pre'), ...structuredClone(CALLOUT)]);
      const b = booted;
      const { editor } = b;
      const before = (await editor.save()).blocks;

      await moveUp(b, 'co1');

      expect(ids((await editor.save()).blocks)).toEqual(ids(before));
      expect(parentOf((await editor.save()).blocks, 'co1')).toBe('co');
    });

    it('D-move-down-last-in-callout-before-collapsed-toggle: the last line of a callout does not leave it into a following toggle', async () => {
      booted = await bootExact([...structuredClone(CALLOUT), ...COLLAPSED_TOGGLE()]);
      const b = booted;
      const { editor } = b;

      await moveDown(b, 'co2');
      const saved = (await editor.save()).blocks;

      expect(parentOf(saved, 'co2')).toBe('co');
      expect(contentOf(saved, 't')).toEqual(['tk']);
    });

    it('D-move-up-inside-callout-past-collapsed-toggle: a callout line hops over a collapsed toggle inside the callout', async () => {
      booted = await bootExact([
        { id: 'co', type: 'callout', data: {}, content: ['t', 'x'] },
        ...COLLAPSED_TOGGLE('t', 'co'),
        P('x', 'x', 'co'),
      ]);
      const b = booted;

      const { after } = await exactWithLook(b, () => moveUp(b, 'x'));

      expect(contentOf(after.saved, 'co')).toEqual(['x', 't']);
      expect(contentOf(after.saved, 't')).toEqual(['tk']);
      expect(hiddenIn(after, 'x')).toBe(false);
    });

    it('D-move-up-in-column-past-collapsed-toggle: a column line hops over a collapsed toggle in the column', async () => {
      booted = await bootExact([
        { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['t', 'x'] },
        ...COLLAPSED_TOGGLE('t', 'c1'),
        P('x', 'x', 'c1'),
        { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['r'] },
        P('r', 'right', 'c2'),
      ]);
      const b = booted;

      const { after } = await exactWithLook(b, () => moveUp(b, 'x'));

      expect(contentOf(after.saved, 'c1')).toEqual(['x', 't']);
      expect(contentOf(after.saved, 't')).toEqual(['tk']);
      expect(hiddenIn(after, 'x')).toBe(false);
    });
  });

  describe('move shortcuts with a block selection', () => {
    it('D-move-selected-collapsed-toggle-down: a selected collapsed toggle moves down with its hidden children, still collapsed', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x'), P('y', 'y')]);
      const b = booted;

      const { after, open } = await exactWithLook(b, async () => {
        selectionOf(b).selectBlock(b.editor.module.blockManager.getBlockById('t'));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
        await settle();
        selectionOf(b).clearSelection();
      });

      expect(ids(after.saved)).toEqual(['x', 't', 'tk', 'y']);
      expect(parentOf(after.saved, 'tk')).toBe('t');
      expect(open('t')).toBe('false');
      expect(hiddenIn(after, 'tk')).toBe(true);
    });

    it('D-move-selected-line-up-past-collapsed-toggle: a selected line hops over a collapsed toggle, not into it', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, async () => {
        selectionOf(b).selectBlock(b.editor.module.blockManager.getBlockById('x'));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', code: 'ArrowUp', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
        await settle();
        selectionOf(b).clearSelection();
      });

      expect(ids(after.saved)).toEqual(['x', 't', 'tk']);
      expect(hiddenIn(after, 'x')).toBe(false);
    });

    it('D-move-up-past-database: a line below a database hops over it, not into its row pool', async () => {
      booted = await bootExact([...structuredClone(DATABASE), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, () => moveUp(b, 'x'));

      expect(ids(after.saved)[0]).toBe('x');
      expect(parentOf(after.saved, 'x')).toBeUndefined();
      expect(contentOf(after.saved, 'db')).toEqual(['r1', 'r2']);
      expect(hiddenIn(after, 'x')).toBe(false);
    });

    it('D-move-down-past-database: a line above a database lands after it, not into its rows', async () => {
      booted = await bootExact([P('x', 'x'), ...structuredClone(DATABASE)]);
      const b = booted;

      const { after } = await exactWithLook(b, () => moveDown(b, 'x'));

      expect(ids(after.saved).at(-1)).toBe('x');
      expect(parentOf(after.saved, 'x')).toBeUndefined();
      expect(hiddenIn(after, 'x')).toBe(false);
    });
  });

  describe('delete via the block menu (blocks.delete)', () => {
    const del = async (b: Booted, id: string): Promise<void> => {
      await api(b).delete(await api(b).getBlockIndex(id), false);
    };

    it('D-delete-collapsed-toggle-root: deleting a collapsed toggle deletes its children too', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, () => del(b, 't'));

      expect(ids(after.saved)).toEqual(['x']);
    });

    // Neighbour Lab 3, answer 5 (USER, 2026-12-12): a toggle heading goes with everything inside it.
    it('D-delete-collapsed-heading-root: deleting a collapsed toggle heading deletes its children too', async () => {
      booted = await bootExact([...COLLAPSED_HEADING(), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, () => del(b, 'h'));

      expect(ids(after.saved)).toEqual(['x']);
    });

    it('D-delete-collapsed-toggle-in-open-toggle: its children go with it, the outer toggle stays open', async () => {
      booted = await bootExact([
        { id: 'o', type: 'toggle', data: { text: 'O', isOpen: true }, content: ['t'] },
        ...COLLAPSED_TOGGLE('t', 'o'),
        P('x', 'x'),
      ]);
      const b = booted;

      const { after, open } = await exactWithLook(b, () => del(b, 't'));

      expect(contentOf(after.saved, 'o') ?? []).toEqual([]);
      expect(ids(after.saved)).not.toContain('tk');
      expect(open('o')).toBe('true');
    });

    it('D-delete-collapsed-toggle-in-collapsed-toggle: its children go with it, the outer toggle stays collapsed', async () => {
      booted = await bootExact([
        { id: 'o', type: 'toggle', data: { text: 'O' }, content: ['t', 'sib'] },
        ...COLLAPSED_TOGGLE('t', 'o'),
        P('sib', 'sib', 'o'),
        P('x', 'x'),
      ]);
      const b = booted;

      // The inner toggle is hidden, so this runs as the API would; the outer stays collapsed.
      const { after, open } = await exactWithLook(b, () => del(b, 't'));

      expect(contentOf(after.saved, 'o')).toEqual(['sib']);
      expect(ids(after.saved)).not.toContain('tk');
      expect(open('o')).toBe('false');
    });

    it('D-delete-collapsed-toggle-in-callout: its children go with it, the callout keeps its other line', async () => {
      booted = await bootExact([
        { id: 'co', type: 'callout', data: {}, content: ['t', 'z'] },
        ...COLLAPSED_TOGGLE('t', 'co'),
        P('z', 'z', 'co'),
      ]);
      const b = booted;

      const { after } = await exactWithLook(b, () => del(b, 't'));

      expect(contentOf(after.saved, 'co')).toEqual(['z']);
      expect(ids(after.saved)).not.toContain('tk');
    });

    it('D-delete-collapsed-toggle-in-column: its children go with it, the column keeps its other line', async () => {
      booted = await bootExact([
        { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['t', 'z'] },
        ...COLLAPSED_TOGGLE('t', 'c1'),
        P('z', 'z', 'c1'),
        { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['r'] },
        P('r', 'right', 'c2'),
      ]);
      const b = booted;

      const { after } = await exactWithLook(b, () => del(b, 't'));

      expect(ids(after.saved)).not.toContain('tk');
      expect(contentOf(after.saved, 'c1')).toEqual(['z']);
    });

    it('D-delete-only-collapsed-toggle-in-column: its children go with it and the columns dissolve', async () => {
      booted = await bootExact([
        { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['t'] },
        ...COLLAPSED_TOGGLE('t', 'c1'),
        { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['r'] },
        P('r', 'right', 'c2'),
      ]);
      const b = booted;

      const { after } = await exactWithLook(b, () => del(b, 't'));

      expect(ids(after.saved)).toEqual(['r']);
      expect(parentOf(after.saved, 'r')).toBeUndefined();
    });

    it('D-delete-collapsed-toggle-in-tab: its children go with it, the tab stays', async () => {
      booted = await bootExact([
        { id: 'tabs', type: 'tabs', data: {}, content: ['ta', 'tb'] },
        { id: 'ta', type: 'tab', data: { title: 'A' }, parent: 'tabs', content: ['t'] },
        ...COLLAPSED_TOGGLE('t', 'ta'),
        { id: 'tb', type: 'tab', data: { title: 'B' }, parent: 'tabs', content: ['b1'] },
        P('b1', 'beta', 'tb'),
      ]);
      const b = booted;

      const { after } = await exactWithLook(b, () => del(b, 't'));

      expect(contentOf(after.saved, 'ta') ?? []).toEqual([]);
      expect(ids(after.saved)).not.toContain('tk');
    });
  });

  describe('removing the last child of a column or tab', () => {
    it('D-delete-last-child-of-column: the empty column goes and the other column unwraps to root, in one undo step', async () => {
      booted = await bootExact([...structuredClone(COLUMNS), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, async () => {
        await api(b).delete(await api(b).getBlockIndex('l'), false);
      });

      expect(ids(after.saved)).toEqual(['r', 'x']);
      expect(parentOf(after.saved, 'r')).toBeUndefined();
      expect(hiddenIn(after, 'r')).toBe(false);
    });

    it('D-delete-last-child-of-3-columns: the empty column goes, the other two stay', async () => {
      booted = await bootExact([
        { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2', 'c3'] },
        { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['l'] },
        P('l', 'left', 'c1'),
        { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['m'] },
        P('m', 'mid', 'c2'),
        { id: 'c3', type: 'column', data: {}, parent: 'cl', content: ['r'] },
        P('r', 'right', 'c3'),
      ]);
      const b = booted;

      const { after } = await exactWithLook(b, async () => {
        await api(b).delete(await api(b).getBlockIndex('m'), false);
      });

      expect(contentOf(after.saved, 'cl')).toEqual(['c1', 'c3']);
    });

    it('D-moveTo-last-child-out-of-column: the API refuses to move the only child of a column out of it', async () => {
      booted = await bootExact([...structuredClone(COLUMNS), P('x', 'x')]);
      const b = booted;

      let refused: unknown;
      const run = async (): Promise<void> => {
        try {
          await api(b).moveTo('l', { parentId: null, position: 'end' });
        } catch (error) {
          refused = error;
        }
      };

      await run();
      await settle();
      // Columns refuse moves across their edge by design (types/api/blocks.d.ts).
      expect(refused).toBeDefined();
      expect(parentOf((await b.editor.save()).blocks, 'l')).toBe('c1');
    });

    it('D-delete-last-child-of-tab: the tab stays (empty) and undo brings the child back exactly', async () => {
      booted = await bootExact([...structuredClone(TABS), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, async () => {
        await api(b).delete(await api(b).getBlockIndex('a1'), false);
      });

      expect(contentOf(after.saved, 'tabs')).toEqual(['ta', 'tb']);
      expect(ids(after.saved)).toContain('ta');
      expect(contentOf(after.saved, 'tb')).toEqual(['b1']);
    });
  });

  describe('convert (Turn into)', () => {
    it('D-convert-collapsed-toggle-to-paragraph: the children show and stay under the block or right after it', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, async () => {
        await api(b).convert('t', 'paragraph');
      });

      const newId = ids(after.saved)[0];

      expect(typeOf(after.saved, newId)).toBe('paragraph');
      expect(ids(after.saved)).toContain('tk');
      expect(ids(after.saved).indexOf('tk')).toBeLessThan(ids(after.saved).indexOf('x'));
      expect(hiddenIn(after, 'tk')).toBe(false);
    });

    it('D-convert-collapsed-heading-to-paragraph: the children show; undo puts them back and opens the heading (lab 3 answer 4)', async () => {
      booted = await bootExact([...COLLAPSED_HEADING(), P('x', 'x')]);
      const b = booted;
      const before = await snapshot(b.editor, b.root);

      await api(b).convert('h', 'paragraph');
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const after = await snapshot(b.editor, b.root);

      expect(ids(after.saved)).toContain('hk');
      expect(hiddenIn(after, 'hk')).toBe(false);

      b.editor.history.undo();
      await settle();
      const undone = await snapshot(b.editor, b.root);

      expect(undone.saved, 'undo: saved').toEqual(before.saved);
      expect(undone.model, 'undo: model').toEqual(before.model);
      expect(b.editor.history.canUndo(), 'undo: a phantom step remains').toBe(false);
      // Lab 3 answer 4 (USER, 2026-12-12): undo of an API change opens the heading so hk shows.
      expect(openState(b.root, 'h')).toBe('true');
      expect(hiddenIn(undone, 'hk')).toBe(false);

      b.editor.history.redo();
      await settle();
      const redone = await snapshot(b.editor, b.root);

      expect(redone.saved, 'redo: saved').toEqual(after.saved);
      expect(redone.model, 'redo: model').toEqual(after.model);
      expect(hiddenIn(redone, 'hk')).toBe(false);
    });

    it('D-convert-collapsed-toggle-to-list: the children show', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, async () => {
        await api(b).convert('t', 'list', { style: 'unordered' });
      });

      expect(ids(after.saved)).toContain('tk');
      expect(hiddenIn(after, 'tk')).toBe(false);
    });

    it('D-convert-collapsed-toggle-to-callout: the children show inside the callout', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, async () => {
        await api(b).convert('t', 'callout');
      });

      expect(ids(after.saved)).toContain('tk');
      expect(hiddenIn(after, 'tk')).toBe(false);
    });

    it('D-convert-collapsed-toggle-to-heading: the children show', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, async () => {
        await api(b).convert('t', 'header', { level: 2 });
      });

      expect(ids(after.saved)).toContain('tk');
      expect(hiddenIn(after, 'tk')).toBe(false);
    });

    it('D-convert-paragraph-with-children-to-toggle: the children stay under it and do not silently hide', async () => {
      booted = await bootExact([
        { id: 'x', type: 'paragraph', data: { text: 'x' }, content: ['m'] },
        P('m', 'milk', 'x'),
        P('z', 'z'),
      ]);
      const b = booted;

      const { after } = await exactWithLook(b, async () => {
        await api(b).convert('x', 'toggle');
      });

      const toggleId = ids(after.saved)[0];

      expect(typeOf(after.saved, toggleId)).toBe('toggle');
      expect(parentOf(after.saved, 'm')).toBe(toggleId);
      expect(hiddenIn(after, 'm')).toBe(false);
    });

    it('D-convert-paragraph-with-children-to-toggle-heading: the children stay under it and do not silently hide', async () => {
      booted = await bootExact([
        { id: 'x', type: 'paragraph', data: { text: 'x' }, content: ['m'] },
        P('m', 'milk', 'x'),
        P('z', 'z'),
      ]);
      const b = booted;

      const { after } = await exactWithLook(b, async () => {
        await api(b).convert('x', 'header', { level: 2, isToggleable: true });
      });

      const headingId = ids(after.saved)[0];

      expect(parentOf(after.saved, 'm')).toBe(headingId);
      expect(hiddenIn(after, 'm')).toBe(false);
    });

    it('D-convert-toggle-to-paragraph-and-back: children are visible again after the round trip', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      await api(b).convert('t', 'paragraph');
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const paragraphId = ids((await b.editor.save()).blocks)[0];

      await api(b).convert(paragraphId, 'toggle');
      await settle();
      const saved = (await b.editor.save()).blocks;
      const toggleId = ids(saved)[0];

      expect(parentOf(saved, 'tk')).toBe(toggleId);
      expect(isHidden(b.root, 'tk')).toBe(false);
    });
  });

  describe('convert while a collapsed state is stored', () => {
    it('D-convert-user-collapsed-toggle-to-paragraph-and-back: turning it back into a toggle does not silently hide the children', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      // The user opens then closes it, so a closed state is stored for this id.
      toggleTool(b, 't').expand();
      await settle();
      toggleTool(b, 't').collapse();
      await settle();
      b.editor.module.yjsManager.stopCapturing();

      await exactWithLook(b, async () => {
        await api(b).convert('t', 'paragraph');
      }, async () => {
        expect(holderOf(b.root, 'tk').classList.contains('hidden')).toBe(false);
      });

      await api(b).convert('t', 'paragraph');
      await settle();
      b.editor.module.yjsManager.stopCapturing();

      const { after } = await exactWithLook(b, async () => {
        await api(b).convert('t', 'toggle');
      }, async () => {
        const saved = (await b.editor.save()).blocks;

        expect(typeOf(saved, 't')).toBe('toggle');
        expect(parentOf(saved, 'tk')).toBe('t');
        expect(holderOf(b.root, 'tk').classList.contains('hidden')).toBe(false);
      }, { freshLoad: false });

      expect(textOf(after.saved, 't')).toEqual([{ text: 'T' }]);
    });

    it('D-convert-keeps-title-text: toggle to paragraph keeps the title text', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, async () => {
        await api(b).convert('t', 'paragraph');
      });

      expect(textOf(after.saved, 't')).toEqual([{ text: 'T' }]);
    });

    it('D-convert-to-callout-keeps-title-text: toggle to callout keeps the title text as its first line and the child after it', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, async () => {
        await api(b).convert('t', 'callout');
      });
      const kids = contentOf(after.saved, 't') ?? [];

      expect(kids).toHaveLength(2);
      expect(textOf(after.saved, kids[0])).toEqual([{ text: 'T' }]);
      expect(kids[1]).toBe('tk');
      expect(hiddenIn(after, 'tk')).toBe(false);
    });
  });

  describe('duplicate (Ctrl/Cmd+D)', () => {
    const duplicate = (b: Booted, id: string): Promise<void> =>
      press(b, id, { key: 'd', code: 'KeyD', ctrlKey: true });

    it('D-duplicate-collapsed-toggle: the copy lands after the whole toggle with its own children, collapsed like the original', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      const { after, open } = await exactWithLook(b, () => duplicate(b, 't'));
      const order = ids(after.saved);
      const copyId = order[2];

      expect(order.slice(0, 2)).toEqual(['t', 'tk']);
      expect(order.at(-1)).toBe('x');
      expect(typeOf(after.saved, copyId)).toBe('toggle');
      expect(parentOf(after.saved, copyId)).toBeUndefined();
      expect(contentOf(after.saved, 't')).toEqual(['tk']);
      expect(contentOf(after.saved, copyId)).toHaveLength(1);
      expect(open('t')).toBe('false');
      expect(hiddenIn(after, 'tk')).toBe(true);
      expect(open(copyId)).toBe('false');
      expect(hiddenIn(after, contentOf(after.saved, copyId)?.[0] ?? '')).toBe(true);
    });

    it('D-duplicate-collapsed-heading: the copy lands after the whole heading with its own children, collapsed like the original', async () => {
      booted = await bootExact([...COLLAPSED_HEADING(), P('x', 'x')]);
      const b = booted;

      const { after, open } = await exactWithLook(b, () => duplicate(b, 'h'));
      const order = ids(after.saved);

      expect(open(order[2])).toBe('false');
      expect(hiddenIn(after, order[3])).toBe(true);

      expect(order.slice(0, 2)).toEqual(['h', 'hk']);
      expect(order).toHaveLength(5);
      expect(contentOf(after.saved, 'h')).toEqual(['hk']);
      expect(parentOf(after.saved, order[2])).toBeUndefined();
    });

    it('D-duplicate-collapsed-toggle-in-callout: the copy stays in the callout, right after the toggle', async () => {
      booted = await bootExact([
        { id: 'co', type: 'callout', data: {}, content: ['t', 'z'] },
        ...COLLAPSED_TOGGLE('t', 'co'),
        P('z', 'z', 'co'),
      ]);
      const b = booted;

      const { after } = await exactWithLook(b, () => duplicate(b, 't'));
      const children = contentOf(after.saved, 'co') ?? [];

      expect(children).toHaveLength(3);
      expect(children[0]).toBe('t');
      expect(children[2]).toBe('z');
      expect(typeOf(after.saved, children[1])).toBe('toggle');
    });

    it('D-duplicate-line-before-collapsed-toggle: the copy of the line above stays above the toggle, at root', async () => {
      booted = await bootExact([P('x', 'x'), ...COLLAPSED_TOGGLE()]);
      const b = booted;

      const { after } = await exactWithLook(b, () => duplicate(b, 'x'));
      const order = ids(after.saved);

      expect(order[0]).toBe('x');
      expect(order.slice(2)).toEqual(['t', 'tk']);
      expect(parentOf(after.saved, order[1])).toBeUndefined();
      expect(contentOf(after.saved, 't')).toEqual(['tk']);
    });
  });

  describe('paste with the caret in a collapsed toggle title', () => {
    const pasteInto = async (b: Booted, id: string, data: Record<string, string>): Promise<void> => {
      caretIn(b, id, true);
      const paste = (b.editor.module as unknown as { paste: { processDataTransfer: (d: DataTransfer) => Promise<void> } }).paste;

      await paste.processDataTransfer({
        getData: (type: string) => data[type] ?? '',
        types: Object.keys(data),
        files: [] as unknown as FileList,
      } as unknown as DataTransfer);
      await settle();
    };

    /** Ids the paste added, checked live before the harness undoes anything. */
    const expectPastedVisible = async (b: Booted, owner: string, known: string[]): Promise<void> => {
      const saved = (await b.editor.save()).blocks;
      const added = ids(saved).filter(id => !known.includes(id));

      expect(added.length).toBeGreaterThan(0);
      added.forEach(id => {
        expect(holderOf(b.root, id).classList.contains('hidden'), `${id} hidden`).toBe(false);
        expect(parentOf(saved, id), `${id} parent`).not.toBe(owner);
      });
      expect(contentOf(saved, owner)).toEqual([`${owner}k`]);
    };

    it('D-paste-lines-into-collapsed-toggle-title: the pasted lines are visible and the hidden child is untouched', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      const { after, open } = await exactWithLook(
        b,
        () => pasteInto(b, 't', { 'text/plain': 'one\ntwo\nthree' }),
        () => expectPastedVisible(b, 't', ['t', 'tk', 'x'])
      );

      expect(hiddenIn(after, 'tk')).toBe(true);
      expect(open('t')).toBe('false');
    });

    it('D-paste-html-blocks-into-collapsed-toggle-title: pasted paragraphs are visible, not hidden children', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      await exactWithLook(
        b,
        () => pasteInto(b, 't', {
          'text/html': '<p>one</p><p>two</p><p>three</p>',
          'text/plain': 'one\ntwo\nthree',
        }),
        () => expectPastedVisible(b, 't', ['t', 'tk', 'x'])
      );
    });

    it('D-paste-lines-into-collapsed-heading-title: the pasted lines are visible', async () => {
      booted = await bootExact([...COLLAPSED_HEADING(), P('x', 'x')]);
      const b = booted;

      await exactWithLook(
        b,
        () => pasteInto(b, 'h', { 'text/plain': 'one\ntwo\nthree' }),
        () => expectPastedVisible(b, 'h', ['h', 'hk', 'x'])
      );
    });

    it('D-paste-blok-blocks-into-collapsed-toggle-title: copied Blok blocks pasted into the title are visible, not hidden children', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('a', 'alpha'), P('c', 'gamma')]);
      const b = booted;
      const written = new Map<string, string>();
      const selection = (b.editor.module as unknown as {
        blockSelection: {
          selectBlock: (block: unknown) => void;
          clearSelection: () => void;
          copySelectedBlocks: (event: ClipboardEvent) => Promise<unknown>;
        };
      }).blockSelection;

      selection.selectBlock(b.editor.module.blockManager.getBlockById('a'));
      selection.selectBlock(b.editor.module.blockManager.getBlockById('c'));
      await selection.copySelectedBlocks({
        preventDefault: () => undefined,
        clipboardData: { setData: (type: string, value: string): void => void written.set(type, value) },
      } as unknown as ClipboardEvent);
      selection.clearSelection();
      await settle();
      b.editor.module.yjsManager.stopCapturing();

      expect(written.size).toBeGreaterThan(0);
      await exactWithLook(
        b,
        () => pasteInto(b, 't', Object.fromEntries(written)),
        () => expectPastedVisible(b, 't', ['t', 'tk', 'a', 'c'])
      );
    });
  });

  describe('API insert and move around a collapsed parent', () => {
    it('D-api-insert-at-index-after-collapsed-toggle: an index insert right after a collapsed toggle lands after its subtree, visible', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, async () => {
        api(b).insert('paragraph', { text: 'new' }, {}, 1, false, false, 'n');
      });

      expect(ids(after.saved)).toEqual(['t', 'tk', 'n', 'x']);
      expect(parentOf(after.saved, 'n')).toBeUndefined();
      expect(hiddenIn(after, 'n')).toBe(false);
    });

    it('D-api-insertMany-at-index-after-collapsed-toggle: root blocks inserted right after a collapsed toggle land after its subtree, visible', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, async () => {
        api(b).insertMany([
          { id: 'm1', type: 'paragraph', data: { text: 'm1' } },
          { id: 'm2', type: 'paragraph', data: { text: 'm2' } },
        ], 1);
      });

      expect(parentOf(after.saved, 'm1')).toBeUndefined();
      expect(contentOf(after.saved, 't')).toEqual(['tk']);
      expect(hiddenIn(after, 'm1')).toBe(false);
      expect(hiddenIn(after, 'm2')).toBe(false);
    });

    it('D-api-insertAt-into-collapsed-toggle: a block the caller puts in a collapsed toggle is hidden with its siblings, toggle stays collapsed', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      const { after, open } = await exactWithLook(b, async () => {
        api(b).insertAt('paragraph', { text: 'new' }, { parentId: 't', position: 'end', id: 'n' });
      });

      expect(contentOf(after.saved, 't')).toEqual(['tk', 'n']);
      expect(open('t')).toBe('false');
      expect(hiddenIn(after, 'n')).toBe(true);
    });

    /**
     * Undo is exact, DOM included. Redo is exact in data but opens the target
     * toggle so the moved line shows (card 1).
     */
    const expectRedoOpens = async (b: Booted, action: () => unknown, toggle: string, moved: string): Promise<Snapshot> => {
      const before = await snapshot(b.editor, b.root);

      await action();
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const after = await snapshot(b.editor, b.root);

      expect(openState(b.root, toggle)).toBe('false');
      expect(hiddenIn(after, moved)).toBe(true);
      b.editor.history.undo();
      await settle();
      expect(await snapshot(b.editor, b.root)).toEqual(before);
      expect(b.editor.history.canUndo()).toBe(false);
      b.editor.history.redo();
      await settle();
      const redone = await snapshot(b.editor, b.root);

      expect(openState(b.root, toggle)).toBe('true');
      expect(hiddenIn(redone, moved)).toBe(false);
      expect(redone.saved).toEqual(after.saved);
      expect(redone.model).toEqual(after.model);
      b.editor.history.undo();
      await settle();
      const undoneAgain = await snapshot(b.editor, b.root);

      expect(undoneAgain.saved).toEqual(before.saved);
      expect(undoneAgain.model).toEqual(before.model);

      return after;
    };

    it('D-api-moveTo-into-collapsed-toggle: a block moved into a collapsed toggle is hidden there, toggle stays collapsed; redo opens it', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;

      const after = await expectRedoOpens(b, () => api(b).moveTo('x', { parentId: 't', position: 'end' }), 't', 'x');

      expect(contentOf(after.saved, 't')).toEqual(['tk', 'x']);
    });

    it('D-api-moveTo-out-of-collapsed-toggle: a child moved out of a collapsed toggle to root shows; undo opens the toggle (lab 3 answer 4)', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('x', 'x')]);
      const b = booted;
      const before = await snapshot(b.editor, b.root);

      api(b).moveTo('tk', { parentId: null, position: 'end' });
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const after = await snapshot(b.editor, b.root);

      expect(ids(after.saved)).toEqual(['t', 'x', 'tk']);
      expect(hiddenIn(after, 'tk')).toBe(false);
      b.editor.history.undo();
      await settle();
      const undone = await snapshot(b.editor, b.root);

      // Lab 3 answer 4 (USER, 2026-12-12): undo of an API change opens the toggle so tk shows.
      expect(openState(b.root, 't')).toBe('true');
      expect(hiddenIn(undone, 'tk')).toBe(false);
      expect(undone.saved).toEqual(before.saved);
      expect(undone.model).toEqual(before.model);
    });

    it('D-api-moveTo-from-collapsed-to-collapsed: a child moved between two collapsed toggles stays hidden; undo opens the source, redo opens the target (lab 3 answer 4)', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE('t'), ...COLLAPSED_TOGGLE('u')]);
      const b = booted;
      const before = await snapshot(b.editor, b.root);

      api(b).moveTo('tk', { parentId: 'u', position: 'end' });
      await settle();
      b.editor.module.yjsManager.stopCapturing();
      const after = await snapshot(b.editor, b.root);

      expect(contentOf(after.saved, 'u')).toEqual(['uk', 'tk']);
      expect(openState(b.root, 'u')).toBe('false');
      expect(hiddenIn(after, 'tk')).toBe(true);
      b.editor.history.undo();
      await settle();
      const undone = await snapshot(b.editor, b.root);

      // Lab 3 answer 4 (USER, 2026-12-12): undo of an API change opens the toggle that holds tk again.
      expect(openState(b.root, 't')).toBe('true');
      expect(hiddenIn(undone, 'tk')).toBe(false);
      expect(undone.saved).toEqual(before.saved);
      expect(undone.model).toEqual(before.model);
      b.editor.history.redo();
      await settle();
      const redone = await snapshot(b.editor, b.root);

      expect(openState(b.root, 'u')).toBe('true');
      expect(hiddenIn(redone, 'tk')).toBe(false);
      expect(redone.saved).toEqual(after.saved);
      expect(redone.model).toEqual(after.model);
    });

    it('D-api-flat-move-into-collapsed-toggle-slot: blocks.move to the flat slot right after a collapsed toggle does not hide the block', async () => {
      booted = await bootExact([...COLLAPSED_TOGGLE(), P('z', 'z'), P('x', 'x')]);
      const b = booted;

      // Index 1 is t's first-child slot; x lands after t's subtree instead.
      await exactWithLook(b, async () => {
        api(b).move(1, 3);
      }, async () => {
        const saved = (await b.editor.save()).blocks;

        expect(holderOf(b.root, 'x').classList.contains('hidden')).toBe(false);
        expect(contentOf(saved, 't')).toEqual(['tk']);
        expect(ids(saved)).toEqual(['t', 'tk', 'x', 'z']);
      });
    });

    it('D-turn-collapsed-toggle-heading-into-heading: Turn into Heading 2 on a collapsed toggle heading shows its children', async () => {
      booted = await bootExact([...COLLAPSED_HEADING(), P('x', 'x')]);
      const b = booted;

      // The block menu's Turn into runs BlockManager.convert with the toolbox entry's data.
      await exactWithLook(b, async () => {
        await api(b).convert('h', 'header', { level: 2 });
      }, async () => {
        const saved = (await b.editor.save()).blocks;
        const heading = (saved as Saved[]).find(block => block.type === 'header');

        expect(ids(saved)).toContain('hk');
        expect(holderOf(b.root, 'hk').classList.contains('hidden')).toBe(false);
        expect((heading?.data as { isToggleable?: boolean } | undefined)?.isToggleable).toBeUndefined();
      });
    });

    it('D-turn-collapsed-toggle-heading-into-heading-by-keys: Ctrl+Shift+2 on a collapsed toggle heading shows its children', async () => {
      booted = await bootExact([...COLLAPSED_HEADING(), P('x', 'x')]);
      const b = booted;

      await exactWithLook(b, () => press(b, 'h', { key: '2', code: 'Digit2', ctrlKey: true, shiftKey: true }), async () => {
        const saved = (await b.editor.save()).blocks;

        expect(ids(saved)).toContain('hk');
        expect(holderOf(b.root, 'hk').classList.contains('hidden')).toBe(false);
      });
    });

    it('D-update-collapsed-heading-not-toggleable: turning a collapsed toggle heading into a plain heading shows its children', async () => {
      booted = await bootExact([...COLLAPSED_HEADING(), P('x', 'x')]);
      const b = booted;

      const { after } = await exactWithLook(b, async () => {
        await api(b).update('h', { isToggleable: false });
      });

      expect(ids(after.saved)).toContain('hk');
      expect(hiddenIn(after, 'hk')).toBe(false);
    });
  });

  describe('markdown shortcuts on a line with children after a collapsed toggle', () => {
    const typeSpaceAfterMarker = async (b: Booted, id: string): Promise<void> => {
      const editable = caretIn(b, id);
      const text = editable.firstChild;
      const range = document.createRange();

      if (text === null) {
        throw new Error(`no text in ${id}`);
      }
      range.setStart(text, 2);
      range.collapse(true);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      editable.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ' ' }));
      await settle();
    };

    const fixture = (text: string): OutputBlockData[] => [
      ...COLLAPSED_TOGGLE(),
      { id: 'x', type: 'paragraph', data: { text }, content: ['m'] },
      P('m', 'milk', 'x'),
      P('z', 'z'),
    ];

    it('D-markdown-toggle-on-line-with-children: "> " keeps the children under the new toggle, visible, outside the collapsed toggle', async () => {
      booted = await bootExact(fixture('> abc'));
      const b = booted;

      const { after } = await exactWithLook(b, () => typeSpaceAfterMarker(b, 'x'));
      const newId = ids(after.saved)[2];

      expect(typeOf(after.saved, newId)).toBe('toggle');
      expect(parentOf(after.saved, newId)).toBeUndefined();
      expect(parentOf(after.saved, 'm')).toBe(newId);
      expect(contentOf(after.saved, 't')).toEqual(['tk']);
      expect(hiddenIn(after, 'm')).toBe(false);
    });

    it('D-markdown-list-on-line-with-children: "- " keeps the children with the new list item, visible', async () => {
      booted = await bootExact(fixture('- abc'));
      const b = booted;

      const { after } = await exactWithLook(b, () => typeSpaceAfterMarker(b, 'x'));
      const newId = ids(after.saved)[2];

      expect(typeOf(after.saved, newId)).toBe('list');
      expect(ids(after.saved)).toContain('m');
      expect(contentOf(after.saved, 't')).toEqual(['tk']);
      expect(hiddenIn(after, 'm')).toBe(false);
    });
  });
});
