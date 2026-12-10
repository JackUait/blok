import type { Block } from '../../block';
import type { BlockRepository } from './repository';

/**
 * Keys save() reports that the block derives from the tree, not from its own
 * data. They are never written to the shared document.
 *
 * A list item nested directly under another list item takes its `depth` from
 * the parentId chain. A list item at the root or inside a non-list container
 * (column, table cell) keeps `depth` as its own data.
 * @param block - the saved block
 * @param repository - where the block's parent is looked up
 */
export const derivedDataKeys = (block: Block, repository: BlockRepository): Set<string> => {
  const nestedInList = block.name === 'list'
    && block.parentId !== null
    && repository.getBlockById(block.parentId)?.name === 'list';

  return nestedInList ? new Set(['depth']) : new Set<string>();
};
