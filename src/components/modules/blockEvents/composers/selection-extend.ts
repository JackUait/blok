import type { Block } from '../../../block';
import type { SelectionTree } from '../../../utils/selection-tree';

/**
 * Shift+Up/Down on a block selection (RULES K18, K19, K20, K21, C9).
 *
 * The selection is its top-most nodes plus a pivot, the end that moves.
 * - A key toward the pivot's side grows the set there; the other key shrinks
 *   it from the pivot (K18).
 * - Shift+Down adds the next node at the pivot's level, or an ancestor's next
 *   sibling. It never steps into children, and from a last child it leaves the
 *   container, so the set may mix levels (K19).
 * - Shift+Up adds the previous node at the pivot's level. From a first child
 *   it adds the parent and drops the parent's descendants, which the parent
 *   covers (K20). A column's first block lands on the column list, a tab's on
 *   the tabs block (K21, C9).
 */
export interface ExtendState {
  /** Top-most selected nodes, in document order. */
  nodes: Block[];
  /** The moving end, one of `nodes`. */
  pivot: Block;
}

/**
 * One Shift+Arrow step.
 * @param tree - the selection tree
 * @param state - the selection before the key
 * @param down - true for Shift+Down
 * @returns the selection after the key, or null when nothing changes
 */
export const extendSelection = (tree: SelectionTree, state: ExtendState, down: boolean): ExtendState | null => {
  const { nodes, pivot } = state;
  const at = nodes.indexOf(pivot);
  const edge = down ? nodes.length - 1 : 0;

  if (at === -1) {
    return null;
  }

  if (nodes.length > 1 && at !== edge) {
    const rest = nodes.filter((node) => node !== pivot);
    const nextPivot = nodes[down ? at + 1 : at - 1];

    return { nodes: rest, pivot: nextPivot };
  }

  if (down) {
    const next = tree.nextOut(pivot);

    return next === null ? null : { nodes: [...nodes, next], pivot: next };
  }

  const above = tree.previousOrParent(pivot);

  if (above === null) {
    return null;
  }

  if (above.parent) {
    const kept = nodes.filter((node) => !tree.isAncestor(above.block, node));

    return { nodes: [above.block, ...kept], pivot: above.block };
  }

  return { nodes: [above.block, ...nodes], pivot: above.block };
};
