import { emptyLike, isPlainObject, mapObject } from './copy-object.js';

/**
 * Core copies a tool's config when it builds a block, so a function in `tools`
 * would stay the one from construction. Core gets wrappers instead, and each
 * wrapper calls the function the host passes now at the same path.
 */

type AnyFunction = (...args: unknown[]) => unknown;

type Path = readonly (string | number)[];

const resolveAtPath = (root: unknown, path: Path): unknown =>
  path.reduce<unknown>((node, key) => {
    if (Array.isArray(node)) {
      return typeof key === 'number' ? node[key] : undefined;
    }

    return isPlainObject(node) ? node[key] : undefined;
  }, root);

/** Only the call is replaced, so `new` and static members still reach the original. */
const liveFunction = (original: AnyFunction, readLatest: () => unknown): AnyFunction =>
  new Proxy(original, {
    apply(_target, self: unknown, args: unknown[]): unknown {
      const latest = readLatest();

      return Reflect.apply(typeof latest === 'function' ? (latest as AnyFunction) : original, self, args);
    },
  });

/**
 * @param node - the value to wrap
 * @param path - where it sits in the config
 * @param readLatest - reads the current value at a path
 * @param ancestors - objects above this one, to stop at a cycle
 * @returns the same reference when the subtree holds no function
 */
const wrapNode = (
  node: unknown,
  path: Path,
  readLatest: (path: Path) => unknown,
  ancestors: readonly unknown[]
): unknown => {
  if (typeof node === 'function') {
    return liveFunction(node as AnyFunction, () => readLatest(path));
  }

  if (!Array.isArray(node) && !isPlainObject(node)) {
    return node;
  }

  if (ancestors.includes(node)) {
    return node;
  }

  const below = [...ancestors, node];
  const wrap = (value: unknown, key: string | number): unknown => wrapNode(value, [...path, key], readLatest, below);

  if (Array.isArray(node)) {
    const list = node.map((item: unknown, index) => wrap(item, index));

    return list.some((item, index) => item !== node[index]) ? list : node;
  }

  const changed = Object.keys(node).some((key) => wrap(node[key], key) !== node[key]);

  return changed ? mapObject(node, emptyLike(node), wrap) : node;
};

/** The settings core reads itself. Any other key of a `tools` entry is an option of the tool. Same list as in core's `modules/tools.ts`. */
const BLOK_SETTINGS: ReadonlySet<string> = new Set([
  'class',
  'inlineToolbar',
  'tunes',
  'shortcut',
  'toolbox',
  'config',
  'isInternal',
]);

const optionKeys = (entry: Record<string, unknown>): string[] =>
  Object.keys(entry).filter((key) => !BLOK_SETTINGS.has(key));

/** The options of a `tools` entry, as core merges them: `config`, then the keys beside `class`. */
export const toolConfigOf = (entry: unknown): Record<string, unknown> => {
  if (!isPlainObject(entry)) {
    return {};
  }
  const flat = Object.fromEntries(optionKeys(entry).map((key) => [key, entry[key]]));

  return isPlainObject(entry.config) ? { ...entry.config, ...flat } : flat;
};

/**
 * Copy `tools` with every function in a tool's options made live. Tool classes
 * and other values pass through; the host's objects are never changed.
 * @param tools - the `tools` map
 * @param getLatestTools - reads the host's current `tools`
 */
export const bindLiveToolConfigFunctions = (tools: unknown, getLatestTools: () => unknown): unknown => {
  if (!isPlainObject(tools)) {
    return tools;
  }

  const result: Record<string, unknown> = {};

  for (const [name, entry] of Object.entries(tools)) {
    if (!isPlainObject(entry)) {
      result[name] = entry;

      continue;
    }

    const readLatest = (path: Path): unknown => {
      const latest = getLatestTools();

      return resolveAtPath(toolConfigOf(isPlainObject(latest) ? latest[name] : undefined), path);
    };
    const bound: Record<string, unknown> = { ...entry };

    for (const key of optionKeys(entry)) {
      bound[key] = wrapNode(entry[key], [key], readLatest, []);
    }
    if (isPlainObject(entry.config)) {
      bound.config = wrapNode(entry.config, [], readLatest, []);
    }
    result[name] = bound;
  }

  return result;
};

const sameNode = (a: unknown, b: unknown, ancestors: readonly unknown[]): boolean => {
  if (Object.is(a, b)) {
    return true;
  }

  const sameKind = Array.isArray(a) ? Array.isArray(b) : isPlainObject(a) && isPlainObject(b);

  if (!sameKind || ancestors.includes(a)) {
    return false;
  }

  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);

  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && sameNode(left[key], right[key], [...ancestors, a]))
  );
};

/**
 * Compare two tool configs. Only arrays and plain objects are compared by
 * content: two different Sets have no keys, so by content they look equal.
 */
export const sameConfig = (a: unknown, b: unknown): boolean => sameNode(a, b, []);
