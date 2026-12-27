/**
 * Two documents, no editor: what a second person typed follows the text a
 * merge or a split carries to another block. Every case runs live (one update
 * at a time) and offline (one diff each), in both delivery orders.
 */
import { describe, expect, it } from 'vitest';

import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer, type YjsOutputBlockData } from '../../../../../src/components/modules/yjs/serializer';

interface Peer {
  store: DocumentStore;
  outbox: Uint8Array[];
}

const paragraph = (id: string, text: string): YjsOutputBlockData => ({ id, type: 'paragraph', data: { text } });

const peerWith = (clientId: number, from: DocumentStore): Peer => {
  const store = new DocumentStore(new YBlockSerializer());
  const { doc } = store.blocksMap;

  if (doc !== null) {
    doc.clientID = clientId;
  }
  store.applyRemoteUpdate(from.encodeStateAsUpdate());
  const outbox: Uint8Array[] = [];

  store.onUpdate((update) => outbox.push(update));

  return { store, outbox };
};

const pair = (blocks: YjsOutputBlockData[], ids: [number, number] = [1, 2]): { a: Peer; b: Peer } => {
  const origin = new DocumentStore(new YBlockSerializer());

  origin.fromJSON(blocks);

  return { a: peerWith(ids[0], origin), b: peerWith(ids[1], origin) };
};

type Way = 'live' | 'offline';

/** Exchanges until quiet. Offline: the first hand-over is one whole-state diff, as after a reconnect. */
const exchange = (a: Peer, b: Peer, way: Way, first: 'a' | 'b'): void => {
  if (way === 'offline') {
    const forB = a.store.encodeStateAsUpdate(b.store.getStateVector());
    const forA = b.store.encodeStateAsUpdate(a.store.getStateVector());

    a.outbox.splice(0);
    b.outbox.splice(0);
    const steps = [
      (): void => {
        b.store.applyRemoteUpdate(forB);
      },
      (): void => {
        a.store.applyRemoteUpdate(forA);
      },
    ];

    (first === 'a' ? steps : steps.reverse()).forEach((step) => step());
  }
  for (let round = 0; round < 10 && a.outbox.length + b.outbox.length > 0; round++) {
    const fromA = a.outbox.splice(0);
    const fromB = b.outbox.splice(0);
    const steps = [
      (): void => fromA.forEach((update) => b.store.applyRemoteUpdate(update)),
      (): void => fromB.forEach((update) => a.store.applyRemoteUpdate(update)),
    ];

    (first === 'a' ? steps : steps.reverse()).forEach((step) => step());
  }
  expect(a.outbox.length + b.outbox.length).toBe(0);
};

const lines = ({ store }: Peer): string[] => store.orderedIds()
  .map((id) => String((store.toJSON().find((block) => block.id === id)?.data as { text?: string }).text));

const rename = ({ store }: Peer, id: string, text: string): void => {
  store.updateBlockData(id, 'text', text);
};

const textOf = ({ store }: Peer, id: string): string =>
  String((store.toJSON().find((block) => block.id === id)?.data as { text?: string }).text);

const merge = ({ store }: Peer, target: string, source: string): void => {
  store.transact(() => {
    store.updateBlockData(target, 'text', textOf({ store, outbox: [] }, target) + textOf({ store, outbox: [] }, source));
    store.removeBlock(source);
  }, 'local');
};

const split = ({ store }: Peer, id: string, at: number, newId: string): void => {
  const text = textOf({ store, outbox: [] }, id);

  store.transact(() => {
    store.updateBlockData(id, 'text', text.slice(0, at));
    store.addBlockAt(paragraph(newId, text.slice(at)), { parentId: null, afterId: id });
  }, 'local');
};

const expectBoth = (a: Peer, b: Peer, expected: string[]): void => {
  expect({ a: lines(a), b: lines(b) }).toEqual({ a: expected, b: expected });
};

const ways: Array<[Way, 'a' | 'b', [number, number]]> = (['live', 'offline'] as const).flatMap((way) =>
  (['a', 'b'] as const).flatMap((first) => ([[1, 2], [2, 1]] as Array<[number, number]>).map((ids): [Way, 'a' | 'b', [number, number]] => [way, first, ids])));

