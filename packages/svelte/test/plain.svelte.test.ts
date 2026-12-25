import { describe, expect, it } from 'vitest';
import { snapshot, toPlain } from '../src/plain.svelte.js';

class Uploader {
  public upload(): string {
    return 'ok';
  }
}

describe('toPlain', () => {
  it('returns the same reference when no $state proxy is inside', () => {
    const config = { a: [1, { b: 2 }], fn: (): void => undefined };

    expect(toPlain(config)).toBe(config);
  });

  it('gives core a value structuredClone can copy', () => {
    const doc = $state({ blocks: [{ id: 'a', type: 'paragraph', data: { text: 'x' } }] });

    expect(() => structuredClone(doc)).toThrow();
    expect(structuredClone(toPlain(doc))).toEqual({ blocks: [{ id: 'a', type: 'paragraph', data: { text: 'x' } }] });
  });

  it('finds a proxy inside a plain object, and leaves the other branches alone', () => {
    const inner = $state({ x: 1 });
    const untouched = { y: 2 };
    const plain = toPlain({ inner, untouched });

    expect(() => structuredClone(plain)).not.toThrow();
    expect(plain.untouched).toBe(untouched);
  });

  it('keeps functions, classes and class instances', () => {
    const uploader = new Uploader();
    const fn = (): void => undefined;
    const config = $state({ uploader, Uploader, fn });
    const plain = toPlain(config);

    expect(plain.uploader).toBe(uploader);
    expect(plain.uploader.upload()).toBe('ok');
    expect(plain.Uploader).toBe(Uploader);
    expect(plain.fn).toBe(fn);
  });

  it('keeps a getter live when a neighbour is copied', () => {
    let locale = 'en';
    const proxy = $state({ x: 1 });
    const plain = toPlain({
      get locale() {
        return locale;
      },
      proxy,
    });

    locale = 'fr';

    expect(plain.locale).toBe('fr');
  });

  it('returns a cyclic plain object as is, and copies a cyclic one with a proxy', () => {
    const cyclic: Record<string, unknown> = { a: 1 };

    cyclic.self = cyclic;
    expect(toPlain(cyclic)).toBe(cyclic);

    const proxy = $state({ x: 1 });

    cyclic.proxy = proxy;
    const copy = toPlain(cyclic);

    expect(copy).not.toBe(cyclic);
    expect(copy.self).toBe(copy);
  });

  it('copies null-prototype objects that hold a proxy', () => {
    const bag: Record<string, unknown> = Object.create(null) as Record<string, unknown>;

    const proxy = $state([1]);

    bag.proxy = proxy;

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
});
