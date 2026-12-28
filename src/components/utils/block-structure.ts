import type { Block } from '../block';
import { DATA_ATTR } from '../constants/data-attributes';
import { ChildList, firstAfter, Hints, seek } from './child-list';

/**
 * Lookups in an editor's flat block array that would otherwise walk the whole
 * document per call. Only arrays a `Blocks` store registered are indexed; any
 * other list is scanned, so a caller never has to know which one it holds.
 */

interface Placed {
  parentId: string | null;
}

interface ChildIndex {
  revision: number;
  length: number;
  byParent: Map<string | null, Placed[]>;
}

/**
 * Bumped when any block changes its parent or any store changes its array.
 * One counter for all editors: another editor's change only costs a rebuild.
 */
const structure = { revision: 0, order: 0 };

/** Must be called on every write to a registered array and to a block's parent. */
export const noteStructureChange = (): void => {
  structure.revision++;
  structure.order++;
};

/** Enough for a write to a block's parent: no block changed its index. */
export const noteParentWrite = (): void => {
  structure.revision++;
};

/** Changes with every write to a registered array, and not when only a parent changes. */
export const orderStamp = (): number => structure.order;

/** Every parent's children in one store, kept up to date write by write. */
interface Family {
  /** False once the store held a block that does not report its parent changes. */
  complete: boolean;
  byParent: Map<string | null, Set<Placed>>;
  /** The children in array order, for the parents somebody asked about. */
  lists: Map<string | null, ChildList<Placed>>;
  /** Extra copies of a block the store holds more than once. */
  copies: Map<Placed, number>;
  /** The blocks whose tool can say that it is read-only: few or none on most pages. */
  askers: Set<Placed>;
  /** How many blocks were reported, copies included. */
  held: number;
}

const NO_CHILDREN: ReadonlySet<Placed> = new Set();

const families = new WeakMap<readonly Placed[], Family>();
const familyOf = new WeakMap<Placed, Family>();

const indexes = new WeakMap<readonly Placed[], ChildIndex | null>();

/** Lets {@link childrenIn} and {@link knownChildren} index this live array. */
export const registerBlockArray = (blocks: readonly Placed[]): void => {
  indexes.set(blocks, null);
  families.set(blocks, { complete: true, byParent: new Map(), lists: new Map(), copies: new Map(), askers: new Set(), held: 0 });
};

const buildIndex = (blocks: readonly Placed[]): ChildIndex => {
  const byParent = new Map<string | null, Placed[]>();

  for (const block of blocks) {
    const siblings = byParent.get(block.parentId);

    if (siblings === undefined) {
      byParent.set(block.parentId, [ block ]);
    } else {
      siblings.push(block);
    }
  }

  return { revision: structure.revision, length: blocks.length, byParent };
};

/** Up to this many children, a search for each costs less than a walk over the document. */
const FEW_CHILDREN = 16;

/** False in the middle of a write, when the array and the reports differ, and for a block held twice: it counts twice. */
const isExact = (family: Family | undefined, blocks: readonly Placed[]): family is Family =>
  family?.complete === true && family.held === blocks.length && family.copies.size === 0;

const inOrder = (blocks: readonly Placed[], children: ReadonlySet<Placed>): Placed[] =>
  [ ...children ].map((block) => ({ block, index: indexIn(blocks, block) })).sort((a, b) => a.index - b.index).map(({ block }) => block);

/** One walk makes the missing list of every parent with many children: they are often asked about one after another. */
const addLongLists = (blocks: readonly Placed[], { byParent, lists }: Family): void => {
  const long = new Map<string | null, Placed[]>();

  byParent.forEach((children, parentId) => {
    if (children.size > FEW_CHILDREN && !lists.has(parentId)) {
      long.set(parentId, []);
    }
  });
  blocks.forEach((block) => long.get(block.parentId)?.push(block));
  long.forEach((children, parentId) => lists.set(parentId, new ChildList(children)));
};

/**
 * The children of `parentId` in array order, with a record of what changed. A
 * change costs the same at any size: only the lists it touches are fixed.
 * Null when the store cannot tell what changed.
 * @param blocks - the store's live array
 * @param parentId - id of the parent block
 */
export const childListIn = <T extends Placed>(blocks: readonly T[], parentId: string | null): ChildList<T> | null => {
  const family = families.get(blocks);

  if (!isExact(family, blocks)) {
    return null;
  }

  const children = family.byParent.get(parentId) ?? NO_CHILDREN;
  const known = family.lists.get(parentId);

  if (known !== undefined) {
    known.settle(blocks, (block) => indexIn(blocks, block), (block) => children.has(block));

    return known as unknown as ChildList<T>;
  }
  if (children.size === 0) {
    return new ChildList<T>([]);
  }
  if (children.size <= FEW_CHILDREN) {
    family.lists.set(parentId, new ChildList(inOrder(blocks, children)));
  } else {
    addLongLists(blocks, family);
  }

  return family.lists.get(parentId) as unknown as ChildList<T>;
};

