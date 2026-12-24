import { isRef, toRaw } from 'vue';

export const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === null || prototype === Object.prototype;
};

const copy = (value: unknown): unknown => {
  if (typeof value !== 'object' || value === null) {
    return value;
  }

  const raw: unknown = isRef(value) ? toRaw(value.value) : toRaw(value);

  if (Array.isArray(raw)) {
    return raw.map(copy);
  }

  if (!isPlainObject(raw)) {
    return raw;
  }

  // Runs on every save of the whole document, so only nested values cost a call.
  const result: Record<string, unknown> = { ...raw };

  for (const key of Object.keys(result)) {
    const entry = result[key];

    if (typeof entry === 'object' && entry !== null) {
      result[key] = copy(entry);
    }
  }

  return result;
};

/**
 * Copies plain arrays and objects all the way down, without Vue proxies or
 * refs. Files, dates and class instances stay the same object.
 *
 * Compare against a copy, never against an object the host still holds: an
 * edit made in place changes both sides, so it looks like no change.
 * @param value - the value to copy
 * @returns a copy that shares no plain array or object with `value`
 */
export const takeSnapshot = <T>(value: T): T => copy(value) as T;
