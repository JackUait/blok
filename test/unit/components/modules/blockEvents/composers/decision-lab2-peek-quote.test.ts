import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DatabaseComment } from '../../../../../../src/tools';
import { DocumentStore } from '../../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../../src/components/modules/yjs/serializer';
import type { OutputBlockData } from '../../../../../../types';
import {
  ALL_TOOLS, bootExact, expectExactUndo, holderOf, P, settle, snapshot, type Booted,
} from '../../../../undo-audit/helpers/exactness';

/**
 * Lab 2 cards 15, 16, 18 and 19 (user answers, 2026-12-12):
 * 15 ArrowDown on the last line of a side peek keeps the caret in the panel;
 * 16 a quote's nested lines sit inside the quote, and Turn into Code keeps them nested;
 * 18/19 a peer deleting the open row or switching the view leaves the panel open.
 */

if (typeof document.elementFromPoint !== 'function') {
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
}

type Saved = OutputBlockData & { parent?: string; content?: string[] };

interface Rich {
  blocks: Record<string, (...args: unknown[]) => unknown>;
  module: {
    blockManager: { setCurrentBlockByChildNode: (node: Node) => unknown };
    yjsManager: {
      applyRemoteUpdate: (update: Uint8Array, origin?: unknown) => void;
      encodeStateAsUpdate: (sv?: Uint8Array) => Uint8Array;
      getStateVector: () => Uint8Array;
      stopCapturing: () => void;
      toJSON: () => OutputBlockData[];
    };
  };
}

const rich = (b: Booted): Rich => b.editor as unknown as Rich;

const ownEditable = (root: HTMLElement, id: string): HTMLElement => {
  const holder = holderOf(root, id);
  const editable = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .find(element => element.closest('[data-blok-id]') === holder);

  if (editable === undefined) {
    throw new Error(`no editable of its own in ${id}`);
  }

  return editable;
};

// Core's keydown switch reads keyCode.
const KEY_CODES: Record<string, number> = { Enter: 13, Delete: 46, ArrowRight: 39, ArrowDown: 40 };

const pressAtEnd = async (b: Booted, id: string, key: string): Promise<void> => {
  const editable = ownEditable(b.root, id);
  const range = document.createRange();

  editable.focus();
  range.selectNodeContents(editable);
  range.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  // jsdom fires no selectionchange; a real click sets the current block.
  rich(b).module.blockManager.setCurrentBlockByChildNode(editable);
  editable.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, keyCode: KEY_CODES[key], bubbles: true, cancelable: true }));
  await settle();
};

const caretBlock = (): string | null => {
  const anchor = window.getSelection()?.anchorNode ?? null;
  const element = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

  return element?.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null;
};

const savedBlock = (saved: unknown[], id: string): Saved | undefined => (saved as Saved[]).find(block => block.id === id);

const drawer = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-blok-database-drawer]');

type Mode = 'side' | 'center' | 'full';

const comment = (id: string): OutputBlockData =>
  ({ id, type: 'database-comment', parent: 'r1', data: { text: `comment ${id}`, createdAt: 1 } });

