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
  places: readonly number[];
}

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

const idSets = new WeakMap<readonly Block[], { length: number; ids: ReadonlySet<string> }>();

/** The ids of the dragged blocks, kept per list: every pointer move asks for the same ones. */
const idsOf = (sourceBlocks: readonly Block[]): ReadonlySet<string> => {
  const known = idSets.get(sourceBlocks);

  if (known?.length === sourceBlocks.length) {
    return known.ids;
  }

  const ids = new Set(sourceBlocks.map(block => block.id));

  idSets.set(sourceBlocks, { length: sourceBlocks.length, ids });

  return ids;
};

/**
 * The blocks whose holder sits in no other listed block's holder. Climbs from
 * each holder, so the cost follows the nesting, not the number of pairs.
 * @param blocks - the blocks to pick from
 */
export const outermostBlocks = (blocks: readonly Block[]): Block[] => {
  const holders = new Set<Element>(blocks.map(block => block.holder));
  const isInside = (holder: Element): boolean => {
    const cursor = { element: holder.parentElement };

    while (cursor.element !== null && !holders.has(cursor.element)) {
      cursor.element = cursor.element.parentElement;
    }

    return cursor.element !== null;
  };

  return blocks.filter(block => !isInside(block.holder));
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
  hasSourceIdAncestor(block, idsOf(sourceBlocks), byIdIn(blocks));

/** What a drag carries, whatever it is dropped on. Null when a source is gone. */
interface Carried {
  footprint: readonly Block[];
  sourceRoots: readonly Block[];
  sourceIds: ReadonlySet<string>;
  members: ReadonlySet<Block>;
  /** The footprint's places in the document, in order. */
  places: readonly number[];
}

const carriedBySources = new WeakMap<
  readonly Block[],
  { blocks: readonly Block[]; stamp: number; carried: Carried | null }
>();

const resolveCarried = (blocks: readonly Block[], sourceBlocks: readonly Block[]): Carried | null => {
  const deduplicatedSources = Array.from(new Set(sourceBlocks));
  const live = new Map(blocks.map((block, index) => [block, index]));
  const placeOf = (block: Block): number => live.get(block) ?? -1;

  if (deduplicatedSources.length === 0 || deduplicatedSources.some(block => !live.has(block))) {
    return null;
  }

  const sourceRoots = outermostBlocks(deduplicatedSources)
    .sort((left, right) => placeOf(left) - placeOf(right));

  const roots = new Set(sourceRoots);
  // Most dragged blocks hold no element of another block, so only these are asked about the whole document.
  const containers = sourceRoots.filter(root => root.holder.querySelector(createSelector(DATA_ATTR.element)) !== null);

  const footprint = blocks.filter(block =>
    roots.has(block) || containers.some(root => root.holder.contains(block.holder))
  );

  return {
    sourceRoots,
    footprint,
    sourceIds: idsOf(sourceBlocks),
    members: new Set(footprint),
    places: footprint.map(placeOf),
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

/** Whether every dragged block is still in the document. */
export const sourcesAreLive = (blocks: readonly Block[], sourceBlocks: readonly Block[]): boolean =>
  carriedIn(blocks, sourceBlocks) !== null;

/** How many of the sorted `places` lie before `index`. */
const countBefore = (places: readonly number[], index: number, low = 0, high = places.length): number => {
  if (low >= high) {
    return low;
  }

  const middle = Math.floor((low + high) / 2);

  return places[middle] < index ? countBefore(places, index, middle + 1, high) : countBefore(places, index, low, middle);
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
    || carried.members.has(targetBlock)
    || hasSourceIdAncestor(targetBlock, carried.sourceIds, byIdIn(blocks))
  ) {
    return null;
  }

  return {
    targetIndex,
    footprint: carried.footprint,
    sourceRoots: carried.sourceRoots,
    places: carried.places,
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
  const finalFirstIndex = rawInsertionIndex - countBefore(participants.places, rawInsertionIndex);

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
