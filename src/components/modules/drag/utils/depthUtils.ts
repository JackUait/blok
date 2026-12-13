import { findOwn } from '../../../utils/own-element';

/**
 * Shared utility for getting list item depth from a block's DOM
 * @param block - Block to check
 * @returns Depth number (0 for root level) or null if not a list item
 */
export const getListItemDepth = (block: { holder: HTMLElement }): number | null => {
  // For list items, block.holder IS the wrapper with data-list-depth attribute
  // Try direct attribute access first (for list items where holder has the attribute)
  const depthAttr = block.holder.getAttribute('data-list-depth');

  if (depthAttr !== null && depthAttr !== '') {
    const parsed = parseInt(depthAttr, 10);
    return isNaN(parsed) ? null : parsed;
  }

  // The list sets the attribute on its tool root, not the holder. Only the
  // block's own marker counts: a toggle holding a list item is not a list item.
  const listWrapper = findOwn(block.holder, '[data-list-depth]');

  if (!listWrapper) {
    return null;
  }

  const childDepthAttr = listWrapper.getAttribute('data-list-depth');

  if (childDepthAttr && childDepthAttr !== '') {
    const parsed = parseInt(childDepthAttr, 10);
    return isNaN(parsed) ? 0 : parsed;
  }

  return 0;
};

/**
 * Generic nesting depth for ANY block, unifying the two depth carriers so the
 * drag can nest any block type inside a list:
 *   - list items expose their depth via `data-list-depth` (even at depth 0)
 *   - every other block exposes its STRUCTURAL depth (length of the
 *     parentId chain) via `data-blok-depth`, which is only meaningful when > 0
 *
 * Returns the depth as a number, or `null` when the block is neither a list
 * item nor nested — i.e. a plain root block that is not part of any nesting
 * context. Treating an explicit `data-blok-depth="0"` as `null` keeps an
 * outdented (root) block from being mistaken for a nesting parent.
 * @param block - block to check
 * @returns nesting depth, or null when the block sits at root with no nesting role
 */
export const getBlockNestingDepth = (block: { holder: HTMLElement }): number | null => {
  const listDepth = getListItemDepth(block);

  if (listDepth !== null) {
    return listDepth;
  }

  const depthAttr = block.holder.getAttribute('data-blok-depth');

  if (depthAttr !== null && depthAttr !== '') {
    const parsed = parseInt(depthAttr, 10);

    if (!isNaN(parsed) && parsed > 0) {
      return parsed;
    }
  }

  return null;
};

/** Mirrors `--_blok-indent-step-default` (main.css), for when no stylesheet is loaded. */
export const DEFAULT_BLOCK_INDENT_STEP = 30;

/**
 * The px one nesting level indents a non-list block, read from the editor root.
 * `--_blok-slot-indent-step` holds the resolved step (host override included)
 * and, unlike `--blok-block-indent-step`, is never zeroed inside a child slot,
 * where nesting still indents by it.
 * @param root - the editor's `[data-blok-interface=blok]` wrapper
 * @returns indent step in px
 */
export const readBlockIndentStep = (root: HTMLElement): number => {
  const step = parseFloat(getComputedStyle(root).getPropertyValue('--_blok-slot-indent-step'));

  return Number.isFinite(step) ? step : DEFAULT_BLOCK_INDENT_STEP;
};
