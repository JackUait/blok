/**
 * The most numbers that can stay where they are when a list is put in rising
 * order: a longest rising run, gaps allowed.
 * @param numbers - different numbers
 */
export const longestRun = (numbers: readonly number[]): Set<number> => {
  /** At index n: the smallest number that ends a run of n + 1. */
  const ends: number[] = [];
  const before = new Map<number, number | undefined>();

  const slotOf = (number: number, low = 0, high = ends.length): number => {
    if (low >= high) {
      return low;
    }

    const middle = Math.floor((low + high) / 2);

    return ends[middle] < number ? slotOf(number, middle + 1, high) : slotOf(number, low, middle);
  };

  numbers.forEach((number) => {
    const slot = slotOf(number);

    before.set(number, ends[slot - 1]);
    ends[slot] = number;
  });

  const run = new Set<number>();
  const cursor = { number: ends[ends.length - 1] as number | undefined };

  while (cursor.number !== undefined) {
    run.add(cursor.number);
    cursor.number = before.get(cursor.number);
  }

  return new Set([...run].reverse());
};
