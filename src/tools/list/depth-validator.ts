/**
 * ListDepthValidator - Handles depth validation and hierarchy rules for list items.
 *
 * This class extracts the depth validation logic from ListItem,
 * making it testable in isolation without DOM rendering.
 */

import { TOOL_NAME } from './constants';
import type { BlocksAPI } from './marker-calculator';
import type { IndexMoveNeighbours } from '../../components/utils/index-move-neighbours';

/**
 * Depth validation options
 */
export interface DepthValidationOptions {
  /** Current block index */
  blockIndex: number;
  /** Current depth */
  currentDepth: number;
  /**
   * When true, skip depth-promotion heuristics (shouldMatchNext/Prev).
   * Used during group drag-drops where the group's relative structure is preserved.
   */
  skipDepthPromotion?: boolean;
  /**
   * The pointer-resolved drop depth the drag indicator showed (see
   * {@link DepthResolutionContext.pointerDepth}). Threaded through by the drag
   * controller when it re-fires the moved() hook, so the applied drop lands at
   * the depth the cursor indicated instead of neighbour auto-resolution — the
   * "indicator == drop" invariant. Undefined for keyboard/programmatic moves.
   */
  pointerDepth?: number;
  /**
   * The neighbours to read instead of the blocks at `blockIndex` ± 1, when
   * the array no longer shows them (core's moved() event carries them).
   */
  neighbours?: IndexMoveNeighbours;
  /**
   * The moved item's parent. A neighbour nested under another parent gets its
   * depth from the tree, so the item must not take that depth: it would save
   * an indent of its own. Undefined = take it from any neighbour.
   */
  parentId?: string | null;
}

/**
 * The neighbour context around a drop slot, already reduced to depths + flags.
 */
export interface DepthResolutionContext {
  /** The dragged item's current depth. */
  currentDepth: number;
  /** Whether the block immediately BEFORE the slot is a nesting context (a list item; for non-list drag sources, any indented block). */
  previousIsListItem: boolean;
  /** That previous block's depth (0 when it is not a nesting context). */
  previousDepth: number;
  /** Whether the block immediately AFTER the slot is a nesting context. */
  nextIsListItem: boolean;
  /** That next block's depth (0 when it is not a nesting context). */
  nextDepth: number;
  /** Skip the match-next / match-previous promotions (group moves preserve relative structure). */
  skipDepthPromotion?: boolean;
  /**
   * Whether ANY block precedes the drop slot — a list item OR any other block
   * (paragraph, heading, …). Gates cursor-driven nesting: Notion lets a block
   * nest one level under any preceding block, not only under a list item, so the
   * cursor engages whenever a predecessor exists. When omitted it defaults to
   * {@link previousIsListItem}, preserving the list-only behaviour for callers
   * (and the pure-function unit tests) that don't supply it — only the drag
   * indicator / drop path opts into the broader "nest under any block" rule.
   */
  previousExists?: boolean;
  /**
   * The raw discrete indent step the user's cursor sits at, derived from its
   * horizontal position at the drop gap (see {@link selectPointerDepth}). When a
   * real nesting-context predecessor exists it is authoritative and
   * deterministic: the cursor's discrete indent step, clamped to
   * `[0, previousDepth + 1]`, wins over the auto-promotion heuristics. A cursor
   * left of the content edge maps to root (0); a far-right over-drag CAPS at the
   * deepest legal depth and HOLDS there (it does not fall through to
   * auto-resolution). `undefined` (no cursor info, e.g. unit tests / the parity
   * guard) leaves auto-resolution untouched.
   */
  pointerDepth?: number;
}

/**
 * Maps a cursor X position to a discrete indent step. The drop gap's depth-0
 * anchor is `baseLeft` (the editor content's left edge); every `indentPerLevel`
 * pixels to the right is one deeper level. Negative offsets (cursor left of the
 * anchor, e.g. still over the drag-handle gutter) clamp to 0, so a plain
 * vertical drag defaults to root and the user must deliberately move right to
 * nest. The upper bound is applied later by {@link resolveTargetDepth} (it needs
 * the neighbour context), so this only floors at 0.
 *
 * @param clientX - cursor X position (viewport px)
 * @param baseLeft - X where depth 0's line starts
 * @param indentPerLevel - px per indent level
 * @returns the snapped indent step (0 or greater)
 */