const rowPage = (mode: Mode, body: OutputBlockData[]): OutputBlockData[] => [
  {
    id: 'db',
    type: 'database',
    data: {
      title: 'Tasks',
      schema: [{ id: 't', name: 'Name', type: 'title', position: 'a0' }],
      views: [
        { id: 'v', name: 'Table', type: 'table', position: 'a0', sorts: [], filters: [], visibleProperties: ['t'], openPagesIn: mode },
        { id: 'v2', name: 'Board', type: 'board', position: 'a1', sorts: [], filters: [], visibleProperties: ['t'], openPagesIn: mode },
      ],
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

const TOOLS = { tools: { ...ALL_TOOLS, 'database-comment': DatabaseComment } };

const QUOTE_WITH_KIDS: OutputBlockData[] = [
  P('a', 'above'),
  { id: 'q', type: 'quote', data: { text: 'Quote text' }, content: ['q1', 'q2'] },
  P('q1', 'first nested', 'q'),
  P('q2', 'second nested', 'q'),
  P('z', 'below'),
];

describe('lab 2: side peek ArrowDown, quote children, peers under an open peek', { timeout: 30_000 }, () => {
  let booted: Booted | undefined;
  const peers: DocumentStore[] = [];

  const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
    booted = await bootExact(blocks, TOOLS);

    return booted;
  };

  const openRow = async (b: Booted, mode: Mode): Promise<void> => {
    b.root.querySelector<HTMLElement>('[data-row-id="r1"] [data-blok-database-table-open]')?.click();
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    expect(drawer()?.getAttribute('data-peek-mode'), 'the row opened in the asked mode').toBe(mode);
  };

  const withPeer = (b: Booted): { peer: DocumentStore; push: () => Promise<void> } => {
    const peer = new DocumentStore(new YBlockSerializer());
    const yjs = rich(b).module.yjsManager;

    peers.push(peer);
    peer.applyRemoteUpdate(yjs.encodeStateAsUpdate(peer.getStateVector()));

    return {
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
    history.replaceState(null, '', window.location.pathname);
    vi.restoreAllMocks();
  });

  describe('card 15: side peek', () => {
    it.each(['ArrowDown', 'ArrowRight'])('%s at the end of the last body line keeps the caret on that line', async (key) => {
      const b = await boot(rowPage('side', [P('b1', 'one', 'r1'), P('b2', 'two', 'r1'), comment('c1')]));

      await openRow(b, 'side');
      const before = await snapshot(b.editor, b.root);

      await pressAtEnd(b, 'b2', key);
      b.editor.module.yjsManager.stopCapturing();

      expect(caretBlock(), 'the caret left the side peek for the line beside it').toBe('b2');
      expect((await snapshot(b.editor, b.root)).saved, 'the key changed the document').toEqual(before.saved);
      expect(b.editor.history.canUndo()).toBe(false);
    });
  });

  describe('cards 18 and 19: a peer acts under my open side peek', () => {
    // The lab offered "stays open, as now", but the database closes the page of a row that is gone
    // (database index.ts, the open row sync). Pinned as it is until the user decides again.
    it('card 18 (actual, conflicts with the lab answer): a peer deletes the row whose page I have open; the panel closes, nothing to undo', async () => {
      const b = await boot(rowPage('side', [P('b1', 'first', 'r1')]));
      const { peer, push } = withPeer(b);

      await openRow(b, 'side');
      peer.transact(() => {
        peer.removeBlock('b1');
        peer.removeBlock('r1');
      }, 'local');
      await push();

      expect(rich(b).module.yjsManager.toJSON().map(block => block.id)).not.toContain('r1');
      expect(drawer()?.hasAttribute('data-open') ?? false, 'the panel of a deleted row stayed open').toBe(false);
      expect(b.editor.history.canUndo()).toBe(false);
    });

    it('card 19 (keep): a peer switches the database view; the panel stays open with its text', async () => {
      const b = await boot(rowPage('side', [P('b1', 'first', 'r1')]));
      const { peer, push } = withPeer(b);

      await openRow(b, 'side');
      peer.updateBlockData('db', 'activeViewId', 'v2');
      await push();

      expect(drawer()?.hasAttribute('data-open'), 'the panel closed').toBe(true);
      expect(drawer()?.contains(holderOf(b.root, 'b1')), 'the line left the panel').toBe(true);
      expect(ownEditable(b.root, 'b1').textContent).toBe('first');
      expect(b.editor.history.canUndo()).toBe(false);
    });
  });

  describe('card 16: a quote with nested lines', () => {
    it('its nested lines sit inside the quote, after its text', async () => {
      const b = await boot(QUOTE_WITH_KIDS);
      const quote = holderOf(b.root, 'q');
      const text = ownEditable(b.root, 'q');

      for (const id of ['q1', 'q2']) {
        const kid = holderOf(b.root, id);

        expect(quote.contains(kid), `${id} sits outside the quote`).toBe(true);
        expect(text.compareDocumentPosition(kid) & Node.DOCUMENT_POSITION_FOLLOWING, `${id} comes before the quote text`).toBeTruthy();
      }
      expect(quote.contains(holderOf(b.root, 'z'))).toBe(false);
    });

    it('saves the same data as before', async () => {
      const b = await boot(QUOTE_WITH_KIDS);
      const saved = (await b.editor.save()).blocks;

      expect(savedBlock(saved, 'q')?.data).toEqual({ text: [{ text: 'Quote text' }], size: 'default' });
      expect(savedBlock(saved, 'q')?.content).toEqual(['q1', 'q2']);
      expect(savedBlock(saved, 'q1')?.parent).toBe('q');
      expect(savedBlock(saved, 'q2')?.parent).toBe('q');
    });

    it('a line nested under a quote with Tab moves inside the quote', async () => {
      const b = await boot([{ id: 'q', type: 'quote', data: { text: 'Quote text' } }, P('x', 'line')]);

      await expectExactUndo(b, async () => {
        ownEditable(b.root, 'x').focus();
        rich(b).module.blockManager.setCurrentBlockByChildNode(ownEditable(b.root, 'x'));
        ownEditable(b.root, 'x').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', keyCode: 9, bubbles: true, cancelable: true }));
        await settle();
      });
      b.editor.history.redo();
      await settle();

      expect(savedBlock((await b.editor.save()).blocks, 'x')?.parent).toBe('q');
      expect(holderOf(b.root, 'q').contains(holderOf(b.root, 'x')), 'the nested line sits outside the quote').toBe(true);
    });

    // The slot must not make the quote's keys those of a toggle or callout.
    it('Enter at the end of the quote text still puts the new line first in the quote', async () => {
      const b = await boot(QUOTE_WITH_KIDS);

      const { after } = await expectExactUndo(b, () => pressAtEnd(b, 'q', 'Enter'));
      const kids = savedBlock(after.saved, 'q')?.content ?? [];

      expect(kids.slice(1)).toEqual(['q1', 'q2']);
      b.editor.history.redo();
      await settle();
      expect(holderOf(b.root, 'q').contains(holderOf(b.root, kids[0])), 'the new line sits outside the quote').toBe(true);
    });

    it('Delete at the end of the quote text still joins its first nested line', async () => {
      const b = await boot(QUOTE_WITH_KIDS);

      const { after } = await expectExactUndo(b, () => pressAtEnd(b, 'q', 'Delete'));

      expect(savedBlock(after.saved, 'q')?.content).toEqual(['q2']);
      expect(JSON.stringify(savedBlock(after.saved, 'q')?.data)).toContain('first nested');
    });

    it('Delete at the end of the last nested line still joins the line below the quote', async () => {
      const b = await boot(QUOTE_WITH_KIDS);

      const { after } = await expectExactUndo(b, () => pressAtEnd(b, 'q2', 'Delete'));

      expect(savedBlock(after.saved, 'z')).toBeUndefined();
      expect(JSON.stringify(savedBlock(after.saved, 'q2')?.data)).toContain('second nestedbelow');
    });

    it('Turn into Code keeps the nested lines nested, visible, and undoes exactly', async () => {
      const b = await boot(QUOTE_WITH_KIDS);

      const { after } = await expectExactUndo(b, async () => {
        await rich(b).blocks.convert('q', 'code');
      });
      const code = (after.saved as Saved[]).find(block => block.type === 'code');

      expect(code?.content).toEqual(['q1', 'q2']);
      expect(savedBlock(after.saved, 'q1')?.parent).toBe(code?.id);
      b.editor.history.redo();
      await settle();
      for (const id of ['q1', 'q2']) {
        expect(holderOf(b.root, id).isConnected, `${id} lost its holder`).toBe(true);
        expect(holderOf(b.root, id).closest('.hidden'), `${id} is hidden`).toBeNull();
      }
    });
  });
});
