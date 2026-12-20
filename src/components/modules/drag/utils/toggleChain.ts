import type { Block } from '../../../block';
import { isOpenToggleBlock } from './toggleState';

/**
 * The open toggles a row closes when it is their last shown child, innermost
 * first: its parent, that parent's parent while the parent is last too, and so on.
 * Empty when the row is not the last child of an open toggle.
 * @param row - the block under the pointer
 * @param lookup - finds a block by id
 * @param lastShown - the last child a container shows inside its holder
 * @param seen - the toggles already in the chain (a malformed cycle ends it)
 */
export const toggleChain = (
  row: Block,
  lookup: (id: string) => Block | undefined,
  lastShown: (container: Block) => Block | undefined,
  seen: Set<string> = new Set()
): Block[] => {
  const parent = row.parentId === null ? undefined : lookup(row.parentId);

  if (parent === undefined || seen.has(parent.id) || !isOpenToggleBlock(parent) || !parent.holder.contains(row.holder) || lastShown(parent) !== row) {
    return [];
  }

  return [parent, ...toggleChain(parent, lookup, lastShown, seen.add(parent.id))];
};
