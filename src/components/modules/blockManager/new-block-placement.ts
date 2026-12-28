/**
 * Helpers for code that places a new block with `BlockHierarchy.placeBlock`,
 * which leaves tables/databases and visibility to its caller.
 */
import { SELF_PLACING_PARENTS, withSlotlessDescendants } from '../../../tools/nested-blocks';
import type { Block } from '../../block';
import { findOwn } from '../../utils/own-element';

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
 * {@link hiddenAncestors} for many blocks: the search for a parent's marker
 * reads all its children, so each parent is asked once. For one pass, while
 * nothing opens or moves: make a new one after that.
 * @param getBlock - block lookup by id
 */
export const hiddenAncestorsOnce = (getBlock: GetBlock): (block: Block) => readonly Block[] => {
  const above = new Map<string | null, readonly Block[]>();

  return (block) => {
    const hidden = above.get(block.parentId) ?? hiddenAncestors(block, getBlock);

    above.set(block.parentId, hidden);

    return hidden;
  };
};

/**
 * Whether something above a block hides it, for many blocks. For one pass, as
 * {@link hiddenAncestorsOnce}.
 * @param getBlock - block lookup by id
 */
export const hiddenBlockCheck = (getBlock: GetBlock): (block: Block) => boolean => {
  const hiddenAbove = hiddenAncestorsOnce(getBlock);

  return (block) => hiddenAbove(block).length > 0;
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

/** What a parent's own marker and its other children say about whether it hides a child. */
export interface ParentVisibility {
  /** Whether the parent's own toggle marker is closed. */
  isClosed(): boolean;
  /** Whether it has other children, and every one that is not a hidden layout piece is hidden. */
  hidesOthers(): boolean;
  /** Whether a collapsed parent hid one of its other children. */
  hidOne(): boolean;
}

// A table or database has no marker of its own, and searching its whole
// grid for one costs a walk over every cell per new cell.
const hasClosedMarker = (parent: Block): boolean =>
  !SELF_PLACING_PARENTS.has(parent.name) && findOwn(parent.holder, '[data-blok-toggle-open="false"]') !== null;

/**
 * {@link ParentVisibility} for one child of `parent`.
 * @param block - the child
 * @param parent - its parent
 * @param getBlock - block lookup by id
 */
export const visibilityBeside = (block: Block, parent: Block, getBlock: GetBlock): ParentVisibility => ({
  isClosed: () => hasClosedMarker(parent),
  // Stops at the first visible sibling: a table cell row adds many children
  // to one parent, and none of them may cost a walk over all the others.
  hidesOthers: () => {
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
  },
  hidOne: () => parent.contentIds.some(id => {
    const sibling = id === block.id ? undefined : getBlock(id);

    return sibling !== undefined && isHiddenByCollapsedParent(sibling);
  }),
});

/**
 * {@link ParentVisibility} for blocks that join `parent` one after another:
 * each sees the children from before and the ones that `joined`. Reads the
 * children and the marker once for the whole run.
 * @param run - the blocks that join, already listed in the parent
 * @param parent - their new parent
 * @param getBlock - block lookup by id
 */
export const visibilityForRun = (
  run: readonly Block[],
  parent: Block,
  getBlock: GetBlock
): ParentVisibility & { joined(block: Block): void } => {
  const joining = new Set(run.map(block => block.id));
  const closed = hasClosedMarker(parent);
  const seen = { shown: false, hidden: false };
  const joined = (block: Block): void => {
    if (isHiddenByCollapsedParent(block)) {
      seen.hidden = true;
    } else if (!block.holder.classList.contains('hidden')) {
      seen.shown = true;
    }
  };

  parent.contentIds.forEach(id => {
    const sibling = joining.has(id) ? undefined : getBlock(id);

    if (sibling !== undefined) {
      joined(sibling);
    }
  });

  return {
    isClosed: () => closed,
    hidesOthers: () => seen.hidden && !seen.shown,
    hidOne: () => seen.hidden,
    joined,
  };
};

/**
 * Hides a placed block whose parent is collapsed, by the rule setBlockParent
 * uses: the parent's own toggle marker is closed, or every other non-layout
 * child is hidden.
 * @param block - the block, already placed
 * @param getBlock - block lookup by id
 * @param visibility - what the parent shows, when the caller has read it
 */
export const hideUnderCollapsedParent = (block: Block, getBlock: GetBlock, visibility?: ParentVisibility): void => {
  const parent = block.parentId === null ? undefined : getBlock(block.parentId);

  if (parent === undefined) {
    return;
  }

  const { isClosed, hidesOthers } = visibility ?? visibilityBeside(block, parent, getBlock);

  if (isClosed() || hidesOthers()) {
    block.holder.classList.add('hidden');
  }
};
