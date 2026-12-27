/**
 * What is already known about a row (a list inside a block field, or the list of rows itself) that the document holds.
 * A held row is never written to, so a check that passed once need not run again.
 *
 * Only `holdRow` starts a record, and only for a list no tool or host code has: a list from
 * outside could change after its check. Copies have no record.
 */
const PASSED = Symbol('passed checks');

// A row meets one sanitizer and two forms of its schema per contract; a few contracts share an engine.
const CHECKS_KEPT = 12;

interface HeldRow extends Array<unknown> { [PASSED]?: unknown[] }

// Not enumerable, so no copy has it. Not a WeakMap: Go's engine cleans up each entry of one by scanning all the others.
export const holdRow = (row: HeldRow): void => {
  Object.defineProperty(row, PASSED, { value: [] });
};

export const isHeldRow = (row: HeldRow): boolean => row[PASSED] !== undefined;

export const hasPassed = (row: HeldRow, check: unknown): boolean => row[PASSED]?.includes(check) === true;

/** Remembers that `check` finds nothing in the row. Does nothing for a row that is not held. */
export const notePassed = (row: HeldRow, check: unknown): void => {
  const passed = row[PASSED];

  if (passed === undefined || passed.includes(check)) {
    return;
  }
  passed.push(check);
  if (passed.length > CHECKS_KEPT) {
    passed.shift();
  }
};
