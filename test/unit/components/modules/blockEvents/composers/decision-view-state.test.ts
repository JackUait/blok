import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  bootExact,
  expectExactUndo,
  holderOf,
  P,
  settle,
  snapshot,
  type Booted,
  type Snapshot,
} from '../../../../undo-audit/helpers/exactness';
import type { OutputBlockData } from '../../../../../../types';

/**
 * User decisions on toggle open state (personal view state, not undo history):
 * - Shift+Tab on a collapsed toggle that adopts the lines below opens it.
 * - A copy of a collapsed toggle is collapsed; a copy of an open one is open.
 * - Turning a block into a toggle gives an open toggle, whatever was stored.
 */

type Saved = OutputBlockData & { parent?: string; content?: string[] };

interface LiveBlock { id: string; holder: HTMLElement }

interface Modules {
  blockManager: {
    getBlockById: (id: string) => LiveBlock | undefined;
    setCurrentBlockByChildNode: (node: Node) => unknown;
  };
  blockSelection: { selectBlock: (block: LiveBlock) => void };
  blockEvents: { keydown: (event: KeyboardEvent) => void };
}

const mods = (b: Booted): Modules => b.editor.module as unknown as Modules;

const live = (b: Booted, id: string): LiveBlock => {
  const block = mods(b).blockManager.getBlockById(id);

  if (block === undefined) {
    throw new Error(`no block ${id}`);
  }

  return block;
};

const ownEditable = (root: HTMLElement, id: string): HTMLElement => {
  const own = holderOf(root, id);
  const editable = Array.from(own.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .find(element => element.closest('[data-blok-id]') === own);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }

  return editable;
};

const press = async (b: Booted, id: string, init: KeyboardEventInit): Promise<void> => {
  const editable = ownEditable(b.root, id);
  const range = document.createRange();

  editable.focus();
  range.selectNodeContents(editable);
  range.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  // jsdom fires no selectionchange, so the current block is set the way BlockEvents would.
  mods(b).blockManager.setCurrentBlockByChildNode(editable);
  editable.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  await settle();
};

const shiftTab = (b: Booted, id: string): Promise<void> => press(b, id, { key: 'Tab', shiftKey: true });
const duplicate = (b: Booted, id: string): Promise<void> => press(b, id, { key: 'd', code: 'KeyD', ctrlKey: true });

const ids = (saved: unknown[]): string[] => (saved as Saved[]).map(block => block.id ?? '');
const parentOf = (saved: unknown[], id: string): string | undefined =>
  (saved as Saved[]).find(block => block.id === id)?.parent;
const contentOf = (saved: unknown[], id: string): string[] =>
  (saved as Saved[]).find(block => block.id === id)?.content ?? [];

const openState = (root: HTMLElement, id: string): string | null =>
  holderOf(root, id).querySelector('[data-blok-toggle-open]')?.getAttribute('data-blok-toggle-open') ?? null;

const isHidden = (root: HTMLElement, id: string): boolean =>
  holderOf(root, id).closest('.hidden, [hidden]') !== null;

const T = (id: string, content: string[], parent?: string, open = false): OutputBlockData =>
  ({ id, type: 'toggle', data: { text: id, ...(open ? { isOpen: true } : {}) }, content, ...(parent === undefined ? {} : { parent }) });

const H = (id: string, content: string[], parent?: string): OutputBlockData =>
  ({ id, type: 'header', data: { text: id, level: 2, isToggleable: true }, content, ...(parent === undefined ? {} : { parent }) });

/** The dom layer without the `hidden` flag of the given blocks. */
const domWithout = (snap: Snapshot, viewOnly: string[]): unknown[] =>
  (snap.dom as Array<{ id: string; hidden: boolean }>).map(entry =>
    viewOnly.includes(entry.id) ? { ...entry, hidden: 'view state' } : entry);

/**
 * One-step exact undo and redo, except that a toggle the action opened may stay
 * open after undo: open state is personal view state, not history.
 */
const expectExactUndoKeepingOpen = async (
  b: Booted,
  action: () => Promise<void>,
  viewOnly: string[]
): Promise<{ before: Snapshot; after: Snapshot }> => {
  const before = await snapshot(b.editor, b.root);

  await action();
  b.editor.module.yjsManager.stopCapturing();
  const after = await snapshot(b.editor, b.root);

  expect(after).not.toEqual(before);

  b.editor.history.undo();
  const undone = await snapshot(b.editor, b.root);

  expect(undone.saved, 'undo: saved').toEqual(before.saved);
  expect(undone.model, 'undo: model').toEqual(before.model);
  expect(domWithout(undone, viewOnly), 'undo: dom').toEqual(domWithout(before, viewOnly));
  expect(b.editor.history.canUndo(), 'undo: a phantom step remains').toBe(false);

  b.editor.history.redo();
  const redone = await snapshot(b.editor, b.root);

  expect(redone, 'redo').toEqual(after);

  return { before, after };
};

