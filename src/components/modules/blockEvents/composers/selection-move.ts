import type { Block } from '../../../block';
import type { TreePlacement } from '../../../utils/tree-order';
import { isChildToolAllowed } from '../../../utils/child-tools';
import { isBlockReadOnly } from '../../../utils/read-only-blocks';
import type { SelectionTree, SelectionTreeSource } from '../../../utils/selection-tree';
import { isCollapsedToggleBlock, takesDropAsFirstChild } from '../../drag/utils/toggleState';
import { SELF_PLACING_PARENTS } from '../../../../tools/nested-blocks';

/**
 * Cmd+Shift+Up/Down on a block selection (RULES K25, K26, C9).
 *
 * The blocks move one drop slot per press, and container edges are slots:
 * - a first child goes out above its container, a last child out below it;
 * - the block above an open container goes in as its first child, the block
 *   below goes in as its last child;
 * - a closed toggle is hopped over, never entered;
 * - the last block of a column goes to the top of the next column, the first
 *   block to the bottom of the previous one;
 * - a set that is not one run of siblings gathers next to its last block
 *   (down) or its first block (up) (K26).
 *
 * Which block takes a drop as its first child is the drag's own rule
 * (`takesDropAsFirstChild`), and what may go inside it is `childTools`.
 */
export interface SelectionMoveStep {
  block: Block;
  /** Read at the moment the step runs: an earlier step may move a sibling. */
  placement: () => TreePlacement;
}

const isLayout = (block: Block): boolean => block.tool.isLayout;

/**
 * A container that places its children itself: a table, a database, a tabs
 * block. A move never enters one; a block inside a table or database keeps
 * the sibling move.
 */
const ownsPlacement = (block: Block | undefined): boolean =>
  block !== undefined && (SELF_PLACING_PARENTS.has(block.name) || (block.tool.ownsChildren && !isLayout(block)));

/** Hidden by a collapsed toggle, an inactive tab, or a database's `[hidden]` row slot. */
const isHidden = (block: Block): boolean =>
  block.holder.classList.contains('hidden') || block.holder.parentElement?.closest('[hidden]') != null;

/**
 * Plans one press.
 * @param source - the blocks
 * @param tree - the selection tree over the same blocks
 * @param nodes - the top-most selected nodes, in document order
 * @param down - true for Cmd+Shift+Down
 * @returns the steps to run in order; empty when nothing moves; null when the
 *   set is one these slots do not cover (a table's cell lines)
 */
