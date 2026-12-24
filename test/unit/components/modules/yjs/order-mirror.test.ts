import * as Y from 'yjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../src/components/modules/yjs/serializer';

const paragraph = (id: string, parent?: string): { id: string; type: string; data: { text: string }; parent?: string } =>
  ({ id, type: 'paragraph', data: { text: id }, ...(parent !== undefined && { parent }) });

/** mulberry32: small, fast, deterministic. */
const rng = (seed: number): () => number => {
  const state = { value: seed };

  return () => {
    state.value = (state.value + 0x6D2B79F5) >>> 0;
    const mixed = Math.imul(state.value ^ (state.value >>> 15), state.value | 1);
    const again = mixed ^ (mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61));

    return ((again ^ (again >>> 14)) >>> 0) / 4294967296;
  };
};

type Placement = { parentId: string | null; afterId: string | null };

/** Every block's place, read straight from the shared types. */
const placementsInDoc = (store: DocumentStore): Map<string, Placement> => {
  const blocks = Array.from(store.blocksMap.entries());
  const lists = [store.rootOrder, ...blocks.map(([, block]) => block.get('contentIds'))]
    .flatMap((order) => order instanceof Y.Array ? [ order.toArray() as string[] ] : []);
  const before = new Map<string, string | null>();

  lists.forEach((ids) => ids.forEach((id, index) => {
    if (!before.has(id)) {
      before.set(id, ids[index - 1] ?? null);
    }
  }));

  return new Map(blocks.map(([id, block]) => [
    id,
    { parentId: (block.get('parentId') as string | undefined) ?? null, afterId: before.get(id) ?? null },
  ]));
};

describe('block placement in a shared document', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('agrees with the document after any mix of local, peer and undo writes', () => {
    [1, 2, 3, 4, 5, 6, 7, 8].forEach((seed) => {
      const random = rng(seed);
      const store = new DocumentStore(new YBlockSerializer());
      const peer = new DocumentStore(new YBlockSerializer());
      const pick = (): string => {
        const ids = Array.from(store.blocksMap.keys());

        return ids[Math.floor(random() * ids.length)] ?? 'b0';
      };

      store.fromJSON(Array.from({ length: 8 }, (_, index) => paragraph(`b${index}`)));

      const manager = new Y.UndoManager([store.blocksMap, store.rootOrder], { captureTimeout: 0, trackedOrigins: new Set(['local']) });
      const steps: Array<(step: number) => void> = [
        () => store.applyPlacement(pick(), { parentId: random() < 0.4 ? null : pick(), afterId: random() < 0.3 ? null : pick() }, 'local'),
        (step) => store.addBlockAt(paragraph(`n${step}`), { parentId: random() < 0.5 ? null : pick(), afterId: pick() }),
        (step) => store.addBlocksAt([paragraph(`x${step}`), paragraph(`y${step}`)], { parentId: pick(), afterId: null }),
        (step) => {
          store.addBlock(paragraph(`f${step}`), Math.floor(random() * 6));
        },
        () => {
          store.addBlockAt(paragraph(pick()), { parentId: null, afterId: pick() });
        },
        () => store.removeBlock(pick()),
        () => store.removeBlocks([pick(), pick()]),
        () => {
          manager.undo();
        },
        () => {
          manager.redo();
        },
        () => {
          peer.applyRemoteUpdate(store.encodeStateAsUpdate(peer.getStateVector()));
          peer.applyPlacement(pick(), { parentId: null, afterId: pick() }, 'local');
          store.applyRemoteUpdate(peer.encodeStateAsUpdate(store.getStateVector()));
        },
        () => store.transact(() => {
          store.applyPlacement(pick(), { parentId: null, afterId: pick() }, 'local');
          store.removeBlock(pick());
          store.applyPlacement(pick(), { parentId: pick(), afterId: null }, 'local');
        }, 'local'),
        () => store.fromJSON(store.toJSON()),
      ];

      Array.from({ length: 60 }).forEach((_, step) => {
        steps[Math.floor(random() * steps.length)](step);

        const expected = placementsInDoc(store);
        const actual = new Map(Array.from(expected.keys()).map((id) => [id, store.getPlacement(id)]));

        expect(actual, `seed ${seed}, step ${step}`).toEqual(expected);
      });
    });
  });

  it('reads no other block to place one', () => {
    const readsToPlace = (size: number): number => {
      const store = new DocumentStore(new YBlockSerializer());

      store.fromJSON(Array.from({ length: size }, (_, index) => paragraph(`b${index}`)));
      store.applyPlacement('b2', { parentId: 'b1', afterId: null }, 'local');

      const reads = vi.spyOn(Y.Map.prototype, 'get');

      store.applyPlacement('b4', { parentId: 'b1', afterId: 'b2' }, 'local');

      const { length } = reads.mock.calls;

      reads.mockRestore();

      return length;
    };

    expect(readsToPlace(600)).toBe(readsToPlace(20));
  });
});
