/**
 * How tool `config` values are told apart. A config is a host's own channel,
 * not JSON: it may hold React elements, refs, Sets or class instances, which
 * the document `deepEqual` would call equal or recurse into for ever.
 */

import { isValidElement, type ReactElement } from 'react';

export const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const proto: unknown = Object.getPrototypeOf(value);

  return proto === Object.prototype || proto === null;
};

/** React elements, memo and forwardRef components: plain objects that must never be copied. */
const isReactValue = (value: Record<string, unknown>): boolean => '$$typeof' in value;

/** A ref. A copy of it would keep the `current` it had when it was copied. */
const isRef = (value: Record<string, unknown>): boolean => {
  const keys = Object.keys(value);

  return keys.length === 1 && keys[0] === 'current';
};

/** True for a plain object whose entries may be read and rebuilt. */
export const isConfigRecord = (value: unknown): value is Record<string, unknown> =>
  isPlainObject(value) && !isReactValue(value) && !isRef(value);

/** React 18 keeps `ref` on the element, React 19 in its props. */
const refOf = (element: ReactElement): unknown => Object.getOwnPropertyDescriptor(element, 'ref')?.value;

type Pairs = ReadonlyArray<readonly [unknown, unknown]>;

const compare = (a: unknown, b: unknown, parents: Pairs): boolean => {
  if (Object.is(a, b)) {
    return true;
  }

  // Already comparing this pair further up: a config that points at itself.
  if (parents.some(([left, right]) => left === a && right === b)) {
    return true;
  }

  const path: Pairs = [...parents, [a, b]];

  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => compare(item, b[index], path));
  }

  // A host writes `<Icon />` inline, so each of its renders makes a new element.
  if (isValidElement(a) && isValidElement(b)) {
    return a.type === b.type && a.key === b.key && refOf(a) === refOf(b) && compare(a.props, b.props, path);
  }

  if (a instanceof RegExp && b instanceof RegExp) {
    return String(a) === String(b);
  }

  if (a instanceof Date && b instanceof Date) {
    return Object.is(a.getTime(), b.getTime());
  }

  if (a instanceof Set && b instanceof Set) {
    return a.size === b.size && [...a].every((item) => b.has(item));
  }

  if (a instanceof Map && b instanceof Map) {
    return a.size === b.size && [...a].every(([key, value]) => b.has(key) && compare(value, b.get(key), path));
  }

  if (isConfigRecord(a) && isConfigRecord(b)) {
    const keys = Object.keys(a);

    return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && compare(a[key], b[key], path));
  }

  return false;
};

/**
 * True when a config needs no new push to the mounted blocks. Arrays, plain
 * objects, elements, Set, Map, Date and RegExp compare by content, everything
 * else by identity.
 * @param a - one config
 * @param b - the other config
 */
export const equalsLiveConfig = (a: unknown, b: unknown): boolean => compare(a, b, []);
