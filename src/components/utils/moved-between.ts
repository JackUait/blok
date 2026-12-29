export interface Moved<T> {
  items: T[];
  /** Whether the items kept their order among themselves. */
  isRun: boolean;
}

/**
 * The items to take out of `before` and put back elsewhere to get `after`, in
 * order: the shorter of two runs that changed places, else all that differ.
 * Null when the lists do not hold the same number of items.
 * @param before - the old order
 * @param after - the same items in the new order
 */
export const movedBetween = <T>(before: readonly T[], after: readonly T[]): Moved<T> | null => {
  if (before.length !== after.length) {
    return null;
  }

  const range = { from: 0, to: before.length };

  while (range.from < range.to && before[range.from] === after[range.from]) {
    range.from++;
  }
  while (range.to > range.from && before[range.to - 1] === after[range.to - 1]) {
    range.to--;
  }

  const old = before.slice(range.from, range.to);
  const now = after.slice(range.from, range.to);
  const split = old.indexOf(now[0]);
  const isSwap = split > 0 && now.every((item, at) => item === old[(split + at) % old.length]);

  if (!isSwap) {
    return { items: now, isRun: now.length < 2 };
  }

  return { items: split <= old.length / 2 ? old.slice(0, split) : old.slice(split), isRun: true };
};
