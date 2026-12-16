import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../../../types';
import { bootExact, expectExactUndo, P, settle, snapshot, type Booted } from '../../../../undo-audit/helpers/exactness';

/**
 * Selections that span containers: a collapsed toggle, a toggle heading,
 * columns, tabs, a table and a database. Keys and clipboard act on what the
 * user sees; hidden content never goes away unless its visible owner does.
 */

const holder = (root: HTMLElement, id: string): HTMLElement => {
  const element = root.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);

  if (element === null) {
    throw new Error(`no holder for ${id}`);
  }

  return element;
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

/** A text position by character offset inside an editable. */
const point = (editable: HTMLElement, offset: number): { node: Node; offset: number } => {
  const walker = document.createTreeWalker(editable, NodeFilter.SHOW_TEXT);
  let left = offset;

  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;

    if (left <= length) {
      return { node, offset: left };
    }
    left -= length;
  }

  return { node: editable, offset: editable.childNodes.length };
};

/** Selects text from `from` at `fromOffset` to `to` at `toOffset`. */
const selectText = (root: HTMLElement, from: string, fromOffset: number, to: string, toOffset: number): HTMLElement => {
  const start = ownEditable(root, from);
  const end = ownEditable(root, to);
  const a = point(start, fromOffset);
  const b = point(end, toOffset);
  const range = document.createRange();

  start.focus();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);

  return start;
};

interface CurrentBlockModule {
  blockManager: { setCurrentBlockByChildNode: (node: Node) => unknown };
}

/** Browsers point the current block at a focused input; jsdom fires no selectionchange. */
const makeCurrent = (booted: Booted, node: Node): void => {
  (booted.editor.module as unknown as CurrentBlockModule).blockManager.setCurrentBlockByChildNode(node);
};

const caretAt = (root: HTMLElement, id: string, where: 'start' | 'end'): HTMLElement => {
  const editable = ownEditable(root, id);
  const range = document.createRange();

  editable.focus();
  range.selectNodeContents(editable);
  range.collapse(where === 'start');
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);

  return editable;
};

const press = async (target: EventTarget, key: string, init: KeyboardEventInit = {}): Promise<void> => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  await settle();
};

const selectedIds = (booted: Booted): string[] =>
  booted.editor.module.blockManager.blocks.filter(block => block.selected).map(block => block.id);

/** Hidden by itself or by any ancestor (collapsed toggle, inactive tab, layout pool). */
const visible = (root: HTMLElement, id: string): boolean => {
  for (let element: HTMLElement | null = holder(root, id); element !== null && element !== root; element = element.parentElement) {
    if (element.hidden || element.classList.contains('hidden') || element.style.display === 'none') {
      return false;
    }
  }

  return true;
};

interface ClipboardModules {
  blockEvents: {
    handleCommandC: (event: ClipboardEvent) => void;
    handleCommandX: (event: ClipboardEvent) => void;
  };
}

const clipboard = async (booted: Booted, kind: 'copy' | 'cut'): Promise<OutputBlockData[]> => {
  const written = new Map<string, string>();
  const modules = booted.editor.module as unknown as ClipboardModules;
  const event = {
    preventDefault: () => undefined,
    defaultPrevented: false,
    clipboardData: { setData: (type: string, value: string): void => void written.set(type, value) },
  } as unknown as ClipboardEvent;

  if (kind === 'copy') {
    modules.blockEvents.handleCommandC(event);
  } else {
    modules.blockEvents.handleCommandX(event);
  }
  await settle();

  return JSON.parse(written.get('application/x-blok') ?? '[]') as OutputBlockData[];
};

const savedIds = async (booted: Booted): Promise<string[]> =>
  (await booted.editor.save()).blocks.map(block => String(block.id));

const toggleOpen = (root: HTMLElement, id: string): string | null =>
  holder(root, id).querySelector('[data-blok-toggle-open]')?.getAttribute('data-blok-toggle-open') ?? null;

const pressActive = (key: string, init: KeyboardEventInit = {}): Promise<void> =>
  press(document.activeElement ?? document.body, key, init);

