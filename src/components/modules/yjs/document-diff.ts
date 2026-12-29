import type { YjsOutputBlockData } from './serializer';
import type { BlockChangeEvent } from './types';

const idsOf = (blocks: readonly YjsOutputBlockData[]): string[] => blocks.flatMap(({ id }) => id ?? []);

const contentOf = ({ type, data, tunes }: YjsOutputBlockData): string => JSON.stringify([type, data, tunes]);

const placeOf = ({ id, parent }: YjsOutputBlockData): string => `${parent ?? ''} ${id ?? ''}`;

/**
 * Blocks with another parent or other neighbours. Everything between the equal
 * ends of the two lists counts. Both lists hold the same blocks.
 */
const movedBetween = (before: readonly YjsOutputBlockData[], after: readonly YjsOutputBlockData[]): string[] => {
  const old = before.map(placeOf);
  const now = after.map(placeOf);
  const first = now.findIndex((place, index) => place !== old[index]);

  if (first === -1) {
    return [];
  }

  const last = now.reduce((found, place, index) => (place !== old[index] ? index : found), first);

  return idsOf(after.slice(first, last + 1));
};

/**
 * What a peer would have had to do to turn one document into the other.
 * @param before - the blocks on the page
 * @param after - the blocks of the new document
 */
export const changesBetween = (before: readonly YjsOutputBlockData[], after: readonly YjsOutputBlockData[]): BlockChangeEvent[] => {
  const origin = 'remote';
  const old = new Map(before.map((block) => [block.id, block]));
  const now = new Set(after.map(({ id }) => id));
  const added = after.filter(({ id }) => !old.has(id));
  const moved = movedBetween(before.filter(({ id }) => now.has(id)), after.filter(({ id }) => old.has(id)));
  const updated = after.filter((block) => {
    const known = old.get(block.id);

    return known !== undefined && contentOf(known) !== contentOf(block);
  });

  return [
    ...idsOf(before.filter(({ id }) => !now.has(id))).map((blockId): BlockChangeEvent => ({ type: 'remove', blockId, origin })),
    ...(added.length > 0 ? [{ type: 'batch-add', blockIds: idsOf(added), origin } satisfies BlockChangeEvent] : []),
    ...moved.map((blockId): BlockChangeEvent => ({ type: 'move', blockId, origin })),
    ...idsOf(updated).map((blockId): BlockChangeEvent => ({ type: 'update', blockId, origin })),
  ];
};
