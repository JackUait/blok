import type { BlokModules } from '../../../../types-internal/blok-modules';
import type { Block } from '../../../block';
import { isChildToolAllowed } from '../../../utils/child-tools';
import { carriesReadOnly, isBlockReadOnly } from '../../../utils/read-only-blocks';
import { CHILD_SLOT_SELECTOR, SELF_PLACING_PARENTS } from '../../../../tools/nested-blocks';
import { isCollapsedContainer } from '../../blockManager/new-block-placement';
import { isCollapsedToggleBlock } from '../../drag/utils/toggleState';

type BlockManager = BlokModules['BlockManager'];

/**
 * Returns the block immediately before `block` (in document order) that shares
 * its parent — its preceding sibling — or null when `block` is the first child
 * of its parent (or the first block).
 *
 * Shared by the single-block Tab nesting (keyboardNavigation) and the
 * multi-selection Tab nesting (blockSelectionKeys) so both resolve siblings the
 * same way.
 * @param BlockManager - the BlockManager module
 * @param block - the block whose preceding sibling to find
 */
export const getPrecedingSibling = (BlockManager: BlockManager, block: Block): Block | null => {
  const index = BlockManager.getBlockIndex(block);
  const preceding = BlockManager.blocks.slice(0, index).reverse();

  for (const candidate of preceding) {
    // Reached the parent without finding a sibling: block is the first child.
    if (candidate.id === block.parentId) {
      return null;
    }

    // A comment thread is invisible: Tab nests under the visible line above it.
    if (candidate.parentId === block.parentId && !candidate.isAnnotation) {
      return candidate;
    }
  }

  return null;
};

/**
 * The nearest block before `block` under the same parent that the user can
 * see, for Backspace and Delete. Skips a collapsed or inactive sibling and a
 * comment thread (core hides its holder). Never an indent target: Tab uses
 * {@link getIndentTarget}.
 * @param BlockManager - the BlockManager module
 * @param block - the current block: the fast path reads BlockManager.previousBlock
 */
export const getVisiblePrecedingSibling = (BlockManager: BlockManager, block: Block): Block | null => {
  const isHidden = (candidate: Block): boolean =>
    candidate.isAnnotation || candidate.holder.hasAttribute('hidden') || candidate.holder.classList.contains('hidden');
  const flat = BlockManager.previousBlock;

  // Fast path: the flat previous block is usually the sibling itself.
  if (flat === null || flat.id === block.parentId) {
    return null;
  }

  if (flat.parentId === block.parentId && !isHidden(flat)) {
    return flat;
  }

  const preceding = BlockManager.blocks.slice(0, BlockManager.getBlockIndex(block)).reverse();
  const parentAt = preceding.findIndex(candidate => candidate.id === block.parentId);
  const inParent = parentAt === -1 ? preceding : preceding.slice(0, parentAt);

  return inParent.find(candidate => candidate.parentId === block.parentId && !isHidden(candidate)) ?? null;
};

const isUnderSelfPlacingParent = (BlockManager: BlockManager, block: Block): boolean => {
  const parent = block.parentId === null ? undefined : BlockManager.getBlockById(block.parentId);

  return parent !== undefined && SELF_PLACING_PARENTS.has(parent.name);
};

/**
 * Returns the block a Tab-indent may nest `block` under: its preceding sibling,
 * unless that sibling's tool owns its children.
 *
 * A tool-owned container's contentIds are its own machinery — a table's are its
 * cell blocks, a column_list's are its columns. Reparenting an outside block
 * into one makes it a rogue child, and the tool renders it wherever its children
 * go: Tab a paragraph that follows a table and it lands INSIDE the table's first
 * cell. Nesting is impossible there, so this returns null and Tab no-ops, the
 * same as having no preceding sibling at all.
 *
 * Both indent gestures — single-block Tab (keyboardNavigation) and multi-select
 * Tab (blockSelectionKeys) — resolve their target here, so the rule cannot be
 * enforced in one and forgotten in the other.
 * @param BlockManager - the BlockManager module
 * @param block - the block being indented
 */