/**
 * The blocks whose parent is `parentId` (null = the root), in array order.
 * The result is live: never change it, and copy it before you move blocks.
 * @param blocks - the store's live array, or any list of blocks
 * @param parentId - id of the parent block
 */
export const childrenIn = <T extends Placed>(blocks: readonly T[], parentId: string | null): readonly T[] => {
  const known = indexes.get(blocks);

  if (known === undefined) {
    return blocks.filter((block) => block.parentId === parentId);
  }

  const list = childListIn(blocks, parentId);

  if (list !== null) {
    return list.rows;
  }

  const index = known !== null && known.revision === structure.revision && known.length === blocks.length
    ? known
    : buildIndex(blocks);

  if (index !== known) {
    indexes.set(blocks, index);
  }

  return (index.byParent.get(parentId) ?? []) as T[];
};

const maps = new WeakMap<readonly Placed[], { stamp: number; length: number; byId: ReadonlyMap<string, Placed> }>();

/**
 * A number that changes with every write to `blocks`, for remembering an answer
 * about them. Null for a list no store registered: nothing reports its writes.
 */
export const structureStamp = (blocks: readonly Placed[]): number | null =>
  indexes.has(blocks) ? structure.revision : null;

/**
 * The blocks by id. The result is shared: never change it.
 * @param blocks - the store's live array, or any list of blocks
 */
export const byIdIn = <T extends Placed & { id: string }>(blocks: readonly T[]): ReadonlyMap<string, T> => {
  const stamp = structureStamp(blocks);
  const known = maps.get(blocks);

  if (known !== undefined && known.stamp === stamp && known.length === blocks.length) {
    return known.byId as ReadonlyMap<string, T>;
  }

  const byId = new Map(blocks.map((block) => [block.id, block]));

  if (stamp !== null) {
    maps.set(blocks, { stamp, length: blocks.length, byId });
  }

  return byId;
};

/** The live array each block was last added to. A removed block keeps its entry: {@link liveArrayOf} checks. */
const arrays = new WeakMap<Placed, readonly Placed[]>();

const holders = new WeakMap<Element, Block>();

/** Called once per block, by its constructor: a holder never changes owner. */
export const registerBlockHolder = (holder: Element, block: Block): void => {
  holders.set(holder, block);
};

/** Notes in the list of `parentId`, if there is one, that a block joined, left or moved. */
const mark = (family: Family, parentId: string | null, block: Placed, isListed: boolean): void => {
  if (family.lists.get(parentId)?.mark(block, isListed) === false) {
    family.lists.delete(parentId);
  }
};

/** By parent id, for all editors: the same id in another one only costs one more look. */
const emptyWatchers = new Map<string, Set<() => void>>();

/**
 * Runs `run` whenever a block gets its first child or loses its last one, by
 * any way: a move, an undo, another person. It runs in the middle of the
 * change, so `run` must only note it.
 * @param parentId - the block's id
 * @param run - what to run
 * @returns stops it
 */
export const onEmptyChange = (parentId: string, run: () => void): (() => void) => {
  const runs = emptyWatchers.get(parentId) ?? new Set();

  emptyWatchers.set(parentId, runs.add(run));

  return () => {
    runs.delete(run);
    if (runs.size === 0 && emptyWatchers.get(parentId) === runs) {
      emptyWatchers.delete(parentId);
    }
  };
};

const noteEmptyChange = (parentId: string | null): void => {
  if (parentId !== null) {
    emptyWatchers.get(parentId)?.forEach((run) => run());
  }
};

const join = (family: Family, block: Placed): void => {
  mark(family, block.parentId, block, false);
  if (Reflect.get(block, 'canBeReadOnly') === true) {
    family.askers.add(block);
  }
  const children = family.byParent.get(block.parentId);

  if (children === undefined) {
    family.byParent.set(block.parentId, new Set([ block ]));
    noteEmptyChange(block.parentId);
  } else {
    children.add(block);
  }
};

const leave = (family: Family, block: Placed, parentId: string | null): void => {
  mark(family, parentId, block, true);
  const children = family.byParent.get(parentId);

  family.askers.delete(block);
  children?.delete(block);
  if (children?.size === 0) {
    family.byParent.delete(parentId);
    noteEmptyChange(parentId);
  }
};

