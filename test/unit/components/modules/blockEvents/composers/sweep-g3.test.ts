import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DatabaseComment } from '../../../../../../src/tools';
import { DocumentStore } from '../../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../../src/components/modules/yjs/serializer';
import type { OutputBlockData } from '../../../../../../types';
import {
  ALL_TOOLS, bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted, type Snapshot,
} from '../../../../undo-audit/helpers/exactness';

/**
 * Sweep G3: a database row page whose body holds comment threads (hidden
 * `isAnnotation` children), and blocks that take no children (page,
 * page-link, table of contents).
 */

if (typeof document.elementFromPoint !== 'function') {
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
}

type Api = Record<string, (...args: unknown[]) => unknown>;
type Saved = OutputBlockData & { parent?: string; content?: string[] };

interface LiveBlock {
  id: string;
  name: string;
  parentId: string | null;
  contentIds: string[];
  holder: HTMLElement;
  selected: boolean;
}

interface Rich {
  blocks: Api;
  module: {
    blockManager: {
      blocks: LiveBlock[];
      getBlockById: (id: string) => LiveBlock | undefined;
      setCurrentBlockByChildNode: (node: Node) => unknown;
    };
    paste: { processDataTransfer: (data: DataTransfer) => Promise<void> };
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
const live = (b: Booted, id: string): LiveBlock | undefined => rich(b).module.blockManager.getBlockById(id);

const ownEditable = (root: HTMLElement, id: string): HTMLElement => {
  const holder = holderOf(root, id);
  const editable = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .find(element => element.closest('[data-blok-id]') === holder);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }

  return editable;
};

const caretIn = (b: Booted, id: string, at: 'start' | 'end'): HTMLElement => {
  const editable = ownEditable(b.root, id);
  const range = document.createRange();

  editable.focus();
  range.selectNodeContents(editable);
  range.collapse(at === 'start');
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  // jsdom fires no selectionchange; a real click sets the current block.
  rich(b).module.blockManager.setCurrentBlockByChildNode(editable);

  return editable;
};

// Core's keydown switch reads keyCode; Tab and arrows do nothing without it.
const KEY_CODES: Record<string, number> = { Backspace: 8, Tab: 9, Enter: 13, Delete: 46, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, d: 68 };

const press = async (b: Booted, id: string, at: 'start' | 'end', key: string, init: KeyboardEventInit = {}): Promise<void> => {
  const editable = caretIn(b, id, at);

  editable.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, keyCode: KEY_CODES[key], bubbles: true, cancelable: true, ...init }));
  await settle();
};

const caretBlock = (): string | null => {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

  return element?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null;
};

/** Hidden by itself or by any element above it. */
const concealed = (b: Booted, id: string): boolean => {
  for (let el: HTMLElement | null = holderOf(b.root, id); el !== null && el !== b.root; el = el.parentElement) {
    if (el.hidden || el.classList.contains('hidden')) {
      return true;
    }
  }

  return false;
};

const savedIds = (saved: unknown[]): string[] => (saved as Saved[]).map(block => block.id ?? '');
const parentIn = (saved: unknown[], id: string): string | undefined => (saved as Saved[]).find(block => block.id === id)?.parent;
const contentIn = (saved: unknown[], id: string): string[] | undefined => (saved as Saved[]).find(block => block.id === id)?.content;
const typeIn = (saved: unknown[], id: string): string | undefined => (saved as Saved[]).find(block => block.id === id)?.type;
const textIn = (saved: unknown[], id: string): string => {
  const raw: unknown = (saved as Saved[]).find(block => block.id === id)?.data?.text;

  if (typeof raw === 'string') {
    return raw;
  }

  return Array.isArray(raw)
    ? raw.map(run => (typeof run === 'object' && run !== null && 'text' in run ? String(run.text) : '')).join('')
    : '';
};

/** `id@parent` per block in flat order; save() drops empty lines. */
const liveTree = (b: Booted): string[] => rich(b).module.blockManager.blocks.map(block => `${block.id}@${block.parentId ?? 'root'}`);

const isSelected = (b: Booted, id: string): boolean => live(b, id)?.selected === true;