export const selectPointerDepth = (clientX: number, baseLeft: number, indentPerLevel: number): number => {
  if (indentPerLevel <= 0) {
    return 0;
  }

  // Notion takes the deepest line whose start the pointer has reached.
  return Math.max(0, Math.floor((clientX - baseLeft) / indentPerLevel));
};

/**
 * THE single source of truth for "what depth does a block land at when dropped
 * into this slot". Pure, DOM-free, shared by BOTH the list tool's move hook
 * ({@link ListDepthValidator.getTargetDepthForMove}) and the drag drop-indicator
 * ({@link DropTargetDetector.calculateTargetDepth}).
 *
 * Keeping this in ONE place is a hard guarantee, not a convenience: the indicator
 * preview and the actual drop are computed by the same code, so the indicator can
 * never predict a depth different from the one the drop applies. (This rule used
 * to be hand-mirrored in two functions that silently drifted, which is exactly
 * how "nest from the bottom" and the paragraph-before-list mismatch happened.)
 *
 * Rules (the cursor-driven override in {@link DepthResolutionContext.pointerDepth}
 * takes precedence over 2–4 when engaged; otherwise these neighbour-based rules
 * apply):
 * 1. Cap at `maxAllowed = previousIsListItem ? previousDepth + 1 : 1`. A non-list
 *    (or absent) predecessor still allows ONE level — a list may begin nested,
 *    matching {@link ListDepthValidator.getMaxAllowedDepth}'s first-in-group rule.
 * 2. Group moves keep their own relative depth (no promotion).
 * 3. Promote to a DEEPER next item (become its sibling), else
 * 4. Append into a DEEPER previous item's sub-list ("nest from the bottom"); a
 *    shallower/absent next item must not pull the drop back to root.
 */
export const resolveTargetDepth = (context: DepthResolutionContext): number => {
  const { currentDepth, previousIsListItem, previousDepth, nextIsListItem, nextDepth, skipDepthPromotion, pointerDepth, previousExists } = context;

  const maxAllowedDepth = previousIsListItem ? previousDepth + 1 : 1;

  // A predecessor the cursor can nest under: any preceding block when the caller
  // opts in via `previousExists` (drag indicator / drop), else the legacy
  // list-only rule (`previousIsListItem`).
  const hasNestingPredecessor = previousExists ?? previousIsListItem;

  // Cursor-driven nesting (Notion's horizontal drag-to-indent). When a real
  // nesting-context predecessor exists the cursor is authoritative and
  // deterministic: its raw indent step, clamped to [0, previousDepth + 1], wins
  // over the auto heuristics. A cursor left of the content edge maps to root; a
  // far-right over-drag CAPS at the deepest legal depth and HOLDS there (no
  // fall-through to auto-resolution). The predecessor gate stays because without
  // a legal parent "drag right" must NOT nest a paragraph under a plain
  // paragraph. `pointerDepth === undefined` leaves every existing path (and the
  // indicator/drop parity guard) byte-for-byte unchanged.
  if (pointerDepth !== undefined && hasNestingPredecessor) {
    return Math.max(0, Math.min(pointerDepth, maxAllowedDepth));
  }

  if (currentDepth > maxAllowedDepth) {
    return maxAllowedDepth;
  }

  if (skipDepthPromotion) {
    return currentDepth;
  }

  // Match a deeper next item, becoming its sibling — prevents inserting a
  // shallower item that would break the following nested structure.
  if (nextIsListItem && nextDepth > currentDepth && nextDepth <= maxAllowedDepth) {
    return nextDepth;
  }

  // Otherwise append into a deeper previous item's sub-list. A shallower (or
  // absent) next item does NOT pull the drop back to root — prev(1), dropped(1),
  // next(0) is valid ("nest from the bottom"). A deeper next item was handled
  // just above.
  if (previousIsListItem && previousDepth > currentDepth && previousDepth <= maxAllowedDepth && nextDepth <= previousDepth) {
    return previousDepth;
  }

  return currentDepth;
};

