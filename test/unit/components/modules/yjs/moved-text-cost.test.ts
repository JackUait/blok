/**
 * Replacing many blocks at once must not compare every removed text with
 * every new one, neither for the person who does it nor for the others.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer, type YjsOutputBlockData } from '../../../../../src/components/modules/yjs/serializer';

const paragraph = (id: string, text: string): YjsOutputBlockData => ({ id, type: 'paragraph', data: { text } });

const page = (prefix: string, count: number): YjsOutputBlockData[] =>
  Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i}`, type: 'paragraph', data: { text: `${prefix} line number ${i} here` } }));

/** How often one text is searched for in another while `work` runs. */
const searchesIn = (work: () => void): number => {
  const spies = [vi.spyOn(String.prototype, 'indexOf'), vi.spyOn(String.prototype, 'includes')];

  work();

  return spies.reduce((sum, spy) => {
    const calls = spy.mock.calls.length;

    spy.mockRestore();

    return sum + calls;
  }, 0);
};

/** One person replaces every block of a page; the other, who may have written it, receives it. */
const replaceAll = (count: number, { peerWrote, whole, met }: { peerWrote: boolean; whole: boolean; met: boolean }): { own: number; peer: number } => {
  // Two people who never met: only text that looks different is known not to be a copy.
  const fresh = met ? page('new', count) : Array.from({ length: count }, (_, i) => paragraph(`new${i}`, `${i} quick brown foxes`));
  const mine = new DocumentStore(new YBlockSerializer());
  const theirs = new DocumentStore(new YBlockSerializer());
  const sent: Uint8Array[] = [];

  const [author, reader] = peerWrote ? [theirs, mine] : [mine, theirs];

  author.fromJSON(page('old', count));
  reader.applyRemoteUpdate(author.encodeStateAsUpdate());
  mine.onUpdate((update) => sent.push(update));
  if (met) {
    mine.updateBlockData('old0', 'text', 'old line number 0 here!');
    sent.splice(0).forEach((update) => theirs.applyRemoteUpdate(update));
  }

  const own = searchesIn(() => mine.transact(() => {
    page('old', count).forEach(({ id }) => id !== undefined && mine.removeBlock(id));
    fresh.forEach((block, i) => mine.addBlock(block, i));
  }, 'local'));
  const updates = whole ? [mine.encodeStateAsUpdate()] : sent;
  const peer = searchesIn(() => updates.forEach((update) => theirs.applyRemoteUpdate(update)));

  expect(theirs.orderedIds()).toEqual(fresh.map(({ id }) => id));

  return { own, peer };
};

describe('the cost of following moved text', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    { peerWrote: false, whole: false, met: true },
    { peerWrote: true, whole: false, met: true },
    { peerWrote: true, whole: true, met: true },
    { peerWrote: true, whole: false, met: false },
  ])('grows with the replaced blocks, not with their square: %o', (session) => {
    const small = replaceAll(20, session);
    const large = replaceAll(80, session);

    expect(large.own).toBeLessThanOrEqual(small.own * 5);
    expect(large.peer).toBeLessThanOrEqual(small.peer * 5);
  });
});
