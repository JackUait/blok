/**
 * Utility for finding nesting descendants of a block.
 *
 * "Descendants" are the consecutive following blocks nested more deeply than the
 * dragged block, using the unified flat list-nesting depth ({@link getBlockNestingDepth}):
 * list items via `data-list-depth`, and any other block via its flat
 * `data-blok-indent`. This lets a Tab-indented paragraph/header travel with its
 * visual parent on drag, matching Notion's structural Tab nesting.
 */

import type { Block } from '../../../block';

import { getBlockNestingDepth } from './depthUtils';

/**
 * Minimal interface for BlockManager dependency
 * Used by ListItemDescendants to access block collection
 */
export interface BlockManagerAdapter {
  blocks: Block[];
  getBlockIndex(block: Block): number;
  getBlockByIndex(index: number): Block | null | undefined;
}

export class ListItemDescendants {
  constructor(private blockManager: BlockManagerAdapter) {}

  /**
   * Gets all descendant list items of a block (direct children and their descendants).
   * Only includes items that are strictly deeper than the dragged item.
   * Stops when encountering a sibling (same depth) or parent (shallower depth).
   * @param block - Parent block to find descendants for
   * @returns Array of descendant blocks (empty if block is not a list item or has no descendants)
   */
  getDescendants(block: Block): Block[] {
    // A root/un-indented block has effective depth 0: it still hosts any
    // following blocks indented under it (depth > 0).
    const parentDepth = getBlockNestingDepth(block) ?? 0;

    const blockIndex = this.blockManager.getBlockIndex(block);

    const descendants: Block[] = [];

    // A loop: a long list has more followers than the engine allows nested calls.
    while (blockIndex + 1 + descendants.length < this.blockManager.blocks.length) {
      const next = this.blockManager.getBlockByIndex(blockIndex + 1 + descendants.length);

      // Only strictly deeper blocks are nested under the dragged one. A root or
      // un-indented follower has effective depth 0.
      if (!next || (getBlockNestingDepth(next) ?? 0) <= parentDepth) {
        break;
      }
      descendants.push(next);
    }

    return descendants;
  }
}
