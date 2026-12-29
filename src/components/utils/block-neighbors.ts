/**
 * Writes on each block holder the marks the blocks around it give it, for the gap rules that
 * pair two neighbours (block-gaps.css, .claude/rules/block-gaps.md) and the selection plate
 * (main.css). What each mark means is in src/shared/neighbor-marks.ts, which works them out.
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

import type { MarkRow, PlateState, Range, RowMarks } from '../../shared/neighbor-marks';
import { BLOCK_LIST, fitsTree, FOLLOWS, levelsOf, neighborMarks, NEST_OUT, NO_MARKS, PLACE, placeMark, PLATE_COVER } from '../../shared/neighbor-marks';
import { findOwn } from './own-element';

const HOLDER = '[data-blok-element]';
const MARKED = Object.keys(NO_MARKS).map((name) => `[${name}]`).join(', ');
const DEPTH = 'data-blok-depth';
const SELECTED = 'data-blok-selected';
const CONTAINER_LIST = '[data-blok-nested-blocks]';

/** Set for 200ms on a block just deselected, while its plate fades out (selection-manager.ts). */
export const PLATE_LEAVING = 'data-blok-plate-leaving';

/** On the content element the plate is drawn on: "in" or "out" (main.css). */
export const PLATE = 'data-blok-plate';

const toolOf = (holder: Element | null): string | null => holder?.getAttribute('data-blok-component') ?? null;

const depthOf = (holder: Element): number => Number(holder.getAttribute(DEPTH) ?? 0) || 0;

