import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import type { Block } from '../../../src/components/block';
import type { Blok } from '../../../types';
import { createBlocksApiForEditor } from '../../../src/components/utils/blocks-api';
import { bootExact, expectExactUndo, holderOf, P, settle, type Booted } from './helpers/exactness';

/**
 * Undo exactness for list items nested under another list item. Their depth
 * comes from the parent, so every move, merge, delete and replay must leave
 * the marker, the saved depth and the document in step.
 */

type Fn = (...a: unknown[]) => unknown;
type AnyRecord = Record<string, unknown>;

interface Modules {
  blockManager: {
    currentBlock: Block | undefined;
    getBlockById: (id: string) => Block | undefined;
    mergeBlocks: (target: Block, source: Block) => Promise<void>;
  };
  yjsManager: { beginGesture: (kind: string) => void };
}

interface AgentTurn {
  execute: (input: { commands: Array<{ name: string; args: AnyRecord }> }) => Promise<{ ok: boolean }>;
  end: () => void;
}

const mod = (b: Booted): Modules => b.editor.module as unknown as Modules;
const api = (b: Booted): Record<string, Fn> => b.editor.blocks as unknown as Record<string, Fn>;
const call = async (b: Booted, method: string, ...args: unknown[]): Promise<unknown> => await api(b)[method](...args);

const blockOf = (b: Booted, id: string): Block => {
  const found = mod(b).blockManager.getBlockById(id);

  if (found === undefined) {
    throw new Error(`no block ${id}`);
  }

  return found;
};

/** The block's own first editable, not one of a nested child. */
const editableOf = (b: Booted, id: string): HTMLElement => {
  const holder = holderOf(b.root, id);
  const own = Array.from(holder.querySelectorAll<HTMLElement>('[contenteditable="true"]'))
    .find(el => el.closest('[data-blok-id]') === holder);

  if (own === undefined) {
    throw new Error(`no editable in ${id}`);
  }

  return own;
};

/** Collapsed caret at `offset` characters into `el`. */
const placeCaret = (el: HTMLElement, offset: number): void => {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const first = walker.nextNode();
  const range = document.createRange();

  if (first instanceof Text) {
    range.setStart(first, Math.min(offset, first.length));
  } else {
    range.setStart(el, 0);
  }
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
};

/** A key the way a user presses it with the caret in block `id`. */
const press = async (b: Booted, id: string, offset: number, init: KeyboardEventInit = {}): Promise<void> => {
  const el = editableOf(b, id);

  mod(b).blockManager.currentBlock = blockOf(b, id);
  el.focus();
  placeCaret(el, offset);
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true, ...init }));
  // List key handlers are async.
  await settle();
  await settle();
};

const isMac = (): boolean => /Mac/i.test(navigator.platform) || /Mac/i.test(navigator.userAgent);
const MOD: KeyboardEventInit = isMac() ? { metaKey: true } : { ctrlKey: true };

const L = (id: string, text: string, extra: AnyRecord = {}, parent?: string, content?: string[]): OutputBlockData =>
  ({
    id,
    type: 'list',
    data: { text, style: 'unordered', ...extra },
    ...(parent === undefined ? {} : { parent }),
    ...(content === undefined ? {} : { content }),
  });

type SavedBlock = { id: string; parent?: string; data: AnyRecord };
const byId = (blocks: unknown[], id: string): SavedBlock | undefined => (blocks as SavedBlock[]).find(x => x.id === id);

/** A list item with two nested items, with or without the depth save() writes for them. */
const nestedPair = (storeDepth: boolean): OutputBlockData[] => {
  const depth = storeDepth ? { depth: 1 } : {};

  return [
    L('box', 'item', {}, undefined, ['c1', 'c2']),
    L('c1', 'first', depth, 'box'),
    L('c2', 'second', depth, 'box'),
    P('out', 'outside'),
  ];
};

