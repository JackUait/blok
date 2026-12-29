/**
 * Helpers for code that places a new block with `BlockHierarchy.placeBlock`,
 * which leaves tables/databases and visibility to its caller.
 */
import { SELF_PLACING_PARENTS, withSlotlessDescendants } from '../../../tools/nested-blocks';
import type { Block } from '../../block';
import { findOwn } from '../../utils/own-element';
import { subtreeEnd } from '../../utils/tree-order';
import type { InsertBlockOptions } from './types';

type GetBlock = (id: string) => Block | undefined;

/**
 * Whether `block` is a table/database or sits under one: the tool places its
 * children, so inserts under it keep the flat-index path. Cycle-safe.
 * @param block - the prospective parent
 * @param getBlock - block lookup by id
 */
export const isSelfPlacedParent = (block: Block, getBlock: GetBlock): boolean => {
  const walk = (cursor: Block | undefined, seen: Set<string>): boolean =>
    cursor !== undefined && !seen.has(cursor.id) && (
      SELF_PLACING_PARENTS.has(cursor.name)
      || walk(cursor.parentId === null ? undefined : getBlock(cursor.parentId), seen.add(cursor.id))
    );

  return walk(block, new Set<string>());
};

/**
 * Where an insert puts a new block right after `block` and its children, at
 * its level. Without it, `insert` goes by the flat index and names no parent.
 * A table or database places its children itself, so under one the insert
 * keeps the flat index and names the parent.
 * @param block - the block to land after
 * @param tree - all blocks in flat order, and the lookup by id
 */
export const rightAfter = (
  block: Block,
  tree: { blocks: Block[]; getBlockById: GetBlock }
): Pick<InsertBlockOptions, 'placement' | 'index' | 'parentId'> => {
  const getById: GetBlock = id => tree.getBlockById(id);
  const parent = block.parentId === null ? undefined : getById(block.parentId);

  return parent === undefined || !isSelfPlacedParent(parent, getById)
    ? { placement: { parentId: parent?.id ?? null, afterId: block.id } }
    : { index: subtreeEnd({ blocks: tree.blocks, getById }, tree.blocks.indexOf(block)), parentId: parent.id };
};

/**
 * `block` and the descendants whose holders sit beside it in the same slot
 * (a slotless block's children), in flat order. A collapsed toggle flags them
 * all, so they show, hide and move as one run.
 * @param block - the run's first block
 * @param getBlock - block lookup by id
 */
export const slotlessRun = (block: Block, getBlock: GetBlock): Block[] =>
  withSlotlessDescendants([block], id => (getBlock(id)?.contentIds ?? [])
    .map(childId => getBlock(childId))
    .filter((child): child is Block => child !== undefined));

/**
 * Whether a child's own `hidden` class says its parent is collapsed. A layout
 * piece (`isLayout`, like a tab) is hidden by its own parent tool while its
 * siblings stay visible, so its flag says nothing about the parent.
 * @param child - a child of the parent being checked
 */
export const isHiddenByCollapsedParent = (child: Block): boolean =>
  child.holder.classList.contains('hidden') && !child.tool.isLayout;

/**
 * Whether the block is invisible: its own holder or any ancestor block's
 * holder has the `hidden` class, it sits in an element with the `hidden`
 * attribute (a database's layout pool, which is not a block), or it is or
 * sits under an annotation (a comment thread). A hidden ancestor (an inactive
 * tab) does not flag its descendants, so the walk must go up the tree.
 * Cycle-safe.
 * @param block - the block to test
 * @param getBlock - block lookup by id
 */
export const isHiddenInTree = (block: Block, getBlock: GetBlock): boolean => {
  const walk = (cursor: Block | undefined, seen: Set<string>): boolean =>
    cursor !== undefined && !seen.has(cursor.id) && (
      cursor.holder.classList.contains('hidden')
      || walk(cursor.parentId === null ? undefined : getBlock(cursor.parentId), seen.add(cursor.id))
    );

  // Only a hidden element inside a block counts: a host page may hide the whole editor.
  const hiddenBox = block.holder.closest('[hidden]');

  return walk(block, new Set<string>())
    || (hiddenBox !== null && hiddenBox.closest('[data-blok-id]') !== null)
    || isInAnnotation(block, getBlock);
};

