import { emptyLike, isPlainObject, mapObject } from './copy-object';
import { solid } from './solid-runtime';

type Container = Record<string, unknown> | unknown[];

const isContainer = (value: unknown): value is Container => Array.isArray(value) || isPlainObject(value);

const hasProxy = (value: unknown, seen: Set<unknown>): boolean => {
  if (!isContainer(value) || seen.has(value)) {
    return false;
  }

  if (solid.isStore(value)) {
    return true;
  }
  seen.add(value);

  return Object.values(value).some((item) => hasProxy(item, seen));
};

const copyObject = (value: Record<string, unknown>, target: Record<string, unknown>, copies: Map<unknown, unknown>): unknown =>
  solid.isStore(value)
    ? // A store describes each key as a getter. Kept, the copy would follow later edits.
      Object.assign(target, Object.fromEntries(Object.keys(value).map((key) => [key, copy(value[key], copies)])))
    : mapObject(value, target, (item) => copy(item, copies));

function copy(value: unknown, copies: Map<unknown, unknown>): unknown {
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

  return copyObject(value, target, copies);
}

/**
 * Take store proxies out of a value before core sees it: `structuredClone`
 * throws on them. Class instances and functions pass by reference. A value with
 * no proxy inside comes back as the same reference. Reads of a store are
 * tracked, so call it in the `read` half of an effect to follow in-place edits.
 */
export function toPlain<T>(value: T): T {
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

  return Object.fromEntries(Object.keys(value).map((key) => [key, snapshot(value[key])])) as T;
}

/** Stops at the first difference. */
const isEqual = (previous: unknown, next: unknown): boolean => {
  if (Object.is(previous, next)) {
    return true;
  }

  if (Array.isArray(previous) && Array.isArray(next)) {
    return previous.length === next.length && previous.every((item, index) => isEqual(item, next[index]));
  }

  if (!isPlainObject(previous) || !isPlainObject(next)) {
    return false;
  }
  const keys = Object.keys(next);

  return (
    keys.length === Object.keys(previous).length && keys.every((key) => key in previous && isEqual(previous[key], next[key]))
  );
};

/** How many items from one end are equal, up to `limit`. `at` gives the two items at a step. */
const equalRun = (limit: number, at: (step: number) => [unknown, unknown]): number => {
  const run = { length: 0 };

  while (run.length < limit && isEqual(...at(run.length))) {
    run.length += 1;
  }

  return run.length;
};

/**
 * Match rows from both ends, so one added or removed row leaves the others as they were.
 * Call `shareStructure` once per row: a second call doubles the time on each level of a tree.
 */
const shareList = (previous: unknown[], next: unknown[]): unknown[] => {
  if (previous.length === next.length) {
    const shared = next.map((item, index) => shareStructure(previous[index], item));

    return shared.every((item, index) => Object.is(item, previous[index])) ? previous : shared;
  }
  const shorter = Math.min(previous.length, next.length);
  const head = equalRun(shorter, (step) => [previous[step], next[step]]);
  const tail = equalRun(shorter - head, (step) => [previous[previous.length - 1 - step], next[next.length - 1 - step]]);
  const changed = next
    .slice(head, next.length - tail)
    .map((item, step) => (head + step < previous.length - tail ? shareStructure(previous[head + step], item) : item));

  return [...previous.slice(0, head), ...changed, ...previous.slice(previous.length - tail)];
};

const shareObject = (previous: Record<string, unknown>, next: Record<string, unknown>): Record<string, unknown> => {
  const keys = Object.keys(next);
  const entries = keys.map((key): [string, unknown] => [
    key,
    key in previous ? shareStructure(previous[key], next[key]) : next[key],
  ]);
  const isSame =
    keys.length === Object.keys(previous).length &&
    entries.every(([key, value]) => key in previous && Object.is(value, previous[key]));

  return isSame ? previous : Object.fromEntries(entries);
};

/**
 * `next`, with the references of `previous` for every part that did not change.
 * So a `<For>` over a list in the data keeps its rows. Plain data only: a cycle
 * would never end.
 */
export function shareStructure<T>(previous: T, next: T): T {
  if (Object.is(previous, next)) {
    return previous;
  }

  if (Array.isArray(previous) && Array.isArray(next)) {
    return shareList(previous, next) as T;
  }

  if (!isPlainObject(previous) || !isPlainObject(next)) {
    return next;
  }
  const shared = shareObject(previous, next);

  return (shared !== previous && Object.isFrozen(next) ? Object.freeze(shared) : shared) as T;
}