describe.each(ways)('%s, %s delivered first, client ids %j', (way, first, ids) => {
  describe('merge', () => {
    it('carries text typed at the end of the merged block', () => {
      const { a, b } = pair([paragraph('p1', 'First'), paragraph('p2', 'Second')], ids);

      merge(a, 'p1', 'p2');
      rename(b, 'p2', 'Second offline');
      exchange(a, b, way, first);

      expectBoth(a, b, ['FirstSecond offline']);
    });

    it('carries text typed in the middle and at the start, each to its place', () => {
      const { a, b } = pair([paragraph('p1', 'First'), paragraph('p2', 'Second')], ids);

      merge(a, 'p1', 'p2');
      rename(b, 'p2', '~Second');
      rename(b, 'p2', '~Sec-ond');
      exchange(a, b, way, first);

      expectBoth(a, b, ['First~Sec-ond']);
    });

    it('carries the marks of the text', () => {
      const { a, b } = pair([paragraph('p1', 'First'), paragraph('p2', 'Second')], ids);

      merge(a, 'p1', 'p2');
      rename(b, 'p2', 'Second <strong>bold</strong> on');
      exchange(a, b, way, first);

      expectBoth(a, b, ['FirstSecond <strong>bold</strong> on']);
    });

    it('leaves text alone when the block was only deleted', () => {
      const { a, b } = pair([paragraph('p1', 'First'), paragraph('p2', 'Second')], ids);

      a.store.removeBlock('p2');
      rename(b, 'p2', 'Second x');
      exchange(a, b, way, first);

      expectBoth(a, b, ['First']);
    });

    it('keeps one copy when both merge the same block', () => {
      const { a, b } = pair([paragraph('p1', 'First'), paragraph('p2', 'Second')], ids);

      merge(a, 'p1', 'p2');
      merge(b, 'p1', 'p2');
      rename(b, 'p1', 'FirstSecond!');
      exchange(a, b, way, first);

      expectBoth(a, b, ['FirstSecond!']);
    });

    it('keeps one copy when one of them first typed at the end of the upper block', () => {
      const { a, b } = pair([paragraph('p1', 'First'), paragraph('p2', 'Second')], ids);

      rename(b, 'p1', 'First,b,');
      merge(b, 'p1', 'p2');
      merge(a, 'p1', 'p2');
      exchange(a, b, way, first);

      expect(lines(a)).toEqual(lines(b));
      expect([['First,b,Second'], ['FirstSecond,b,']]).toContainEqual(lines(a));
    });
  });

  describe('split', () => {
    it('sends text typed after the tail along with the tail', () => {
      const { a, b } = pair([paragraph('p1', 'HeadTail')], ids);

      split(a, 'p1', 4, 'n1');
      rename(b, 'p1', 'HeadTail offB');
      exchange(a, b, way, first);

      expectBoth(a, b, ['Head', 'Tail offB']);
    });

    it('keeps text typed in the head in the head, and text inside the tail inside the tail', () => {
      const { a, b } = pair([paragraph('p1', 'HeadTail')], ids);

      split(a, 'p1', 4, 'n1');
      rename(b, 'p1', 'He.adTail');
      rename(b, 'p1', 'He.adTa,il');
      exchange(a, b, way, first);

      expectBoth(a, b, ['He.ad', 'Ta,il']);
    });
  });

  describe('one merges the block the other splits', () => {
    it('keeps a head that holds only new text', () => {
      const { a, b } = pair([paragraph('p1', 'First'), paragraph('p2', 'Second')], ids);

      merge(a, 'p1', 'p2');
      rename(b, 'p2', 'X-Second');
      split(b, 'p2', 2, 'n1');
      exchange(a, b, way, first);

      expect(lines(a)).toEqual(lines(b));
      expect(lines(a).join('')).toBe('FirstX-Second');
    });

    it('keeps one copy of a tail that holds new text', () => {
      const { a, b } = pair([paragraph('p1', 'First'), paragraph('p2', 'HeadTail')], ids);

      merge(a, 'p1', 'p2');
      rename(b, 'p2', 'HeadTa+il');
      split(b, 'p2', 4, 'n1');
      exchange(a, b, way, first);

      expect(lines(a)).toEqual(lines(b));
      expect(lines(a).join('')).toBe('FirstHeadTa+il');
    });
  });

  describe('Enter at the same point', () => {
    it('keeps one second half', () => {
      const { a, b } = pair([paragraph('p1', 'HeadTail')], ids);

      split(a, 'p1', 4, 'n1');
      split(b, 'p1', 4, 'n2');
      exchange(a, b, way, first);

      expectBoth(a, b, ['Head', 'Tail']);
    });

    it('keeps what each typed after their own second half', () => {
      const { a, b } = pair([paragraph('p1', 'HeadTail')], ids);

      split(a, 'p1', 4, 'n1');
      split(b, 'p1', 4, 'n2');
      rename(a, 'n1', 'Tail aa');
      rename(b, 'n2', 'Tail bb');
      exchange(a, b, way, first);

      expect(lines(a)).toEqual(lines(b));
      expect(lines(a)).toHaveLength(2);
      expect(['Tail aa bb', 'Tail bb aa']).toContain(lines(a)[1]);
    });

    it('does not take two lines that only read the same for one', () => {
      const { a, b } = pair([paragraph('p1', 'HeadTail'), paragraph('p2', 'other')], ids);

      split(a, 'p1', 4, 'n1');
      b.store.addBlockAt(paragraph('n2', 'Tail'), { parentId: null, afterId: 'p2' });
      exchange(a, b, way, first);

      expectBoth(a, b, ['Head', 'Tail', 'other', 'Tail']);
    });
  });
});