/**
 * Whether the block is an annotation (`isAnnotation`, a comment thread) or
 * sits under one. Cycle-safe.
 * @param block - the block to test
 * @param getBlock - block lookup by id
 */
export const isInAnnotation = (block: Block, getBlock: GetBlock): boolean => {
  const walk = (cursor: Block | undefined, seen: Set<string>): boolean =>
    cursor !== undefined && !seen.has(cursor.id) && (
      cursor.isAnnotation
      || walk(cursor.parentId === null ? undefined : getBlock(cursor.parentId), seen.add(cursor.id))
    );

  return walk(block, new Set<string>());
};

/**
 * The ancestors hiding `block`, innermost first: a collapsed toggle, or a block
 * whose holder is `hidden` (an inactive tab). Reveal them with `call('expand')`
 * outermost first. The block itself does not count: its own text shows even
 * when it is collapsed. Cycle-safe.
 * @param block - the block to reveal
 * @param getBlock - block lookup by id
 */
export const hiddenAncestors = (block: Block, getBlock: GetBlock): Block[] => {
  const walk = (parentId: string | null, seen: Set<string>): Block[] => {
    const parent = parentId === null ? undefined : getBlock(parentId);

    return parent === undefined || seen.has(parent.id) ? [] : [parent, ...walk(parent.parentId, seen.add(parent.id))];
  };

  return walk(block.parentId, new Set<string>([block.id])).filter((parent) =>
    parent.holder.classList.contains('hidden')
    || findOwn(parent.holder, '[data-blok-toggle-open]')?.getAttribute('data-blok-toggle-open') === 'false'
  );
};

/**
 * Whether the block's own toggle marker is closed (a collapsed toggle or
 * toggle heading). A table or database has no marker of its own.
 * @param block - the block to test
 */
export const isCollapsedContainer = (block: Block): boolean =>
  !SELF_PLACING_PARENTS.has(block.name) && findOwn(block.holder, '[data-blok-toggle-open="false"]') !== null;

/**
 * Whether blocks pasted into this container's title go right after it, at its
 * level, instead of into its hidden children. Not inside a table or database:
 * they place their children themselves.
 * @param block - the container whose title holds the caret
 * @param getBlock - block lookup by id
 */
export const pastesAfterCollapsed = (block: Block, getBlock: GetBlock): boolean => {
  const parent = block.parentId === null ? undefined : getBlock(block.parentId);

  return isCollapsedContainer(block) && (parent === undefined || !isSelfPlacedParent(parent, getBlock));
};

/**
 * Hides a placed block whose parent is collapsed, by the rule setBlockParent
 * uses: the parent's own toggle marker is closed, or every other non-layout
 * child is hidden.
 * @param block - the block, already placed
 * @param getBlock - block lookup by id
 */
export const hideUnderCollapsedParent = (block: Block, getBlock: GetBlock): void => {
  const parent = block.parentId === null ? undefined : getBlock(block.parentId);

  if (parent === undefined) {
    return;
  }

  // Stops at the first visible sibling: a table cell row adds many children
  // to one parent, and none of them may cost a walk over all the others.
  const otherChildrenAllHidden = (): boolean => {
    const counted = { any: false };

    for (const childId of parent.contentIds) {
      const sibling = childId === block.id ? undefined : getBlock(childId);
      const hidden = sibling?.holder.classList.contains('hidden') ?? false;

      if (sibling === undefined || (hidden && sibling.tool.isLayout)) {
        continue;
      }

      if (!hidden) {
        return false;
      }

      counted.any = true;
    }

    return counted.any;
  };
  // A table or database has no marker of its own, and searching its whole
  // grid for one costs a walk over every cell per new cell.
  const hasClosedMarker = (): boolean =>
    !SELF_PLACING_PARENTS.has(parent.name) && findOwn(parent.holder, '[data-blok-toggle-open="false"]') !== null;
  const collapsed = hasClosedMarker() || otherChildrenAllHidden();

  if (collapsed) {
    block.holder.classList.add('hidden');
  }
};
