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

/** Notion's box ends 1px under its last row when a toggle follows, 6px when a paragraph does. */
const CLOSE_UP_GAP = 3;

/**
 * Whether the outermost toggle's box ends on its last row (Notion r7: a toggle
 * follows it). Blok's holder keeps its space and the toggle below closes up over
 * it instead, so the neighbour mark says it (block-neighbors.ts); the box is the
 * fallback. Then the line after the toggle stacks with the lines inside, and its
 * own level starts at its line, not 2px into the box.
 * @param outermost - the outermost toggle of the chain
 * @param row - its deepest last shown row
 */
export const closesUpOnLastRow = (outermost: Block, row: Block): boolean => {
  const below = outermost.holder.getAttribute('data-blok-precedes');

  return below === 'list' || below === 'list-tail'
    || outermost.holder.getBoundingClientRect().bottom - row.holder.getBoundingClientRect().bottom < CLOSE_UP_GAP;
};