/** A key press that must change nothing and leave nothing to undo. */
const expectNoOp = async (b: Booted, action: () => Promise<void>): Promise<void> => {
  const before = await snapshot(b.editor, b.root);

  await action();
  b.editor.module.yjsManager.stopCapturing();
  const after = await snapshot(b.editor, b.root);

  expect(after.saved).toEqual(before.saved);
  expect(after.model).toEqual(before.model);
  expect(b.editor.history.canUndo(), 'a no-op left an undo step').toBe(false);
};

const TOOLS = { tools: { ...ALL_TOOLS, 'database-comment': DatabaseComment } };

const MODES = ['side', 'center', 'full'] as const;

type Mode = typeof MODES[number];

const comment = (id: string, createdAt = 1): OutputBlockData =>
  ({ id, type: 'database-comment', parent: 'r1', data: { text: `comment ${id}`, createdAt } });

/** A database with one row `r1` whose page body is `body` (direct children first-level parent r1). */
const rowPage = (mode: Mode, body: OutputBlockData[]): OutputBlockData[] => [
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [{ id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t'], openPagesIn: mode }],
      activeViewId: 'v',
    },
    content: ['r1'],
  },
  {
    id: 'r1',
    type: 'database-row',
    parent: 'db',
    data: { properties: { t: 'Row' }, position: 'a0' },
    content: body.filter(block => block.parent === 'r1').map(block => String(block.id)),
  },
  ...body,
  P('out', 'outside'),
];

const drawer = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-blok-database-drawer]');

const openRow = async (b: Booted, mode: Mode): Promise<void> => {
  b.root.querySelector<HTMLElement>('[data-row-id="r1"] [data-blok-database-table-open]')?.click();
  await settle();
  b.editor.module.yjsManager.stopCapturing();
  expect(drawer()?.getAttribute('data-peek-mode'), 'the row opened in the asked mode').toBe(mode);
  expect(b.editor.history.canUndo(), 'opening the row left an undo step').toBe(false);
};

const bootRow = async (mode: Mode, body: OutputBlockData[]): Promise<Booted> => {
  const b = await bootExact(rowPage(mode, body), TOOLS);

  await openRow(b, mode);

  return b;
};