export const planSelectionMove = (
  source: SelectionTreeSource,
  tree: SelectionTree,
  nodes: readonly Block[],
  down: boolean
): SelectionMoveStep[] | null => {
  const byId = (id: string | null): Block | undefined => id === null ? undefined : source.getBlockById(id);

  const insideSelfPlacing = (block: Block): boolean => {
    const parent = byId(block.parentId);

    return parent !== undefined && (SELF_PLACING_PARENTS.has(parent.name) || insideSelfPlacing(parent));
  };

  if (nodes.length === 0 || nodes.some((node) => ownsPlacement(byId(node.parentId)) || insideSelfPlacing(node))) {
    return null;
  }

  /** Every block under `parentId`, in order, comment threads included. */
  const childrenIn = (parentId: string | null): Block[] => source.blocks.filter((block) => block.parentId === parentId);

  /** The siblings a move can pass: shown, not a comment thread. */
  const siblingsIn = (parentId: string | null): Block[] => childrenIn(parentId)
    .filter((block) => !block.isAnnotation && !isHidden(block));

  const accepts = (parentId: string | null): boolean => {
    const parent = byId(parentId);

    return (parent === undefined || (!isBlockReadOnly(parent, byId) && !parent.toolLocked)) && nodes.every((node) => isChildToolAllowed(parent, node.name));
  };

  const lastChildOf = (parentId: string): Block | undefined => childrenIn(parentId).at(-1);
  const previousOf = (block: Block): Block | undefined => {
    const siblings = childrenIn(block.parentId);

    return siblings[siblings.indexOf(block) - 1];
  };

  /**
   * The parent a block passing `neighbour` goes into, or null when it hops
   * over it: a column list takes it in its first or last column, an open
   * container in itself.
   */
  const slotIn = (neighbour: Block, first: boolean): string | null => {
    if (ownsPlacement(neighbour) || isCollapsedToggleBlock(neighbour)) {
      return null;
    }

    const layouts = childrenIn(neighbour.id).filter((child) => isLayout(child) && !isHidden(child));
    const layout = first ? layouts[0] : layouts.at(-1);

    if (layout !== undefined) {
      return slotIn(layout, first) ?? layout.id;
    }

    if (isLayout(neighbour)) {
      return neighbour.id;
    }

    return takesDropAsFirstChild(neighbour) || tree.childrenOf(neighbour).length > 0 ? neighbour.id : null;
  };

  const run = (placement: () => TreePlacement): SelectionMoveStep[] => nodes.map((node, index) => ({
    block: node,
    placement: index === 0
      ? placement
      : () => ({ parentId: placement().parentId, afterId: nodes[index - 1].id }),
  }));

  const parentId = nodes[0].parentId;
  const siblings = siblingsIn(parentId);
  const first = siblings.indexOf(nodes[0]);
  const isRun = first !== -1 && nodes.every((node, index) => siblings[first + index] === node);

  if (!isRun) {
    return gather(nodes, down, accepts, previousOf);
  }

  const neighbour = siblings[down ? first + nodes.length : first - 1];

  if (neighbour !== undefined) {
    const inside = slotIn(neighbour, down);

    if (inside !== null && accepts(inside)) {
      return run(() => ({ parentId: inside, afterId: down ? null : lastChildOf(inside)?.id ?? null }));
    }

    if (down) {
      return run(() => ({ parentId, afterId: neighbour.id }));
    }

    return run(() => ({ parentId, afterId: previousOf(neighbour)?.id ?? null }));
  }

  const parent = byId(parentId);

  if (parent === undefined) {
    return [];
  }

  // A column's edge steps to the next column before it leaves the column list.
  const columns = isLayout(parent) ? siblingsIn(parent.parentId).filter(isLayout) : [];
  const nextColumn = columns[columns.indexOf(parent) + (down ? 1 : -1)];

  if (nextColumn !== undefined && accepts(nextColumn.id)) {
    return run(() => ({ parentId: nextColumn.id, afterId: down ? null : lastChildOf(nextColumn.id)?.id ?? null }));
  }

  const container = isLayout(parent) ? byId(parent.parentId) : parent;

  if (container === undefined || !accepts(container.parentId)) {
    return [];
  }

  if (down) {
    return run(() => ({ parentId: container.parentId, afterId: container.id }));
  }

  return run(() => ({ parentId: container.parentId, afterId: previousOf(container)?.id ?? null }));
};

/**
 * K26: a set that is not one run of siblings gathers next to its last block
 * (down) or its first block (up), in document order.
 * @param nodes - the selected nodes, in document order
 * @param down - true for Cmd+Shift+Down
 * @param accepts - whether a parent takes every node
 * @param previousOf - the block's previous sibling, comment threads included
 */
const gather = (
  nodes: readonly Block[],
  down: boolean,
  accepts: (parentId: string | null) => boolean,
  previousOf: (block: Block) => Block | undefined
): SelectionMoveStep[] => {
  const target = down ? nodes[nodes.length - 1] : nodes[0];

  if (!accepts(target.parentId)) {
    return [];
  }

  const others = nodes.filter((node) => node !== target);

  if (down) {
    return others.map((node) => ({
      block: node,
      placement: () => ({ parentId: target.parentId, afterId: previousOf(target)?.id ?? null }),
    }));
  }

  return others.map((node, index) => ({
    block: node,
    placement: () => ({ parentId: target.parentId, afterId: (index === 0 ? target : others[index - 1]).id }),
  }));
};
