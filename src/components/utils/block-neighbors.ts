/**
 * Marks a block holder by the block above it in the tree, for the gap rules that pair two
 * neighbours (block-gaps.css, CLAUDE.md "Block gap rules"):
 * - `list`: a list item or toggle under another one, or right under one as its first child, closes up to 11px;
 * - `list-tail`: the same under a toggle whose last child is a list item;
 * - `page`: a page link under another one closes up to 5px;
 * - `parent`: a first child sits 6px closer to its parent;
 * - `parent-list`: a page link first under a list item sits 10px closer.
 * A last child also carries `data-blok-nest-out`: how many levels it closes that add 6px after it.
 * An attribute, not a custom property: a custom property inherits, so a change on a container
 * (a callout that is a last child) would restyle everything in it.
 *
 * Paragraph and list item children are flat siblings marked with `data-blok-depth`, so the tree
 * neighbour is the nearest holder above at the same depth, or the parent when there is none.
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
const DEPTH = 'data-blok-depth';
const NEST_OUT = 'data-blok-nest-out';
// block-gaps.css has a rule per level up to this.
const MAX_NEST_OUT = 8;

const toolOf = (holder: Element | null): string | null => holder?.getAttribute('data-blok-component') ?? null;

const depthOf = (holder: Element): number => Number(holder.getAttribute(DEPTH) ?? 0) || 0;

/** The last block in a holder's own child list, if it has one. */
const lastChild = (holder: Element): Element | null => {
  const list = findOwn(holder, '[data-blok-nested-blocks]');
  const children = list === null ? [] : [...list.children].filter((child) => child.matches(HOLDER));

  return children.at(-1) ?? null;
};

/** A list item ends its children with no extra space when the last one closes up to it. */
const addsSpaceAfter = (parent: Element, last: Element): boolean => {
  const tool = toolOf(last);

  return !(LIST_LIKE.has(toolOf(parent) ?? '') && tool !== null && (LIST_LIKE.has(tool) || tool === 'page'));
};

const siblingMark = (tool: string, above: Element): string | null => {
  const aboveTool = toolOf(above);

  if (LIST_LIKE.has(tool) && aboveTool === 'toggle' && toolOf(lastChild(above)) === 'list') {
    return 'list-tail';
  }
  if (LIST_LIKE.has(tool) && aboveTool !== null && LIST_LIKE.has(aboveTool)) {
    return 'list';
  }

  return tool === 'page' && aboveTool === 'page' ? 'page' : null;
};

const childMark = (tool: string, parent: Element): string => {
  if (!LIST_LIKE.has(toolOf(parent) ?? '')) {
    return 'parent';
  }
  if (LIST_LIKE.has(tool)) {
    return 'list';
  }

  return tool === 'page' ? 'parent-list' : 'parent';
};

const markOf = (tool: string | null, sibling: Element | undefined, parent: Element | undefined): string | null => {
  if (tool === null) {
    return null;
  }
  if (sibling !== undefined) {
    return siblingMark(tool, sibling);
  }

  return parent === undefined ? null : childMark(tool, parent);
};

const write = (holder: HTMLElement, mark: string | null, nestOut: number): void => {
  if (mark === null) {
    holder.removeAttribute(ATTRIBUTE);
  } else if (holder.getAttribute(ATTRIBUTE) !== mark) {
    holder.setAttribute(ATTRIBUTE, mark);
  }

  const value = nestOut > 0 ? String(Math.min(nestOut, MAX_NEST_OUT)) : null;

  if (holder.getAttribute(NEST_OUT) === value) {
    return;
  }
  if (value === null) {
    holder.removeAttribute(NEST_OUT);
  } else {
    holder.setAttribute(NEST_OUT, value);
  }
};

/**
 * Each holder's level in the list, from 0. Under a layout block (columns, tabs) a list item keeps
 * its depth in the whole document while every other block is 0, so the marks cannot be a tree:
 * then the list is read as flat, the way Blok draws it there.
 */
const levelsOf = (holders: HTMLElement[]): number[] => {
  const base = holders.length === 0 ? 0 : depthOf(holders[0]);
  const levels = holders.map((holder) => depthOf(holder) - base);
  const isTree = levels.every((level, index) => level >= 0 && level <= (index === 0 ? 0 : levels[index - 1] + 1));

  return isTree ? levels : levels.map(() => 0);
};

const markList = (list: Element): void => {
  const holders = [...list.children].filter((child): child is HTMLElement => child instanceof HTMLElement && child.matches(HOLDER));
  const levels = levelsOf(holders);
  // The latest holder seen at each depth: its ancestors and its tree siblings.
  const open: HTMLElement[] = [];

  holders.forEach((holder, index) => {
    const depth = levels[index];
    const tool = toolOf(holder);
    const sibling = open[depth];
    const parent = depth > 0 ? open[depth - 1] : undefined;
    const mark = markOf(tool, sibling, parent);
    const nextDepth = levels[index + 1] ?? 0;

    open[depth] = holder;
    open.length = depth + 1;

    const nestOut = open.slice(nextDepth, depth).filter((ancestor, level) => addsSpaceAfter(ancestor, open[nextDepth + level + 1])).length;

    write(holder, mark, nestOut);
  });
};

/** The block lists a change in this one can affect: itself, its owner's list, and lists it just gained. */
const affectedLists = (record: MutationRecord): Element[] => {
  const target = record.target;

  if (record.type === 'attributes') {
    const list = target instanceof Element ? target.parentElement : null;

    return list?.matches(BLOCK_LIST) === true ? [list] : [];
  }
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

  // Tab and Shift+Tab change only a holder's depth.
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: [DEPTH] });

  return () => observer.disconnect();
};
