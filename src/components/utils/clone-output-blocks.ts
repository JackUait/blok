import type { OutputBlockData } from '../../../types';

/** A literal, an `Object.create(null)` or one from another realm. Not a class instance. */
const isPlainObject = (value: WeakKey): boolean => {
  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === null || Object.getPrototypeOf(prototype) === null;
};

const copyValue = (value: unknown, seen: Map<WeakKey, unknown>): unknown => {
  if (typeof value !== 'object' || value === null) {
    return value;
  }

  const known = seen.get(value);

  if (known !== undefined) {
    return known;
  }

  if (Array.isArray(value)) {
    const list: unknown[] = [];

    seen.set(value, list);
    value.forEach((item: unknown, index) => {
      list[index] = copyValue(item, seen);
    });
    list.length = value.length;

    return list;
  }

  if (isPlainObject(value)) {
    const record = {};

    seen.set(value, record);
    for (const [key, entry] of Object.entries(value)) {
      // Defined, not assigned: `record.__proto__ = x` would set the prototype.
      Object.defineProperty(record, key, { value: copyValue(entry, seen), configurable: true, enumerable: true, writable: true });
    }

    return record;
  }

  // structuredClone turns a class instance into a bare object, so keep those.
  if (Object.prototype.toString.call(value) === '[object Object]') {
    return value;
  }

  try {
    const copy: unknown = structuredClone(value);

    seen.set(value, copy);

    return copy;
  } catch {
    return value;
  }
};

/**
 * Deep copy of plain objects and arrays. Unlike structuredClone it reads
 * through a Proxy (Vue `reactive`, a Solid store, Svelte `$state`) and keeps
 * functions and class instances by reference instead of throwing.
 * @param value - host-owned value
 */
export const copyHostData = <T>(value: T): T => copyValue(value, new Map()) as T;

/**
 * Deep-clone caller-provided document blocks at the editor's public
 * boundaries (constructor `data`, `blocks.render()`), so the editor never
 * mutates or retains caller-owned objects — host apps pass data straight from
 * their state stores, where it may be deep-frozen (Redux/Immer) or a Proxy.
 * @param blocks - caller-owned blocks array
 */
export function cloneOutputBlocks(blocks: OutputBlockData[]): OutputBlockData[] {
  return blocks.map((block) => {
    try {
      return structuredClone(block);
    } catch {
      return copyHostData(block);
    }
  });
}