/** Where each block was last seen. Only a hint: {@link indexIn} checks it. */
const lastIndex = new Hints();

/**
 * Must be called for every block a store adds to its registered array.
 * @param blocks - the store's array
 * @param block - the block that joined
 * @param index - where it joined, so that {@link indexIn} finds it at once
 */
export const noteBlockAdded = (blocks: readonly Placed[], block: Placed, index?: number): void => {
  const family = families.get(blocks);

  if (index !== undefined) {
    lastIndex.places.set(block, index);
  }

  if (family === undefined) {
    return;
  }
  arrays.set(block, blocks);

  // Only a real block registers its holder, and only a real block reports a new parent.
  const holder: unknown = Reflect.get(block, 'holder');

  if (!(holder instanceof Element) || holders.get(holder) !== block) {
    family.complete = false;
    family.byParent.clear();
    family.lists.clear();
    family.copies.clear();
    family.askers.clear();
  }
  if (!family.complete) {
    return;
  }
  family.held++;
  if (familyOf.get(block) === family) {
    family.copies.set(block, (family.copies.get(block) ?? 0) + 1);

    return;
  }

  familyOf.set(block, family);
  join(family, block);
};

/** Must be called for every block that left a registered array, after it left. */
export const noteBlockRemoved = (blocks: readonly Placed[], block: Placed): void => {
  const family = families.get(blocks);

  if (family?.complete !== true || familyOf.get(block) !== family) {
    return;
  }

  family.held--;
  const copies = family.copies.get(block) ?? 0;

  if (copies > 0) {
    copies === 1 ? family.copies.delete(block) : family.copies.set(block, copies - 1);

    return;
  }

  familyOf.delete(block);
  leave(family, block, block.parentId);
};

/** Must be called when every block left a registered array at once. */
export const noteBlocksCleared = (blocks: readonly Placed[]): void => {
  const family = families.get(blocks);

  if (family === undefined) {
    return;
  }

  family.byParent.forEach((children) => children.forEach((block) => familyOf.delete(block)));
  family.byParent.clear();
  family.lists.clear();
  family.copies.clear();
  family.askers.clear();
  family.held = 0;
};

/**
 * Must be called after blocks took new places in a registered array.
 * @param blocks - the store's array
 * @param moved - the blocks that moved, null when that is not known
 * @param isRun - whether they kept their order among themselves
 * @param start - the index of the first one, when they are next to each other now
 */
export const noteBlocksMoved = (blocks: readonly Placed[], moved: readonly Placed[] | null, isRun = true, start?: number): void => {
  const family = families.get(blocks);

  if (start !== undefined) {
    moved?.forEach((block, at) => lastIndex.places.set(block, start + at));
  }

  if (family === undefined || moved === null) {
    family?.lists.clear();

    return;
  }

  const groups = new Map<string | null, Placed[]>();

  moved.forEach((block) => {
    const group = groups.get(block.parentId);

    group === undefined ? groups.set(block.parentId, [ block ]) : group.push(block);
  });
  groups.forEach((group, parentId) => {
    // All children of one parent moved together, so their own order is the same.
    if (!isRun || group.length !== family.byParent.get(parentId)?.size) {
      group.forEach((block) => mark(family, parentId, block, true));
    }
  });
};

/** Must be called after a block took a new parent. */
export const noteParentChange = (block: Placed, previous: string | null): void => {
  const family = familyOf.get(block);

  noteParentWrite();
  if (family?.complete === true) {
    leave(family, block, previous);
    join(family, block);
  }
};

/**
 * The children of `parentId` in no useful order, without a walk over the
 * document even right after a change. Null when the store cannot tell: scan.
 * The set is live: never change it, and copy it before you move blocks.
 * @param blocks - a store's live array
 * @param parentId - id of the parent block
 */
export const knownChildren = <T extends Placed>(blocks: readonly T[], parentId: string | null): ReadonlySet<T> | null => {
  const family = families.get(blocks);

  if (family?.complete !== true) {
    return null;
  }

  return (family.byParent.get(parentId) ?? NO_CHILDREN) as ReadonlySet<T>;
};

/**
 * The blocks beside `block`, in the same editor, whose tool can say that it is
 * read-only (`BlockTool.isReadOnly`). Whether it says so now must be asked.
 * Null when the store cannot tell. The set is live: never change it.
 * @param block - any block of the editor
 */
export const readOnlyAskers = <T extends Placed>(block: T): ReadonlySet<T> | null => {
  const family = familyOf.get(block);

  return family?.complete === true ? family.askers as ReadonlySet<Placed> as ReadonlySet<T> : null;
};

