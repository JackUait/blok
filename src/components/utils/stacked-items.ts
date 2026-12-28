interface Band {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const hasPlace = ({ width, height }: DOMRect): boolean => width > 0 && height > 0;

/**
 * The index of the first item that `isPast` holds for, or the length. The items
 * must lie down the page in their order, and `isPast` must hold for every item
 * after the first one: it halves the list, so a pointer move over thousands of
 * cards measures about ten. Nothing is kept, so nothing goes stale. Items
 * without a place (hidden ones) are passed over.
 * @param items - a list, best a live `children`
 * @param isPast - told where the item is now
 */
export const firstPast = (items: ArrayLike<Element>, isPast: (rect: DOMRect, item: Element) => boolean): number => {
  const range = { low: 0, high: items.length, past: items.length };

  while (range.low < range.high) {
    const middle = Math.floor((range.low + range.high) / 2);
    const shown = { at: middle, rect: items[middle].getBoundingClientRect() };

    while (!hasPlace(shown.rect) && shown.at + 1 < range.high) {
      shown.at++;
      shown.rect = items[shown.at].getBoundingClientRect();
    }

    if (!hasPlace(shown.rect)) {
      range.high = middle;
    } else if (isPast(shown.rect, items[shown.at])) {
      range.high = middle;
      range.past = shown.at;
    } else {
      range.low = shown.at + 1;
    }
  }

  return range.past;
};

/**
 * The items a box in client coordinates touches, in order. For a box drawn
 * over one column of cards or one list of rows. See {@link firstPast}.
 */
export const itemsTouching = (items: ArrayLike<Element>, band: Band): Element[] => {
  const from = firstPast(items, (rect) => rect.bottom > band.top);
  const touched: Element[] = [];

  for (const item of Array.prototype.slice.call(items, from) as Element[]) {
    const rect = item.getBoundingClientRect();

    if (hasPlace(rect) && rect.top >= band.bottom) {
      break;
    }
    if (rect.right > band.left && rect.left < band.right && rect.bottom > band.top) {
      touched.push(item);
    }
  }

  return touched;
};
