/**
 * Replacing many blocks at once must not compare every removed text with
 * every new one, neither for the person who does it nor for the others.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer, type YjsOutputBlockData } from '../../../../../src/components/modules/yjs/serializer';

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

/** One person replaces every block of a page; the other receives it. */
const replaceAll = (count: number): { own: number; peer: number } => {
  const mine = new DocumentStore(new YBlockSerializer());
  const theirs = new DocumentStore(new YBlockSerializer());
  const sent: Uint8Array[] = [];

  mine.fromJSON(page('old', count));
  theirs.applyRemoteUpdate(mine.encodeStateAsUpdate());
  mine.onUpdate((update) => sent.push(update));

  const own = searchesIn(() => mine.transact(() => {
    page('old', count).forEach(({ id }) => id !== undefined && mine.removeBlock(id));
    page('new', count).forEach((block, i) => mine.addBlock(block, i));
  }, 'local'));
  const peer = searchesIn(() => sent.forEach((update) => theirs.applyRemoteUpdate(update)));

  expect(theirs.orderedIds()).toEqual(page('new', count).map(({ id }) => id));

  return { own, peer };
};

describe('the cost of following moved text', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('grows with the replaced blocks, not with their square', () => {
    const small = replaceAll(20);
    const large = replaceAll(80);

    expect(large.own).toBeLessThanOrEqual(small.own * 5);
    expect(large.peer).toBeLessThanOrEqual(small.peer * 5);
  });
});
