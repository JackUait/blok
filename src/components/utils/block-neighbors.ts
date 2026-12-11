/**
 * Marks a block holder by the block above it, for the gap rules that pair two
 * neighbours (block-gaps.css, CLAUDE.md "Block gap rules"):
 * - `list`: a list item or toggle under another one closes up to 11px;
 * - `list-tail`: the same under a toggle whose last child is a list item;
 * - `page`: a page link under another one closes up to 5px.
 *
 * A sibling selector (`A + B`) would say this in CSS, but Chrome then restyles
 * every following holder whenever a holder is added or moved: mounting a 40x8
 * table, whose cell blocks move out of the page one by one, styled 100k elements.
 * An attribute on the holder costs one style per changed block.
 */

import { findOwn } from './own-element';

const LIST_LIKE = new Set(['list', 'toggle']);
const HOLDER = '[data-blok-element]';
// A table cell keeps its own look (tables.css): its blocks are never marked.
const BLOCK_LIST = '[data-blok-redactor], [data-blok-nested-blocks]:not([data-blok-table-cell-blocks])';
const ATTRIBUTE = 'data-blok-follows';

const toolOf = (holder: Element | null): string | null => holder?.getAttribute('data-blok-component') ?? null;

const previousHolder = (holder: Element): Element | null => {
  const node = holder.previousElementSibling;

  if (node === null || node.matches(HOLDER)) {
    return node;
  }

  return previousHolder(node);
};

/** The last block in a holder's own child list, if it has one. */
const lastChild = (holder: Element): Element | null => {
  const list = findOwn(holder, '[data-blok-nested-blocks]');
  const children = list === null ? [] : [...list.children].filter((child) => child.matches(HOLDER));

  return children.at(-1) ?? null;
};

const markOf = (holder: Element): string | null => {
  const above = previousHolder(holder);
  const tool = toolOf(holder);
  const aboveTool = toolOf(above);

  if (above === null || tool === null || aboveTool === null) {
    return null;
  }
  if (LIST_LIKE.has(tool) && aboveTool === 'toggle' && toolOf(lastChild(above)) === 'list') {
    return 'list-tail';
  }
  if (LIST_LIKE.has(tool) && LIST_LIKE.has(aboveTool)) {
    return 'list';
  }

  return tool === 'page' && aboveTool === 'page' ? 'page' : null;
};

const mark = (holder: Element): void => {
  const value = markOf(holder);

  if (value === null) {
    holder.removeAttribute(ATTRIBUTE);
  } else if (holder.getAttribute(ATTRIBUTE) !== value) {
    holder.setAttribute(ATTRIBUTE, value);
  }
};

const markList = (list: Element): void => {
  [...list.children].filter((child) => child.matches(HOLDER)).forEach(mark);
};

/** The block lists a change in this one can affect: itself, its owner's list, and lists it just gained. */
const affectedLists = (record: MutationRecord): Element[] => {
  const target = record.target;

  if (!(target instanceof Element) || !target.matches(BLOCK_LIST)) {
    return [];
  }
  // A changed last child changes how the owner's next neighbour closes up.
  const ownerList = target.closest(HOLDER)?.parentElement;
  const added = [...record.addedNodes].flatMap((node) => (node instanceof Element ? [...node.querySelectorAll(BLOCK_LIST)] : []));

  return [target, ...(ownerList?.matches(BLOCK_LIST) === true ? [ownerList] : []), ...added];
};

/**
 * Marks every holder under the root now, and again whenever a block list's children change.
 * @param root - the editor's redactor
 * @returns stops watching
 */
export const watchBlockNeighbors = (root: HTMLElement): (() => void) => {
  const markAll = (scope: Element): void => {
    if (scope.matches(BLOCK_LIST)) {
      markList(scope);
    }
    scope.querySelectorAll(BLOCK_LIST).forEach(markList);
  };

  markAll(root);

  const observer = new MutationObserver((records) => {
    new Set(records.flatMap(affectedLists)).forEach(markList);
  });

  observer.observe(root, { childList: true, subtree: true });

  return () => observer.disconnect();
};
