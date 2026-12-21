import type { Block } from '../block';

/**
 * Whether a block comes after a sibling in its container, not first in it.
 * Notion draws a line above a block only for a container's first item; any
 * other top slot is the line under the block above, on the seam.
 */
export const followsSibling = (blocks: Block[], block: Block): boolean => {
  const index = blocks.indexOf(block);
  // The nearest block above that is either the parent or a sibling.
  const near = blocks.slice(0, Math.max(0, index)).reverse().find(previous => previous.id === block.parentId || previous.parentId === block.parentId);

  return near !== undefined && near.id !== block.parentId;
};
