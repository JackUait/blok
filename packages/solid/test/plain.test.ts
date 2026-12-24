import { describe, expect, it } from 'vitest';
import { shareStructure, snapshot, toPlain } from '../src/plain';
import { solid } from '../src/solid-runtime';
import { makeStore } from './fixtures/make-store';

class Uploader {
  public upload(): string {
    return 'ok';
  }
}

describe('toPlain', () => {
  it('returns the same reference when no store proxy is inside', () => {
    const config = { a: [1, { b: 2 }], fn: (): void => undefined };

    expect(toPlain(config)).toBe(config);
  });

  it('returns the object behind a store as is', () => {
    const source = { blocks: [{ id: 'a' }] };
    const { store } = makeStore(source);

    expect(store.blocks[0].id).toBe('a');
    expect(toPlain(source)).toBe(source);
  });

  it('gives core a value structuredClone can copy', () => {
    const { store } = makeStore({ blocks: [{ id: 'a', type: 'paragraph', data: { text: 'x' } }] });

    expect(() => structuredClone(store)).toThrow();
    expect(structuredClone(toPlain(store))).toEqual({ blocks: [{ id: 'a', type: 'paragraph', data: { text: 'x' } }] });
  });

  it('is a copy: a later edit of the store does not change it', () => {
    const { store, edit } = makeStore({ blocks: [{ id: 'a' }] });
    const plain = toPlain(store);

    edit((draft) => {
      Object.assign(draft.blocks[0], { id: 'b' });
    });
    solid.settle();

    expect(store.blocks[0].id).toBe('b');
    expect(plain.blocks[0].id).toBe('a');
  });

  it('finds a proxy inside a plain object, and leaves the other branches alone', () => {
    const inner = makeStore({ x: 1 }).store;
    const untouched = { y: 2 };
    const plain = toPlain({ inner, untouched });

    expect(() => structuredClone(plain)).not.toThrow();
    expect(plain.untouched).toBe(untouched);
  });

  it('keeps functions, classes and class instances', () => {
    const uploader = new Uploader();
    const fn = (): void => undefined;
    const inner = makeStore({ x: 1 }).store;
    const plain = toPlain({ uploader, Uploader, fn, inner });

    expect(plain.uploader).toBe(uploader);
    expect(plain.uploader.upload()).toBe('ok');
    expect(plain.Uploader).toBe(Uploader);
    expect(plain.fn).toBe(fn);
  });

  it('keeps a getter live when a neighbor is copied', () => {
    const live = { locale: 'en' };
    const plain = toPlain({
      get locale() {
        return live.locale;
      },
      proxy: makeStore({ x: 1 }).store,
    });

    live.locale = 'fr';

    expect(plain.locale).toBe('fr');
  });

  it('returns a cyclic plain object as is, and copies a cyclic one with a proxy', () => {
    const cyclic: Record<string, unknown> = { a: 1 };

    cyclic.self = cyclic;
    expect(toPlain(cyclic)).toBe(cyclic);

    cyclic.proxy = makeStore({ x: 1 }).store;
    const copy = toPlain(cyclic);

    expect(copy).not.toBe(cyclic);
    expect(copy.self).toBe(copy);
  });

  it('copies null-prototype objects that hold a proxy', () => {
    const bag: Record<string, unknown> = Object.assign(Object.create(null) as Record<string, unknown>, {
      proxy: makeStore([1]).store,
    });

    expect(() => structuredClone(toPlain(bag))).not.toThrow();
  });

  it('passes primitives and null through', () => {
    expect(toPlain(null)).toBeNull();
    expect(toPlain(undefined)).toBeUndefined();
    expect(toPlain('x')).toBe('x');
  });
});

describe('snapshot', () => {
  it('shares nothing mutable with its source', () => {
    const doc = { blocks: [{ id: 'a', data: { items: [1] } }] };
    const copy = snapshot(doc);

    doc.blocks[0].data.items.push(2);
    doc.blocks.push({ id: 'b', data: { items: [] } });

    expect(copy).toEqual({ blocks: [{ id: 'a', data: { items: [1] } }] });
  });

  it('copies a store', () => {
    const { store } = makeStore({ items: [{ a: 1 }] });

    expect(structuredClone(snapshot(store))).toEqual({ items: [{ a: 1 }] });
  });
});

