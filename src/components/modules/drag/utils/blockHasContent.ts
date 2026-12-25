import type { Block } from '../../../block';
import { childrenIn } from '../../../utils/block-structure';
import { findAllOwn, textWithoutChrome } from '../../../utils/own-element';

export type ContentBlock = Pick<Block, 'id' | 'parentId' | 'holder' | 'isEmpty'>;

const EDITABLE_SELECTOR = '[contenteditable="true"]';

/**
 * Whether a block holds something a user made: text, media, or a filled child.
 * A container's own `isEmpty` is false whenever it has children, even empty
 * ones, so containers are judged by their own text and their children.
 * A block with nothing to type into (a divider) counts as content.
 * @param block - the block to check
 * @param blocks - every block, to find children
 */
export const blockHasContent = (block: ContentBlock, blocks: readonly ContentBlock[]): boolean => {
  const children = childrenIn(blocks, block.id);
  const ownEditables = findAllOwn(block.holder, EDITABLE_SELECTOR);

  if (children.length === 0) {
    return ownEditables.length === 0 || !block.isEmpty;
  }

  return ownEditables.some(editable => textWithoutChrome(editable).trim() !== '')
    || children.some(child => blockHasContent(child, blocks));
};
