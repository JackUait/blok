import { isPlainObject } from './live-config-equal';

/**
 * Deep copy of arrays and plain objects. Files, dates and class instances stay
 * by reference. The copy itself is frozen, not what it holds.
 * @param value - the value to copy
 */
export const copyPlain = <Value>(value: Value): Value => {
  // Also ends a value that points at itself.
  const copies = new Map<unknown, unknown>();
  const copy = (node: unknown): unknown => {
    if (!(Array.isArray(node) || isPlainObject(node))) {
      return node;
    }

    if (copies.has(node)) {
      return copies.get(node);
    }

    if (Array.isArray(node)) {
      const list: unknown[] = [];

      copies.set(node, list);
      node.forEach((item) => list.push(copy(item)));

      return list;
    }

    const record: Record<string, unknown> = {};

    copies.set(node, record);
    for (const [key, entry] of Object.entries(node)) {
      // Not an assignment: a `__proto__` key would change the prototype.
      Object.defineProperty(record, key, { value: copy(entry), enumerable: true, writable: true, configurable: true });
    }

    return record;
  };

  const result = copy(value) as Value;

  Object.freeze(result);

  return result;
};
