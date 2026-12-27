import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Block } from '../../../../../../src/components/block';
import { DocumentStore } from '../../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../../src/components/modules/yjs/serializer';
import type { BlockPlacement } from '../../../../../../src/components/modules/yjs/types';
import type { OutputBlockData } from '../../../../../../types';
import {
  bootExact,
  holderOf,
  P,
  settle,
  snapshot,
  type Booted,
  type Snapshot,
} from '../../../../undo-audit/helpers/exactness';

/**
 * Neighbour lab 2, open/closed state (user decisions, 2026-12-12):
 * - 8: a collapsed toggle heading opens when its level changes and when it
 *   turns into a toggle list.
 * - 9: an Alt-drag copy of a collapsed toggle is collapsed, like Cmd+D.
 * - 17: a peer moving my line into a collapsed toggle opens it for me; my caret stays.
 * - 1, 14: kept as they are.
 * Open state is personal view state, so undo may leave a toggle open.
 */

type Saved = OutputBlockData & { parent?: string; content?: string[] };

interface Modules {
  blockManager: {
    blocks: Block[];
    getBlockById: (id: string) => Block | undefined;
    setCurrentBlockByChildNode: (node: Node) => unknown;
    convert: (block: Block, tool: string, data?: Record<string, unknown>) => Promise<Block>;
  };
  dragManager: { real: {
    lazyInit: () => void;
    handleDuplicate: (sources: Block[], target: Block, edge: 'top' | 'bottom') => Promise<void>;
  } };
  paste: { load: () => Promise<void> };
  toolbar: { moveAndOpen: (block: Block) => void };
  yjsManager: {
    stopCapturing: () => void;
    getStateVector: () => Uint8Array;
    encodeStateAsUpdate: (stateVector?: Uint8Array) => Uint8Array;
    applyRemoteUpdate: (update: Uint8Array) => void;
  };
}

interface BlocksApi {
  moveTo: (id: string, placement: { parentId: string | null; position: 'start' | 'end' }) => void;
}

const mods = (b: Booted): Modules => b.editor.module as unknown as Modules;

const live = (b: Booted, id: string): Block => {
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

const caretAt = (b: Booted, id: string, offset: number | 'end'): HTMLElement => {
  const editable = ownEditable(b.root, id);
  const text = editable.firstChild;
  const range = document.createRange();

  editable.focus();
  if (offset === 'end' || text === null) {
    range.selectNodeContents(editable);
    range.collapse(false);
  } else {
    range.setStart(text, offset);
    range.collapse(true);
  }
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  // jsdom fires no selectionchange, so the current block is set the way BlockEvents would.
  mods(b).blockManager.setCurrentBlockByChildNode(editable);

  return editable;
};

const openState = (root: HTMLElement, id: string): string | null =>
  holderOf(root, id).querySelector('[data-blok-toggle-open]')?.getAttribute('data-blok-toggle-open') ?? null;

const isHidden = (root: HTMLElement, id: string): boolean =>
  holderOf(root, id).closest('.hidden, [hidden]') !== null;

const ids = (saved: unknown[]): string[] => (saved as Saved[]).map(block => block.id ?? '');
const parentOf = (saved: unknown[], id: string): string | undefined =>
  (saved as Saved[]).find(block => block.id === id)?.parent;
const contentOf = (saved: unknown[], id: string): string[] =>
  (saved as Saved[]).find(block => block.id === id)?.content ?? [];
/** Saved text is a list of rich text runs. */
const textOf = (saved: unknown[], id: string): string => {
  const text = (saved as Saved[]).find(block => block.id === id)?.data?.text as Array<{ text?: string }> | string | undefined;

  return Array.isArray(text) ? text.map(run => run.text ?? '').join('') : text ?? '';
};

const T = (id: string, content: string[], parent?: string, open = false): OutputBlockData =>
  ({ id, type: 'toggle', data: { text: id, ...(open ? { isOpen: true } : {}) }, content, ...(parent === undefined ? {} : { parent }) });

const H = (id: string, content: string[], level = 2, parent?: string): OutputBlockData =>
  ({ id, type: 'header', data: { text: id, level, isToggleable: true }, content, ...(parent === undefined ? {} : { parent }) });

/** Open, then close: a closed state is stored for this id, as after a user's click. */
const collapseByHand = async (b: Booted, id: string): Promise<void> => {
  live(b, id).call('expand');
  await settle();
  live(b, id).call('collapse');
  await settle();
  mods(b).yjsManager.stopCapturing();
};

const domWithout = (snap: Snapshot, viewOnly: string[]): unknown[] =>
  (snap.dom as Array<{ id: string; hidden: boolean }>).map(entry =>
    viewOnly.includes(entry.id) ? { ...entry, hidden: 'view state' } : entry);

/** One-step exact undo and redo, except that what the action opened may stay open. */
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

  expect(redone.saved, 'redo: saved').toEqual(after.saved);

  return { before, after };
};

