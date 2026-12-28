/**
 * Runs every read before the first write. A size, a computed style or
 * `getAnimations()` read after a write makes the browser style the page again,
 * so a loop that does both per item pays that once per item.
 */
export const readThenWrite = <Item, Value>(
  items: Iterable<Item>,
  read: (item: Item) => Value,
  write: (item: Item, value: Value) => void
): void => {
  Array.from(items, (item) => ({ item, value: read(item) })).forEach(({ item, value }) => write(item, value));
};
