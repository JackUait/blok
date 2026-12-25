/** Object literals and null-prototype bags. Class instances are not plain. */
export const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const proto: unknown = Object.getPrototypeOf(value);

  return proto === Object.prototype || proto === null;
};

/**
 * Copy a plain object, mapping each value. A getter stays a getter: hosts write
 * `{ get locale() { return locale } }` to pass a live value.
 */
export const mapObject = (
  source: Record<string, unknown>,
  target: Record<string, unknown>,
  map: (value: unknown, key: string) => unknown
): Record<string, unknown> => {
  for (const key of Object.keys(source)) {
    const descriptor = Object.getOwnPropertyDescriptor(source, key);
    const get = descriptor?.get;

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

/** An empty object with the same prototype. */
export const emptyLike = (source: Record<string, unknown>): Record<string, unknown> =>
  Object.create(Object.getPrototypeOf(source) as WeakKey | null) as Record<string, unknown>;
