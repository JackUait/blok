/**
 * Core copies a tool's config when it builds a block, so a function in `tools`
 * would stay the one from construction. Core gets wrappers instead, and each
 * wrapper calls the function the host passes now at the same path.
 */

import type { ToolSettings } from '@/types/tools';

type AnyFunction = (...args: unknown[]) => unknown;

type PlainObject = Record<string, unknown>;

type Path = readonly (string | number)[];

/** Object literals and null-prototype bags. Class instances are not plain. */
export const isPlainObject = (value: unknown): value is PlainObject => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const proto: unknown = Object.getPrototypeOf(value);

  return proto === Object.prototype || proto === null;
};

const resolveAtPath = (root: unknown, path: Path): unknown =>
  path.reduce<unknown>((node, key) => {
    if (Array.isArray(node)) {
      return typeof key === 'number' ? node[key] : undefined;
    }

    return isPlainObject(node) ? node[key] : undefined;
  }, root);

/** A class is a value: core or the tool builds it, nobody calls it. */
const isClass = (value: AnyFunction): boolean => /^class\b/.test(Function.prototype.toString.call(value));

const isCallback = (value: unknown): value is AnyFunction =>
  typeof value === 'function' && !isClass(value as AnyFunction);

/** Only the call is replaced, so `new` and static members still reach the original. */
const liveFunction = (original: AnyFunction, readLatest: () => unknown): AnyFunction =>
  new Proxy(original, {
    apply(_target, self: unknown, args: unknown[]): unknown {
      const latest = readLatest();

      return Reflect.apply(isCallback(latest) ? latest : original, self, args);
    },
  });

/** A getter stays a getter: hosts write `{ get locale() { … } }` to pass a live value. */
const mapObject = (source: PlainObject, map: (value: unknown, key: string) => unknown): PlainObject => {
  const target = Object.create(Object.getPrototypeOf(source) as WeakKey | null) as PlainObject;

  for (const key of Object.keys(source)) {
    const get = Object.getOwnPropertyDescriptor(source, key)?.get;

    Object.defineProperty(target, key, {
      configurable: true,
      enumerable: true,
      ...(get === undefined
        ? { value: map(source[key], key), writable: true }
        : { get: () => map(get.call(source), key) }),
    });
  }

  return target;
};

/**
 * @param node - the value to wrap
 * @param path - where it sits in the config
 * @param readLatest - reads the current value at a path
 * @param ancestors - objects above this one, to stop at a cycle
 * @returns the same reference when the subtree holds no callback
 */
const wrapNode = (
  node: unknown,
  path: Path,
  readLatest: (path: Path) => unknown,
  ancestors: readonly unknown[]
): unknown => {
  if (isCallback(node)) {
    return liveFunction(node, () => readLatest(path));
  }

  if ((!Array.isArray(node) && !isPlainObject(node)) || ancestors.includes(node)) {
    return node;
  }

  const below = [...ancestors, node];
  const wrap = (value: unknown, key: string | number): unknown => wrapNode(value, [...path, key], readLatest, below);

  if (Array.isArray(node)) {
    const list = node.map((item: unknown, index) => wrap(item, index));

    return list.some((item, index) => item !== node[index]) ? list : node;
  }

  return Object.keys(node).some((key) => wrap(node[key], key) !== node[key]) ? mapObject(node, wrap) : node;
};

/** The settings core reads itself. Any other key of a `tools` entry is an option of the tool. Same list as in core's `modules/tools.ts`. */
const BLOK_SETTINGS: ReadonlySet<string> = new Set<keyof ToolSettings | 'isInternal'>([
  'class',
  'inlineToolbar',
  'tunes',
  'shortcut',
  'toolbox',
  'config',
  'isInternal',
]);

const optionKeys = (entry: PlainObject): string[] => Object.keys(entry).filter((key) => !BLOK_SETTINGS.has(key));

/**
 * The options of a `tools` entry, as core merges them: `config`, then the keys beside `class`.
 * @param entry - one value of the `tools` map
 */
export const toolConfigOf = (entry: unknown): PlainObject => {
  if (!isPlainObject(entry)) {
    return {};
  }
  const flat = Object.fromEntries(optionKeys(entry).map((key) => [key, entry[key]]));

  return isPlainObject(entry.config) ? { ...entry.config, ...flat } : flat;
};

/**
 * Copies one `tools` entry with every callback in its options made live. The
 * host's objects are never changed.
 * @param entry - one value of the `tools` map
 * @param readLatestEntry - reads the host's current entry of the same tool
 */
export const bindLiveCallbacks = (entry: unknown, readLatestEntry: () => unknown): unknown => {
  if (!isPlainObject(entry)) {
    return entry;
  }

  const readLatest = (path: Path): unknown => resolveAtPath(toolConfigOf(readLatestEntry()), path);

  return {
    ...entry,
    ...Object.fromEntries(optionKeys(entry).map((key) => [key, wrapNode(entry[key], [key], readLatest, [])])),
    ...(isPlainObject(entry.config) ? { config: wrapNode(entry.config, [], readLatest, []) } : {}),
  };
};

const sameNode = (a: unknown, b: unknown, ancestors: readonly unknown[]): boolean => {
  // A callback is live already, so a new one changes nothing.
  if (Object.is(a, b) || (isCallback(a) && isCallback(b))) {
    return true;
  }

  const sameKind = Array.isArray(a) ? Array.isArray(b) : isPlainObject(a) && isPlainObject(b);

  if (!sameKind || ancestors.includes(a)) {
    return false;
  }

  const left = a as PlainObject;
  const right = b as PlainObject;
  const keys = Object.keys(left);

  return keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && sameNode(left[key], right[key], [...ancestors, a]));
};

/**
 * Compares two tool configs. Only arrays and plain objects are compared by
 * content: two different Sets have no keys, so by content they look equal.
 * @param a - one config
 * @param b - the other config
 */
export const sameToolConfig = (a: unknown, b: unknown): boolean => sameNode(a, b, []);