describe('sweep G3: row page comments and blocks that take no children', () => {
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
    document.querySelectorAll('[data-blok-database-drawer]').forEach(el => el.remove());
    vi.restoreAllMocks();
  });

  describe.each(MODES)('row page in %s peek', (mode) => {
    it('G3-1a: Backspace on the first body line after a leading comment changes nothing', async () => {
      booted = await bootRow(mode, [comment('c0'), P('b1', 'one', 'r1'), P('b2', 'two', 'r1')]);
      const b = booted;

      await expectNoOp(b, () => press(b, 'b1', 'start', 'Backspace'));
      expect(live(b, 'c0')).toBeDefined();
      expect(isSelected(b, 'c0')).toBe(false);
      expect(caretBlock()).toBe('b1');
    });

    it('G3-1b: Backspace on a line after a comment joins the visible line above it', async () => {
      booted = await bootRow(mode, [P('b1', 'one', 'r1'), comment('c0'), P('b2', 'two', 'r1')]);
      const b = booted;

      const { after } = await expectExactUndo(b, () => press(b, 'b2', 'start', 'Backspace'));

      expect(textIn(after.saved, 'b1')).toBe('onetwo');
      expect(contentIn(after.saved, 'r1')).toEqual(['b1', 'c0']);
    });

    it('G3-2: Enter at the end of the last body line before a trailing comment makes a visible line in the page', async () => {
      booted = await bootRow(mode, [P('b1', 'one', 'r1'), P('b2', 'two', 'r1'), comment('c1')]);
      const b = booted;

      let fresh = '';

      await expectExactUndo(b, async () => {
        await press(b, 'b2', 'end', 'Enter');
        fresh = rich(b).module.blockManager.blocks.find(block => !['db', 'r1', 'b1', 'b2', 'c1', 'out'].includes(block.id))?.id ?? '';
        expect(fresh, 'Enter made no line').not.toBe('');
        expect(live(b, fresh)?.parentId).toBe('r1');
        expect(concealed(b, fresh), 'the new line is hidden').toBe(false);
        expect(caretBlock()).toBe(fresh);
      });
    });

    it('G3-3a: Tab on a body line right after a leading comment does not nest it under the comment', async () => {
      booted = await bootRow(mode, [comment('c0'), P('b1', 'one', 'r1')]);
      const b = booted;

      await expectNoOp(b, () => press(b, 'b1', 'end', 'Tab'));
      expect(live(b, 'b1')?.parentId).toBe('r1');
    });

    it('G3-3b: Tab on a body line after a comment nests it under the visible line above', async () => {
      booted = await bootRow(mode, [P('b1', 'one', 'r1'), comment('c0'), P('b2', 'two', 'r1')]);
      const b = booted;

      expect(live(b, 'b2')?.parentId).toBe('r1');
      await press(b, 'b2', 'end', 'Tab');

      expect(live(b, 'b2')?.parentId, 'Tab did nothing: the comment above blocked the visible line').toBe('b1');
      expect(live(b, 'c0')?.contentIds ?? []).toEqual([]);
    });

    it('G3-4a: Shift+Tab on a line nested under a body line lifts it into the page, one undo', async () => {
      booted = await bootRow(mode, [
        comment('c0'),
        { ...P('b1', 'one', 'r1'), content: ['n1'] },
        P('n1', 'nested', 'b1'),
        P('b2', 'two', 'r1'),
        comment('c1', 2),
      ]);
      const b = booted;

      const { after } = await expectExactUndo(b, () => press(b, 'n1', 'end', 'Tab', { shiftKey: true }));

      expect(parentIn(after.saved, 'n1')).toBe('r1');
      expect(contentIn(after.saved, 'r1')).toEqual(['c0', 'b1', 'n1', 'b2', 'c1']);
      expect(concealed(b, 'n1')).toBe(false);
    });

    it('G3-4b: Shift+Tab on a top-level body line does not leave the page', async () => {
      booted = await bootRow(mode, [comment('c0'), P('b1', 'one', 'r1'), P('b2', 'two', 'r1'), comment('c1', 2)]);
      const b = booted;

      await expectNoOp(b, () => press(b, 'b2', 'end', 'Tab', { shiftKey: true }));
      expect(live(b, 'b2')?.parentId).toBe('r1');
    });

    it('G3-5a: ArrowDown from the line before a comment lands on the line after it', async () => {
      booted = await bootRow(mode, [P('b1', 'one', 'r1'), comment('c0'), P('b2', 'two', 'r1')]);
      const b = booted;

      await press(b, 'b1', 'end', 'ArrowDown');
      expect(caretBlock()).toBe('b2');
    });

    it('G3-5b: ArrowUp from the line after a comment lands on the line before it', async () => {
      booted = await bootRow(mode, [P('b1', 'one', 'r1'), comment('c0'), P('b2', 'two', 'r1')]);
      const b = booted;

      await press(b, 'b2', 'start', 'ArrowUp');
      expect(caretBlock()).toBe('b1');
    });

    it('G3-5c: ArrowUp on the first body line never puts the caret in the leading comment', async () => {
      booted = await bootRow(mode, [comment('c0'), P('b1', 'one', 'r1')]);
      const b = booted;

      await press(b, 'b1', 'start', 'ArrowUp');
      expect(caretBlock()).not.toBe('c0');
    });

    it('G3-5d: ArrowDown on the last body line never puts the caret in the trailing comment', async () => {
      booted = await bootRow(mode, [P('b1', 'one', 'r1'), comment('c1')]);
      const b = booted;

      await press(b, 'b1', 'end', 'ArrowDown');
      expect(caretBlock()).not.toBe('c1');
    });

    it('G3-6a: Cmd+Shift+Down moves a line past a comment to below the next visible line, one undo', async () => {
      booted = await bootRow(mode, [P('b1', 'one', 'r1'), comment('c0'), P('b2', 'two', 'r1')]);
      const b = booted;

      const { after } = await expectExactUndo(b, () => press(b, 'b1', 'start', 'ArrowDown', { shiftKey: true, ctrlKey: true }));
      const visible = (contentIn(after.saved, 'r1') ?? []).filter(id => id !== 'c0');

      expect(visible).toEqual(['b2', 'b1']);
      expect(parentIn(after.saved, 'b1')).toBe('r1');
    });

    it('G3-6b: Cmd+Shift+Up on the first body line keeps it in the page and leaves no invisible undo step', async () => {
      booted = await bootRow(mode, [comment('c0'), P('b1', 'one', 'r1'), P('b2', 'two', 'r1')]);
      const b = booted;

      await press(b, 'b1', 'start', 'ArrowUp', { shiftKey: true, ctrlKey: true });
      b.editor.module.yjsManager.stopCapturing();

      expect(live(b, 'b1')?.parentId).toBe('r1');
      expect(live(b, 'r1')?.contentIds.filter(id => id !== 'c0')).toEqual(['b1', 'b2']);
      expect(b.editor.history.canUndo(), 'an undo step that changes nothing the user sees').toBe(false);
    });

    it('G3-6c: Cmd+Shift+Down on the last body line keeps it in the page and leaves no invisible undo step', async () => {
      booted = await bootRow(mode, [P('b1', 'one', 'r1'), P('b2', 'two', 'r1'), comment('c1')]);
      const b = booted;

      await press(b, 'b2', 'start', 'ArrowDown', { shiftKey: true, ctrlKey: true });
      b.editor.module.yjsManager.stopCapturing();

      expect(live(b, 'b2')?.parentId).toBe('r1');
      expect(live(b, 'r1')?.contentIds.filter(id => id !== 'c1')).toEqual(['b1', 'b2']);
      expect(b.editor.history.canUndo(), 'an undo step that changes nothing the user sees').toBe(false);
    });

    it('G3-7: selecting every line of the page with Cmd+A then Backspace keeps the comments, one undo', async () => {
      booted = await bootRow(mode, [comment('c0'), P('b1', 'one', 'r1'), P('b2', 'two', 'r1'), comment('c1', 2)]);
      const b = booted;

      const { after } = await expectExactUndo(b, async () => {
        const editable = caretIn(b, 'b1', 'start');
        const range = document.createRange();
        const cmdA = (): boolean => editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', metaKey: true, bubbles: true, cancelable: true }));

        // jsdom has no native select-all: the browser's first press selects the line's text.
        range.selectNodeContents(editable);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);
        cmdA();
        await settle();
        cmdA();
        await settle();
        expect(isSelected(b, 'b1') && isSelected(b, 'b2'), 'Cmd+A twice selects the page lines').toBe(true);
        (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', keyCode: 8, bubbles: true, cancelable: true }));
        await settle();
      });
      const ids = savedIds(after.saved);

      expect(ids).toEqual(expect.arrayContaining(['db', 'r1', 'c0', 'c1', 'out']));
      expect(ids).not.toContain('b1');
      expect(ids).not.toContain('b2');
      expect(parentIn(after.saved, 'c0')).toBe('r1');
      expect(parentIn(after.saved, 'c1')).toBe('r1');
    });

    it('G3-8: duplicating a body line next to a comment puts a visible copy in the page, one undo', async () => {
      booted = await bootRow(mode, [comment('c0'), P('b1', 'one', 'r1'), P('b2', 'two', 'r1'), comment('c1', 2)]);
      const b = booted;

      const { after } = await expectExactUndo(b, () => press(b, 'b2', 'end', 'd', { code: 'KeyD', ctrlKey: true }));
      const content = contentIn(after.saved, 'r1') ?? [];
      const copy = content.find(id => !['c0', 'b1', 'b2', 'c1'].includes(id)) ?? '';

      expect(copy).not.toBe('');
      expect(content.filter(id => id !== 'c0' && id !== 'c1')).toEqual(['b1', 'b2', copy]);
      expect(textIn(after.saved, copy)).toBe('two');
      expect(contentIn(after.saved, 'c1') ?? []).toEqual([]);
    });

    it('G3-10a: Delete on an empty last line before a trailing comment keeps the comment and pulls nothing in', async () => {
      booted = await bootRow(mode, [P('b1', 'one', 'r1'), P('be', '', 'r1'), comment('c1')]);
      const b = booted;

      await expectNoOp(b, () => press(b, 'be', 'end', 'Delete'));

      expect(isSelected(b, 'c1')).toBe(false);
      expect(caretBlock()).toBe('be');
      expect(live(b, 'c1')?.parentId).toBe('r1');
      expect(live(b, 'out')?.parentId).toBeNull();
      expect(textIn((await b.editor.save()).blocks, 'out')).toBe('outside');
    });

    it('G3-10b: Delete on an empty line before a comment and a line removes the empty line and keeps the comment, one undo', async () => {
      booted = await bootRow(mode, [P('b0', 'zero', 'r1'), P('be', '', 'r1'), comment('c1'), P('b3', 'three', 'r1')]);
      const b = booted;

      await expectExactUndo(b, () => press(b, 'be', 'end', 'Delete'));
      await press(b, 'be', 'end', 'Delete');

      expect(liveTree(b)).toEqual(['db@root', 'r1@db', 'b0@r1', 'c1@r1', 'b3@r1', 'out@root']);
      expect(isSelected(b, 'c1')).toBe(false);
      expect(caretBlock()).toBe('b3');
    });

    // Current behaviour (question G3-10c): an empty first line of any container stays on Delete,
    // with or without the comment. keyboardNavigation.handleDelete returns early when it has no previous sibling.
    it('G3-10c: Delete on an empty FIRST body line before a comment and a line changes nothing (current behaviour)', async () => {
      booted = await bootRow(mode, [P('be', '', 'r1'), comment('c1'), P('b3', 'three', 'r1')]);
      const b = booted;

      await expectNoOp(b, () => press(b, 'be', 'end', 'Delete'));
      expect(isSelected(b, 'c1')).toBe(false);
      expect(caretBlock()).toBe('be');
    });

    it('G3-12: after a peer adds a comment at the end, Enter on the last line makes a visible line in the page; undo leaves the peer comment', async () => {
      booted = await bootRow(mode, [P('b1', 'one', 'r1'), P('b2', 'two', 'r1')]);
      const b = booted;
      const yjs = rich(b).module.yjsManager;
      const peer = new DocumentStore(new YBlockSerializer());

      peers.push(peer);
      peer.applyRemoteUpdate(yjs.encodeStateAsUpdate(peer.getStateVector()));
      caretIn(b, 'b2', 'end');
      peer.addBlockAt({ id: 'pc', type: 'database-comment', data: { text: 'peer comment', createdAt: 5 } }, { parentId: 'r1', afterId: 'b2' });
      yjs.applyRemoteUpdate(peer.encodeStateAsUpdate(yjs.getStateVector()), 'peer');
      await settle();
      yjs.stopCapturing();
      expect(live(b, 'pc')?.parentId).toBe('r1');

      const { before } = await expectExactUndo(b, async () => {
        await press(b, 'b2', 'end', 'Enter');
        const fresh = rich(b).module.blockManager.blocks.find(block => !['db', 'r1', 'b1', 'b2', 'pc', 'out'].includes(block.id))?.id ?? '';

        expect(fresh, 'Enter made no line').not.toBe('');
        expect(live(b, fresh)?.parentId).toBe('r1');
        expect(concealed(b, fresh), 'the new line is hidden').toBe(false);
        expect(caretBlock()).toBe(fresh);
      });

      expect(parentIn(before.saved, 'pc')).toBe('r1');
      expect(live(b, 'pc')?.parentId).toBe('r1');
    });

    it('G3-13: an edit made in the peek undoes and redoes exactly after the peek is closed', async () => {
      booted = await bootRow(mode, [P('b1', 'one', 'r1'), comment('c0'), P('b2', 'two', 'r1')]);
      const b = booted;
      const before = await snapshot(b.editor, b.root);

      await press(b, 'b2', 'start', 'Backspace');
      b.editor.module.yjsManager.stopCapturing();
      const after = await snapshot(b.editor, b.root);

      expect(textIn(after.saved, 'b1')).toBe('onetwo');
      if (mode === 'center') {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      } else {
        drawer()?.querySelector<HTMLElement>('[data-blok-database-drawer-close]')?.click();
      }
      await settle();
      expect(drawer()?.hasAttribute('data-open') ?? false, 'the peek closed').toBe(false);

      b.editor.history.undo();
      await settle();
      const undone: Snapshot = await snapshot(b.editor, b.root);

      expect(undone.saved).toEqual(before.saved);
      expect(undone.model).toEqual(before.model);
      expect(b.editor.history.canUndo()).toBe(false);

      b.editor.history.redo();
      await settle();
      const redone = await snapshot(b.editor, b.root);

      expect(redone.saved).toEqual(after.saved);
      expect(redone.model).toEqual(after.model);
    });
  });

  describe('row page in center peek (a modal dialog)', () => {
    it.each(['ArrowDown', 'ArrowRight'])('G3-5d-center: %s at the end of the last body line keeps the caret in the dialog', async (key) => {
      // A full page left `#r1?full` in the URL, which reopens the row as a full page.
      history.replaceState(null, '', window.location.pathname);
      booted = await bootRow('center', [P('b1', 'one', 'r1'), P('b2', 'two', 'r1'), comment('c1')]);
      const b = booted;
      const before = await snapshot(b.editor, b.root);

      await press(b, 'b2', 'end', key);

      expect(caretBlock(), 'the caret left the dialog for the line behind it').not.toBe('out');
      expect(caretBlock()).not.toBe('c1');
      expect((await snapshot(b.editor, b.root)).saved, 'the key added a line').toEqual(before.saved);
    });
  });

  describe('API insert next to a comment', () => {
    it('G3-11: inserting at the index after a trailing comment never lands under the comment or hidden', async () => {
      booted = await bootRow('side', [P('b1', 'one', 'r1'), comment('c1')]);
      const b = booted;
      const index = Number(api(b).getBlockIndex('c1')) + 1;

      const { after } = await expectExactUndo(b, () => {
        api(b).insert('paragraph', { text: 'api' }, undefined, index);
      });
      const added = savedIds(after.saved).find(id => !['db', 'r1', 'b1', 'c1', 'out'].includes(id)) ?? '';

      expect(added).not.toBe('');
      expect(parentIn(after.saved, added)).not.toBe('c1');
      b.editor.history.redo();
      await settle();
      expect(concealed(b, added)).toBe(false);
    });
  });

  const PAGE = (id: string, parent?: string): OutputBlockData =>
    ({ id, type: 'page', data: { pageId: `pg-${id}` }, ...(parent === undefined ? {} : { parent }) });
  const PAGE_LINK = (id: string, parent?: string): OutputBlockData =>
    ({ id, type: 'page-link', data: { pageId: `pl-${id}` }, ...(parent === undefined ? {} : { parent }) });
  const TOC = (id: string, parent?: string): OutputBlockData =>
    ({ id, type: 'toc', data: {}, ...(parent === undefined ? {} : { parent }) });

  const LEAVES = [['page', PAGE, '14'], ['page-link', PAGE_LINK, '15'], ['toc', TOC, '16']] as const;

  describe.each(LEAVES)('after a %s', (name, make, n) => {
    it(`G3-${n}: Tab on the line after a ${name} changes nothing and does not jump over it`, async () => {
      booted = await bootExact([P('a', 'above'), make('z'), P('x', 'line')]);
      const b = booted;

      await expectNoOp(b, () => press(b, 'x', 'end', 'Tab'));
      expect(live(b, 'x')?.parentId).toBeNull();
      expect(live(b, 'z')?.contentIds).toEqual([]);
    });
  });

  describe('Backspace after a page block', () => {
    it('G3-17a: Backspace on a line with nested children after a page selects the page and changes nothing', async () => {
      booted = await bootExact([PAGE('z'), { ...P('x', 'tail'), content: ['m'] }, P('m', 'milk', 'x')]);
      const b = booted;

      await expectNoOp(b, () => press(b, 'x', 'start', 'Backspace'));
      expect(live(b, 'm')?.parentId).toBe('x');
      expect(isSelected(b, 'z')).toBe(true);
    });

    // Same as after a divider: the empty line keeps its children and stays.
    it('G3-17b: Backspace on an empty line with children after a page selects the page; the children never go under it', async () => {
      booted = await bootExact([PAGE('z'), { ...P('x', ''), content: ['m'] }, P('m', 'milk', 'x'), P('after', 'after')]);
      const b = booted;

      await expectNoOp(b, () => press(b, 'x', 'start', 'Backspace'));
      expect(live(b, 'm')?.parentId).toBe('x');
      expect(live(b, 'z')?.contentIds).toEqual([]);
      expect(isSelected(b, 'z')).toBe(true);
    });
  });

  // The toolbox replaces an empty line with blocks.insert(tool, data, undefined, index, undefined, true, …, 'user').
  describe.each([['page', '18'], ['page-link', '19'], ['toc', '20']] as const)('replacing an empty line with children by a %s', (tool, n) => {
    it(`G3-${n}a: the children stay, not under the ${tool}, one undo`, async () => {
      booted = await bootExact([P('a', 'above'), { ...P('x', ''), content: ['m'] }, P('m', 'milk', 'x'), P('after', 'after')]);
      const b = booted;
      const index = Number(api(b).getBlockIndex('x'));
      const data = tool === 'page-link' ? { pageId: 'pl-new' } : undefined;

      const { after } = await expectExactUndo(b, () => {
        api(b).insert(tool, data, undefined, index, undefined, true, undefined, undefined, 'user');
      });
      const added = savedIds(after.saved).find(id => !['a', 'x', 'm', 'after'].includes(id)) ?? '';

      expect(typeIn(after.saved, added)).toBe(tool);
      expect(savedIds(after.saved)).toContain('m');
      expect(contentIn(after.saved, added) ?? [], `the children went under the ${tool}`).toEqual([]);
      expect(parentIn(after.saved, 'm')).toBeUndefined();
    });

    it(`G3-${n}b: converting a line with children into a ${tool} is refused and changes nothing`, async () => {
      booted = await bootExact([P('a', 'above'), { ...P('x', 'text'), content: ['m'] }, P('m', 'milk', 'x')]);
      const b = booted;

      await expectNoOp(b, async () => {
        await expect(api(b).convert('x', tool)).rejects.toThrow();
        await settle();
      });
    });
  });

  describe('paste', () => {
    // A pasted page stays a page only while this document already shows that page.
    it('G3-22: pasting Blok data whose line has a page parent keeps the line, not under the page', async () => {
      booted = await bootExact([{ id: 'live', type: 'page', data: { pageId: 'pg-pp' } }, P('x', '')]);
      const b = booted;

      const { after } = await expectExactUndo(b, async () => {
        caretIn(b, 'x', 'end');
        await rich(b).module.paste.processDataTransfer({
          getData: (type: string) => (type === 'application/x-blok'
            ? JSON.stringify([
              { id: 'pp', tool: 'page', data: { pageId: 'pg-pp' }, content: ['k'] },
              { id: 'k', tool: 'paragraph', data: { text: 'kid' }, parent: 'pp' },
            ])
            : ''),
          types: ['application/x-blok'],
          files: [] as unknown as FileList,
        } as unknown as DataTransfer);
        await settle();
      });
      const pageId = savedIds(after.saved).find(id => id !== 'live' && typeIn(after.saved, id) === 'page') ?? '';
      const kid = savedIds(after.saved).find(id => textIn(after.saved, id) === 'kid') ?? '';

      expect(pageId).not.toBe('');
      expect(kid, 'the pasted line was lost').not.toBe('');
      expect(contentIn(after.saved, pageId) ?? []).toEqual([]);
      expect(parentIn(after.saved, kid)).not.toBe(pageId);
    });
  });

  describe('page title', () => {
    it('G3-23: a page block has no editable title in the document, so Enter has nothing to act on', async () => {
      booted = await bootExact([PAGE('z'), P('x', 'line')]);
      const b = booted;

      expect(holderOf(b.root, 'z').querySelectorAll('[contenteditable="true"]')).toHaveLength(0);
    });
  });
});
