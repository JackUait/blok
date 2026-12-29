import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

import { KeptReads } from '../../../../../src/components/modules/yjs/kept-reads';

const open = (): { doc: Y.Doc; kept: KeptReads; outer: Y.Map<unknown>; inner: Y.Map<unknown>; other: Y.Map<unknown> } => {
  const doc = new Y.Doc();
  const kept = new KeptReads();
  const [outer, inner, other] = [new Y.Map<unknown>(), new Y.Map<unknown>(), new Y.Map<unknown>()];

  kept.watch(doc);
  doc.getMap('blocks').set('outer', outer);
  outer.set('inner', inner);
  doc.getMap('blocks').set('other', other);

  return { doc, kept, outer, inner, other };
};

describe('KeptReads', () => {
  it('reads a type again only after a change in it or in a type inside it', () => {
    const { kept, outer, inner, other } = open();
    const read = vi.fn((type: Y.Map<unknown>) => type.toJSON());
    const get = (type: Y.Map<unknown>): unknown => kept.read(type, () => read(type));

    expect(get(outer)).toBe(get(outer));
    get(other);
    expect(read).toHaveBeenCalledTimes(2);

    inner.set('a', 1);
    expect(get(outer)).toEqual({ inner: { a: 1 } });
    get(other);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('sees what an open transaction wrote, and keeps nothing of it', () => {
    const { doc, kept, outer, inner } = open();
    const get = (): unknown => kept.read(outer, () => outer.toJSON());

    get();
    doc.transact(() => {
      inner.set('a', 1);
      expect(get()).toEqual({ inner: { a: 1 } });
      inner.set('a', 2);
      expect(get()).toEqual({ inner: { a: 2 } });
    });
    expect(get()).toEqual({ inner: { a: 2 } });
  });

  it('an observer reads the new state', () => {
    const { kept, outer, inner } = open();
    const seen: unknown[] = [];

    kept.read(outer, () => outer.toJSON());
    outer.observeDeep(() => seen.push(kept.read(outer, () => outer.toJSON())));
    inner.set('a', 1);
    outer.delete('inner');

    expect(seen).toEqual([{ inner: { a: 1 } }, {}]);
  });

  it('sees the changes of a peer', () => {
    const { doc, kept, outer } = open();
    const peer = new Y.Doc();

    kept.read(outer, () => outer.toJSON());
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc));
    (peer.getMap('blocks').get('outer') as Y.Map<unknown>).set('b', 2);
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(peer));

    expect(kept.read(outer, () => outer.toJSON())).toEqual({ inner: {}, b: 2 });
  });
});