describe('decisions: toggle open state (cards 2, 13, 14)', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    localStorage.clear();
    vi.restoreAllMocks();
  });

  describe('card 2: Shift+Tab on a collapsed toggle with lines below it', () => {
    it('the lines below go inside the toggle and the toggle opens, so they stay visible', async () => {
      booted = await bootExact([
        T('o', ['t', 'y'], undefined, true),
        T('t', ['k'], 'o'), P('k', 'kid', 't'), P('y', 'follower', 'o'),
      ]);
      const b = booted;

      const { after } = await expectExactUndoKeepingOpen(b, async () => {
        await shiftTab(b, 't');
        expect(openState(b.root, 't')).toBe('true');
        expect(isHidden(b.root, 'y')).toBe(false);
        expect(isHidden(b.root, 'k')).toBe(false);
      }, ['k']);

      expect(parentOf(after.saved, 't')).toBeUndefined();
      expect(contentOf(after.saved, 't')).toEqual(['k', 'y']);
      expect(contentOf(after.saved, 'o')).toEqual([]);
    });

    it('a collapsed toggle heading opens the same way', async () => {
      booted = await bootExact([
        T('o', ['h', 'y'], undefined, true),
        H('h', ['k'], 'o'), P('k', 'kid', 'h'), P('y', 'follower', 'o'),
      ]);
      const b = booted;

      const { after } = await expectExactUndoKeepingOpen(b, async () => {
        await shiftTab(b, 'h');
        expect(openState(b.root, 'h')).toBe('true');
        expect(isHidden(b.root, 'y')).toBe(false);
      }, ['k']);

      expect(contentOf(after.saved, 'h')).toEqual(['k', 'y']);
    });

    it('under a paragraph: the follower goes inside the toggle and the toggle opens', async () => {
      booted = await bootExact([
        { id: 'p', type: 'paragraph', data: { text: 'p' }, content: ['t', 'y'] },
        T('t', ['k'], 'p'), P('k', 'kid', 't'), P('y', 'follower', 'p'),
      ]);
      const b = booted;

      const { after } = await expectExactUndoKeepingOpen(b, async () => {
        await shiftTab(b, 't');
        expect(openState(b.root, 't')).toBe('true');
        expect(isHidden(b.root, 'y')).toBe(false);
      }, ['k']);

      expect(contentOf(after.saved, 't')).toEqual(['k', 'y']);
    });

    it('with no lines below it, the toggle stays collapsed', async () => {
      booted = await bootExact([
        T('o', ['t'], undefined, true),
        T('t', ['k'], 'o'), P('k', 'kid', 't'),
      ]);
      const b = booted;

      await expectExactUndo(b, () => shiftTab(b, 't'));

      expect(openState(b.root, 't')).toBe('false');
    });

    it('a block selection ending on a collapsed toggle: the lines below go inside it and it opens', async () => {
      booted = await bootExact([
        T('o', ['x', 't', 'y'], undefined, true),
        P('x', 'x', 'o'), T('t', ['k'], 'o'), P('k', 'kid', 't'), P('y', 'follower', 'o'),
      ]);
      const b = booted;

      const { after } = await expectExactUndoKeepingOpen(b, async () => {
        window.getSelection()?.removeAllRanges();
        ['x', 't'].forEach(id => mods(b).blockSelection.selectBlock(live(b, id)));
        mods(b).blockEvents.keydown(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
        await settle();
        expect(openState(b.root, 't')).toBe('true');
        expect(isHidden(b.root, 'y')).toBe(false);
      }, ['k']);

      expect(contentOf(after.saved, 't')).toEqual(['k', 'y']);
      expect(parentOf(after.saved, 'x')).toBeUndefined();
    });
  });

  describe('card 13: duplicating a toggle keeps its open state', () => {
    it('a copy of a collapsed toggle is collapsed and its children stay hidden', async () => {
      booted = await bootExact([T('t', ['k']), P('k', 'kid', 't'), P('x', 'x')]);
      const b = booted;

      const { after } = await expectExactUndo(b, () => duplicate(b, 't'));
      const copyId = ids(after.saved)[2];
      const copyKid = contentOf(after.saved, copyId)[0];

      expect(openState(b.root, 't')).toBe('false');
      // The harness ends on undo; redo puts the copy back for the look check.
      b.editor.history.redo();
      await settle();
      expect(openState(b.root, copyId)).toBe('false');
      expect(isHidden(b.root, copyKid)).toBe(true);
    });

    it('a copy of a collapsed toggle heading is collapsed', async () => {
      booted = await bootExact([H('h', ['k']), P('k', 'kid', 'h'), P('x', 'x')]);
      const b = booted;

      await duplicate(b, 'h');
      const saved = (await b.editor.save()).blocks;
      const copyId = ids(saved)[2];

      expect(openState(b.root, copyId)).toBe('false');
      expect(isHidden(b.root, contentOf(saved, copyId)[0])).toBe(true);
    });

    it('a copy of an open toggle is open', async () => {
      booted = await bootExact([T('t', ['k'], undefined, true), P('k', 'kid', 't'), P('x', 'x')]);
      const b = booted;

      const { after } = await expectExactUndo(b, () => duplicate(b, 't'));
      const copyId = ids(after.saved)[2];

      b.editor.history.redo();
      await settle();
      expect(openState(b.root, copyId)).toBe('true');
      expect(isHidden(b.root, contentOf(after.saved, copyId)[0])).toBe(false);
    });

    it('a collapsed toggle inside an open one: its copy is collapsed, the outer copy open', async () => {
      booted = await bootExact([
        T('o', ['t'], undefined, true), T('t', ['k'], 'o'), P('k', 'kid', 't'), P('x', 'x'),
      ]);
      const b = booted;

      await duplicate(b, 'o');
      const saved = (await b.editor.save()).blocks;
      const outerCopy = ids(saved)[3];
      const innerCopy = contentOf(saved, outerCopy)[0];

      expect(openState(b.root, outerCopy)).toBe('true');
      expect(openState(b.root, innerCopy)).toBe('false');
      expect(isHidden(b.root, innerCopy)).toBe(false);
      expect(isHidden(b.root, contentOf(saved, innerCopy)[0])).toBe(true);
    });
  });

  describe('card 14: Turn into a toggle gives an open toggle', () => {
    const blocks = (b: Booted): Record<string, (...args: unknown[]) => Promise<unknown>> =>
      b.editor.blocks as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;

    it('a toggle the user collapsed, turned into a paragraph and back, opens', async () => {
      booted = await bootExact([T('t', ['k']), P('k', 'kid', 't'), P('x', 'x')]);
      const b = booted;

      // Open then close: a closed state is stored for this id.
      (live(b, 't') as unknown as { call: (m: string) => void }).call('expand');
      await settle();
      (live(b, 't') as unknown as { call: (m: string) => void }).call('collapse');
      await settle();
      await blocks(b).convert('t', 'paragraph');
      await settle();
      b.editor.module.yjsManager.stopCapturing();

      await expectExactUndo(b, async () => {
        await blocks(b).convert('t', 'toggle');
        await settle();
        expect(openState(b.root, 't')).toBe('true');
        expect(isHidden(b.root, 'k')).toBe(false);
      }, { freshLoad: false });
    });

    it('a toggle the user collapsed, turned into a paragraph, then back with the "> " shortcut, opens', async () => {
      booted = await bootExact([T('t', ['k']), P('k', 'kid', 't'), P('x', 'x')]);
      const b = booted;

      (live(b, 't') as unknown as { call: (m: string) => void }).call('expand');
      await settle();
      (live(b, 't') as unknown as { call: (m: string) => void }).call('collapse');
      await settle();
      await blocks(b).convert('t', 'paragraph');
      await settle();
      b.editor.module.yjsManager.stopCapturing();

      // The shortcut fires on the input event after "> " at the start of the line.
      const editable = ownEditable(b.root, 't');
      const range = document.createRange();

      editable.textContent = '> T';
      range.setStart(editable.firstChild ?? editable, 2);
      range.collapse(true);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      editable.dispatchEvent(new FocusEvent('focus'));
      mods(b).blockManager.setCurrentBlockByChildNode(editable);
      editable.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ' ' }));
      await settle();

      const saved = (await b.editor.save()).blocks as Saved[];
      const toggleId = saved.find(block => block.type === 'toggle')?.id ?? '';

      expect(toggleId).not.toBe('');
      expect(parentOf(saved, 'k')).toBe(toggleId);
      expect(openState(b.root, toggleId)).toBe('true');
      expect(isHidden(b.root, 'k')).toBe(false);
    });

    it('a toggle heading the user collapsed, turned into a paragraph and back, opens', async () => {
      booted = await bootExact([H('h', ['k']), P('k', 'kid', 'h'), P('x', 'x')]);
      const b = booted;

      (live(b, 'h') as unknown as { call: (m: string) => void }).call('expand');
      await settle();
      (live(b, 'h') as unknown as { call: (m: string) => void }).call('collapse');
      await settle();
      await blocks(b).convert('h', 'toggle');
      await settle();
      await blocks(b).convert('h', 'paragraph');
      await settle();
      b.editor.module.yjsManager.stopCapturing();

      await blocks(b).convert('h', 'header', { level: 2, isToggleable: true });
      await settle();

      expect(openState(b.root, 'h')).toBe('true');
      expect(isHidden(b.root, 'k')).toBe(false);
    });
  });
});
