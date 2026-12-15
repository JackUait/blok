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
// A link to page draws the sub-page's row (Notion: one row, its arrow aside), so it spaces the same.
const PAGE_ROWS = new Set(['page', 'page-link']);
const HOLDER = '[data-blok-element]';
// A table cell keeps its own look (tables.css): its blocks are never marked.
const BLOCK_LIST = '[data-blok-redactor], [data-blok-nested-blocks]:not([data-blok-table-cell-blocks])';
const ATTRIBUTE = 'data-blok-follows';
const DEPTH = 'data-blok-depth';
const NEST_OUT = 'data-blok-nest-out';
/** On a container's last child: "nested" for the last block of a nested list, "flat" for a flat child whose level ends after it. */
const ENDS_PARENT = 'data-blok-ends-parent';
const SELECTED = 'data-blok-selected';
const PLATE_TOP = 'data-blok-plate-top';
const PLATE_BOTTOM = 'data-blok-plate-bottom';
const PRECEDES = 'data-blok-precedes';
const PLATE_JOIN = 'data-blok-plate-join';
const PLATE_COVER = 'data-blok-plate-cover';
const PLATE_REACH = 'data-blok-plate-reach';
const PLATE_INDENT = 'data-blok-plate-indent';

/** Set for 200ms on a block just deselected, while its plate fades out (selection-manager.ts). */
export const PLATE_LEAVING = 'data-blok-plate-leaving';

/** On the content element the plate is drawn on: "in" or "out" (main.css). */
export const PLATE = 'data-blok-plate';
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

  return !(LIST_LIKE.has(toolOf(parent) ?? '') && tool !== null && (LIST_LIKE.has(tool) || PAGE_ROWS.has(tool)));
};

const siblingMark = (tool: string, above: Element): string | null => {
  const aboveTool = toolOf(above);

  if (LIST_LIKE.has(tool) && aboveTool === 'toggle' && toolOf(lastChild(above)) === 'list') {
    return 'list-tail';
  }
  if (LIST_LIKE.has(tool) && aboveTool !== null && LIST_LIKE.has(aboveTool)) {
    return 'list';
  }

  return PAGE_ROWS.has(tool) && PAGE_ROWS.has(aboveTool ?? '') ? 'page' : null;
};