describe('undo exactness: list items nested under a list item', () => {
  let booted: Booted | undefined;

  const boot = async (blocks: OutputBlockData[]): Promise<Booted> => {
    booted = await bootExact(structuredClone(blocks));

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

  it('API-23 moveTo a nested list item out to the root (list-nested)', async () => {
    const b = await boot([
      L('l1', 'Level one', {}, undefined, ['l2']),
      L('l2', 'Level two', { depth: 1 }, 'l1'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, async () => {
      await call(b, 'moveTo', 'l2', { parentId: null, position: 'end' });
    });

    expect(byId(after.saved, 'l2')?.data.depth).toBeUndefined();
  });

  it('LIST2 moveTo a nested list item with its own child out to the root (list-nested)', async () => {
    const b = await boot([
      L('box', 'item', {}, undefined, ['c1']),
      L('c1', 'child', {}, 'box', ['g']),
      L('g', 'grandchild', {}, 'c1'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, async () => {
      await call(b, 'moveTo', 'c1', { parentId: null, position: 'end' });
    });

    expect(byId(after.saved, 'g')?.parent).toBe('c1');
  });

  it('LIST2 useBlocks.unnest of a nested list item with its own child (list-nested)', async () => {
    const b = await boot([
      L('box', 'item', {}, undefined, ['c1']),
      L('c1', 'child', {}, 'box', ['g']),
      L('g', 'grandchild', {}, 'c1'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, () => {
      createBlocksApiForEditor(b.editor as unknown as Blok).unnest('c1');
    });

    expect(byId(after.saved, 'g')?.parent).toBe('c1');
  });

  for (const storeDepth of [true, false]) {
    const label = storeDepth ? 'list-nested' : 'list-nested, loaded without depth';

    it(`API-91 useBlocks.unnest (${label})`, async () => {
      const b = await boot(nestedPair(storeDepth));
      const { after } = await expectExactUndo(b, () => {
        createBlocksApiForEditor(b.editor as unknown as Blok).unnest('c1');
      });

      expect(byId(after.saved, 'c1')?.data.depth).toBeUndefined();
    });
  }

  it('API-63 agent text.insert (list-nested, loaded without depth)', async () => {
    const b = await boot([L('l0', 'parent', {}, undefined, ['c1']), L('c1', 'first', {}, 'l0'), P('out', 'outside')]);

    await expectExactUndo(b, async () => {
      const agent = (b.editor as unknown as { agent: { begin: (o: AnyRecord) => AgentTurn } }).agent;
      const turn = agent.begin({ agent: { id: 'bot', name: 'Bot' } });
      const result = await turn.execute({ commands: [{ name: 'text.insert', args: { id: 'c1', at: 0, text: 'pre ' } }] });

      turn.end();
      expect(result.ok, `agent refused: ${JSON.stringify(result)}`).toBe(true);
    });
  });

  it('CORE-29 delete container promoting children: nested list', async () => {
    const b = await boot(nestedPair(false));
    const { after } = await expectExactUndo(b, async () => {
      await call(b, 'delete', await call(b, 'getBlockIndex', 'box'));
    });

    expect(byId(after.saved, 'box')).toBeUndefined();
  });

  it('CORE-59 merge a block that has nested children (list-nested)', async () => {
    const b = await boot([
      L('a', 'Alpha'),
      L('b', 'Beta', {}, undefined, ['k']),
      L('k', 'kid', {}, 'b'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, async () => {
      mod(b).yjsManager.beginGesture('discrete');
      await mod(b).blockManager.mergeBlocks(blockOf(b, 'a'), blockOf(b, 'b'));
    });

    expect(byId(after.saved, 'k')?.parent).toBe('a');
  });

  it('KB-25 Enter in the middle of a Tab-nested list item splits it (list-nested)', async () => {
    const b = await boot([
      L('l0', 'Parent', { style: 'ordered' }, undefined, ['l1', 'l2', 'l3']),
      L('l1', 'A', { style: 'ordered' }, 'l0'),
      L('l2', 'BC', { style: 'ordered' }, 'l0'),
      L('l3', 'D', { style: 'ordered' }, 'l0'),
      P('out', 'outside'),
    ]);
    const { before, after } = await expectExactUndo(b, () => press(b, 'l2', 1));

    expect(after.model.blocks.length).toBe(before.model.blocks.length + 1);
  });

  it('KB-28 Enter on an empty Tab-nested list item outdents it (list-nested)', async () => {
    const b = await boot([
      L('a', 'A', {}, undefined, ['b']),
      L('b', '', { depth: 1 }, 'a'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, () => press(b, 'b', 0));

    expect(byId(after.saved, 'b')?.parent).toBeUndefined();
  });

  it('KB-30 Cmd/Ctrl+Enter in a to-do toggles its checkbox (list-nested)', async () => {
    const b = await boot([
      L('box', 'Item', {}, undefined, ['t1']),
      L('t1', 'Task', { style: 'checklist', checked: false }, 'box'),
      P('out', 'outside'),
    ]);
    const { after } = await expectExactUndo(b, () => press(b, 't1', 2, MOD));

    expect(byId(after.saved, 't1')?.data.checked).toBe(true);
  });
});