/**
 * jsdom has no native select-all, so the first press's text selection is made
 * by hand, as the browser would.
 */
const cmdA = async (target: HTMLElement, first = false): Promise<void> => {
  await press(target, 'a', { code: 'KeyA', metaKey: true });
  if (first) {
    const range = document.createRange();

    range.selectNodeContents(target);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }
};

/** `id:type:text:parent` per saved block, in saved order. */
const tree = async (booted: Booted): Promise<string[]> =>
  (await booted.editor.save()).blocks.map(block => {
    const raw: unknown = block.data.text ?? block.data.title ?? '';
    const text = Array.isArray(raw)
      ? raw.map(run => (typeof run === 'object' && run !== null && 'text' in run ? String(run.text) : '')).join('')
      : String(raw);

    return `${String(block.id)}:${block.type}:${text}:${block.parent ?? ''}`;
  });

/** Redo the undone action and read the tree it leaves. */
const redone = async (booted: Booted): Promise<string[]> => {
  booted.editor.history.redo();
  await settle();

  return tree(booted);
};

const toggle = (id: string, text: string, content: string[], parent?: string): OutputBlockData => ({
  id, type: 'toggle', data: { text }, content, ...(parent === undefined ? {} : { parent }),
});

const heading = (id: string, text: string, content: string[]): OutputBlockData => ({
  id, type: 'header', data: { text, level: 2, isToggleable: true }, content,
});

const COLLAPSED = (): OutputBlockData[] => [
  P('a', 'alpha'),
  toggle('t', 'Title', ['k']),
  P('k', 'kid', 't'),
  P('z', 'zed'),
];

const TABS = (): OutputBlockData[] => [
  P('a', 'alpha'),
  { id: 'tb', type: 'tabs', data: {}, content: ['t1', 't2'] },
  { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['t1p', 't1q'] },
  P('t1p', 'one', 't1'),
  P('t1q', 'two', 't1'),
  { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tb', content: ['t2p'] },
  P('t2p', 'secret', 't2'),
  P('z', 'zed'),
];

const COLUMNS = (): OutputBlockData[] => [
  P('a', 'alpha'),
  { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
  { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['ca', 'cb'] },
  P('ca', 'left', 'c1'),
  P('cb', 'left2', 'c1'),
  { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['cc'] },
  P('cc', 'right', 'c2'),
  P('z', 'zed'),
];

const TABLE = (): OutputBlockData[] => [
  P('a', 'alpha'),
  {
    id: 'tbl',
    type: 'table',
    data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['x1'] }, { blocks: ['x2'] }]] },
    content: ['x1', 'x2'],
  },
  P('x1', 'A', 'tbl'),
  P('x2', 'B', 'tbl'),
  P('z', 'zed'),
];

const DATABASE = (): OutputBlockData[] => [
  P('a', 'alpha'),
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [] }],
      activeViewId: 'v',
    },
    content: ['r1'],
  },
  { id: 'r1', type: 'database-row', parent: 'db', data: { properties: { t: 'Row' }, position: 'a0' } },
  P('z', 'zed'),
];

