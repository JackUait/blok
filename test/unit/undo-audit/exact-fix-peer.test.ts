import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { DocumentStore } from '../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../src/components/modules/yjs/serializer';
import { bootExact, expectExactUndo, P, settle, sleep, type Booted } from './helpers/exactness';

/**
 * A document seeded by another client: the first local edit must undo to the
 * exact seeded document, and one block that fails to render must not drop
 * the rest of the peer's batch.
 */

interface Rich {
  blocks: Record<string, (...args: unknown[]) => unknown>;
  module: {
    yjsManager: {
      applyRemoteUpdate: (update: Uint8Array, origin?: unknown) => void;
      encodeStateAsUpdate: (sv?: Uint8Array) => Uint8Array;
      getStateVector: () => Uint8Array;
      stopCapturing: () => void;
      addBlock: (block: OutputBlockData, index?: number) => unknown;
    };
    collaboration?: Record<string, unknown>;
  };
}

const rich = (b: Booted): Rich => b.editor as unknown as Rich;

const pushPeer = async (b: Booted, peer: DocumentStore): Promise<void> => {
  const yjs = rich(b).module.yjsManager;

  yjs.applyRemoteUpdate(peer.encodeStateAsUpdate(yjs.getStateVector()), 'peer');
  await settle();
};
const pullPeer = (b: Booted, peer: DocumentStore): void => {
  peer.applyRemoteUpdate(rich(b).module.yjsManager.encodeStateAsUpdate(peer.getStateVector()));
};

/** The peer renames c1 and, in the same task, the user here ticks its box. */
const checkWhilePeerRewrites = async (b: Booted, peer: DocumentStore): Promise<void> => {
  const yjs = rich(b).module.yjsManager;

  peer.updateBlockData('c1', 'text', 'task two');
  yjs.applyRemoteUpdate(peer.encodeStateAsUpdate(yjs.getStateVector()), 'peer');
  b.root.querySelector<HTMLInputElement>('[data-blok-id="c1"] input[type="checkbox"]')?.click();
  await settle();
  // Past the settling and coalescing windows.
  await sleep(1500);
};
const dataOf = (b: Booted, id: string): unknown => b.editor.module.yjsManager.toJSON().find(block => block.id === id)?.data;

const OUT = P('out', 'outside');
const DB_SCHEMA = [
  { id: 't', name: 'Name', type: 'title', position: 'a0' },
  { id: 'notes', name: 'Notes', type: 'text', position: 'a1' },
];
const databasePage = (view: Record<string, unknown>): OutputBlockData[] => [
  P('top', 'above'),
  { id: 'db', type: 'database', content: ['r1', 'r2'], data: { schema: DB_SCHEMA, views: [view], activeViewId: 'v1' } },
  { id: 'r1', type: 'database-row', parent: 'db', content: ['c1', 'c2'], data: { properties: { t: 'First' }, position: 'a0' } },
  P('c1', 'first', 'r1'),
  P('c2', 'second', 'r1'),
  { id: 'r2', type: 'database-row', parent: 'db', data: { properties: { t: 'Second', notes: 'n' }, position: 'a1' } },
  OUT,
];

const SEEDS: Array<[string, OutputBlockData[]]> = [
  ['top', [{ id: 'c1', type: 'header', data: { text: 'first' } }, P('c2', 'second'), OUT]],
  ['database-row-page, view without its arrays', databasePage({ id: 'v1', name: 'Table', type: 'table', position: 'a0' })],
];

