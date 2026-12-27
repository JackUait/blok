/**
 * `closest(selector)` for the many elements of one batch: elements with common
 * ancestors ask each of them once. Make a new one per batch: it does not see
 * the page change.
 */
export const closestOnce = (selector: string): ((element: Element | null) => Element | null) => {
  const known = new Map<Element, Element | null>();
  const find = (element: Element | null): Element | null => {
    if (element === null) {
      return null;
    }
    const cached = known.get(element);

    if (cached !== undefined) {
      return cached;
    }
    const found = element.matches(selector) ? element : find(element.parentElement);

    known.set(element, found);

    return found;
  };

  return find;
};
