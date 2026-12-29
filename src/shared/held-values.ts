/**
 * What is already known about a value the document holds: a list of rows in a block field, a row, or a cell of one.
 * A held value is never written to, so a check that passed once need not run again.
 *
 * Only `hold` starts a record, and only for a value no tool or host code has: one from outside
 * could change after its check. Copies have no record.
 */
const PASSED = Symbol('passed checks');

// A value meets one sanitizer and two forms of its schema per contract; a few contracts share an engine.
const CHECKS_KEPT = 12;

// Every value has `toString`. With only optional members, TypeScript would refuse arrays.
interface Recorded { [PASSED]?: unknown[]; toString(): string }

// Not enumerable, so no copy has it. Not a WeakMap: Go's engine cleans up each entry of one by scanning all the others.
export const hold = (value: Recorded): void => {
  Object.defineProperty(value, PASSED, { value: [] });
};

export const isHeld = (value: Recorded): boolean => value[PASSED] !== undefined;

export const hasPassed = (value: Recorded, check: unknown): boolean => value[PASSED]?.includes(check) === true;

/** Remembers that `check` finds nothing in the value. Does nothing for a value that is not held. */
export const notePassed = (value: Recorded, check: unknown): void => {
  const passed = value[PASSED];

  if (passed === undefined || passed.includes(check)) {
    return;
  }
  passed.push(check);
  if (passed.length > CHECKS_KEPT) {
    passed.shift();
  }
};

/** Whether `fits` holds for every item not already known to pass it. A table has thousands of cells: known ones cost no call. */
export const everyFits = (items: readonly unknown[], fits: (item: unknown) => boolean): boolean => {
  for (const item of items) {
    if ((item as Recorded | null | undefined)?.[PASSED]?.includes(fits) === true) {
      continue;
    }
    if (!fits(item)) {
      return false;
    }
    if (typeof item === 'object' && item !== null) {
      notePassed(item, fits);
    }
  }

  return true;
};

/** The places of the items `check` is not known to find nothing in. One loop with no calls: a table has thousands of cells. */
export const placesToCheck = (items: readonly unknown[], check: unknown): number[] => {
  const places: number[] = [];

  for (const [place, item] of items.entries()) {
    if ((item as Recorded | null | undefined)?.[PASSED]?.includes(check) !== true) {
      places.push(place);
    }
  }

  return places;
};
