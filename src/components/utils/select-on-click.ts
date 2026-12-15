import type { Block } from '../block';
import { DATA_ATTR } from '../constants/data-attributes';

/** A press on one of these inside a block is the control's own, never a block select. */
const OWN_CLICK = `a, button, input, textarea, select, label, [role="button"], [role="link"], [contenteditable="true"], [${DATA_ATTR.ownClick}]`;

/**
 * The block a press selects by itself: one whose tool declares `selectsOnClick`,
 * when the press hit none of its controls.
 * @param findBlock - the block manager's lookup from a node to its block
 * @param target - where the press landed
 */
export const blockSelectedByPress = (findBlock: (node: Node) => Block | undefined, target: Element): Block | undefined => {
  if (target.closest(OWN_CLICK) !== null) {
    return undefined;
  }
  const block = findBlock(target);

  return block?.tool.selectsOnClick === true ? block : undefined;
};
