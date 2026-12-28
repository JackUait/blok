import { longestKeptOrder } from '../../shared/longest-kept-order';

/**
 * Makes `children` the element children of `parent`, in order, and moves as few of them as it can:
 * an element that leaves the page and comes back costs the browser its style and layout again.
 */
export const placeChildren = (parent: HTMLElement, children: readonly HTMLElement[]): void => {
  const wanted = new Set<Element>(children);
  const before = [...parent.children];
  const place = new Map(before.map((el, index) => [el, index]));
  const staying = children.filter((el) => place.has(el));

  if (staying.length === 0) {
    parent.replaceChildren(...children);

    return;
  }
  before.forEach((el) => {
    if (!wanted.has(el)) el.remove();
  });
  const kept = new Set<Element>(longestKeptOrder(staying.map((el) => place.get(el) ?? 0)).map((index) => staying[index]));

  children.reduceRight<HTMLElement | null>((next, el) => {
    if (!kept.has(el)) parent.insertBefore(el, next);

    return el;
  }, null);
};
