import type { OutputBlockData } from '../../../types';
import { mintDatabaseViewIds, remapDatabaseRefs, remapDatabaseViewIds } from '../../shared/database/linked-source';
import { generateBlockId, logLabeled } from '../utils';
import { remapTableCellRefs } from './data-model-transform';

const renameBlocks = (
  blocks: OutputBlockData[],
  isTaken: (id: string) => boolean,
  warns: boolean
): OutputBlockData[] => {
  const timesSeen = new Map<string, number>();
  /** Index 0 holds the blocks whose id the document took, index n the nth repeats in the batch. */
  const renamedByCopy: Array<{ newIds: Map<string, string>; blocks: Array<{ id: string; type: string; data: unknown }> } | undefined> = [];

  const copyNumbers = blocks.map(({ id, type, data }) => {
    if (id === undefined) {
      return 0;
    }

    const copy = timesSeen.get(id) ?? 0;

    timesSeen.set(id, copy + 1);

    if (copy > 0 || isTaken(id)) {
      if (warns) {
        logLabeled(`Duplicate block id «${id}» replaced with a generated id to ensure uniqueness`, 'warn');
      }
      const renamedCopy = renamedByCopy[copy] ?? { newIds: new Map<string, string>(), blocks: [] };

      renamedCopy.newIds.set(id, generateBlockId());
      renamedCopy.blocks.push({ id, type, data });
      renamedByCopy[copy] = renamedCopy;
    }

    return copy;
  });

  if (renamedByCopy.length === 0) {
    return blocks;
  }

  const copies = Array.from(renamedByCopy, (renamedCopy) => ({
    ids: new Map([...(renamedByCopy[0]?.newIds ?? []), ...(renamedCopy?.newIds ?? [])]),
    // Personal view state is keyed by view id, so a copy needs its own.
    viewIds: mintDatabaseViewIds(renamedCopy?.blocks ?? [], generateBlockId),
  }));

  return blocks.map((block, index) => {
    const { ids, viewIds } = copies[copyNumbers[index]];
    const { id, type, parent, content } = block;
    // View ids first: a widget still names its database by the old id here.
    const ownViews = id === undefined ? block.data : remapDatabaseViewIds(type, id, block.data, viewIds);

    return {
      ...block,
      ...(id !== undefined && { id: ids.get(id) ?? id }),
      ...(parent !== undefined && { parent: ids.get(parent) ?? parent }),
      ...(content !== undefined && { content: content.map((childId) => ids.get(childId) ?? childId) }),
      data: remapTableCellRefs(type, remapDatabaseRefs(type, ownViews, ids), ids),
    };
  });
};

/**
 * Gives a block a new id when its id is taken, in the document or earlier in
 * the batch, and points the batch's own references at the new id. A reference
 * to a block that is not in the batch stays as it is.
 *
 * A batch may hold the same fragment twice. The nth block with an id refers to
 * the nth copy of its relatives, or to the first copy when there is no nth.
 * @param blocks - blocks about to be inserted
 * @param isTaken - whether the document already has a block with this id
 */
export const withUniqueBlockIds = (
  blocks: OutputBlockData[],
  isTaken: (id: string) => boolean
): OutputBlockData[] => renameBlocks(blocks, isTaken, true);

/**
 * Copies of `blocks` with new ids, every reference between them kept.
 * @param blocks - the copied blocks, ids unique
 */
export const withFreshBlockIds = (blocks: OutputBlockData[]): OutputBlockData[] => renameBlocks(blocks, () => true, false);