const childMark = (tool: string, parent: Element): string => {
  if (!LIST_LIKE.has(toolOf(parent) ?? '')) {
    return 'parent';
  }
  if (LIST_LIKE.has(tool)) {
    return 'list';
  }

  return PAGE_ROWS.has(tool) ? 'parent-list' : 'parent';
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

/** Sets or removes one attribute, skipping a write that changes nothing. */
const put = (element: Element, name: string, value: string | null): boolean => {
  if (element.getAttribute(name) === value) {
    return false;
  }
  if (value === null) {
    element.removeAttribute(name);
  } else {
    element.setAttribute(name, value);
  }

  return true;
};

const write = (holder: HTMLElement, mark: string | null, nestOut: number): void => {
  put(holder, ATTRIBUTE, mark);
  put(holder, NEST_OUT, nestOut > 0 ? String(Math.min(nestOut, MAX_NEST_OUT)) : null);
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

/** A list item or toggle edge: 1px by a list sibling, else 0px under a list parent, else the default 2px. */
const listInset = (holder: HTMLElement, sibling: HTMLElement | undefined, parent: Element | null | undefined): string | null => {
  if (!LIST_LIKE.has(toolOf(holder) ?? '')) {
    return null;
  }
  if (sibling !== undefined && LIST_LIKE.has(toolOf(sibling) ?? '')) {
    return '1';
  }

  return LIST_LIKE.has(toolOf(parent ?? null) ?? '') ? '0' : null;
};

/** Each holder's next tree sibling: the next holder at its level before the list climbs above it. */
const nextSiblingsOf = (holders: HTMLElement[], levels: number[]): Array<HTMLElement | undefined> => {
  const next: Array<HTMLElement | undefined> = [];
  const seen: HTMLElement[] = [];

  holders.map((_, step) => holders.length - 1 - step).forEach((index) => {
    const level = levels[index];

    next[index] = seen[level];
    seen[level] = holders[index];
    seen.length = level + 1;
  });

  return next;
};

const stateOfHolder = (holder: Element): 'in' | 'out' | null => {
  if (holder.getAttribute(SELECTED) === 'true') {
    return 'in';
  }

  return holder.hasAttribute(PLATE_LEAVING) ? 'out' : null;
};

/** A list item is a flush holder that indents its own row; its plate starts there. Read only for painted blocks. */
const listIndentOf = (holder: Element): string | null => {
  const depth = toolOf(holder) === 'list' ? Number(findOwn(holder, '[data-list-depth]')?.getAttribute('data-list-depth') ?? 0) : 0;

  return depth > 0 ? String(Math.min(depth, MAX_NEST_OUT)) : null;
};

const joinOf = (top: boolean, bottom: boolean): string | null => {
  if (top) {
    return bottom ? 'middle' : 'end';
  }

  return bottom ? 'start' : null;
};

/**
 * Marks for the selection plate (main.css):
 * - plate-top / plate-bottom: a list item's edge inset (1 or 0; no mark is 2);
 * - precedes: the follows mark of the holder right below, whose margin overlaps this one;
 * - plate-join, plate-cover, plate-reach: a selected parent and its flat children read as one plate.
 *   Delete and copy take a parent's flat children with it, so they are under its plate too.
 */
const markPlates = (list: Element, holders: HTMLElement[], levels: number[], marks: Array<string | null>): void => {
  const owner = list.parentElement?.closest(HOLDER);
  const nextSiblings = nextSiblingsOf(holders, levels);
  const open: HTMLElement[] = [];
  const bottoms: Array<string | null> = [];
  // Per level: the plate's root holder index, and whether its root is selected or fading out.
  const roots: number[] = [];
  const states: Array<'in' | 'out' | null> = [];
  const joined: boolean[] = [];
  const rootOf: number[] = [];
  const stateOf: Array<'in' | 'out' | null> = [];

  holders.forEach((holder, index) => {
    const level = levels[index];
    const parent = level > 0 ? open[level - 1] : owner;
    const ownState = stateOfHolder(holder);
    const parentState = level > 0 ? states[level - 1] : null;

    bottoms[index] = listInset(holder, nextSiblings[index], parent);
    put(holder, PLATE_TOP, listInset(holder, open[level], parent));

    open[level] = holder;
    open.length = level + 1;
    joined[index] = parentState !== null && parentState !== undefined;
    roots[level] = joined[index] ? roots[level - 1] : index;
    states[level] = joined[index] ? (ownState ?? parentState) : ownState;
    roots.length = level + 1;
    states.length = level + 1;
    rootOf[index] = roots[level];
    stateOf[index] = joined[index] || ownState !== null ? states[level] : null;
  });

  holders.forEach((holder, index) => {
    const top = joined[index];
    const join = joinOf(top, index + 1 < joined.length && joined[index + 1]);
    const root = holders[rootOf[index]];
    const covered = top && stateOfHolder(holder) === null;
    const flush = (element: HTMLElement): boolean => toolOf(element) === 'list';
    const reach = top ? (flush(holder) ? 0 : levels[index]) - (flush(root) ? 0 : levels[rootOf[index]]) : 0;
    const next = marks[index + 1] ?? null;

    put(holder, PLATE_BOTTOM, join === 'end' ? bottoms[rootOf[index]] : bottoms[index]);
    put(holder, PRECEDES, next === 'parent' && PAGE_ROWS.has(toolOf(holders[index + 1]) ?? '') ? 'parent-page' : next);
    put(holder, PLATE_JOIN, join);
    const cover = covered ? stateOf[index] : null;

    // The plate is painted from the content element's own mark (main.css).
    if (put(holder, PLATE_COVER, cover)) {
      const content = holder.querySelector(':scope > [data-blok-element-content]');

      if (content !== null) {
        put(content, PLATE_COVER, cover);
      }
    }
    put(holder, PLATE_REACH, reach > 0 ? String(Math.min(reach, MAX_NEST_OUT)) : null);
    put(holder, PLATE_INDENT, top || stateOfHolder(holder) !== null ? listIndentOf(root) : null);
  });
};

const markList = (list: Element): void => {
  const holders = [...list.children].filter((child): child is HTMLElement => child instanceof HTMLElement && child.matches(HOLDER));
  const levels = levelsOf(holders);
  // The latest holder seen at each depth: its ancestors and its tree siblings.
  const open: HTMLElement[] = [];
  const marks: Array<string | null> = [];
  const inContainer = (list.parentElement?.closest(HOLDER) ?? null) !== null;

  holders.forEach((holder, index) => {
    const depth = levels[index];
    const tool = toolOf(holder);
    const sibling = open[depth];
    const parent = depth > 0 ? open[depth - 1] : undefined;
    const mark = markOf(tool, sibling, parent);
    const nextDepth = levels[index + 1] ?? 0;

    open[depth] = holder;
    open.length = depth + 1;
    marks[index] = mark;

    const nestOut = open.slice(nextDepth, depth).filter((ancestor, level) => addsSpaceAfter(ancestor, open[nextDepth + level + 1])).length;
    const last = index === holders.length - 1;

    write(holder, mark, nestOut);
    put(holder, ENDS_PARENT, last && inContainer && depth === 0 ? 'nested' : depth > 0 && nextDepth < depth ? 'flat' : null);
  });

  markPlates(list, holders, levels, marks);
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

  // Tab and Shift+Tab change only a holder's depth; a selection change moves the plate marks.
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: [DEPTH, SELECTED, PLATE_LEAVING] });

  return () => observer.disconnect();
};
