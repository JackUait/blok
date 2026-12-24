/**
 * Live tool-config functions: the reason a consumer should never have to freeze
 * callback identities (`useState(() => ...)`) or recreate the editor to get
 * fresh closures into tool configs.
 *
 * Core snapshots each tool's config when a block instance is constructed
 * (`ToolClass.settings` builds a merged copy), so a function passed in `tools`
 * at editor construction would otherwise be pinned forever — consumers worked
 * around it by freezing identities and smuggling live values through external
 * stores. Instead, `useBlok` hands core STABLE wrapper functions that delegate
 * to whatever closure the LATEST render passed at the same config path. New
 * render → new closure → the wrapper calls it; the editor is never recreated.
 */

import { isConfigRecord, isPlainObject } from './live-config-equal';

type AnyFunction = (...args: unknown[]) => unknown;

/** Walk `root` down `path`, returning undefined the moment the shape diverges. */
const resolveAtPath = (root: unknown, path: readonly (string | number)[]): unknown =>
  path.reduce<unknown>((node, key) => {
    if (Array.isArray(node)) {
      return typeof key === 'number' ? node[key] : undefined;
    }

    if (isPlainObject(node)) {
      return node[key];
    }

    return undefined;
  }, root);

/**
 * Build the component-facing `config` for a react block from the LATEST render's
 * raw config, preferring the stable live wrapper from `wrappedConfig` wherever
 * both sides hold a function at the same path. The result carries the newest
 * non-function VALUES while keeping function identities stable across renders
 * (wrappers already delegate to the latest closure), so a deep-equal dedupe of
 * successive results only fires when a value genuinely changed.
 */
export const buildLiveBlockConfig = (
  wrappedConfig: unknown,
  latestConfig: unknown
): Record<string, unknown> => {
  // The nodes above the current one: a config that points at itself stops there.
  const merge = (latest: unknown, wrapped: unknown, parents: readonly unknown[]): unknown => {
    if (typeof latest === 'function') {
      return typeof wrapped === 'function' ? wrapped : latest;
    }

    if (parents.includes(latest)) {
      return latest;
    }

    const path = [...parents, latest];

    if (Array.isArray(latest)) {
      const wrappedArray = Array.isArray(wrapped) ? wrapped : [];

      return latest.map((item, index) => merge(item, wrappedArray[index], path));
    }

    if (isConfigRecord(latest)) {
      const wrappedObject = isPlainObject(wrapped) ? wrapped : {};
      const result: Record<string, unknown> = {};

      for (const [key, value] of Object.entries(latest)) {
        result[key] = merge(value, wrappedObject[key], path);
      }

      return result;
    }

    return latest;
  };

  const merged = merge(latestConfig, wrappedConfig, []);

  return isPlainObject(merged) ? merged : {};
};

/**
 * A stand-in for `original` that always runs what `getLatest` returns. A Proxy,
 * so a class still works with `new`, `extends`, `instanceof` and its statics.
 */
const liveFunction = (original: AnyFunction, getLatest: () => AnyFunction): AnyFunction => {
  const live: AnyFunction = new Proxy(original, {
    // Keeps the call-site `this`: config functions may be methods of their config object.
    apply: (_target, self: unknown, args: unknown[]): unknown => Reflect.apply(getLatest(), self, args),
    construct: (_target, args: unknown[], newTarget): Record<string, unknown> => {
      const latest = getLatest();

      return Reflect.construct(latest, args, newTarget === live ? latest : newTarget) as Record<string, unknown>;
    },
  });

  return live;
};

/**
 * Return a copy of `tools` where every function inside a tool's `config` is
 * replaced by a stable wrapper that calls the function found at the same path
 * in `getLatestTools()` (falling back to the construction-time original when
 * the latest config no longer carries one). Tool classes and non-function
 * values pass through untouched; the consumer's objects are never mutated.
 */
export const bindLiveToolConfigFunctions = (tools: unknown, getLatestTools: () => unknown): unknown => {
  if (!isPlainObject(tools)) {
    return tools;
  }

  const result: Record<string, unknown> = {};

  for (const [name, entry] of Object.entries(tools)) {
    if (!isPlainObject(entry) || !isPlainObject(entry.config)) {
      result[name] = entry;

      continue;
    }

    const wrapNode = (node: unknown, path: readonly (string | number)[], parents: readonly unknown[]): unknown => {
      if (typeof node === 'function') {
        const original = node as AnyFunction;

        return liveFunction(original, () => {
          const latestTools = getLatestTools();
          const latestEntry = isPlainObject(latestTools) ? latestTools[name] : undefined;
          const latestConfig = isPlainObject(latestEntry) ? latestEntry.config : undefined;
          const latest = resolveAtPath(latestConfig, path);

          return typeof latest === 'function' ? (latest as AnyFunction) : original;
        });
      }

      // Only a node above this one is a cycle. One object in two slots is wrapped twice.
      if (parents.includes(node)) {
        return node;
      }

      if (Array.isArray(node)) {
        return node.map((item, index) => wrapNode(item, [...path, index], [...parents, node]));
      }

      if (isConfigRecord(node)) {
        const wrapped: Record<string, unknown> = {};

        for (const [key, value] of Object.entries(node)) {
          wrapped[key] = wrapNode(value, [...path, key], [...parents, node]);
        }

        return wrapped;
      }

      return node;
    };

    result[name] = { ...entry, config: wrapNode(entry.config, [], []) };
  }

  return result;
};