describe('decisions, neighbour lab 2: open and closed state (cards 1, 8, 9, 14, 17)', () => {
  let booted: Booted | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    localStorage.clear();
    vi.restoreAllMocks();
  });

  describe('card 8: a collapsed toggle heading opens when it changes', () => {
    // The menu's "Toggle heading 3" entry hands BlockManager.convert this data.
    const toLevel3 = (b: Booted, id: string): Promise<Block> =>
      mods(b).blockManager.convert(live(b, id), 'header', { level: 3, isToggleable: true });

    it('H2 to H3 opens a toggle heading the user collapsed; its child shows', async () => {
      booted = await bootExact([H('h', ['k']), P('k', 'kid', 'h'), P('x', 'x')]);
      const b = booted;

      await collapseByHand(b, 'h');

      const { after } = await expectExactUndoKeepingOpen(b, async () => {
        await toLevel3(b, 'h');
        await settle();
        expect(openState(b.root, 'h')).toBe('true');
        expect(isHidden(b.root, 'k')).toBe(false);
      }, ['k']);

      expect(contentOf(after.saved, 'h')).toEqual(['k']);
      expect((after.saved as Saved[]).find(block => block.id === 'h')?.data).toMatchObject({ level: 3, isToggleable: true });
    });

    it('H2 to H3 opens a toggle heading that loaded collapsed', async () => {
      booted = await bootExact([H('h', ['k']), P('k', 'kid', 'h'), P('x', 'x')]);
      const b = booted;

      await toLevel3(b, 'h');
      await settle();

      expect(openState(b.root, 'h')).toBe('true');
      expect(isHidden(b.root, 'k')).toBe(false);
    });

    it('a collapsed toggle heading turned into a toggle list opens; its child shows', async () => {
      booted = await bootExact([H('h', ['k']), P('k', 'kid', 'h'), P('x', 'x')]);
      const b = booted;

      await collapseByHand(b, 'h');

      const { after } = await expectExactUndoKeepingOpen(b, async () => {
        await mods(b).blockManager.convert(live(b, 'h'), 'toggle');
        await settle();
        expect(openState(b.root, 'h')).toBe('true');
        expect(isHidden(b.root, 'k')).toBe(false);
      }, ['k']);

      expect((after.saved as Saved[]).find(block => block.id === 'h')?.type).toBe('toggle');
    });
  });

  describe('card 9: an Alt-drag copy of a collapsed toggle is collapsed, like Cmd+D', () => {
    // A drag carries the block and its whole subtree (DragController.handleDragStart).
    const altDrop = async (b: Booted, sources: string[], target: string): Promise<void> => {
      // A real drag sets up the drag internals on its first pointerdown.
      mods(b).dragManager.real.lazyInit();
      await mods(b).dragManager.real.handleDuplicate(sources.map(id => live(b, id)), live(b, target), 'bottom');
      await settle();
    };

    it('the copy of a collapsed toggle is collapsed and its child hidden; the original stays collapsed', async () => {
      booted = await bootExact([T('t', ['k']), P('k', 'kid', 't'), P('x', 'x')]);
      const b = booted;

      await altDrop(b, ['t', 'k'], 'x');
      const saved = (await b.editor.save()).blocks;
      const copyId = ids(saved)[3];
      const copyKid = contentOf(saved, copyId)[0];

      expect(ids(saved).slice(0, 3)).toEqual(['t', 'k', 'x']);
      expect(openState(b.root, copyId)).toBe('false');
      expect(isHidden(b.root, copyKid)).toBe(true);
      expect(openState(b.root, 't')).toBe('false');
    });

    it('the copy of a collapsed toggle heading is collapsed', async () => {
      booted = await bootExact([H('h', ['k']), P('k', 'kid', 'h'), P('x', 'x')]);
      const b = booted;

      await altDrop(b, ['h', 'k'], 'x');
      const saved = (await b.editor.save()).blocks;
      const copyId = ids(saved)[3];

      expect(openState(b.root, copyId)).toBe('false');
      expect(isHidden(b.root, contentOf(saved, copyId)[0])).toBe(true);
    });

    it('the copy of an open toggle is open', async () => {
      booted = await bootExact([T('t', ['k'], undefined, true), P('k', 'kid', 't'), P('x', 'x')]);
      const b = booted;

      await altDrop(b, ['t', 'k'], 'x');
      const saved = (await b.editor.save()).blocks;
      const copyId = ids(saved)[3];

      expect(openState(b.root, copyId)).toBe('true');
      expect(isHidden(b.root, contentOf(saved, copyId)[0])).toBe(false);
    });

    it('a collapsed toggle inside an open one: its copy is collapsed, the outer copy open', async () => {
      booted = await bootExact([
        T('o', ['t'], undefined, true), T('t', ['k'], 'o'), P('k', 'kid', 't'), P('x', 'x'),
      ]);
      const b = booted;

      await altDrop(b, ['o', 't', 'k'], 'x');
      const saved = (await b.editor.save()).blocks;
      const outerCopy = ids(saved)[4];
      const innerCopy = contentOf(saved, outerCopy)[0];

      expect(openState(b.root, outerCopy)).toBe('true');
      expect(openState(b.root, innerCopy)).toBe('false');
      expect(isHidden(b.root, innerCopy)).toBe(false);
      expect(isHidden(b.root, contentOf(saved, innerCopy)[0])).toBe(true);
    });
  });

  describe('card 17: a peer moves my line into a collapsed toggle', () => {
    const peerOf = (b: Booted): DocumentStore => {
      const peer = new DocumentStore(new YBlockSerializer());
      const doc = peer.blocksMap.doc;

      if (doc !== null) {
        doc.clientID = 424242;
      }
      peer.applyRemoteUpdate(mods(b).yjsManager.encodeStateAsUpdate());

      return peer;
    };

    const peerMoves = async (b: Booted, id: string, placement: BlockPlacement): Promise<void> => {
      const peer = peerOf(b);
      const stateVector = mods(b).yjsManager.getStateVector();

      peer.moveBlockTo(id, placement);
      mods(b).yjsManager.applyRemoteUpdate(peer.encodeStateAsUpdate(stateVector));
      await settle();
    };

    const caretSpot = (): { block: string | null; offset: number | null } => {
      const selection = window.getSelection();
      const anchor = selection?.anchorNode ?? null;
      const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

      return {
        block: element?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null,
        offset: selection?.anchorOffset ?? null,
      };
    };

    it('the toggle opens for me and my caret stays where it was in my line', async () => {
      booted = await bootExact([T('t', ['k']), P('k', 'kid', 't'), P('m', 'mine')]);
      const b = booted;

      caretAt(b, 'm', 2);
      await peerMoves(b, 'm', { parentId: 't', afterId: 'k' });

      const saved = (await b.editor.save()).blocks;

      expect(parentOf(saved, 'm')).toBe('t');
      expect(openState(b.root, 't')).toBe('true');
      expect(isHidden(b.root, 'm')).toBe(false);
      expect(isHidden(b.root, 'k')).toBe(false);
      expect(caretSpot()).toEqual({ block: 'm', offset: 2 });
    });

    it('placed first in the toggle: it opens, my caret stays, and I have nothing to undo', async () => {
      booted = await bootExact([T('t', ['k']), P('k', 'kid', 't'), P('m', 'mine')]);
      const b = booted;

      caretAt(b, 'm', 1);
      await peerMoves(b, 'm', { parentId: 't', afterId: null });

      const saved = (await b.editor.save()).blocks;

      expect(contentOf(saved, 't')).toEqual(['m', 'k']);
      expect(openState(b.root, 't')).toBe('true');
      expect(isHidden(b.root, 'm')).toBe(false);
      expect(caretSpot()).toEqual({ block: 'm', offset: 1 });
      expect(b.editor.history.canUndo()).toBe(false);
    });

    it('every collapsed toggle around the new place opens', async () => {
      booted = await bootExact([
        T('o', ['t']), T('t', ['k'], 'o'), P('k', 'kid', 't'), P('m', 'mine'),
      ]);
      const b = booted;

      caretAt(b, 'm', 3);
      await peerMoves(b, 'm', { parentId: 't', afterId: 'k' });

      expect(openState(b.root, 'o')).toBe('true');
      expect(openState(b.root, 't')).toBe('true');
      expect(isHidden(b.root, 'm')).toBe(false);
      expect(caretSpot()).toEqual({ block: 'm', offset: 3 });
    });

    it('a peer moving a line my caret is NOT in leaves the toggle collapsed', async () => {
      booted = await bootExact([T('t', ['k']), P('k', 'kid', 't'), P('m', 'mine'), P('y', 'yours')]);
      const b = booted;

      caretAt(b, 'm', 1);
      await peerMoves(b, 'y', { parentId: 't', afterId: 'k' });

      expect(openState(b.root, 't')).toBe('false');
      expect(isHidden(b.root, 'y')).toBe(true);
      expect(caretSpot()).toEqual({ block: 'm', offset: 1 });
    });

    it('a local API move keeps today\'s result: the toggle stays collapsed and the line is hidden', async () => {
      booted = await bootExact([T('t', ['k']), P('k', 'kid', 't'), P('m', 'mine')]);
      const b = booted;

      caretAt(b, 'm', 2);
      (b.editor.blocks as unknown as BlocksApi).moveTo('m', { parentId: 't', position: 'end' });
      await settle();

      expect(openState(b.root, 't')).toBe('false');
      expect(isHidden(b.root, 'm')).toBe(true);
    });
  });

  describe('kept as they are (cards 1 and 14)', () => {
    const LINES = { 'text/plain': 'one\ntwo' };

    const paste = async (b: Booted, target: HTMLElement, data: Record<string, string>): Promise<void> => {
      const event = new Event('paste', { bubbles: true, cancelable: true });

      Object.defineProperty(event, 'clipboardData', {
        value: { getData: (type: string) => data[type] ?? '', types: Object.keys(data), files: [] },
      });
      target.dispatchEvent(event);
      // The paste handler is not awaited by its event.
      await settle();
      await settle();
      await settle();
    };

    it('card 1: lines pasted at the end of an open toggle title leave the title as it was and become its first children', async () => {
      booted = await bootExact([T('t', ['k'], undefined, true), P('k', 'kid', 't'), P('z', 'zed')]);
      const b = booted;

      await mods(b).paste.load();
      await paste(b, caretAt(b, 't', 'end'), LINES);

      const saved = (await b.editor.save()).blocks;
      const kids = contentOf(saved, 't');

      expect(textOf(saved, 't')).toBe('t');
      expect(kids).toHaveLength(3);
      expect(kids.slice(0, 2).map(id => textOf(saved, id))).toEqual(['one', 'two']);
      expect(kids[2]).toBe('k');
      kids.forEach(id => expect(isHidden(b.root, id), `${id} is hidden`).toBe(false));
    });

    it('card 14: + under a line with children puts the new line after all its children, at the line\'s level', async () => {
      booted = await bootExact([
        { id: 'x', type: 'paragraph', data: { text: 'x' }, content: ['m'] }, P('m', 'milk', 'x'), P('z', 'z'),
      ]);
      const b = booted;

      mods(b).toolbar.moveAndOpen(live(b, 'x'));
      const button = b.root.querySelector<HTMLElement>('[data-blok-testid="plus-button"]');

      expect(button).not.toBeNull();
      // Not bubbling: the body's rectangle selection needs elementFromPoint, which jsdom lacks.
      button?.dispatchEvent(new MouseEvent('mousedown', { bubbles: false, cancelable: true, button: 0 }));
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }));
      await settle();

      // The empty new line is in the document; save() leaves empty lines out.
      const saved = b.editor.module.yjsManager.toJSON();
      const made = ids(saved).find(id => !['x', 'm', 'z'].includes(id)) ?? '';

      expect(made).not.toBe('');
      expect(ids(saved)).toEqual(['x', 'm', made, 'z']);
      expect(parentOf(saved, made)).toBeUndefined();
      expect(contentOf(saved, 'x')).toEqual(['m']);
    });
  });
});
