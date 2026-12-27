/**
 * Replacing many blocks at once must not compare every removed text with
 * every new one, neither for the person who does it nor for the others.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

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

/** How many list entries are copied or walked by a spread or a `for of` while `work` runs. No spy: it would keep every list. */
const copiedIn = (work: () => void): number => {
  const count = { entries: 0 };
  const plain = Object.getOwnPropertyDescriptor(Array.prototype, Symbol.iterator);

  if (plain === undefined) {
    throw new Error('lists cannot be walked');
  }
  Object.defineProperty(Array.prototype, Symbol.iterator, {
    ...plain,
    value(this: unknown[]) {
      count.entries += this.length;

      return this.values();
    },
  });
  try {
    work();
  } finally {
    Object.defineProperty(Array.prototype, Symbol.iterator, plain);
  }

  return count.entries;
};

/** Offline, the other person typed `count` separate bits into one block and merged away the block I type in. */
const manyBits = (count: number): number => {
  const mine = new DocumentStore(new YBlockSerializer());
  const theirs = new DocumentStore(new YBlockSerializer());

  mine.fromJSON([paragraph('p1', 'First'), paragraph('p2', 'Second')]);
  theirs.applyRemoteUpdate(mine.encodeStateAsUpdate());
  mine.updateBlockData('p2', 'text', 'Second typed');
  const { doc } = theirs.blocksMap;
  const data = theirs.getBlockById('p1')?.get('data');
  const text = data instanceof Y.Map ? data.get('text') : undefined;

  if (doc === null || !(text instanceof Y.Text)) {
    throw new Error('no text to type in');
  }
  // Always at the start: Yjs then keeps every bit as an item of its own.
  Array.from({ length: count }).forEach((_, i) => doc.transact(() => text.insert(0, String.fromCharCode(0x4e00 + i)), 'local'));
  theirs.transact(() => {
    theirs.updateBlockData('p1', 'text', `${String(theirs.toJSON()[0].data.text)}Second`);
    theirs.removeBlock('p2');
  }, 'local');

  // It met my text before it sent its state, so the state lists that text as deleted.
  theirs.applyRemoteUpdate(mine.encodeStateAsUpdate());
  const state = theirs.encodeStateAsUpdate();
  const work = copiedIn(() => mine.applyRemoteUpdate(state));

  expect(String(mine.toJSON()[0].data.text).endsWith('Second typed')).toBe(true);

  return work;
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

  it('grows with the separate bits of one long text, not with their square', () => {
    expect(manyBits(4000)).toBeLessThanOrEqual(manyBits(1000) * 5);
  });
});
