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

const at = (root: unknown, path: Path): unknown => path.reduce(childOf, root);

const bindFunction = (original: AnyFunction, readLatest: () => unknown, path: Path): AnyFunction => {
  const parentPath = path.slice(0, -1);
  const key = path[path.length - 1];
  const live: AnyFunction = new Proxy(original, {
    apply(_target, self: unknown, args: unknown[]): unknown {
      const root = readLatest();
      const latest = at(root, path);

      if (typeof latest !== 'function') {
        return Reflect.apply(original, self, args);
      }

      // A method called on our copy: `this` must be the host's object, or its state goes stale.
      // Options themselves stay out, since core copies those anyway.
      const isMethodCall = parentPath.length > 0 && childOf(self, key) === live;

      return Reflect.apply(latest as AnyFunction, isMethodCall ? at(root, parentPath) : self, args);
    },
  });

  return live;
};

/**
 * Makes the plain values of a bound copy read and write the host's object.
 * @param copy - what {@link mapEntries} made of `node`
 * @param node - the host's object at construction
 * @param readHost - reads the host's object now
 */
const linkValues = (copy: Container, node: Container, readHost: () => unknown): Container => {
  if (copy === node || Array.isArray(copy) || Array.isArray(node)) {
    return copy;
  }

  const host = (): Record<string, unknown> => {
    const latest = readHost();

    return isContainer(latest) && !Array.isArray(latest) ? latest : node;
  };

  for (const key of Object.keys(copy).filter((name) => Object.is(copy[name], node[name]))) {
    Object.defineProperty(copy, key, {
      get: () => host()[key],
      set: (value: unknown) => {
        host()[key] = value;
      },
      enumerable: true,
      configurable: true,
    });
  }

  return copy;
};

/**
 * Makes every function in `node` live. The host's objects are never changed.
 * @param node - the options to wrap
 * @param readLatest - reads the options the host passes now
 * @param linksValues - also keep the values next to a nested function in step.
 *   Not for options that go through {@link mergeLatest}: it could not see them change.
 * @param path - where `node` sits in them
 * @param above - the objects around `node`, to stop at a cycle
 */
export const bindFunctions = (
  node: unknown,
  readLatest: () => unknown,
  linksValues = false,
  path: Path = [],
  above: readonly unknown[] = []
): unknown => {
  if (isLiveFunction(node)) {
    return bindFunction(node, readLatest, path);
  }

  if (!isContainer(node) || above.includes(node)) {
    return node;
  }

  const bound = mapEntries(node, (value, key) =>
    bindFunctions(value, readLatest, linksValues, [...path, key], [...above, node])
  );

  return linksValues && path.length > 0 ? linkValues(bound, node, () => at(readLatest(), path)) : bound;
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
