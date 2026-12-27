import type { BlockPlacement, SingleMoveEntry } from './types';

/** Moves of a group that put blocks one after another under one parent. */
export interface MoveRun {
  /** The moves, in replay order. */
  moves: Array<{ blockId: string; placement: BlockPlacement }>;
  /** The blocks in the order they end up in. */
  ids: string[];
  /** Where the first of them goes. */
  placement: BlockPlacement;
}

/**
 * Splits a group's replay into runs that one write can make. Undo puts each
 * block after the same sibling, last block first; redo puts each after the
 * one before it.
 * @param group - the recorded moves, in the order they were made
 * @param side - `from` for undo, `to` for redo
 */
export const moveRuns = (group: readonly SingleMoveEntry[], side: 'from' | 'to'): MoveRun[] => {
  const runs: Array<MoveRun & { held: Set<string> }> = [];
  const steps = side === 'from' ? [...group].reverse() : group;

  steps.forEach((move) => {
    const { blockId } = move;
    const placement = move[side];
    const run = runs.at(-1);
    const follows = side === 'from' ? run?.placement.afterId : run?.ids.at(-1);

    if (
      run !== undefined
      && placement.parentId === run.placement.parentId
      && placement.afterId === follows
      && blockId !== run.placement.afterId
      && !run.held.has(blockId)
    ) {
      run.moves.push({ blockId, placement });
      run.ids.push(blockId);
      run.held.add(blockId);
    } else {
      runs.push({ moves: [{ blockId, placement }], ids: [ blockId ], placement, held: new Set([ blockId ]) });
    }
  });

  return runs.map(({ moves, ids, placement }) => ({ moves, ids: side === 'from' ? ids.reverse() : ids, placement }));
};
