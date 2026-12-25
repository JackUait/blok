import type { Block } from '../../../block';
import { createSelector, DATA_ATTR } from '../../../constants';
import { byIdIn, indexIn, structureStamp } from '../../../utils/block-structure';

export type VerticalDropEdge = 'top' | 'bottom';

export interface MoveDestination {
  rawInsertionIndex: number;
  finalFirstIndex: number;
  total: number;
  footprint: readonly Block[];
  sourceRoots: readonly Block[];
}

interface MoveParticipants {
  targetIndex: number;
  footprint: readonly Block[];
  sourceRoots: readonly Block[];
}

const uniqueBlocks = (blocks: readonly Block[]): Block[] =>
  blocks.filter((block, index) => blocks.indexOf(block) === index);

const hasSourceIdAncestor = (
  block: Block,
  sourceIds: ReadonlySet<string>,
  blockById: ReadonlyMap<string, Block>
): boolean => {
  const state = { parentId: block.parentId };
  const visited = new Set<string>();

  while (state.parentId !== null) {
    if (sourceIds.has(state.parentId)) {
      return true;
    }

    if (visited.has(state.parentId)) {
      return false;
    }

    visited.add(state.parentId);
    state.parentId = blockById.get(state.parentId)?.parentId ?? null;
  }

  return false;
};

/**
 * Returns whether `block` has any source block in its logical parent chain.
 * The walk is transitive and cycle-safe so it also handles non-contiguous
 * selections whose intermediate parent is not itself dragged.
 */
export const hasLogicalSourceAncestor = (
  blocks: readonly Block[],
  sourceBlocks: readonly Block[],
  block: Block
): boolean =>
  hasSourceIdAncestor(
    block,
    new Set(sourceBlocks.map(source => source.id)),
    byIdIn(blocks)
  );

/** What a drag carries, whatever it is dropped on. Null when a source is gone. */
interface Carried {
  footprint: readonly Block[];
  sourceRoots: readonly Block[];
  sourceIds: ReadonlySet<string>;
}

const carriedBySources = new WeakMap<
  readonly Block[],
  { blocks: readonly Block[]; stamp: number; carried: Carried | null }
>();

const resolveCarried = (blocks: readonly Block[], sourceBlocks: readonly Block[]): Carried | null => {
  const deduplicatedSources = uniqueBlocks(sourceBlocks);
  const hasStaleSource = deduplicatedSources.some(block => !blocks.includes(block));

  if (deduplicatedSources.length === 0 || hasStaleSource) {
    return null;
  }

  const sourceRoots = deduplicatedSources
    .filter(block =>
      !deduplicatedSources.some(
        candidate =>
          candidate !== block && candidate.holder.contains(block.holder)
      )
    )
    .sort((left, right) => blocks.indexOf(left) - blocks.indexOf(right));

  const roots = new Set(sourceRoots);
  // Most dragged blocks hold no element of another block, so only these are asked about the whole document.
  const containers = sourceRoots.filter(root => root.holder.querySelector(createSelector(DATA_ATTR.element)) !== null);

  return {
    sourceRoots,
    footprint: blocks.filter(block =>
      roots.has(block) || containers.some(root => root.holder.contains(block.holder))
    ),
    sourceIds: new Set(deduplicatedSources.map(block => block.id)),
  };
};

/** Every pointer move asks with the same sources, so the answer is kept until a block moves. */
const carriedIn = (blocks: readonly Block[], sourceBlocks: readonly Block[]): Carried | null => {
  const stamp = structureStamp(blocks);
  const known = carriedBySources.get(sourceBlocks);

  if (known !== undefined && known.blocks === blocks && known.stamp === stamp) {
    return known.carried;
  }

  const carried = resolveCarried(blocks, sourceBlocks);

  if (stamp !== null) {
    carriedBySources.set(sourceBlocks, { blocks, stamp, carried });
  }

  return carried;
};

const resolveMoveParticipants = (
  blocks: readonly Block[],
  sourceBlocks: readonly Block[],
  targetBlock: Block
): MoveParticipants | null => {
  const targetIndex = indexIn(blocks, targetBlock);
  const carried = targetIndex === -1 ? null : carriedIn(blocks, sourceBlocks);

  if (
    carried === null
    || carried.sourceRoots.length === 0
    || carried.footprint.includes(targetBlock)
    || hasSourceIdAncestor(targetBlock, carried.sourceIds, byIdIn(blocks))
  ) {
    return null;
  }

  return {
    targetIndex,
    footprint: carried.footprint,
    sourceRoots: carried.sourceRoots,
  };
};

/**
 * Returns whether a move target is live and outside every explicit, physical,
 * and logical source subtree. This validation also applies to horizontal drops,
 * whose execution does not use a flat insertion index.
 */
export const isMoveTargetValid = (
  blocks: readonly Block[],
  sourceBlocks: readonly Block[],
  targetBlock: Block
): boolean =>
  resolveMoveParticipants(blocks, sourceBlocks, targetBlock) !== null;

/**
 * Resolves a vertical move against the pre-move flat block array.
 *
 * The target edge identifies an insertion boundary before sources are removed.
 * The first moved block's final index is that raw boundary minus every member
 * of the moved footprint that lies before it. The footprint includes nested
 * descendants carried implicitly when BlockManager moves a container root.
 */
export const resolveMoveDestination = (
  blocks: readonly Block[],
  sourceBlocks: readonly Block[],
  targetBlock: Block,
  edge: VerticalDropEdge
): MoveDestination | null => {
  const participants = resolveMoveParticipants(blocks, sourceBlocks, targetBlock);

  if (participants === null) {
    return null;
  }

  const rawInsertionIndex =
    participants.targetIndex + (edge === 'bottom' ? 1 : 0);
  const removedBeforeInsertion = participants.footprint.filter(
    block => indexIn(blocks, block) < rawInsertionIndex
  ).length;
  const finalFirstIndex = rawInsertionIndex - removedBeforeInsertion;

  if (finalFirstIndex < 0 || finalFirstIndex >= blocks.length) {
    return null;
  }

  return {
    rawInsertionIndex,
    finalFirstIndex,
    total: blocks.length,
    footprint: participants.footprint,
    sourceRoots: participants.sourceRoots,
  };
};
