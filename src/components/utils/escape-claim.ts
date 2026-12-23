import type { Block } from '../block';

import { markEscapeConsumed } from './consumed-escape';

/** The two BlockManager reads the climb needs. */
interface BlockLookup {
  currentBlock: Block | undefined;
  getBlockById(id: string): Block | undefined;
}

/**
 * Asks the caret block's ancestors, nearest first, whether one takes this
 * Escape (`onNavigationEscape`; a table selects the cell, RULES C6).
 * Both Escape paths ask it: the editor's document listener runs first,
 * the block's own keydown when that one did not see the key.
 * @param blocks - the BlockManager
 * @param event - the Escape keydown
 */
export const ancestorClaimsEscape = (blocks: BlockLookup, event: KeyboardEvent): boolean => {
  const parentOf = (block: Block): Block | undefined =>
    block.parentId === null ? undefined : blocks.getBlockById(block.parentId);
  const climb = (block: Block | undefined): boolean =>
    block !== undefined && (block.onNavigationEscape(event) || climb(parentOf(block)));
  const current = blocks.currentBlock;
  const claimed = current !== undefined && climb(parentOf(current));

  // One Escape, one rung: the container's own listener sees this press too.
  if (claimed) {
    markEscapeConsumed(event);
  }

  return claimed;
};
