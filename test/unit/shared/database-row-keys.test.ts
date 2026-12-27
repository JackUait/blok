// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DocSnapshot, type SnapBlock } from '../../../src/shared/agent/snapshot';
import { BlockStore } from '../../../src/shared/agent/block-store';

const row = (id: string, position: string, template = false): SnapBlock => ({
  id, type: 'database-row', parent: null, content: [], rest: {}, data: { position, properties: {}, ...(template && { template }) },
});

const snapshotOf = (rows: SnapBlock[]): DocSnapshot => {
  const snapshot = DocSnapshot.fromOutput({ blocks: [
    { id: 'db', type: 'database', data: {} }, { id: 'other', type: 'database', data: {} }, { id: 'p', type: 'paragraph', data: {}, parent: 'db' },
  ] });

  rows.forEach((each, index) => {
    snapshot.put(each);
    snapshot.link(each.id, 'db', rows[index - 1]?.id ?? null);
  });

  return snapshot;
};

/** As the actions sorted before: every child read, sorted by key, ties in the children's order. */
const readAll = (snapshot: DocSnapshot, databaseId: string, templates: boolean): string[] => snapshot.childrenOf(databaseId)
  .flatMap(id => snapshot.get(id) ?? [])
  .filter(block => block.type === 'database-row' && (block.data.template === true) === templates)
  .sort((a, b) => (String(a.data.position) < String(b.data.position) ? -1 : Number(String(a.data.position) > String(b.data.position))))
  .map(block => block.id);

describe('the rows of a database in key order', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is what reading every row gives, after any row of changes', () => {
    const random = { seed: 7 };
    const next = (below: number): number => {
      random.seed = (random.seed * 1103515245 + 12345) % 2147483648;

      return Math.floor(random.seed / 65536) % below;
    };
    // Few keys, so many rows share one.
    const key = (): string => `a${next(12)}`;
    const snapshot = snapshotOf(Array.from({ length: 40 }, (_, index) => row(`r${index}`, key(), index % 9 === 0)));
    const some = (): string => `r${next(60)}`;
    const place = (parent: string): string | null => {
      const children = snapshot.childrenOf(parent);

      return children[next(children.length + 1) - 1] ?? null;
    };
    const changes: Array<() => void> = [
      () => Object.assign(snapshot.edit(some())?.data ?? {}, { position: key() }),
      () => Object.assign(snapshot.edit(some())?.data ?? {}, { template: next(2) === 0 }),
      () => snapshot.drop(some()),
      () => {
        const id = some();

        if (!snapshot.has(id)) {
          snapshot.put(row(id, key()));
          snapshot.link(id, 'db', place('db'));
        }
      },
      () => {
        const [id, to] = [some(), next(3) === 0 ? 'other' : 'db'];

        snapshot.unlink(id);
        snapshot.link(id, to, place(to));
      },
    ];

    for (const step of Array.from({ length: 1500 }).keys()) {
      Array.from({ length: next(4) }).forEach(() => changes[next(changes.length)]());
      for (const [databaseId, templates] of [['db', false], ['db', true], ['other', false]] as const) {
        expect(snapshot.rowKeys(databaseId, templates).map(each => each.id), `step ${step}, ${databaseId}`).toEqual(readAll(snapshot, databaseId, templates));
      }
      const clone = snapshot.clone();

      Object.assign(clone.edit(some())?.data ?? {}, { position: key() });
      for (const each of [clone, snapshot]) {
        expect(each.rowKeys('db', false).map(({ id }) => id), `a clone, step ${step}`).toEqual(readAll(each, 'db', false));
      }
    }
  });

  it('looks only at the row that changed', () => {
    const snapshot = snapshotOf(Array.from({ length: 200 }, (_, index) => row(`r${index}`, `a${String(index).padStart(3, '0')}`)));

    snapshot.rowKeys('db', false);
    Object.assign(snapshot.edit('r5')?.data ?? {}, { position: 'a150V' });
    const looks = vi.spyOn(BlockStore.prototype, 'get');

    expect(snapshot.rowKeys('db', false)[150]).toEqual({ id: 'r5', position: 'a150V' });
    expect(looks.mock.calls.length).toBeLessThan(4);
  });

  it('looks only at the row that changed in a clone', () => {
    const source = snapshotOf(Array.from({ length: 200 }, (_, index) => row(`r${index}`, `a${String(index).padStart(3, '0')}`)));

    source.rowKeys('db', false);
    const clone = source.clone();

    Object.assign(clone.edit('r5')?.data ?? {}, { position: 'a150V' });
    const looks = vi.spyOn(BlockStore.prototype, 'get');

    expect(clone.rowKeys('db', false)[150]).toEqual({ id: 'r5', position: 'a150V' });
    expect(looks.mock.calls.length).toBeLessThan(4);
  });

  it('is its own in each clone', () => {
    const snapshot = snapshotOf([row('a', 'a1'), row('b', 'a2')]);

    snapshot.rowKeys('db', false);
    const clone = snapshot.clone();

    Object.assign(clone.edit('a')?.data ?? {}, { position: 'a3' });

    expect(clone.rowKeys('db', false).map(each => each.id)).toEqual(['b', 'a']);
    expect(snapshot.rowKeys('db', false).map(each => each.id)).toEqual(['a', 'b']);
  });
});