describe('peer-seeded documents: undo exactness', () => {
  let booted: Booted | undefined;
  const peers: DocumentStore[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom has no scrolling.
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = undefined;
    peers.splice(0).forEach(peer => peer.destroy());
    vi.restoreAllMocks();
  });

  for (const [name, seed] of SEEDS) {
    it(`API-82 a document seeded by another client, then the first local edit undoes exactly (${name})`, async () => {
      booted = await bootExact([]);
      const b = booted;
      const collaboration = rich(b).module.collaboration;

      expect(collaboration).toBeDefined();
      // Under collaboration a receiver only records the keys of peer-authored blocks.
      vi.spyOn(collaboration as { isEnabled: boolean }, 'isEnabled', 'get').mockReturnValue(true);
      const peer = new DocumentStore(new YBlockSerializer());

      peers.push(peer);
      pullPeer(b, peer);
      peer.fromJSON(structuredClone(seed));
      await pushPeer(b, peer);
      b.editor.module.yjsManager.stopCapturing();
      expect(b.editor.history.canUndo(), 'the seed is not a step of this editor').toBe(false);

      await expectExactUndo(b, () => (rich(b).blocks.update('c1', { text: 'local' }) as Promise<unknown>).then(() => undefined));
    });
  }

  it('a peer\'s paragraph turned into a header here gets the header\'s defaults in the same step', async () => {
    booted = await bootExact([]);
    const b = booted;
    const collaboration = rich(b).module.collaboration;

    vi.spyOn(collaboration as { isEnabled: boolean }, 'isEnabled', 'get').mockReturnValue(true);
    const peer = new DocumentStore(new YBlockSerializer());

    peers.push(peer);
    pullPeer(b, peer);
    peer.fromJSON([P('c1', 'first'), OUT]);
    await pushPeer(b, peer);
    b.editor.module.yjsManager.stopCapturing();

    const { after } = await expectExactUndo(b, () => (rich(b).blocks.convert('c1', 'header') as Promise<unknown>).then(() => undefined));
    const c1 = after.model.blocks.find(block => (block as { id?: string }).id === 'c1') as OutputBlockData | undefined;

    expect(c1?.type).toBe('header');
    expect(c1?.data).toHaveProperty('level');
  });

  it('a box checked here while a peer rewrites the same item reaches the shared document', async () => {
    booted = await bootExact([]);
    const b = booted;

    vi.spyOn(rich(b).module.collaboration as { isEnabled: boolean }, 'isEnabled', 'get').mockReturnValue(true);
    const peer = new DocumentStore(new YBlockSerializer());

    peers.push(peer);
    pullPeer(b, peer);
    peer.fromJSON([{ id: 'c1', type: 'list', data: { text: 'task', style: 'checklist' } }, OUT]);
    await pushPeer(b, peer);

    await checkWhilePeerRewrites(b, peer);

    expect(dataOf(b, 'c1')).toMatchObject({ text: 'task two', checked: true });
  });

  it('a box checked on this user\'s own block, after a render from the shared document, reaches it', async () => {
    booted = await bootExact([OUT]);
    const b = booted;

    vi.spyOn(rich(b).module.collaboration as { isEnabled: boolean }, 'isEnabled', 'get').mockReturnValue(true);
    // Written by this client, so no peer brings it in: only the render below shows it.
    rich(b).module.yjsManager.addBlock({ id: 'c1', type: 'list', data: { text: 'task', style: 'checklist' } }, 0);
    // New messages repaint every block from the shared document.
    await (b.editor as unknown as { i18n: { update: (o: { messages: Record<string, string> }) => Promise<void> } }).i18n.update({ messages: {} });
    await settle();
    expect(b.root.querySelector('[data-blok-id="c1"] input[type="checkbox"]'), 'the render shows the block').not.toBeNull();

    const peer = new DocumentStore(new YBlockSerializer());

    peers.push(peer);
    pullPeer(b, peer);
    await checkWhilePeerRewrites(b, peer);

    expect(dataOf(b, 'c1')).toMatchObject({ text: 'task two', checked: true });
  });

  it('a block that throws while a peer\'s batch renders becomes a stub, keeps its record and drops no sibling', async () => {
    booted = await bootExact([]);
    const b = booted;
    const seed = SEEDS[1][1];
    const peer = new DocumentStore(new YBlockSerializer());

    peers.push(peer);
    pullPeer(b, peer);
    peer.fromJSON(structuredClone(seed));
    await pushPeer(b, peer);

    const shown = (b.editor as unknown as { module: { blockManager: { blocks: Array<{ id: string; name: string }> } } })
      .module.blockManager.blocks.map(block => [block.id, block.name]);

    expect(shown).toEqual([['top', 'paragraph'], ['db', 'stub'], ['r1', 'database-row'], ['c1', 'paragraph'], ['c2', 'paragraph'], ['r2', 'database-row'], ['out', 'paragraph']]);

    await (rich(b).blocks.update('c1', { text: 'local' }) as Promise<unknown>);
    // A new row makes the database sync its own data.
    rich(b).blocks.insertInsideParent('db', 2, { properties: { t: 'Third' }, position: 'a2' }, 'database-row');
    await settle();

    const db = b.editor.module.yjsManager.toJSON().find(block => block.id === 'db');

    expect(db?.type).toBe('database');
    expect(db?.data).toEqual(seed.find(block => block.id === 'db')?.data);
  });
});