/**
 * `blocks.indexOf(block)`, looking first around the place it had last time.
 * @param blocks - the list
 * @param block - the block to find
 */
export const indexIn = (blocks: readonly Placed[], block: Placed): number => seek(lastIndex, blocks, block);

/**
 * The live array of the editor that holds `block`, or null when none does.
 * For code that gets a DOM range and no editor.
 * @param block - the block
 */
export const liveArrayOf = <T extends Placed>(block: T): readonly T[] | null => {
  const blocks = arrays.get(block);

  return blocks === undefined || indexIn(blocks, block) === -1 ? null : blocks as readonly T[];
};

/** The index of the last child of `parentId` from `start` down to `stop`; less than `stop` when there is none. */
const walkBack = (blocks: readonly Placed[], parentId: string | null, start: number, stop: number): number => {
  const cursor = { index: start };

  while (cursor.index >= stop && blocks[cursor.index].parentId !== parentId) {
    cursor.index--;
  }

  return cursor.index;
};

/** The index of the last block before index `end` whose parent is `parentId`, or -1. */
const childIndexBefore = (blocks: readonly Placed[], parentId: string | null, end: number): number => {
  const start = Math.min(end, blocks.length) - 1;
  const far = start - FEW_CHILDREN;
  const near = walkBack(blocks, parentId, start, Math.max(0, far + 1));

  if (near !== far || near < 0) {
    return near;
  }

  const siblings = childListIn(blocks, parentId)?.rows;

  if (siblings === undefined) {
    return walkBack(blocks, parentId, far, 0);
  }
  const count = firstAfter(siblings, (sibling) => indexIn(blocks, sibling) <= far);

  return count === 0 ? -1 : indexIn(blocks, siblings[count - 1]);
};

/**
 * The last block before index `end` whose parent is `parentId` (null = the
 * root). Walks back from `end`, so the usual near sibling is found at once. A
 * far one comes from the list of children: before the first child, a walk
 * would reach the start of the document.
 * @param blocks - a store's live array, or any list of blocks
 * @param parentId - id of the parent block
 * @param end - where to start; the block there is not looked at
 * @param fits - passes over a child it says no to
 */
export const nearestChildBefore = <T extends Placed>(
  blocks: readonly T[],
  parentId: string | null,
  end: number,
  fits: (child: T) => boolean = () => true
): T | undefined => {
  // In the middle of a write the store knows less than the array.
  if (isExact(families.get(blocks), blocks) && knownChildren(blocks, parentId)?.size === 0) {
    return undefined;
  }

  const cursor = { index: childIndexBefore(blocks, parentId, end) };

  while (cursor.index >= 0 && !fits(blocks[cursor.index])) {
    cursor.index = childIndexBefore(blocks, parentId, cursor.index);
  }

  return blocks[cursor.index];
};

/**
 * The block that owns a holder element, in whichever editor it lives and even
 * after it left its store. Check the store before you trust it.
 * @param holder - a block's holder element
 */
export const blockOfHolder = (holder: Element): Block | undefined => holders.get(holder);

/**
 * The block of this store that owns `holder`, without a walk over the document.
 * @param blocks - a store's live array, or any list of blocks
 * @param holder - a block's holder element
 */
export const blockAtHolder = <T extends Placed & { holder: Element }>(blocks: readonly T[], holder: Element | null | undefined): T | undefined => {
  if (holder === null || holder === undefined) {
    return undefined;
  }

  const family = families.get(blocks);
  const owner: Placed | undefined = holders.get(holder);

  // Every real block registers its holder: for one nobody did, only the list can tell.
  if (family?.complete !== true || owner === undefined) {
    return blocks.find((block) => block.holder === holder);
  }

  return familyOf.get(owner) === family ? owner as T : undefined;
};

/**
 * The blocks of this store whose holders sit inside `holder`, in array order.
 * Costs what the holder contains, not what the document contains.
 * @param blocks - a store's live array, or any list of blocks
 * @param holder - a block's holder element
 */
export const blocksInside = <T extends Placed & { holder: Element }>(blocks: readonly T[], holder: Element): T[] => {
  const nested = holder.querySelectorAll(`[${DATA_ATTR.element}]`);

  if (nested.length === 0) {
    return [];
  }

  const family = families.get(blocks);

  if (!isExact(family, blocks)) {
    return [ ...new Set(blocks.filter((block) => block.holder !== holder && holder.contains(block.holder))) ];
  }

  const members = new Set<Placed>();

  nested.forEach((element) => {
    const owner: Placed | undefined = holders.get(element);

    if (owner !== undefined && familyOf.get(owner) === family) {
      members.add(owner);
    }
  });

  return inOrder(blocks, members) as T[];
};