describe('shareStructure', () => {
  const rows = (...names: string[]): { name: string }[] => names.map((name) => ({ name }));

  it('gives the old value back when nothing changed', () => {
    const before = { rows: rows('a'), n: 1 };

    expect(shareStructure(before, { rows: rows('a'), n: 1 })).toBe(before);
  });

  it('takes the new values and keeps the references of what is equal', () => {
    const before = { rows: rows('a', 'b', 'c'), style: { bold: true } };
    const after = shareStructure(before, { rows: rows('a', 'x', 'c'), style: { bold: true } });

    expect(after).toEqual({ rows: rows('a', 'x', 'c'), style: { bold: true } });
    expect(after.rows[0]).toBe(before.rows[0]);
    expect(after.rows[2]).toBe(before.rows[2]);
    expect(after.style).toBe(before.style);
  });

  it.each([
    ['removed', ['a', 'b', 'c'], ['b', 'c'], [1, 2]],
    ['added', ['b', 'c'], ['a', 'b', 'c'], [undefined, 0, 1]],
    ['removed in the middle', ['a', 'b', 'c'], ['a', 'c'], [0, 2]],
  ])('keeps the other rows when a row is %s', (_what, from, to, kept) => {
    const before = rows(...from);
    const after = shareStructure(before, rows(...to));

    expect(after).toEqual(rows(...to));
    kept.forEach((index, position) => {
      if (index !== undefined) {
        expect(after[position]).toBe(before[index]);
      }
    });
  });

  it('never uses one old row twice', () => {
    const before = rows('a');
    const after = shareStructure(before, rows('a', 'a'));

    expect(after).toEqual(rows('a', 'a'));
    expect(after[0]).not.toBe(after[1]);
  });

  describe('in a deep tree', () => {
    interface Item { text: string; children: Item[] }

    const depth = 8;
    const reads = { count: 0 };

    /** Three rows on each level, the middle one goes deeper. The text is on the last level. */
    const tree = (level: number, text: string, rows = 3): Item => {
      const leaf = (name: string): Item => ({ text: name, children: [] });
      const children = level === 0 ? [] : [leaf('a'), tree(level - 1, text, rows), leaf('b')].slice(0, rows);

      return {
        text: level === 0 ? text : 'x',
        get children() {
          reads.count += 1;

          return children;
        },
      };
    };

    it.each([
      ['one text changed', 3, 4],
      ['each level also lost a row', 2, 4 * depth],
    ])('reads an item only a few times when %s', (_what, rows, limit) => {
      const [before, next] = [tree(depth, 'old'), tree(depth, 'new', rows)];
      const expected = structuredClone(next);

      reads.count = 0;
      const after = shareStructure(before, next);

      expect(reads.count).toBeLessThanOrEqual(limit * (depth + 1));
      expect(after).toEqual(expected);
      expect(after.children[0]).toBe(before.children[0]);
      expect(after.children[1].children[0]).toBe(before.children[1].children[0]);
    });
  });

  it('follows removed and undefined keys, and a changed kind', () => {
    expect(shareStructure<unknown>({ a: 1, b: 2 }, { a: 1 })).toEqual({ a: 1 });
    expect(Object.keys(shareStructure<Record<string, unknown>>({ a: 1, b: 2 }, { a: 1, c: undefined }))).toEqual(['a', 'c']);
    expect(shareStructure<unknown>([1], { 0: 1 })).toEqual({ 0: 1 });
    expect(shareStructure<unknown>({ a: 1 }, null)).toBeNull();
  });

  it('gives a frozen value for a frozen value, and changes neither side', () => {
    const before = Object.freeze<{ rows: { name: string }[]; n: number }>({ rows: rows('a'), n: 1 });
    const next: typeof before = Object.freeze({ rows: rows('a'), n: 2 });
    const after = shareStructure(before, next);

    expect(Object.isFrozen(after)).toBe(true);
    expect(after.rows).toBe(before.rows);
    expect(next.rows).not.toBe(before.rows);
  });

  it('takes class instances and dates from the new value', () => {
    const [before, after] = [new Date(1), new Date(2)];

    expect(shareStructure({ at: before }, { at: after }).at).toBe(after);
  });
});
