import type { Block } from '../block';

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
  /** Extra copies of a block the store holds more than once. */
  copies: Map<Placed, number>;
  /** How many blocks were reported, copies included. */
  held: number;
}

const families = new WeakMap<readonly Placed[], Family>();
const familyOf = new WeakMap<Placed, Family>();

const indexes = new WeakMap<readonly Placed[], ChildIndex | null>();

/** Lets {@link childrenIn} and {@link knownChildren} index this live array. */
export const registerBlockArray = (blocks: readonly Placed[]): void => {
  indexes.set(blocks, null);
  families.set(blocks, { complete: true, byParent: new Map(), copies: new Map(), held: 0 });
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

/** The children in array order without a walk over the document. Null when there are many, or nobody knows them. */
const fewChildren = (blocks: readonly Placed[], parentId: string | null): readonly Placed[] | null => {
  const family = families.get(blocks);

  if (family?.complete !== true || family.held !== blocks.length || family.copies.size > 0) {
    return null;
  }

  const children = [...family.byParent.get(parentId) ?? []];

  if (children.length > FEW_CHILDREN) {
    return null;
  }

  return children.length < 2
    ? children
    : children.map((block) => ({ block, index: indexIn(blocks, block) })).sort((a, b) => a.index - b.index).map(({ block }) => block);
};

/**
 * The blocks whose parent is `parentId` (null = the root), in array order.
 * The result is shared: never change it.
 * @param blocks - the store's live array, or any list of blocks
 * @param parentId - id of the parent block
 */
export const childrenIn = <T extends Placed>(blocks: readonly T[], parentId: string | null): readonly T[] => {
  const known = indexes.get(blocks);

  if (known === undefined) {
    return blocks.filter((block) => block.parentId === parentId);
  }

  const fresh = known !== null && known.revision === structure.revision && known.length === blocks.length;
  const few = fresh ? null : fewChildren(blocks, parentId);

  if (few !== null) {
    return few as readonly T[];
  }

  const index = fresh ? known : buildIndex(blocks);

  if (!fresh) {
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

const holders = new WeakMap<Element, Block>();

/** Called once per block, by its constructor: a holder never changes owner. */
export const registerBlockHolder = (holder: Element, block: Block): void => {
  holders.set(holder, block);
};

const join = (family: Family, block: Placed): void => {
  const children = family.byParent.get(block.parentId);

  if (children === undefined) {
    family.byParent.set(block.parentId, new Set([ block ]));
  } else {
    children.add(block);
  }
};

const leave = (family: Family, block: Placed, parentId: string | null): void => {
  const children = family.byParent.get(parentId);

  children?.delete(block);
  if (children?.size === 0) {
    family.byParent.delete(parentId);
  }
};

/** Where each block was last seen. Only a hint: {@link indexIn} checks it. */
const lastIndex = new WeakMap<Placed, number>();

/**
 * Must be called for every block a store adds to its registered array.
 * @param blocks - the store's array
 * @param block - the block that joined
 * @param index - where it joined, so that {@link indexIn} finds it at once
 */
export const noteBlockAdded = (blocks: readonly Placed[], block: Placed, index?: number): void => {
  const family = families.get(blocks);

  if (index !== undefined) {
    lastIndex.set(block, index);
  }

  if (family === undefined) {
    return;
  }

  // Only a real block registers its holder, and only a real block reports a new parent.
  const holder: unknown = Reflect.get(block, 'holder');

  if (!(holder instanceof Element) || holders.get(holder) !== block) {
    family.complete = false;
    family.byParent.clear();
    family.copies.clear();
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
  family.copies.clear();
  family.held = 0;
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

const NO_CHILDREN: ReadonlySet<Placed> = new Set();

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

const NEAR = 32;

const nearHint = (blocks: readonly Placed[], block: Placed, hint: number): number => {
  for (let distance = 0; distance <= NEAR; distance++) { // eslint-disable-line no-restricted-syntax
    if (blocks[hint + distance] === block) {
      return hint + distance;
    }
    if (blocks[hint - distance] === block) {
      return hint - distance;
    }
  }

  return -1;
};

/**
 * `blocks.indexOf(block)`, looking first around the place it had last time.
 * @param blocks - the list
 * @param block - the block to find
 */
export const indexIn = (blocks: readonly Placed[], block: Placed): number => {
  const hint = lastIndex.get(block);
  const near = hint === undefined ? -1 : nearHint(blocks, block, hint);
  const index = near === -1 ? blocks.indexOf(block) : near;

  if (index !== -1 && index !== hint) {
    lastIndex.set(block, index);
  }

  return index;
};

/**
 * The last block before index `end` whose parent is `parentId` (null = the
 * root). Walks back from `end`, so the usual near sibling is found at once.
 * @param blocks - a store's live array, or any list of blocks
 * @param parentId - id of the parent block
 * @param end - where to start; the block there is not looked at
 */
export const nearestChildBefore = <T extends Placed>(blocks: readonly T[], parentId: string | null, end: number): T | undefined => {
  if (knownChildren(blocks, parentId)?.size === 0) {
    return undefined;
  }

  const cursor = { index: Math.min(end, blocks.length) - 1 };

  while (cursor.index >= 0 && blocks[cursor.index].parentId !== parentId) {
    cursor.index--;
  }

  return cursor.index < 0 ? undefined : blocks[cursor.index];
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