describe('sweep E: selections across containers', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  describe('text range ending in a collapsed toggle title', () => {
    it('E-ts-into-collapsed-toggle Backspace: tail joins the line above, the hidden child is kept and shown', async () => {
      booted = await bootExact(COLLAPSED());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 't', 2), 'Backspace'));

      expect(await redone(booted)).toEqual(['a:paragraph:altle:', 'k:paragraph:kid:a', 'z:paragraph:zed:']);
      expect(visible(root, 'k')).toBe(true);
    });

    it('E-ts-into-collapsed-toggle typing: the typed letter replaces the range, one undo step', async () => {
      booted = await bootExact(COLLAPSED());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 't', 2), 'x'));

      expect(await redone(booted)).toEqual(['a:paragraph:alxtle:', 'k:paragraph:kid:a', 'z:paragraph:zed:']);
      expect(visible(root, 'k')).toBe(true);
    });

    it('E-ts-into-collapsed-heading Backspace: tail joins the line above, the hidden child is kept and shown', async () => {
      booted = await bootExact([P('a', 'alpha'), heading('h', 'Head', ['k']), P('k', 'kid', 'h'), P('z', 'zed')]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 'h', 2), 'Backspace'));

      const after = await redone(booted);

      expect(after.filter(entry => entry.startsWith('k:'))).toHaveLength(1);
      expect(after[0]).toBe('a:paragraph:alad:');
      expect(visible(root, 'k')).toBe(true);
    });
  });

  describe('text range starting in a collapsed toggle title', () => {
    it('E-ts-from-collapsed-toggle Backspace: the line below joins the title, the hidden child stays hidden inside', async () => {
      booted = await bootExact(COLLAPSED());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 't', 2, 'z', 1), 'Backspace'));

      expect(await redone(booted)).toEqual(['a:paragraph:alpha:', 't:toggle:Tied:', 'k:paragraph:kid:t']);
      expect(toggleOpen(root, 't')).toBe('false');
      expect(visible(root, 'k')).toBe(false);
    });

    it('E-ts-from-collapsed-toggle-children: the joined line\'s children stay outside, in its place', async () => {
      booted = await bootExact([
        toggle('t', 'Title', ['k']),
        P('k', 'kid', 't'),
        { id: 'z', type: 'paragraph', data: { text: 'zed' }, content: ['m'] },
        P('m', 'milk', 'z'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 't', 2, 'z', 1), 'Backspace'));

      expect(await redone(booted)).toEqual(['t:toggle:Tied:', 'k:paragraph:kid:t', 'm:paragraph:milk:']);
      expect(visible(root, 'm')).toBe(true);
      expect(toggleOpen(root, 't')).toBe('false');
    });

    it('E-ts-from-collapsed-toggle typing: the line below joins the title, the hidden child stays hidden inside', async () => {
      booted = await bootExact(COLLAPSED());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 't', 2, 'z', 1), 'x'));

      // jsdom puts the caret at the title start after this merge; the caret spot is checked in sweep-e-selection.spec.ts.
      expect(await redone(booted)).toEqual(['a:paragraph:alpha:', expect.stringMatching(/^t:toggle:.*:$/), 'k:paragraph:kid:t']);
      expect(visible(root, 'k')).toBe(false);
    });

    it('E-ts-from-paragraph typing (control): the letter lands at the join point', async () => {
      booted = await bootExact([P('t', 'Title'), P('z', 'zed')]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 't', 2, 'z', 1), 'x'));

      expect(await redone(booted)).toEqual(['t:paragraph:Tixed:']);
    });

    it('E-ts-from-collapsed-toggle copy: current (question), the copy carries the hidden child the range crosses', async () => {
      booted = await bootExact(COLLAPSED());
      const { root } = booted;

      selectText(root, 't', 2, 'z', 1);
      const copied = await clipboard(booted, 'copy');

      expect(copied.map(block => block.id)).toEqual(['t', 'k', 'z']);
    });

    it('E-ts-from-collapsed-toggle cut: the document keeps the hidden child, one undo step', async () => {
      booted = await bootExact(COLLAPSED());
      const { root, editor } = booted;
      const before = await snapshot(editor, root);

      selectText(root, 't', 2, 'z', 1);
      await clipboard(booted, 'cut');
      editor.module.yjsManager.stopCapturing();

      expect(await tree(booted)).toEqual(['a:paragraph:alpha:', 't:toggle:Tied:', 'k:paragraph:kid:t']);
      expect(visible(root, 'k')).toBe(false);

      editor.history.undo();
      // Only the saved tree here: jsdom shows the child unhidden after this undo, Chromium does not (sweep-e-selection.spec.ts).
      expect((await snapshot(editor, root)).saved).toEqual(before.saved);
      expect(editor.history.canUndo()).toBe(false);
    });
  });

  describe('text range spanning a whole container: the container goes with its hidden content', () => {
    it('E-ts-span-collapsed-toggle Backspace: the toggle goes with its hidden child, exact undo', async () => {
      booted = await bootExact(COLLAPSED());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 'z', 1), 'Backspace'));

      expect(toggleOpen(root, 't')).toBe('false');
      expect(visible(root, 'k')).toBe(false);
      expect(await redone(booted)).toEqual(['a:paragraph:aled:']);
    });

    it('E-ts-span-collapsed-toggle cut: the hidden child leaves the document and goes to the copy once, exact undo', async () => {
      booted = await bootExact(COLLAPSED());
      const { root } = booted;
      let copied: OutputBlockData[] = [];

      await expectExactUndo(booted, async () => {
        selectText(root, 'a', 2, 'z', 1);
        copied = await clipboard(booted as Booted, 'cut');
      });

      expect(copied.map(block => block.id)).toEqual(['a', 't', 'k', 'z']);
      expect(await redone(booted)).toEqual(['a:paragraph:aled:']);
    });

    it('E-ts-span-collapsed-toggle typing: the letter replaces the toggle and its hidden child, exact undo', async () => {
      booted = await bootExact(COLLAPSED());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 'z', 1), 'x'));

      expect(await redone(booted)).toEqual(['a:paragraph:alxed:']);
    });

    it('E-ts-span-tabs cut: the copy keeps the tabs block it removes, with its tabs', async () => {
      booted = await bootExact(TABS());
      const { root } = booted;

      selectText(root, 'a', 2, 'z', 1);
      const copied = await clipboard(booted, 'cut');

      expect(await savedIds(booted)).not.toContain('tb');
      expect(copied.map(block => block.id)).toEqual(['a', 'tb', 't1', 't1p', 't1q', 't2', 't2p', 'z']);
    });

    it('E-ts-span-table cut: the copy keeps the table it removes', async () => {
      booted = await bootExact(TABLE());
      const { root } = booted;

      selectText(root, 'a', 2, 'z', 1);
      const copied = await clipboard(booted, 'cut');

      expect(await savedIds(booted)).not.toContain('tbl');
      expect(copied.map(block => block.id)).toEqual(expect.arrayContaining(['tbl', 'x1', 'x2']));
    });

    it('E-ts-span-columns cut: the copy keeps the columns it removes', async () => {
      booted = await bootExact(COLUMNS());
      const { root } = booted;

      selectText(root, 'a', 2, 'z', 1);
      const copied = await clipboard(booted, 'cut');

      expect(await savedIds(booted)).not.toContain('cl');
      expect(copied.map(block => block.id)).toEqual(expect.arrayContaining(['cl', 'c1', 'c2', 'ca', 'cb', 'cc']));
    });

    // A cut never asks, as with a selected database (notion-motion.md Round 67 §2), so the copy must carry what it removes.
    it('E-ts-span-database cut: the copy keeps the database and its rows it removes', async () => {
      booted = await bootExact(DATABASE());
      const { root } = booted;

      selectText(root, 'a', 2, 'z', 1);
      const copied = await clipboard(booted, 'cut');

      expect(await savedIds(booted)).not.toContain('db');
      expect(copied.map(block => block.id)).toEqual(expect.arrayContaining(['db', 'r1']));
    });

    it('E-ts-span-collapsed-toggle copy: current, the copy carries the toggle with its hidden child', async () => {
      booted = await bootExact(COLLAPSED());
      const { root } = booted;

      selectText(root, 'a', 2, 'z', 1);
      const copied = await clipboard(booted, 'copy');

      expect(copied.map(block => block.id)).toEqual(['a', 't', 'k', 'z']);
    });

    it('E-ts-span-tabs Backspace: current, the tabs block and its inactive tab go, exact undo', async () => {
      booted = await bootExact(TABS());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 'z', 1), 'Backspace'));

      expect(await redone(booted)).toEqual(['a:paragraph:aled:']);
    });

    it('E-ts-span-table Backspace: current, the table goes, exact undo', async () => {
      booted = await bootExact(TABLE());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 'z', 1), 'Backspace'));

      expect(await redone(booted)).toEqual(['a:paragraph:aled:']);
    });

    it('E-ts-span-columns Backspace: the visible columns go, exact undo', async () => {
      booted = await bootExact(COLUMNS());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 'z', 1), 'Backspace'));

      expect(await redone(booted)).toEqual(['a:paragraph:aled:']);
    });

    it('E-ts-span-database Backspace: the database is not deleted without the delete question', async () => {
      booted = await bootExact(DATABASE());
      const { root } = booted;

      await press(selectText(root, 'a', 2, 'z', 1), 'Backspace');

      expect(await savedIds(booted)).toEqual(expect.arrayContaining(['db', 'r1']));

      // Answer no: a question left open fights the next test's question for focus.
      await pressActive('Escape');
      expect(document.querySelector('[data-blok-database-confirm-dialog]')).toBeNull();
      expect(await savedIds(booted)).toEqual(expect.arrayContaining(['db', 'r1']));
      // Card 17: "No" leaves the blocks inside the range selected as blocks.
      expect(Array.from(root.querySelectorAll('[data-blok-selected="true"]')).map(el => el.getAttribute('data-blok-id'))).toEqual(['db', 'r1']);
    });

    it('E-ts-span-database Backspace, question confirmed: the range goes in one undo step', async () => {
      booted = await bootExact(DATABASE());
      const { root, editor } = booted;
      const db = editor.module.blockManager.getBlockById('db');

      if (db === undefined) {
        throw new Error('no database block');
      }
      const asked = vi.spyOn(db, 'confirmDelete').mockResolvedValue(true);

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 'z', 1), 'Backspace'));

      expect(asked).toHaveBeenCalledTimes(1);
      expect(await redone(booted)).toEqual(['a:paragraph:aled:']);
    });

    it('E-ts-span-database typing: typing over a range holding a database does not replace it', async () => {
      booted = await bootExact(DATABASE());
      const { root } = booted;

      await press(selectText(root, 'a', 2, 'z', 1), 'x');

      expect(await savedIds(booted)).toEqual(expect.arrayContaining(['db', 'r1']));
    });

    it('E-ts-span-database Enter: Enter over a range holding a database changes nothing', async () => {
      booted = await bootExact(DATABASE());
      const { root, editor } = booted;
      const before = await snapshot(editor, root);

      await press(selectText(root, 'a', 2, 'z', 1), 'Enter');

      expect((await snapshot(editor, root)).saved).toEqual(before.saved);
      expect(editor.history.canUndo()).toBe(false);
    });
  });

  describe('text range whose ends sit in different containers', () => {
    it('E-ts-open-toggle-child-to-below Backspace: the selected text goes, the line below joins the child, exact undo', async () => {
      booted = await bootExact([
        { ...toggle('t', 'Title', ['k']), data: { text: 'Title', isOpen: true } },
        P('k', 'kid', 't'),
        P('z', 'zed'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'k', 1, 'z', 1), 'Backspace'));

      expect(await redone(booted)).toEqual(['t:toggle:Title:', 'k:paragraph:ked:t']);
    });

    it('E-ts-above-to-column-child Backspace: the selected text goes, the column line joins the line above, exact undo', async () => {
      booted = await bootExact(COLUMNS());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 'ca', 2), 'Backspace'));

      expect(await redone(booted)).toEqual([
        'a:paragraph:alft:', 'cl:column_list::', 'c1:column::cl', 'cb:paragraph:left2:c1',
        'c2:column::cl', 'cc:paragraph:right:c2', 'z:paragraph:zed:',
      ]);
    });

    it('E-ts-above-to-column-child typing: the letter replaces the range, exact undo', async () => {
      booted = await bootExact(COLUMNS());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 'ca', 2), 'x'));

      expect((await redone(booted))[0]).toBe('a:paragraph:alxft:');
    });

    it('E-ts-above-to-table-cell Backspace (lab 3 card 3): only the selected text goes, the table and its cells stay, exact undo', async () => {
      booted = await bootExact(TABLE());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 'x1', 1), 'Backspace'));

      expect(await redone(booted)).toEqual(['a:paragraph:al:', 'tbl:table::', 'x1:paragraph::tbl', 'x2:paragraph:B:tbl', 'z:paragraph:zed:']);
    });

    it('E-ts-tab-child-to-below Backspace (lab card 12): just the selected text goes, no join, the hidden tab stays, exact undo', async () => {
      booted = await bootExact(TABS());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 't1q', 1, 'z', 1), 'Backspace'));

      expect(await redone(booted)).toEqual([
        'a:paragraph:alpha:', 'tb:tabs::', 't1:tab:Alpha:tb', 't1p:paragraph:one:t1', 't1q:paragraph:t:t1',
        't2:tab:Beta:tb', 't2p:paragraph:secret:t2', 'z:paragraph:ed:',
      ]);
    });
  });

  describe('Shift+Arrow block selection', () => {
    it('E-bs-shift-down-over-collapsed-toggle: selects the toggle, never its hidden child', async () => {
      booted = await bootExact(COLLAPSED());
      const target = caretAt(booted.root, 'a', 'end');

      await press(target, 'ArrowDown', { shiftKey: true });
      expect(selectedIds(booted)).toEqual(['a', 't']);
      await press(target, 'ArrowDown', { shiftKey: true });
      expect(selectedIds(booted)).toEqual(['a', 't', 'z']);
    });

    it('E-bs-shift-up-over-collapsed-toggle: selects the toggle, never its hidden child', async () => {
      booted = await bootExact(COLLAPSED());
      const target = caretAt(booted.root, 'z', 'start');

      await press(target, 'ArrowUp', { shiftKey: true });
      expect(selectedIds(booted)).toEqual(['t', 'z']);
      await press(target, 'ArrowUp', { shiftKey: true });
      expect(selectedIds(booted)).toEqual(['a', 't', 'z']);
    });

    it('E-bs-shift-down-over-collapsed-toggle-in-callout: selects the toggle, never its hidden child', async () => {
      booted = await bootExact([
        { id: 'co', type: 'callout', data: {}, content: ['a', 't', 'z'] },
        P('a', 'alpha', 'co'),
        toggle('t', 'Title', ['k'], 'co'),
        P('k', 'kid', 't'),
        P('z', 'zed', 'co'),
      ]);
      const target = caretAt(booted.root, 'a', 'end');

      await press(target, 'ArrowDown', { shiftKey: true });
      await press(target, 'ArrowDown', { shiftKey: true });
      expect(selectedIds(booted)).toEqual(['a', 't', 'z']);
    });

    it('E-bs-shift-up-into-tabs: selects the tabs block, no hidden tab content', async () => {
      booted = await bootExact(TABS());
      const target = caretAt(booted.root, 'z', 'start');

      await press(target, 'ArrowUp', { shiftKey: true });
      expect(selectedIds(booted)).toEqual(['tb', 'z']);
    });

    it('E-bs-shift-down-over-collapsed-heading: selects the heading, never its hidden child', async () => {
      booted = await bootExact([P('a', 'alpha'), heading('h', 'Head', ['k']), P('k', 'kid', 'h'), P('z', 'zed')]);
      const target = caretAt(booted.root, 'a', 'end');

      await press(target, 'ArrowDown', { shiftKey: true });
      await press(target, 'ArrowDown', { shiftKey: true });
      expect(selectedIds(booted)).toEqual(['a', 'h', 'z']);
    });

    it('E-bs-shift-down-into-tabs: selects the tabs block, no hidden tab content', async () => {
      booted = await bootExact(TABS());
      const target = caretAt(booted.root, 'a', 'end');

      await press(target, 'ArrowDown', { shiftKey: true });
      expect(selectedIds(booted)).toEqual(['a', 'tb']);
      await press(target, 'ArrowDown', { shiftKey: true });
      expect(selectedIds(booted)).toEqual(['a', 'tb', 'z']);
    });

    it('E-bs-shift-down-from-last-in-active-tab: no hidden block is selected', async () => {
      booted = await bootExact(TABS());
      const { root } = booted;
      const target = caretAt(root, 't1q', 'end');

      await press(target, 'ArrowDown', { shiftKey: true });
      expect(selectedIds(booted).filter(id => !visible(root, id))).toEqual([]);
      // RULES K19, C9: leaves the tabs block and keeps the child, as from an open toggle.
      expect(selectedIds(booted)).toEqual(['t1q', 'z']);
    });

    it('E-bs-shift-down-in-active-tab: stays inside the tab', async () => {
      booted = await bootExact(TABS());
      const target = caretAt(booted.root, 't1p', 'end');

      await press(target, 'ArrowDown', { shiftKey: true });
      expect(selectedIds(booted)).toEqual(['t1p', 't1q']);
    });

    it('E-bs-shift-down-from-column-end: RULES K21, adds the right column\'s first block in reading order', async () => {
      booted = await bootExact(COLUMNS());
      const target = caretAt(booted.root, 'cb', 'end');

      await press(target, 'ArrowDown', { shiftKey: true });
      expect(selectedIds(booted)).toEqual(['cb', 'cc']);
    });

    it('E-bs-shift-down-over-table: selects the table, not its cell blocks', async () => {
      booted = await bootExact(TABLE());
      const target = caretAt(booted.root, 'a', 'end');

      await press(target, 'ArrowDown', { shiftKey: true });
      expect(selectedIds(booted)).toEqual(['a', 'tbl']);
      await press(target, 'ArrowDown', { shiftKey: true });
      expect(selectedIds(booted)).toEqual(['a', 'tbl', 'z']);
    });

    it('E-bs-shift-down-over-database: selects the database, not its rows', async () => {
      booted = await bootExact(DATABASE());
      const target = caretAt(booted.root, 'a', 'end');

      await press(target, 'ArrowDown', { shiftKey: true });
      expect(selectedIds(booted)).toEqual(['a', 'db']);
      await press(target, 'ArrowDown', { shiftKey: true });
      expect(selectedIds(booted)).toEqual(['a', 'db', 'z']);
    });
  });

  describe('keys and clipboard over a block selection with hidden content', () => {
    const selectDown = async (from: string, presses: number): Promise<void> => {
      const target = caretAt((booted as Booted).root, from, 'end');

      for (let i = 0; i < presses; i++) {
        await press(target, 'ArrowDown', { shiftKey: true });
      }
    };

    it('E-bs-backspace-range-with-collapsed-toggle: the toggle goes with its child, exact undo, stays collapsed', async () => {
      booted = await bootExact(COLLAPSED());
      const { root } = booted;

      await expectExactUndo(booted, async () => {
        await selectDown('a', 1);
        await pressActive('Backspace');
      });
      expect(toggleOpen(root, 't')).toBe('false');

      // Undo selected the blocks again; Escape clears them, as a user would, before a new range (RULES E27).
      await pressActive('Escape');
      await selectDown('a', 1);
      await pressActive('Backspace');
      expect((await tree(booted)).filter(entry => /^[tk]:/.test(entry))).toEqual([]);
      expect(await savedIds(booted)).toContain('z');
    });

    it('E-bs-typing-over-range-with-collapsed-toggle: the letter does nothing, the toggle stays collapsed (RULES K2)', async () => {
      booted = await bootExact(COLLAPSED());
      const { root } = booted;

      await selectDown('a', 1);
      const before = await savedIds(booted);

      await pressActive('x');

      expect(await savedIds(booted)).toEqual(before);
      expect(selectedIds(booted)).toEqual(expect.arrayContaining(['a', 't']));
      expect(toggleOpen(root, 't')).toBe('false');
    });

    it('E-bs-backspace-tabs-selected: current, the whole tabs block goes, exact undo', async () => {
      booted = await bootExact(TABS());

      await expectExactUndo(booted, async () => {
        await selectDown('a', 1);
        await pressActive('Backspace');
      });
    });

    it('E-bs-backspace-database-selected: the delete asks first, the database stays meanwhile', async () => {
      booted = await bootExact(DATABASE());

      await selectDown('a', 1);
      await pressActive('Backspace');

      expect(await savedIds(booted)).toEqual(expect.arrayContaining(['db', 'r1']));
    });

    it('E-bs-copy-collapsed-toggle: the copy carries the hidden child under its toggle', async () => {
      booted = await bootExact(COLLAPSED());

      await selectDown('a', 1);
      const copied = await clipboard(booted, 'copy');

      expect(copied.map(block => block.id)).toEqual(['a', 't', 'k']);
      expect(copied[2]).toEqual(expect.objectContaining({ parentId: 't' }));
    });

    it('E-bs-cut-collapsed-toggle: the copy carries the child it removes, exact undo', async () => {
      booted = await bootExact(COLLAPSED());
      let copied: OutputBlockData[] = [];

      await expectExactUndo(booted, async () => {
        await selectDown('a', 1);
        copied = await clipboard(booted as Booted, 'cut');
      });

      expect(copied.map(block => block.id)).toEqual(['a', 't', 'k']);
    });

    it('E-bs-copy-tabs: the copy carries the inactive tab content', async () => {
      booted = await bootExact(TABS());

      await selectDown('a', 1);
      const copied = await clipboard(booted, 'copy');

      expect(copied.map(block => block.id)).toEqual(['a', 'tb', 't1', 't1p', 't1q', 't2', 't2p']);
    });
  });

  describe('Cmd+A inside containers', () => {
    it('E-ca-collapsed-toggle-title: stages are text, block, subtree, all', async () => {
      booted = await bootExact(COLLAPSED());
      const { root } = booted;
      const target = caretAt(root, 't', 'end');

      makeCurrent(booted, target);
      await cmdA(target, true);
      const afterOne = selectedIds(booted);

      await cmdA(target);
      const afterTwo = selectedIds(booted);

      await cmdA(target);
      const afterThree = selectedIds(booted);

      await cmdA(target);
      const afterFour = selectedIds(booted);

      expect([afterOne, afterTwo, afterThree, afterFour]).toEqual([[], ['t'], ['t', 'k'], ['a', 't', 'k', 'z']]);
    });

    it('E-ca-active-tab: the container stage stays inside the open tab', async () => {
      booted = await bootExact(TABS());
      const { root } = booted;
      const target = caretAt(root, 't1p', 'end');
      const stages: string[][] = [];

      makeCurrent(booted, target);

      for (let i = 0; i < 3; i++) {
        await cmdA(target, i === 0);
        stages.push(selectedIds(booted));
      }
      expect(stages).toEqual([[], ['t1p'], ['t1p', 't1q']]);
    });

    it('E-ca-column: the container stage stays inside the column', async () => {
      booted = await bootExact(COLUMNS());
      const { root } = booted;
      const target = caretAt(root, 'ca', 'end');
      const stages: string[][] = [];

      makeCurrent(booted, target);

      for (let i = 0; i < 3; i++) {
        await cmdA(target, i === 0);
        stages.push(selectedIds(booted));
      }
      expect(stages).toEqual([[], ['ca'], ['ca', 'cb']]);
    });

    it('E-ca-open-toggle-with-collapsed-child-toggle then Backspace: exact undo', async () => {
      booted = await bootExact([
        { id: 'o', type: 'toggle', data: { text: 'Open', isOpen: true }, content: ['n', 'q'] },
        toggle('n', 'Nested', ['k'], 'o'),
        P('k', 'kid', 'n'),
        P('q', 'que', 'o'),
        P('z', 'zed'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, async () => {
        const target = caretAt(root, 'q', 'end');

        makeCurrent(booted as Booted, target);

        await cmdA(target, true);
        await cmdA(target);
        await cmdA(target);
        expect(selectedIds(booted as Booted)).toEqual(['n', 'q']);
        await pressActive('Backspace');
      });

      expect(await redone(booted)).toEqual(['o:toggle:Open:', 'z:paragraph:zed:']);
    });
  });
});