/**
 * Validates and adjusts depth values for list items.
 * Pure functions that read from the BlocksAPI but don't mutate state.
 */
export class ListDepthValidator {
  constructor(private blocks: BlocksAPI) {}

  /**
   * Calculate the maximum allowed depth at a given block index.
   *
   * Rules:
   * 1. First-in-group items (index 0 or previous block is not a list) are uncapped
   * 2. For other items: maxDepth = previousListItem.depth + 1
   *
   * @param blockIndex - The index of the block
   * @returns The maximum allowed depth (0 or more, or Infinity for first-in-group)
   */
  getMaxAllowedDepth(blockIndex: number): number {
    if (blockIndex === 0) {
      return 1;
    }

    const previousBlock = this.blocks.getBlockByIndex(blockIndex - 1);

    if (!previousBlock || previousBlock.name !== TOOL_NAME) {
      return 1;
    }

    // Max depth is previous item's depth + 1
    const previousBlockDepth = this.getBlockDepth(previousBlock);

    return previousBlockDepth + 1;
  }

  /**
   * Calculate the target depth for a list item dropped at the given index.
   * When dropping into a nested context, the item should match the sibling's depth.
   *
   * @param options - Depth validation options
   * @returns The target depth for the dropped item
   */
  getTargetDepthForMove(options: DepthValidationOptions): number {
    const { blockIndex, currentDepth, skipDepthPromotion, pointerDepth, neighbours, parentId } = options;

    // Read the neighbour context from the DOM, then defer the actual decision to
    // the shared resolveTargetDepth — the SAME function the drag indicator uses,
    // so the preview can never diverge from this (the applied) result.
    const previousInArray = blockIndex > 0 ? this.blocks.getBlockByIndex(blockIndex - 1) : undefined;
    const previousBlock = neighbours !== undefined ? neighbours.previous : previousInArray;
    const previousIsListItem = !!previousBlock && previousBlock.name === TOOL_NAME;
    const previousDepth = previousIsListItem ? this.getBlockDepth(previousBlock) : 0;
    // Any predecessor (list OR other block) counts for cursor-driven nesting, so a
    // pointer-resolved drop can nest under a preceding paragraph, not only a list.
    const previousExists = previousBlock !== undefined;

    const nextBlock = neighbours !== undefined ? neighbours.next : this.blocks.getBlockByIndex(blockIndex + 1);
    const nextIsListItem = !!nextBlock && nextBlock.name === TOOL_NAME;
    const nextDepth = nextIsListItem ? this.getBlockDepth(nextBlock) : 0;

    const isElsewhere = (block: { parentId?: string | null } | undefined): boolean =>
      parentId !== undefined && block?.parentId !== undefined && block.parentId !== parentId;

    return resolveTargetDepth({
      currentDepth,
      previousIsListItem,
      previousDepth: pointerDepth === undefined && isElsewhere(previousBlock) ? Math.min(previousDepth, currentDepth) : previousDepth,
      nextIsListItem,
      nextDepth: isElsewhere(nextBlock) ? 0 : nextDepth,
      skipDepthPromotion,
      pointerDepth,
      previousExists,
    });
  }

  /**
   * Validate if a depth is valid at the given position.
   *
   * @param blockIndex - The index of the block
   * @param depth - The depth to validate
   * @returns true if the depth is valid, false otherwise
   */
  isValidDepth(blockIndex: number, depth: number): boolean {
    const maxAllowedDepth = this.getMaxAllowedDepth(blockIndex);
    return depth >= 0 && depth <= maxAllowedDepth;
  }

  /**
   * Get the depth of a block by reading from its DOM.
   */
  getBlockDepth(block: ReturnType<BlocksAPI['getBlockByIndex']>): number {
    if (!block) {
      return 0;
    }

    const depth = Number(block.holder?.querySelector('[data-list-depth]')?.getAttribute('data-list-depth'));

    return Number.isInteger(depth) && depth > 0 ? depth : 0;
  }
}
