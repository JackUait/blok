import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../../../types';
import type { Block } from '../../../../../../src/components/block';
import { bootExact, expectExactUndo, P, settle, snapshot, type Booted } from '../../../../undo-audit/helpers/exactness';

/**
 * Card 4: a selection holding a collapsed toggle deletes its hidden lines too.
 * Card 15: a text range from a line inside a container to a line outside it
 * stays a text range; the keys delete just that text and join the two ends.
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

    it('line above into the only line of a callout: the ends join and the callout stays, empty (open question), one undo restores it', async () => {
      booted = await bootExact([
        P('a', 'alpha'),
        { id: 'co', type: 'callout', data: {}, content: ['p1'] },
        P('p1', 'one', 'co'),
        P('z', 'zed'),
      ]);
      const { root } = booted;

      await expectExactUndo(booted, () => press(selectText(root, 'a', 2, 'p1', 1), 'Backspace'));

      const after = await redone(booted);

      expect(after).toEqual(['a:paragraph:alne:', 'co:callout::', 'z:paragraph:zed:']);
    });

    it('a range between two columns side by side stays refused: nothing happens', async () => {
      booted = await bootExact(COLUMNS());
      const { root, editor } = booted;
      const before = await snapshot(editor, root);

      await press(selectText(root, 'ca', 2, 'cc', 2), 'Backspace');

      expect(await snapshot(editor, root)).toEqual(before);
      expect(editor.history.canUndo()).toBe(false);
    });

    it('mouse and Shift+Arrow may select text out of a container, but not between side-by-side columns or into a table', async () => {
      const opened = await bootExact([
        ...COLUMNS(),
        { id: 'ot', type: 'toggle', data: { text: 'Open', isOpen: true }, content: ['k'] },
        P('k', 'kid', 'ot'),
        {
          id: 'tbl',
          type: 'table',
          data: { withHeadings: false, withHeadingColumn: false, content: [[{ blocks: ['x1'] }]] },
          content: ['x1'],
        },
        P('x1', 'A', 'tbl'),
        P('y', 'yes'),
      ]);

      booted = opened;
      const modules = opened.editor.module as unknown as CrossSelectionModule;
      const across = (from: string, to: string): boolean =>
        modules.crossBlockSelection.canSelectTextAcross(block(opened, from), block(opened, to));

      expect(across('k', 'y')).toBe(true);
      expect(across('a', 'ca')).toBe(true);
      expect(across('ca', 'a')).toBe(true);
      expect(across('ca', 'cc')).toBe(false);
      expect(across('y', 'x1')).toBe(false);
      expect(across('x1', 'y')).toBe(false);
    });
  });
});
