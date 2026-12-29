/**
 * For arrays that grow with the document. `push(...items)`, `splice(at, 0, ...items)`
 * and `Math.min(...items)` pass every item as an argument, and past about 100,000
 * of them the engine throws.
 */
const AT_ONCE = 10_000;

/** `target.push(...items)` for any number of items. */
export const appendAll = <Item>(target: Item[], items: readonly Item[]): void => {
  items.forEach((item) => {
    target.push(item);
  });
};

/** `target.splice(index, 0, ...items)` for any number of items. */
export const insertAll = <Item>(target: Item[], index: number, items: readonly Item[]): void => {
  Array.from({ length: Math.ceil(items.length / AT_ONCE) }, (_, part) => part * AT_ONCE).forEach((from) => {
    target.splice(index + from, 0, ...items.slice(from, from + AT_ONCE));
  });
};

/** `target.splice(0, target.length, ...items)` for any number of items. */
export const replaceAll = <Item>(target: Item[], items: readonly Item[]): void => {
  const next = [...items];

  target.splice(0, target.length);
  appendAll(target, next);
};

/** `Math.min(...numbers)` for any number of numbers. */
export const smallest = (numbers: readonly number[]): number =>
  numbers.reduce((low, number) => Math.min(low, number), Infinity);

/** `Math.max(...numbers)` for any number of numbers. */
export const largest = (numbers: readonly number[]): number =>
  numbers.reduce((high, number) => Math.max(high, number), -Infinity);
