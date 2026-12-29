import type { Block } from '../block';

import { indexIn } from './block-structure';

/**
 * Whether a block comes after a sibling in its container, not first in it.
 * Notion draws a line above a block only for a container's first item; any
 * other top slot is the line under the block above, on the seam.
 */
export const followsSibling = (blocks: Block[], block: Block): boolean => {
  const { parentId } = block;
  const cursor = { index: indexIn(blocks, block) - 1 };

  // The nearest block above that is either the parent or a sibling.
  while (cursor.index >= 0 && blocks[cursor.index].id !== parentId && blocks[cursor.index].parentId !== parentId) {
    cursor.index--;
  }

  return cursor.index >= 0 && blocks[cursor.index].id !== parentId;
};
