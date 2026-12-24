import { isVNode } from 'vue';
import { isPlainObject } from './snapshot';

/**
 * Core copies a tool's options when it builds a block, so a function in `tools`
 * would stay the one from construction. Core gets wrappers instead, and each
 * one calls the function the host passes now at the same path.
 */

type AnyFunction = (...args: unknown[]) => unknown;
type Path = readonly (string | number)[];
type Container = unknown[] | Record<string, unknown>;

export type ToolOptions = Record<string, unknown>;

/** Vue reads the functions of a component definition itself, so it must stay one object. */
const isComponentDefinition = (value: Record<string, unknown>): boolean =>
  typeof value.setup === 'function' || '__name' in value || '__file' in value;

/** An array or plain object of options. `__v_skip` is what `markRaw` sets. */
const isContainer = (value: unknown): value is Container =>
  Array.isArray(value) ||
  (isPlainObject(value) && !isVNode(value) && value.__v_skip !== true && !isComponentDefinition(value));

/** A class goes to core as it is: a proxy of it cannot reach its private static fields. */
const isLiveFunction = (value: unknown): value is AnyFunction =>
  typeof value === 'function' && !/^class\b/.test(Function.prototype.toString.call(value));

const childOf = (value: unknown, key: string | number): unknown =>
  isContainer(value) ? (value as Record<string | number, unknown>)[key] : undefined;

/** Maps each entry. Returns the same object when nothing changed. */
const mapEntries = (node: Container, map: (value: unknown, key: string | number) => unknown): Container => {
  if (Array.isArray(node)) {
    const list = node.map((item, index) => map(item, index));

    return list.some((item, index) => !Object.is(item, node[index])) ? list : node;
  }

  const entries = Object.keys(node).map((key): [string, unknown] => [key, map(node[key], key)]);

  return entries.some(([key, value]) => !Object.is(value, node[key])) ? Object.fromEntries(entries) : node;
};

const sameEntries = (a: Container, b: unknown): boolean => {
  if (!isContainer(b) || Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }

  const keys = Object.keys(a);

  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && Object.is(childOf(a, key), childOf(b, key)))
  );
};

/**
 * Makes every function in `node` live. The host's objects are never changed.
 * @param node - the options to wrap
 * @param readLatest - reads the options the host passes now
 * @param path - where `node` sits in them
 * @param above - the objects around `node`, to stop at a cycle
 */
export const bindFunctions = (
  node: unknown,
  readLatest: () => unknown,
  path: Path = [],
  above: readonly unknown[] = []
): unknown => {
  if (isLiveFunction(node)) {
    return new Proxy(node, {
      apply(original, self: unknown, args: unknown[]): unknown {
        const latest = path.reduce(childOf, readLatest());

        return Reflect.apply(typeof latest === 'function' ? (latest as AnyFunction) : original, self, args);
      },
    });
  }

  if (!isContainer(node) || above.includes(node)) {
    return node;
  }

  return mapEntries(node, (value, key) => bindFunctions(value, readLatest, [...path, key], [...above, node]));
};

/**
 * The options to show now: the host's newest values, with the live wrappers
 * where core has them. Every part that did not change stays the same object as
 * in `previous`, so an inline literal does not redraw the blocks.
 * @param latest - the options the host passes now
 * @param bound - the result of {@link bindFunctions}
 * @param previous - the last result of this function
 * @param above - the objects around `latest`, to stop at a cycle
 */
export const mergeLatest = (
  latest: unknown,
  bound: unknown,
  previous: unknown,
  above: readonly unknown[] = []
): unknown => {
  if (isLiveFunction(latest)) {
    return isLiveFunction(bound) ? bound : latest;
  }

  if (!isContainer(latest) || above.includes(latest)) {
    return latest;
  }

  const next = mapEntries(latest, (value, key) =>
    mergeLatest(value, childOf(bound, key), childOf(previous, key), [...above, latest])
  );

  return sameEntries(next, previous) ? previous : next;
};

/** Reads everything {@link mergeLatest} would, so a watcher sees a change made in place. */
export const trackOptions = (options: unknown): void => {
  mergeLatest(options, undefined, undefined);
};
