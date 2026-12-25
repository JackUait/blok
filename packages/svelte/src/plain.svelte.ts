import { emptyLike, isPlainObject, mapObject } from './copy-object.js';

/**
 * `$state()` returns an existing proxy unchanged and wraps a plain object.
 * `Object.is`, not `===`: Svelte rewrites `===` in dev and warns.
 */
const passesThrough = (value: Record<string, unknown> | unknown[]): boolean => {
  const probe = $state(value);

  return Object.is(probe, value);
};

const isContainer = (value: unknown): value is Record<string, unknown> | unknown[] =>
  Array.isArray(value) || isPlainObject(value);

/** `$state()` never wraps null-prototype objects, so passing through proves nothing there. */
const isProxy = (value: Record<string, unknown> | unknown[]): boolean => Object.getPrototypeOf(value) !== null && passesThrough(value);

const hasProxy = (value: unknown, seen: Set<unknown>): boolean => {
  if (!isContainer(value) || seen.has(value)) {
    return false;
  }

  if (isProxy(value)) {
    return true;
  }
  seen.add(value);

  return Object.values(value).some((item) => hasProxy(item, seen));
};

const copy = (value: unknown, copies: Map<unknown, unknown>): unknown => {
  if (!isContainer(value)) {
    return value;
  }

  const known = copies.get(value);

  if (known !== undefined) {
    return known;
  }

  if (!hasProxy(value, new Set())) {
    return value;
  }

  if (Array.isArray(value)) {
    const list: unknown[] = [];

    copies.set(value, list);
    for (const item of value) {
      list.push(copy(item, copies));
    }

    return list;
  }

  const target = emptyLike(value);

  copies.set(value, target);

  return mapObject(value, target, (item) => copy(item, copies));
};

/**
 * Take `$state` proxies out of a value before core sees it: `structuredClone`
 * throws on them. Class instances and functions pass by reference
 * (`$state.snapshot` would strip their methods). A value with no proxy inside
 * comes back as the same reference.
 */
export function toPlain<T>(value: T): T {
  // The server build has no proxies: there `$state()` returns its argument.
  if (!isContainer(value) || passesThrough({})) {
    return value;
  }

  return copy(value, new Map()) as T;
}

/** A deep copy of arrays and plain objects, for a baseline the host cannot edit in place. */
export function snapshot<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item: unknown) => snapshot(item)) as T;
  }

  if (!isPlainObject(value)) {
    return value;
  }

  const result: Record<string, unknown> = {};

  for (const key of Object.keys(value)) {
    result[key] = snapshot(value[key]);
  }

  return result as T;
}
