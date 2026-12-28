/**
 * A tab looks for its blocks only when it is told that it got its first one or
 * lost its last one. A way of moving blocks that does not tell it leaves the
 * hint of an empty tab wrong.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../../types';
import { DocumentStore } from '../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../src/components/modules/yjs/serializer';
import { bootExact, P, settle, type Booted } from '../../undo-audit/helpers/exactness';

interface Blocks {
  insertAt: (type: string, data: Record<string, unknown>, options: { id: string; parentId: string; position: 'end' }) => unknown;
  setBlockParent: (id: string, parent: string | null) => void;
  transact: (fn: () => void) => void;
  delete: (index: number) => Promise<void>;
  getBlockIndex: (id: string) => number;
  render: (data: { blocks: OutputBlockData[] }) => Promise<void>;
}

interface Peer {
  encodeStateAsUpdate: () => Uint8Array;
  applyRemoteUpdate: (update: Uint8Array) => void;
}

const state: { booted: Booted | null } = { booted: null };

/** Tab `t1` with one block or none, tab `t2` with two, and a block outside. */
const doc = (isFull: boolean): OutputBlockData[] => [
  { id: 'tabs', type: 'tabs', data: {}, content: ['t1', 't2'] },
  { id: 't1', type: 'tab', data: { title: 'One' }, parent: 'tabs', content: isFull ? ['a'] : [] },
  ...(isFull ? [P('a', 'a', 't1')] : []),
  { id: 't2', type: 'tab', data: { title: 'Two' }, parent: 'tabs', content: ['b', 'c'] },
  P('b', 'b', 't2'),
  P('c', 'c', 't2'),
  P('out', 'out'),
];

const showsHint = ({ root }: Booted): boolean =>
  root.querySelector('[data-blok-id="t1"] [data-blok-tab-empty]')?.classList.contains('hidden') === false;

const blocksOf = ({ editor }: Booted): Blocks => editor.blocks as unknown as Blocks;

const insert = (booted: Booted): void => {
  blocksOf(booted).insertAt('paragraph', { text: 'n' }, { id: 'n', parentId: 't1', position: 'end' });
};

const remove = (booted: Booted, id = 'a'): Promise<void> => blocksOf(booted).delete(blocksOf(booted).getBlockIndex(id));

/** Ends the undo step, so that the next undo takes back only what came after. */
const endStep = async ({ editor }: Booted): Promise<void> => {
  await settle();
  editor.module.yjsManager.stopCapturing();
};

const byPeer = ({ editor }: Booted, change: (peer: DocumentStore) => void): void => {
  const mine = editor.module.yjsManager as unknown as Peer;
  const peer = new DocumentStore(new YBlockSerializer());

  peer.applyRemoteUpdate(mine.encodeStateAsUpdate());
  change(peer);
  mine.applyRemoteUpdate(peer.encodeStateAsUpdate());
};

type Way = [name: string, act: (booted: Booted) => void | Promise<void>];

const GETS_ITS_FIRST: Way[] = [
  ['an insert', insert],
  ['an insert in a transaction', (booted) => blocksOf(booted).transact(() => insert(booted))],
  ['a block from outside', (booted) => blocksOf(booted).setBlockParent('out', 't1')],
  ['a block from another tab', (booted) => blocksOf(booted).setBlockParent('b', 't1')],
  ['the redo of an insert', async (booted) => {
    insert(booted);
    await endStep(booted);
    booted.editor.history.undo();
    await settle();
    expect(showsHint(booted)).toBe(true);
    booted.editor.history.redo();
  }],
  ['another person\'s new block', (booted) => byPeer(booted, (peer) => {
    peer.addBlockAt({ id: 'n', type: 'paragraph', data: { text: 'n' } }, { parentId: 't1', afterId: null });
  })],
  ['another person\'s move', (booted) => byPeer(booted, (peer) => peer.applyPlacement('out', { parentId: 't1', afterId: null }, 'local'))],
  ['a render of other data', (booted) => blocksOf(booted).render({ blocks: doc(true) })],
];

const LOSES_ITS_LAST: Way[] = [
  ['a delete', (booted) => remove(booted)],
  ['a delete in a transaction', (booted) => blocksOf(booted).transact(() => void remove(booted))],
  ['a move out', (booted) => blocksOf(booted).setBlockParent('a', null)],
  ['a move to another tab', (booted) => blocksOf(booted).setBlockParent('a', 't2')],
  ['the redo of a delete', async (booted) => {
    await remove(booted);
    await endStep(booted);
    booted.editor.history.undo();
    await settle();
    expect(showsHint(booted)).toBe(false);
    booted.editor.history.redo();
  }],
  ['another person\'s delete', (booted) => byPeer(booted, (peer) => peer.removeBlock('a'))],
  ['another person\'s move', (booted) => byPeer(booted, (peer) => peer.applyPlacement('a', { parentId: null, afterId: null }, 'local'))],
  ['a render of other data', (booted) => blocksOf(booted).render({ blocks: doc(false) })],
];

describe('the hint of an empty tab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await state.booted?.destroy();
    state.booted = null;
  });

  const boot = async (isFull: boolean): Promise<Booted> => {
    const booted = await bootExact(doc(isFull));

    state.booted = booted;
    await endStep(booted);
    expect(showsHint(booted)).toBe(!isFull);

    return booted;
  };

  it.each(GETS_ITS_FIRST)('goes with its first block: %s', async (_name, act) => {
    const booted = await boot(false);

    await act(booted);
    await settle();

    expect(booted.editor.module.blockManager.getBlockById('t1')?.contentIds).toHaveLength(1);
    expect(showsHint(booted)).toBe(false);
  });

  it.each(LOSES_ITS_LAST)('comes back after its last block: %s', async (_name, act) => {
    const booted = await boot(true);

    await act(booted);
    await settle();

    expect(booted.editor.module.blockManager.getBlockById('t1')?.contentIds).toHaveLength(0);
    expect(showsHint(booted)).toBe(true);
  });
});
