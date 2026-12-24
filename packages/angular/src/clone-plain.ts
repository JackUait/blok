const isPlainObject = (value: object): boolean => {
  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
};

const cloneValue = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(cloneValue);
  }
  if (typeof value === 'object' && value !== null && isPlainObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, cloneValue(entry)]));
  }

  return value;
};

/**
 * Deep copy of arrays and plain objects. Files, dates and class instances stay
 * by reference.
 * @param value - the value to copy
 */
export const clonePlain = <Value>(value: Value): Value => cloneValue(value) as Value;
