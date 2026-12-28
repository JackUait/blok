/**
 * Pure reads over the block tree: parentId is membership, contentIds is
 * sibling order, and the flat array is expected to be a depth-first walk.
 */

import { childListIn, childrenIn, indexIn, knownChildren } from './block-structure';

/** What these functions read from a block. */
export interface TreeBlock {
  id: string;
  parentId: string | null;
  contentIds: readonly string[];
}

/** The flat array plus an id lookup (the Blocks store fits). */
export interface BlockTreeView<T extends TreeBlock = TreeBlock> {
  readonly blocks: readonly T[];
  getById(id: string): T | undefined;
}

/** A place in the tree: under `parentId`, right after sibling `afterId` (null = first). */
export interface TreePlacement {
  parentId: string | null;
  afterId: string | null;
}

/**
 * The block's parent when the lookup knows it, else null: a dangling parent
 * reads as the root, as in the saver output.
 * @param tree - the blocks
 * @param block - the block
 */
const effectiveParentId = (tree: BlockTreeView, block: TreeBlock): string | null =>
  block.parentId !== null && tree.getById(block.parentId) !== undefined ? block.parentId : null;

/**
 * Whether `block` sits somewhere below `ancestorId`. Cycle-safe; a dangling
 * parent ends the chain.
 * @param tree - the blocks
 * @param block - the block to test
 * @param ancestorId - the possible ancestor
 */
const isUnder = (tree: BlockTreeView, block: TreeBlock, ancestorId: string): boolean => {
  const seen = new Set<string>();
  const cursor: { id: string | null } = { id: block.parentId };

  // A loop, not recursion: a chain can be deeper than the call stack.
  while (cursor.id !== null && !seen.has(cursor.id)) {
    if (cursor.id === ancestorId) {
      return true;
    }
    seen.add(cursor.id);
    cursor.id = tree.getById(cursor.id)?.parentId ?? null;
  }

  return false;
};

/** Siblings are searched for a run only when the one this far ahead is a sibling too: a short run costs less one by one. */
const RUN = 16;

/** The first place in the ordered `items` where `isBefore` no longer holds. */
const firstAfter = <T>(items: readonly T[], isBefore: (item: T, at: number) => boolean): number => {
  const range = { low: 0, high: items.length };

  while (range.low < range.high) {
    const middle = Math.floor((range.low + range.high) / 2);

    if (isBefore(items[middle], middle)) {
      range.low = middle + 1;
    } else {
      range.high = middle;
    }
  }

  return range.low;
};

/** The index after the siblings that sit next to each other from `index` on; a store's own list of them says how many. */
const endOfSiblings = (blocks: readonly TreeBlock[], index: number): number => {
  const { parentId } = blocks[index];

  if ((blocks[index + RUN] as TreeBlock | undefined)?.parentId !== parentId) {
    return index + 1;
  }

  const siblings = childListIn(blocks, parentId)?.rows ?? [];
  const from = firstAfter(siblings, (sibling) => indexIn(blocks, sibling) < index);
  // In array order, so a sibling as far from `index` as from `from` has only siblings before it.
  const to = firstAfter(siblings, (sibling, at) => at < from || indexIn(blocks, sibling) - index === at - from);

  return Math.max(index + 1, index + to - from);
};

/**
 * The flat index right after the subtree that starts at `index`: the first
 * later block that is not a descendant of `blocks[index]`, or the array end.
 * @param tree - the blocks
 * @param index - where the subtree starts
 * @param leaving - blocks to pass over, as if the array did not hold them
 */
export const subtreeEnd = (tree: BlockTreeView, index: number, leaving?: ReadonlySet<TreeBlock>): number => {
  const { blocks } = tree;

  if (index < 0 || index >= blocks.length) {
    throw new RangeError(`subtreeEnd: index ${index} is outside the array (length ${blocks.length})`);
  }

  const root = blocks[index];
  const cursor = { index: index + 1 };

  // No copy of the rest of the document: callers ask once per block.
  while (cursor.index < blocks.length && (leaving?.has(blocks[cursor.index]) === true || isUnder(tree, blocks[cursor.index], root.id))) {
    cursor.index = leaving === undefined ? endOfSiblings(blocks, cursor.index) : cursor.index + 1;
  }

  return cursor.index;
};

const indexInArray = (tree: BlockTreeView, id: string, what: string, leaving?: ReadonlySet<TreeBlock>): number => {
  const block = tree.getById(id);
  const index = block === undefined || leaving?.has(block) === true ? -1 : indexIn(tree.blocks, block);

  if (index === -1) {
    throw new Error(`${what} "${id}" is not in the block array`);
  }

  return index;
};

/**
 * The flat index a block (with its subtree) goes to for `placement`: right
 * after the parent (or at 0 for the root) when `afterId` is null, else right
 * after `afterId`'s whole subtree. Name the blocks being placed in `leaving`
 * when the array holds them: the index is then counted without them.
 * @param tree - the blocks
 * @param placement - parent + previous sibling
 * @param leaving - the blocks being placed
 */
export const flatIndexForPlacement = (tree: BlockTreeView, placement: TreePlacement, leaving?: ReadonlySet<TreeBlock>): number => {
  const { parentId, afterId } = placement;
  const parentIndex = parentId === null ? -1 : indexInArray(tree, parentId, 'parent', leaving);

  const withoutLeaving = (index: number): number =>
    index - [ ...leaving ?? [] ].filter(block => indexIn(tree.blocks, block) < index).length;

  if (afterId === null) {
    return withoutLeaving(parentIndex + 1);
  }

  const afterIndex = indexInArray(tree, afterId, 'sibling', leaving);

  if (effectiveParentId(tree, tree.blocks[afterIndex]) !== parentId) {
    throw new Error(`block "${afterId}" is not a child of ${parentId === null ? 'the root' : `"${parentId}"`}`);
  }

  return withoutLeaving(subtreeEnd(tree, afterIndex, leaving));
};

