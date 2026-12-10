import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { OutputBlockData } from '../../../types';
import { DocumentStore } from '../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../src/components/modules/yjs/serializer';
import { bootExact, expectExactUndo, P, settle, type Booted } from './helpers/exactness';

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

const OUT = P('out', 'outside');
const SEEDS: Array<[string, OutputBlockData[]]> = [
  ['top', [{ id: 'c1', type: 'header', data: { text: 'first' } }, P('c2', 'second'), OUT]],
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
});
