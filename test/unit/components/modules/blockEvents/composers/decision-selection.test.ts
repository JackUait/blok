import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../../../types';
import type { Block } from '../../../../../../src/components/block';
import { bootExact, expectExactUndo, P, settle, type Booted } from '../../../../undo-audit/helpers/exactness';

/**
 * Card 4: a selection holding a collapsed toggle deletes its hidden lines too.
 * Card 15: a text range from a line inside a container to a line outside it
 * stays a text range; the keys delete just that text and join the two ends.
 * Lab 2, cards 10-12: a callout left with no line goes; across two columns or
 * out of the tabs the ends do not join, and an emptied column goes.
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

const selectText = (root: HTMLElement, from: string, fromOffset: number, to: string, toOffset: number): HTMLElement => {
  const start = ownEditable(root, from);
  const a = point(start, fromOffset);
  const b = point(ownEditable(root, to), toOffset);
  const range = document.createRange();

  start.focus();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);

  return start;
};

const press = async (target: EventTarget, key: string): Promise<void> => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  await settle();
};

/** Hidden by itself or by any ancestor. */
const visible = (root: HTMLElement, id: string): boolean => {
  for (let element: HTMLElement | null = holder(root, id); element !== null && element !== root; element = element.parentElement) {
    if (element.hidden || element.classList.contains('hidden') || element.style.display === 'none') {
      return false;
    }
  }

  return true;
};

/** `id:type:text:parent` per saved block, in saved order. */
const tree = async (booted: Booted): Promise<string[]> =>
  (await booted.editor.save()).blocks.map(block => {
    const raw: unknown = block.data.text ?? '';
    const text = Array.isArray(raw)
      ? raw.map(run => (typeof run === 'object' && run !== null && 'text' in run ? String(run.text) : '')).join('')
      : String(raw);

    return `${String(block.id)}:${block.type}:${text}:${block.parent ?? ''}`;
  });

const redone = async (booted: Booted): Promise<string[]> => {
  booted.editor.history.redo();
  await settle();

  return tree(booted);
};

const toggle = (id: string, text: string, content: string[], parent?: string): OutputBlockData => ({
  id, type: 'toggle', data: { text }, content, ...(parent === undefined ? {} : { parent }),
});

const CALLOUT = (): OutputBlockData[] => [
  { id: 'co', type: 'callout', data: {}, content: ['p1', 'p2'] },
  P('p1', 'one', 'co'),
  P('p2', 'two', 'co'),
  P('z', 'zed'),
];

const COLUMNS = (): OutputBlockData[] => [
  P('a', 'alpha'),
  { id: 'cl', type: 'column_list', data: {}, content: ['c1', 'c2'] },
  { id: 'c1', type: 'column', data: {}, parent: 'cl', content: ['ca'] },
  P('ca', 'left', 'c1'),
  { id: 'c2', type: 'column', data: {}, parent: 'cl', content: ['cc'] },
  P('cc', 'right', 'c2'),
  P('z', 'zed'),
];

interface CrossSelectionModule {
  crossBlockSelection: { canSelectTextAcross: (anchor: Block, target: Block) => boolean };
}

const block = (booted: Booted, id: string): Block => {
  const found = booted.editor.module.blockManager.getBlockById(id);

  if (found === undefined) {
    throw new Error(`no block ${id}`);
  }

  return found;
};