/**
 * Whether the run of `size` blocks at `index` already sits where `placement`
 * puts it, so the flat order stays as it is. Reads only the run's neighbors.
 * False when `placement` names something the tree does not hold.
 * @param tree - the blocks, with the run among them
 * @param index - where the run starts
 * @param size - how many blocks it has
 * @param placement - parent + previous sibling
 */
export const isRunInPlace = (tree: BlockTreeView, index: number, size: number, placement: TreePlacement): boolean => {
  const { parentId, afterId } = placement;
  const parent = parentId === null ? undefined : tree.getById(parentId);

  if (parentId !== null && parent === undefined) {
    return false;
  }

  if (afterId === null) {
    return index === (parent === undefined ? 0 : indexIn(tree.blocks, parent) + 1);
  }

  const after = tree.getById(afterId);
  const afterIndex = after === undefined ? -1 : indexIn(tree.blocks, after);

  if (after === undefined || afterIndex === -1 || afterIndex >= index || effectiveParentId(tree, after) !== parentId) {
    return false;
  }

  const cursor = { index: afterIndex + 1 };

  while (cursor.index < index && isUnder(tree, tree.blocks[cursor.index], afterId)) {
    cursor.index++;
  }

  const next = tree.blocks[index + size] as TreeBlock | undefined;

  return cursor.index === index && (next === undefined || !isUnder(tree, next, afterId));
};

/**
 * `children` (the parent's children, in flat order) in tree order: those the
 * parent's contentIds list, in that order, then the rest.
 * @param tree - the blocks
 * @param parent - the parent
 * @param children - its children in flat order
 */
const orderChildren = <T extends TreeBlock>(tree: BlockTreeView<T>, parent: TreeBlock, children: readonly T[]): T[] => {
  const isChild = new Set(children);
  const listed = new Set(
    parent.contentIds
      .map(id => tree.getById(id))
      .filter((child): child is T => child !== undefined && isChild.has(child))
  );

  return [...listed, ...children.filter(child => !listed.has(child))];
};

/**
 * A parent's children in tree order, by the rule {@link dfsOrder} follows.
 * @param tree - the blocks
 * @param parent - the parent
 */
export const childrenInTreeOrder = <T extends TreeBlock>(tree: BlockTreeView<T>, parent: TreeBlock): T[] =>
  orderChildren(tree, parent, childrenIn(tree.blocks, parent.id));

/**
 * The tree's depth-first order. Roots keep array order. A parent's children
 * are the blocks whose parentId names it: first those its contentIds list, in
 * that order, then the unlisted ones in flat order. A contentIds entry that
 * dangles, repeats, or names a block with another parent is skipped. Blocks a
 * parent cycle keeps out of reach go last, in flat order.
 * @param tree - the blocks
 */
export const dfsOrder = <T extends TreeBlock>(tree: BlockTreeView<T>): T[] => {
  const inArray = new Set<TreeBlock>(tree.blocks);
  const parentOf = (block: T): string | null => {
    const parentId = effectiveParentId(tree, block);
    const parent = parentId === null ? undefined : tree.getById(parentId);

    return parent !== undefined && inArray.has(parent) ? parentId : null;
  };
  const childrenInFlatOrder = new Map<string, T[]>();

  tree.blocks.forEach(block => {
    const parentId = parentOf(block);

    const siblings = parentId === null ? undefined : childrenInFlatOrder.get(parentId);

    if (siblings !== undefined) {
      siblings.push(block);
    } else if (parentId !== null) {
      childrenInFlatOrder.set(parentId, [ block ]);
    }
  });

  const order: T[] = [];
  const visited = new Set<T>();
  // An explicit stack, not recursion: a chain can be deeper than the call
  // stack. Pushed in reverse so the first root / child comes off first.
  const stack = tree.blocks.filter(block => parentOf(block) === null).reverse();

  while (stack.length > 0) {
    const block = stack.pop();

    if (block !== undefined && !visited.has(block)) {
      visited.add(block);
      order.push(block);
      orderChildren(tree, block, childrenInFlatOrder.get(block.id) ?? []).reverse().forEach(child => stack.push(child));
    }
  }

  return [...order, ...tree.blocks.filter(block => !visited.has(block))];
};

/**
 * The placement `block`'s current flat position implies: its parent, and the
 * nearest earlier block in the array with the same parent (null if none).
 * @param tree - the blocks
 * @param block - a block the array holds
 * @param parentId - read the spot under this parent instead (one the lookup knows, or null)
 */
export const placementImpliedByFlat = (
  tree: BlockTreeView,
  block: TreeBlock,
  parentId: string | null = effectiveParentId(tree, block)
): TreePlacement => {
  const index = indexIn(tree.blocks, block);

  if (index === -1) {
    throw new Error(`block "${block.id}" is not in the block array`);
  }

  const siblings = parentId === null ? null : knownChildren(tree.blocks, parentId);

  // A first child has no sibling to find: the walk below would reach the start.
  if (siblings !== null && (siblings.size === 0 || (siblings.size === 1 && siblings.has(block)))) {
    return { parentId, afterId: null };
  }

  // Back from the block to the nearest sibling: a filter over every earlier
  // block made each new table cell cost the whole document.
  const cursor = { index: index - 1 };

  while (cursor.index >= 0 && effectiveParentId(tree, tree.blocks[cursor.index]) !== parentId) {
    cursor.index--;
  }

  return { parentId, afterId: cursor.index >= 0 ? tree.blocks[cursor.index].id : null };
};