/** The last block in a holder's own child list, if it has one. */
const lastChild = (holder: Element): Element | null => {
  const list = findOwn(holder, '[data-blok-nested-blocks]');
  const children = list === null ? [] : [...list.children].filter((child) => child.matches(HOLDER));

  return children.at(-1) ?? null;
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

const plateOf = (holder: Element): PlateState => {
  if (holder.getAttribute(SELECTED) === 'true') {
    return 'in';
  }

  return holder.hasAttribute(PLATE_LEAVING) ? 'out' : null;
};

const rowOf = (holder: HTMLElement): MarkRow => ({
  tool: toolOf(holder),
  depth: depthOf(holder),
  plate: plateOf(holder),
  lastChildTool: () => toolOf(lastChild(holder)),
  // A list item is a flush holder that indents its own row; its plate starts there.
  listIndent: () => Number(findOwn(holder, '[data-list-depth]')?.getAttribute('data-list-depth') ?? 0),
});

/** Told about a holder whose space above or below changed. */
type GapListener = (holder: HTMLElement) => void;

/** Marks that move a block. The others only shape the plate. */
const GAP_MARKS = [FOLLOWS, NEST_OUT, PLACE];

const write = (holder: HTMLElement, marks: RowMarks, onGapChange: GapListener): void => {
  const changed = Object.entries(marks).filter(([name, value]) => put(holder, name, value)).map(([ name ]) => name);

  // The plate is painted from the content element's own mark (main.css).
  if (changed.includes(PLATE_COVER)) {
    const content = holder.querySelector(':scope > [data-blok-element-content]');

    if (content !== null) {
      put(content, PLATE_COVER, marks[PLATE_COVER]);
    }
  }
  if (changed.some((name) => GAP_MARKS.includes(name))) {
    onGapChange(holder);
  }
};

/**
 * Writes the marks of `holders[from..to)`. The others are only read: they are
 * the neighbours those marks depend on.
 */
const markHolders = (list: Element, holders: HTMLElement[], rows: MarkRow[], levels: number[], [from, to]: Range, onGapChange: GapListener): void => {
  const owner = toolOf(list.parentElement?.closest(HOLDER) ?? null);
  const isContainer = list.matches(CONTAINER_LIST);
  const first = isContainer ? list.firstElementChild : null;
  const second = first?.nextElementSibling ?? null;
  const last = isContainer ? list.lastElementChild : null;

  neighborMarks(rows, levels, owner, [from, to]).forEach((marks, step) => {
    const holder = holders[from + step];

    write(holder, { ...marks, [PLACE]: placeMark(holder === first, holder === second, holder === last) }, onGapChange);
  });
};

const isHolder = (node: Node | null): node is HTMLElement => node instanceof HTMLElement && node.matches(HOLDER);

/**
 * A list as marked so far, so a small change can be marked on its own. `misfits` are the holders
 * whose depth cannot follow the one above: while there is one, the whole list is read as flat.
 * `isFlat` is how the marks on the page were read; a removed holder leaves `misfits` before that.
 */
interface MarkedList {
  base: number;
  isFlat: boolean;
  misfits: Set<Node>;
}

const markedLists = new WeakMap<Element, MarkedList>();

const markList = (list: Element, onGapChange: GapListener): void => {
  const holders = [...list.children].filter(isHolder);
  const rows = holders.map(rowOf);
  const { levels, misfits, base } = levelsOf(rows);

  markedLists.set(list, { base, isFlat: misfits.length > 0, misfits: new Set(misfits.map((index) => holders[index])) });
  markHolders(list, holders, rows, levels, [0, holders.length], onGapChange);
};

const holderBeside = (start: Element, side: 'previousElementSibling' | 'nextElementSibling'): HTMLElement | null => {
  const next = start[side];

  return next === null || isHolder(next) ? next : holderBeside(next, side);
};

/**
 * Checks again whether the changed holders and the ones right below them fit a tree.
 * @returns false when the whole list has to be read another way: as flat, as a tree, or from another base
 */
const staysReadable = ({ base, isFlat, misfits }: MarkedList, changed: HTMLElement[]): boolean => {
  const touched = new Set(changed.flatMap((holder) => [holder, holderBeside(holder, 'nextElementSibling') ?? holder]));
  const sameBase = [...touched].every((holder) => {
    const above = holderBeside(holder, 'previousElementSibling');
    const level = depthOf(holder) - base;

    if (fitsTree(level, above === null ? undefined : depthOf(above) - base)) {
      misfits.delete(holder);
    } else {
      misfits.add(holder);
    }

    return above !== null || level === 0;
  });

  return sameBase && isFlat === misfits.size > 0;
};

/**
 * The holders next to `start` on one side, nearest first, until `groups`
 * level-0 holders are among them. `atEdge` means the list ended first.
 */
const groupsBeside = (
  start: HTMLElement,
  side: 'previousElementSibling' | 'nextElementSibling',
  levelOf: (holder: HTMLElement) => number,
  groups: number
): { holders: HTMLElement[]; atEdge: boolean } => {
  const holders: HTMLElement[] = [];
  const walk: { at: Element | null; left: number } = { at: start[side], left: groups };

  while (walk.at !== null && walk.left > 0) {
    if (isHolder(walk.at)) {
      holders.push(walk.at);
      walk.left -= levelOf(walk.at) === 0 ? 1 : 0;
    }
    walk.at = walk.at[side];
  }

  return { holders, atEdge: walk.left > 0 };
};

/**
 * Marks again only what a change of `changed` can reach: its top-level group
 * (a level-0 holder and what is nested under it) and the group on each side.
 * One more group out on each side is read but not written.
 * @param done - level-0 holders whose groups this batch already marked
 */
const markAround = (list: Element, { base, isFlat }: MarkedList, changed: HTMLElement, done: Set<Element>, onGapChange: GapListener): void => {
  const levelOf = (holder: HTMLElement): number => isFlat ? 0 : depthOf(holder) - base;
  const head = levelOf(changed) === 0 ? changed : groupsBeside(changed, 'previousElementSibling', levelOf, 1).holders.at(-1);

  if (head !== undefined && done.has(head)) {
    return;
  }

  // Its own group's start, the group above, and the one above that.
  const before = groupsBeside(changed, 'previousElementSibling', levelOf, levelOf(changed) === 0 ? 2 : 3);
  const after = groupsBeside(changed, 'nextElementSibling', levelOf, 3);
  const holders = [...before.holders.reverse(), changed, ...after.holders];
  const levels = holders.map(levelOf);

  // An unread holder further out bounds each side; at the list's own edge there is none.
  const from = before.atEdge ? 0 : levels.indexOf(0, 1);
  const to = after.atEdge ? holders.length : holders.length - 1;

  markHolders(list, holders, holders.map(rowOf), levels, [from, to], onGapChange);
  if (head !== undefined) {
    done.add(head);
  }
};

/** Marks what the changed holders can reach, or the whole list when they change how it is read. */
const markChanged = (list: Element, changed: HTMLElement[], onGapChange: GapListener): void => {
  const known = markedLists.get(list);

  if (known === undefined || !staysReadable(known, changed)) {
    markList(list, onGapChange);

    return;
  }
  const done = new Set<Element>();

  changed.forEach((holder) => markAround(list, known, holder, done, onGapChange));
};

/** Past this many changed holders in one list, one full pass is cheaper. */
const MAX_CHANGED = 16;

/** The changed holders of each list, or null where the whole list needs a pass. */
type Changes = Map<Element, Set<HTMLElement> | null>;

const addChange = (changes: Changes, list: Element, holder: HTMLElement | null): void => {
  const known = changes.get(list);

  if (known === null) {
    return;
  }
  if (holder === null || (known !== undefined && known.size >= MAX_CHANGED)) {
    changes.set(list, null);
  } else if (known === undefined) {
    changes.set(list, new Set([ holder ]));
  } else {
    known.add(holder);
  }
};

/** A changed last child changes how the owner's next neighbour closes up. */
const addOwner = (changes: Changes, list: Element): void => {
  const owner = list.closest(HOLDER);

  if (isHolder(owner) && owner.parentElement?.matches(BLOCK_LIST) === true) {
    addChange(changes, owner.parentElement, owner);
  }
};

/** Whether a holder sits where blocks get no marks: a table cell, a row's open page. */
const isStray = (node: Node): node is HTMLElement =>
  isHolder(node) && node.parentElement !== null && !node.parentElement.matches(BLOCK_LIST);

const collectChanges = (record: MutationRecord, changes: Changes, strays: Set<HTMLElement>): void => {
  const target = record.target;

  if (!(target instanceof Element)) {
    return;
  }
  if (record.type === 'attributes') {
    const list = target.parentElement;

    if (list?.matches(BLOCK_LIST) === true && isHolder(target)) {
      addChange(changes, list, target);
    }

    return;
  }

  const added = [...record.addedNodes].filter((node): node is Element => node instanceof Element);
  // A tool may add a list with blocks already in it, so nothing reports those blocks.
  const lists = added.flatMap((node) => [node, ...node.querySelectorAll(BLOCK_LIST)]).filter((node) => node.matches(BLOCK_LIST));

  lists.forEach((list) => addChange(changes, list, null));
  // A holder keeps its marks when it moves, and nothing marks it again there.
  added.flatMap((node) => [node, ...node.querySelectorAll(MARKED)]).filter(isStray).forEach((holder) => strays.add(holder));

  if (!target.matches(BLOCK_LIST)) {
    if (lists.length > 0) {
      addOwner(changes, target);
    }

    return;
  }

  record.removedNodes.forEach((node) => node.parentElement !== target && markedLists.get(target)?.misfits.delete(node));

  // A holder that has left since is not lost: the record of its leaving names its neighbours.
  const near = [record.previousSibling, record.nextSibling, ...record.addedNodes]
    .filter((node): node is HTMLElement => isHolder(node) && node.parentElement === target);

  if (near.length === 0) {
    addChange(changes, target, null);
  }
  near.forEach((holder) => addChange(changes, target, holder));

  addOwner(changes, target);
};

/**
 * Marks every holder under the root now, and again whenever a block list's children change.
 * @param root - the editor's redactor
 * @param onGapChange - runs for each holder whose space above or below changed. A size observer
 *   does not see that: the space above can be a margin. For whoever keeps row heights.
 * @returns stops watching
 */
export const watchBlockNeighbors = (root: HTMLElement, onGapChange: GapListener = () => undefined): (() => void) => {
  const markAll = (scope: Element): void => {
    if (scope.matches(BLOCK_LIST)) {
      markList(scope, onGapChange);
    }
    scope.querySelectorAll(BLOCK_LIST).forEach((list) => markList(list, onGapChange));
  };

  markAll(root);

  const observer = new MutationObserver((records) => {
    const changes: Changes = new Map();
    const strays = new Set<HTMLElement>();

    records.forEach((record) => collectChanges(record, changes, strays));
    strays.forEach((holder) => isStray(holder) && write(holder, NO_MARKS, onGapChange));
    changes.forEach((holders, list) => {
      if (holders === null) {
        markList(list, onGapChange);
      } else {
        markChanged(list, [...holders].filter((holder) => holder.parentElement === list), onGapChange);
      }
    });
  });

  // Tab and Shift+Tab change only a holder's depth; a selection change moves the plate marks.
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: [DEPTH, SELECTED, PLATE_LEAVING] });

  return () => observer.disconnect();
};