describe('decision: selections across containers (cards 4, 15)', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    vi.restoreAllMocks();
  });

  describe('card 4: a text range holding a collapsed toggle', () => {
    it('removes a nested collapsed toggle and all its hidden lines, one undo brings all back hidden', async () => {
      booted = await bootExact([
        P('a', 'alpha'),
        toggle('t', 'Title', ['n']),
        toggle('n', 'Inner', ['m'], 't'),
        P('m', 'milk', 'n'),
        P('z', 'zed'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 'z', 1), 'Backspace'));

      expect(visible(root, 'n')).toBe(false);
      expect(visible(root, 'm')).toBe(false);
      expect(await redone(booted)).toEqual(['a:paragraph:aled:']);
    });
  });

  describe('card 15: a text range from inside a container to a line outside it', () => {
    it('callout line to the line below, Backspace: only the selected text goes and the ends join', async () => {
      booted = await bootExact(CALLOUT());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'p1', 1, 'z', 1), 'Backspace'));

      expect(await redone(booted)).toEqual(['co:callout::', 'p1:paragraph:oed:co']);
    });

    it('callout line to the line below, typing: the letter replaces the range at the join', async () => {
      booted = await bootExact(CALLOUT());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'p1', 1, 'z', 1), 'x'));

      expect(await redone(booted)).toEqual(['co:callout::', 'p1:paragraph:oxed:co']);
    });

    it('callout line to the line below, Delete: same as Backspace', async () => {
      booted = await bootExact(CALLOUT());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'p1', 1, 'z', 1), 'Delete'));

      expect(await redone(booted)).toEqual(['co:callout::', 'p1:paragraph:oed:co']);
    });

    it('line above into the only line of a column: the ends join, one undo restores the columns', async () => {
      booted = await bootExact(COLUMNS());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 'ca', 2), 'Backspace'));

      const after = await redone(booted);

      // The emptied column goes and the row with one column left unwraps, as for any emptied column.
      expect(after).toEqual(['a:paragraph:alft:', 'cc:paragraph:right:', 'z:paragraph:zed:']);
    });

    it('line above into the only line of a callout (lab card 10): the ends join and the callout goes, one undo restores it', async () => {
      booted = await bootExact([
        P('a', 'alpha'),
        { id: 'co', type: 'callout', data: {}, content: ['p1'] },
        P('p1', 'one', 'co'),
        P('z', 'zed'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 'p1', 1), 'Backspace'));

      const after = await redone(booted);

      expect(after).toEqual(['a:paragraph:alne:', 'z:paragraph:zed:']);
    });

    it('a range between two columns side by side (lab card 11): just the selected text goes, no join, one undo', async () => {
      booted = await bootExact(COLUMNS());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'ca', 2, 'cc', 2), 'Backspace'));

      expect(await redone(booted)).toEqual([
        'a:paragraph:alpha:', 'cl:column_list::', 'c1:column::cl', 'ca:paragraph:le:c1', 'c2:column::cl', 'cc:paragraph:ght:c2', 'z:paragraph:zed:',
      ]);
    });

    it('a range between two columns that empties both (lab card 11): the row goes, an empty line takes its place', async () => {
      booted = await bootExact(COLUMNS());
      const { root } = booted;

      // A typed letter shows the empty line; save drops an empty paragraph.
      await expectExactUndo(booted, () => press(selectText(root, 'ca', 0, 'cc', 5), 'x'));

      const after = (await redone(booted)).map(entry => entry.split(':').slice(1).join(':'));

      expect(after).toEqual(['paragraph:alpha:', 'paragraph:x:', 'paragraph:zed:']);
    });

    it('a range from a tab line to the line below (lab card 12): just the selected text goes, the hidden tab stays', async () => {
      booted = await bootExact([
        { id: 'tb', type: 'tabs', data: {}, content: ['t1', 't2'] },
        { id: 't1', type: 'tab', data: { title: 'Alpha' }, parent: 'tb', content: ['t1p', 't1q'] },
        P('t1p', 'one', 't1'),
        P('t1q', 'two', 't1'),
        { id: 't2', type: 'tab', data: { title: 'Beta' }, parent: 'tb', content: ['t2p'] },
        P('t2p', 'secret', 't2'),
        P('z', 'zed'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 't1q', 1, 'z', 1), 'Backspace'));

      expect(await redone(booted)).toEqual([
        'tb:tabs::', 't1:tab::tb', 't1p:paragraph:one:t1', 't1q:paragraph:t:t1', 't2:tab::tb', 't2p:paragraph:secret:t2', 'z:paragraph:ed:',
      ]);
    });

    it('mouse and Shift+Arrow may select text out of a container, across columns and out of a table cell, but not between two cells', async () => {
      const opened = await bootExact([
        ...COLUMNS(),
        { id: 'ot', type: 'toggle', data: { text: 'Open', isOpen: true }, content: ['k'] },
        P('k', 'kid', 'ot'),
        {
          id: 'tbl',
          type: 'table',
          data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['x1'] }, { blocks: ['x2'] }]] },
          content: ['x1', 'x2'],
        },
        P('x1', 'A', 'tbl'),
        P('x2', 'B', 'tbl'),
        P('y', 'yes'),
      ]);

      booted = opened;
      const modules = opened.editor.module as unknown as CrossSelectionModule;
      const across = (from: string, to: string): boolean =>
        modules.crossBlockSelection.canSelectTextAcross(block(opened, from), block(opened, to));

      expect(across('k', 'y')).toBe(true);
      expect(across('a', 'ca')).toBe(true);
      expect(across('ca', 'a')).toBe(true);
      expect(across('x1', 'x2')).toBe(false);
      expect(across('ca', 'cc')).toBe(true);
      expect(across('y', 'x1')).toBe(true);
      expect(across('x1', 'y')).toBe(true);
    });
  });

  describe('lab 3, card 3: a text range between a line outside a table and a table cell', () => {
    const TABLE = (): OutputBlockData[] => [
      P('a', 'alpha'),
      {
        id: 'tbl',
        type: 'table',
        data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['x1'] }, { blocks: ['x2'] }], [{ blocks: ['x3'] }, { blocks: ['x4'] }]] },
        content: ['x1', 'x2', 'x3', 'x4'],
      },
      P('x1', 'cellA', 'tbl'),
      P('x2', 'cellB', 'tbl'),
      P('x3', 'cellC', 'tbl'),
      P('x4', 'cellD', 'tbl'),
      P('z', 'zed'),
    ];
    const tableTree = (texts: Record<string, string>): string[] => [
      `a:paragraph:${texts.a ?? 'alpha'}:`, 'tbl:table::',
      `x1:paragraph:${texts.x1 ?? 'cellA'}:tbl`, `x2:paragraph:${texts.x2 ?? 'cellB'}:tbl`,
      `x3:paragraph:${texts.x3 ?? 'cellC'}:tbl`, `x4:paragraph:${texts.x4 ?? 'cellD'}:tbl`,
      `z:paragraph:${texts.z ?? 'zed'}:`,
    ];

    it('line above into a cell, Backspace: only the selected text goes in the line and in the cell, no join, one undo', async () => {
      booted = await bootExact(TABLE());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 'x1', 2), 'Backspace'));

      expect(await redone(booted)).toEqual(tableTree({ a: 'al', x1: 'llA' }));
    });

    it('line above into a cell, typing: the letter goes where the selection began', async () => {
      booted = await bootExact(TABLE());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 'x1', 2), 'Q'));

      expect(await redone(booted)).toEqual(tableTree({ a: 'alQ', x1: 'llA' }));
    });

    it('a cell to the line below, Delete: the other cells and the table stay', async () => {
      booted = await bootExact(TABLE());
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'x3', 2, 'z', 1), 'Delete'));

      expect(await redone(booted)).toEqual(tableTree({ x3: 'ce', z: 'ed' }));
    });

    it('a line between the outside line and the table goes with its text, the cells stay', async () => {
      booted = await bootExact([P('a', 'alpha'), P('b', 'beta'), ...TABLE().slice(1)]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 'x4', 2), 'Backspace'));

      expect(await redone(booted)).toEqual(tableTree({ a: 'al', x4: 'llD' }));
    });

    it('cut: the copy holds the selected text of both ends and both lose it', async () => {
      booted = await bootExact(TABLE());
      const { root, editor } = booted;
      const written = new Map<string, string>();
      const modules = editor.module as unknown as { blockEvents: { handleCommandX: (event: ClipboardEvent) => void } };

      selectText(root, 'a', 2, 'x1', 2);
      modules.blockEvents.handleCommandX({
        preventDefault: () => undefined,
        defaultPrevented: false,
        clipboardData: { setData: (type: string, value: string): void => void written.set(type, value) },
      } as unknown as ClipboardEvent);
      await settle();

      expect(written.get('text/plain')).toContain('pha');
      expect(written.get('text/plain')).toContain('ce');
      expect(await tree(booted)).toEqual(tableTree({ a: 'al', x1: 'llA' }));
    });
  });
});
