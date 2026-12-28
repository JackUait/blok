interface Band {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const hasPlace = ({ width, height }: DOMRect): boolean => width > 0 && height > 0;

/** A place in a list and the box measured there. */
interface Found {
  at: number;
  rect: DOMRect;
}

interface StackSearch {
  length: number;
  rectAt: (at: number) => DOMRect;
  /** Must hold for every item after the first one it holds for. */
  isPast: (rect: DOMRect, at: number) => boolean;
  /** Nothing before this one is past. Default: the first. */
  low?: number;
  /** Where to look next, for a caller that remembers sizes. Without it, or when it gives null, the middle. */
  guess?: (tries: number) => number | null;
  /** The items in `[from, to)` were asked and have no place. */
  onHidden?: (from: number, to: number) => void;
  /** After each measured item: the nearest ones known on both sides, and whether the search is over. */
  onStep?: (seen: { found: Found; above: Found | null; below: Found | null; isOver: boolean }) => void;
}

/**
 * The one search for a height in items that lie down the page in their order:
 * it halves what is left, so a pointer move over thousands measures about ten.
 * `blocksBetween` uses it with remembered heights as guesses. Items without a
 * place (hidden ones) are passed over.
 * @returns `low`: the end of what is not past; `past`: the first item that is, with a place, or the length
 */
export const searchStack = ({ length, rectAt, isPast, low = 0, guess, onHidden, onStep }: StackSearch): { low: number; past: number } => {
  const range: { low: number; high: number; above: Found | null; below: Found | null; tries: number } =
    { low, high: length, above: null, below: null, tries: 0 };

  while (range.low < range.high) {
    const wanted = guess?.(range.tries++) ?? Math.floor((range.low + range.high) / 2);
    const at = Math.min(Math.max(wanted, range.low), range.high - 1);
    const found = { at, rect: rectAt(at) };

    while (!hasPlace(found.rect) && found.at + 1 < range.high) {
      found.at++;
      found.rect = rectAt(found.at);
    }

    const isShown = hasPlace(found.rect);

    onHidden?.(at, isShown ? found.at : range.high);
    if (!isShown) {
      range.high = at;
      continue;
    }
    if (isPast(found.rect, found.at)) {
      range.high = at;
      range.below = found;
    } else {
      range.low = found.at + 1;
      range.above = found;
    }
    onStep?.({ found, above: range.above, below: range.below, isOver: range.low >= range.high });
  }

  return { low: range.low, past: range.below?.at ?? length };
};

/**
 * The index of the first item that `isPast` holds for, or the length. Nothing
 * is kept, so nothing goes stale. See {@link searchStack}.
 * @param items - a list, best a live `children`
 * @param isPast - told where the item is now
 */
export const firstPast = (items: ArrayLike<Element>, isPast: (rect: DOMRect, item: Element) => boolean): number =>
  searchStack({
    length: items.length,
    rectAt: (at) => items[at].getBoundingClientRect(),
    isPast: (rect, at) => isPast(rect, items[at]),
  }).past;

/** Where the row before `end` starts: items side by side share their top, not their bottom. */
const rowBefore = (items: ArrayLike<Element>, end: number): number => {
  const row: { at: number; top: number | null } = { at: end, top: null };

  while (row.at > 0) {
    const rect = items[row.at - 1].getBoundingClientRect();

    if (hasPlace(rect) && row.top !== null && Math.abs(rect.top - row.top) > 0.5) {
      break;
    }
    row.top = hasPlace(rect) ? rect.top : row.top;
    row.at--;
  }

  return row.at;
};

/**
 * The items a box in client coordinates touches, in order. For one column of
 * cards, one list of rows, or a grid whose rows hold several cards with their
 * tops in line. Columns next to each other (a board, the days of a calendar)
 * are one list each.
 */
export const itemsTouching = (items: ArrayLike<Element>, band: Band): Element[] => {
  // Only the last row that starts above the box can reach into it.
  const from = rowBefore(items, firstPast(items, (rect) => rect.top >= band.top));
  const touched: Element[] = [];

  for (const item of Array.prototype.slice.call(items, from) as Element[]) {
    const rect = item.getBoundingClientRect();

    if (hasPlace(rect) && rect.top >= band.bottom) {
      break;
    }
    if (hasPlace(rect) && rect.right > band.left && rect.left < band.right && rect.bottom > band.top) {
      touched.push(item);
    }
  }

  return touched;
};
