import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer, type YjsOutputBlockData } from '../../../../../src/components/modules/yjs/serializer';
import { StructureWatch } from '../../../../../src/components/modules/yjs/structure-watch';

const paragraph = (id: string, parent?: string): YjsOutputBlockData => ({
  id,
  type: 'paragraph',
  data: { text: id },
  ...(parent === undefined ? {} : { parent }),
});

const store = (clientId: number): DocumentStore => {
  const created = new DocumentStore(new YBlockSerializer());

  (created.blocksMap.doc as Y.Doc).clientID = clientId;

  return created;
};

const deliver = (from: DocumentStore, to: DocumentStore): void => {
  to.applyRemoteUpdate(from.encodeStateAsUpdate(to.getStateVector()));
};

describe('StructureWatch', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not read the other blocks when a peer types', () => {
    const [mine, peer] = [store(1), store(2)];

    mine.fromJSON(Array.from({ length: 300 }, (_, index) => paragraph(`b${index}`)));
    deliver(mine, peer);
    peer.updateBlockData('b7', 'text', 'first');
    deliver(peer, mine);
    peer.updateBlockData('b7', 'text', 'second');
    const update = peer.encodeStateAsUpdate(mine.getStateVector());
    const read = vi.spyOn(Y.Map.prototype, 'get');

    mine.applyRemoteUpdate(update);

    expect(read.mock.calls.length).toBeLessThan(100);
    read.mockRestore();
    expect(mine.toJSON()[7].data.text).toEqual(peer.toJSON()[7].data.text);
  });

  it('does not answer from before a write that is still being made', () => {
    const mine = store(1);

    mine.fromJSON([paragraph('a'), paragraph('b')]);
    expect(mine.orderedIds()).toEqual(['a', 'b']);

    mine.transact(() => {
      mine.addBlock(paragraph('c'));
      expect(mine.orderedIds()).toEqual(['a', 'b', 'c']);
    }, 'local');
    expect(mine.orderedIds()).toEqual(['a', 'b', 'c']);
  });

  it('does not answer from before a write made by a change listener', () => {
    const mine = store(1);

    mine.fromJSON([paragraph('a')]);
    const doc = mine.blocksMap.doc as Y.Doc;
    const seen: string[][] = [];

    doc.once('afterTransaction', () => {
      mine.orderedIds();
      mine.addBlock(paragraph('late'));
      seen.push(mine.orderedIds());
    });
    mine.addBlock(paragraph('b'));

    expect(seen).toEqual([['a', 'b', 'late']]);
  });

  it('answers for the new document after a reset', () => {
    const mine = store(1);

    mine.fromJSON([paragraph('a')]);
    mine.orderedIds();
    mine.resetForRelineage();

    expect(mine.orderedIds()).toEqual([]);
  });

  /**
   * The same random edits on two peers, delivered at random moments. Returns
   * what each peer holds after every step.
   */
  const play = (first: number): string[] => {
    const seed = { value: first };
    const random = (max: number): number => {
      seed.value = (seed.value * 16807) % 2147483647;

      return seed.value % max;
    };
    const peers = [store(1), store(2), store(3)];
    const states: string[] = [];

    peers[0].fromJSON([paragraph('a'), paragraph('b'), paragraph('c'), paragraph('d'), { ...paragraph('e'), content: ['f'] }, paragraph('f', 'e')]);
    peers.slice(1).forEach((peer) => deliver(peers[0], peer));

    Array.from({ length: 40 }).forEach((_, step) => {
      const peer = peers[random(3)];
      const ids = peer.orderedIds();
      const id = ids[random(Math.max(1, ids.length))] ?? 'none';
      const parentId = random(3) === 0 ? ids[random(Math.max(1, ids.length))] ?? null : null;
      const placement = { parentId: parentId === id ? null : parentId, afterId: null };
      const acts = [
        (): void => { peer.updateBlockData(id, 'text', `t${step}`); },
        (): void => { peer.updateBlockData(id, 'text', `u${step}`); },
        (): void => { peer.addBlockAt({ ...paragraph(`n${step}`), ...(placement.parentId === null ? {} : { parent: placement.parentId }) }, placement); },
        (): void => peer.removeBlock(id),
        (): void => peer.moveBlockTo(id, placement),
        (): void => deliver(peers[random(3)], peer),
        (): void => deliver(peers[random(3)], peer),
      ];

      acts[random(acts.length)]();
      states.push(JSON.stringify(peers.map((one) => [one.orderedIds(), one.toJSON().map((block) => [block.id, block.parent, block.content, block.data])])));
    });

    return states;
  };

  it('changes nothing about what any peer holds', () => {
    const seeds = Array.from({ length: 60 }, (_, index) => index * 7919 + 1);
    const kept = seeds.map(play);

    vi.spyOn(StructureWatch.prototype, 'keep').mockImplementation((_name, compute) => compute());
    vi.spyOn(StructureWatch.prototype, 'isSound', 'get').mockReturnValue(false);

    expect(seeds.map(play)).toEqual(kept);
  });
});