export const getIndentTarget = (BlockManager: BlockManager, block: Block): Block | null => {
  const precedingSibling = getPrecedingSibling(BlockManager, block);
  const getById = (id: string): Block | undefined => BlockManager.getBlockById(id);

  // TODO(Q6, RULES K23): Notion's Tab refuses headings, the divider, code and
  // media (image, video, audio, file, bookmark, embed), the table of contents
  // and breadcrumb, a simple table, a column list and a database. Blok's
  // tools still accept children, so Tab nests under them. The refusal is this
  // one isChildToolAllowed check: it follows once those tools declare
  // `acceptsChildren = false`, which waits on the user's Q6 call (saved
  // documents with such children need a load rule).

  if (precedingSibling === null || precedingSibling.tool.ownsChildren || !isChildToolAllowed(precedingSibling, block.name)) {
    return null;
  }

  // A table's children share one parent across all cells. The flat sibling
  // before a cell's first line sits in the previous cell (the header for row 1).
  if (isUnderSelfPlacingParent(BlockManager, block)
    && precedingSibling.holder.closest(CHILD_SLOT_SELECTOR) !== block.holder.closest(CHILD_SLOT_SELECTOR)) {
    return null;
  }

  // A read-only block (BlockTool.isReadOnly) neither moves nor takes a child.
  if (carriesReadOnly(block, getById) || isBlockReadOnly(precedingSibling, getById)) {
    return null;
  }

  return precedingSibling;
};

/**
 * Whether Shift+Tab may lift `block` one level, to its grandparent.
 *
 * A layout piece (`isLayout`: column, tab) is where the block sits on the page,
 * not an indent level, so its direct children never leave it: lifting one out of
 * a tab would make it a rogue child of the tabs block. The grandparent must also
 * take the block, by `childTools`/`acceptsChildren`.
 *
 * Shared by single-block Shift+Tab (keyboardNavigation) and multi-select
 * Shift+Tab (blockSelectionKeys).
 * @param BlockManager - the BlockManager module
 * @param block - the block being outdented
 */
export const canOutdent = (BlockManager: BlockManager, block: Block): boolean => {
  if (block.parentId === null) {
    return false;
  }

  const parent = BlockManager.getBlockById(block.parentId);

  // A cell line's parent is the table: lifting it would take it out of the table.
  if (parent === undefined || parent.tool.isLayout || SELF_PLACING_PARENTS.has(parent.name)) {
    return false;
  }

  const grandparent = parent.parentId === null ? null : BlockManager.getBlockById(parent.parentId);
  const getById = (id: string): Block | undefined => BlockManager.getBlockById(id);
  // The outdented block adopts its following siblings, so none of them may be read-only either.
  const moving = [block, ...getAdoptedSiblings(BlockManager, block)];

  return isChildToolAllowed(grandparent, block.name)
    && !moving.some((member) => carriesReadOnly(member, getById));
};

/**
 * Returns `block`'s following siblings (same parent, after it in order), read
 * from the parent's contentIds so it is robust to interleaved descendants.
 * @param BlockManager - the BlockManager module
 * @param block - the block whose following siblings to collect
 */
export const getFollowingSiblings = (BlockManager: BlockManager, block: Block): Block[] => {
  if (block.parentId === null) {
    return [];
  }

  const parent = BlockManager.getBlockById(block.parentId);

  if (parent === undefined) {
    return [];
  }

  const position = parent.contentIds.indexOf(block.id);

  if (position === -1) {
    return [];
  }

  return parent.contentIds
    .slice(position + 1)
    .map((id) => BlockManager.getBlockById(id))
    .filter((sibling): sibling is Block => sibling !== undefined);
};

/**
 * The following siblings an outdented block adopts: all of them, or none when
 * the block may not hold one of them (`acceptsChildren`/`childTools`). None
 * leaves them where they are, as a block that takes no children always did.
 * @param BlockManager - the BlockManager module
 * @param block - the block being outdented
 */
export const getAdoptedSiblings = (BlockManager: BlockManager, block: Block): Block[] => {
  const siblings = getFollowingSiblings(BlockManager, block);

  return siblings.every((sibling) => isChildToolAllowed(block, sibling.name)) ? siblings : [];
};

/**
 * Shift+Tab: the outdented block takes the lines below it as children. A
 * collapsed toggle opens, so they stay in view (user decision).
 * @param BlockManager - the BlockManager module
 * @param block - the block being outdented, still in its old place
 */
export const adoptFollowingSiblings = (BlockManager: BlockManager, block: Block): void => {
  const adopted = getAdoptedSiblings(BlockManager, block);

  for (const sibling of adopted) {
    BlockManager.setBlockParent(sibling, block.id);
  }

  if (adopted.length > 0 && isCollapsedContainer(block)) {
    block.call('expand');
  }
};

/**
 * Tab into a closed toggle opens it, so the nested blocks stay in sight
 * (RULES K23, Notion's `setOpen` on indent).
 * @param target - the block the selection nests under
 */
export const openIndentTarget = (target: Block): void => {
  // Some stubs and detached blocks have no holder yet.
  if (target.holder instanceof HTMLElement && isCollapsedToggleBlock(target)) {
    target.call('expand');
  }
};
