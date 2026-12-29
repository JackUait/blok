/** `Object.fromEntries(Object.entries(record).map(...))` with no lists in between: it runs for every block of a large batch. */
export const mapRecord = <Value>(record: Record<string, unknown>, make: (value: unknown, key: string) => Value): Record<string, Value> => {
  const made: Record<string, Value> = {};

  for (const key of Object.keys(record)) {
    const value = make(record[key], key);

    // Assigning this one would set the prototype.
    if (key === '__proto__') {
      Object.defineProperty(made, key, { value, enumerable: true, writable: true, configurable: true });
    } else {
      made[key] = value;
    }
  }

  return made;
};
