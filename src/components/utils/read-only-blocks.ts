import type { Block } from '../block';
import { readOnlyAskers } from './block-structure';

type Lookup = (id: string) => Block | undefined;

/**
 * Whether a block acts read-only because it, or any block above it, says so
 * through BlockTool.isReadOnly. Only user gestures and agent writes ask this:
 * tools write their own blocks through api.blocks, so core writes stay open.
 * @param block - the block to check
 * @param getById - looks up a parent by id
 * @param seen - ids already walked, so a broken parent cycle ends
 */
export const isBlockReadOnly = (block: Block | undefined, getById: Lookup, seen = new Set<string>()): boolean => {
  if (block === undefined || seen.has(block.id)) {
    return false;
  }
  seen.add(block.id);

  return block.toolReadOnly || (typeof block.parentId === 'string' && isBlockReadOnly(getById(block.parentId), getById, seen));
};

/** `block` itself or the block above it that stands right under `parentId`. */
const underParent = (block: Block, parentId: string | null, getById: Lookup): Block | undefined => {
  const cursor: { block: Block | undefined } = { block };
  const seen = new Set<string>();

  while (cursor.block !== undefined && cursor.block.parentId !== parentId && !seen.has(cursor.block.id)) {
    seen.add(cursor.block.id);
    cursor.block = cursor.block.parentId === null ? undefined : getById(cursor.block.parentId);
  }

  return cursor.block?.parentId === parentId ? cursor.block : undefined;
};

/** A block that is not from a store may have no list of children. */
const childIdsOf = ({ contentIds }: Partial<Pick<Block, 'contentIds'>>): Iterator<string, undefined> => (contentIds ?? []).values();

/**
 * Looks at the blocks under `block`, at most `most` of them.
 * @returns whether one is read-only, or null when there are more
 */
const searchUnder = (block: Block, getById: Lookup, most: number): boolean | null => {
  const seen = new Set<string>();
  const waiting = [childIdsOf(block)];

  while (waiting.length > 0) {
    const { value: id, done } = waiting[waiting.length - 1].next();

    if (done === true) {
      waiting.pop();
      continue;
    }
    if (seen.has(id)) {
      continue;
    }
    if (seen.size >= most) {
      return null;
    }
    seen.add(id);
    const child = getById(id);

    if (child?.toolReadOnly === true) {
      return true;
    }
    if (child !== undefined) {
      waiting.push(childIdsOf(child));
    }
  }

  return false;
};

const holdsReadOnly = (block: Block, getById: Lookup): boolean => {
  const askers = readOnlyAskers(block);

  if (askers?.size === 0) {
    return false;
  }

  // Whichever is shorter: the blocks under this one, or the ones that can be read-only.
  return searchUnder(block, getById, askers?.size ?? Infinity)
    ?? [...askers ?? []].some((asker) => underParent(asker, block.id, getById) !== undefined && asker.toolReadOnly);
};

/**
 * Whether deleting, moving or copying a block would take a read-only block
 * with it: the block itself, a block above it, or any block below it.
 * @param block - the block to delete, move or copy
 * @param getById - looks up a block by id
 */
export const carriesReadOnly = (block: Block | undefined, getById: Lookup): boolean =>
  isBlockReadOnly(block, getById) || (block !== undefined && holdsReadOnly(block, getById));

/**
 * Whether a later child of `parent` is read-only or holds a read-only block.
 * @param block - a child of `parent`
 * @param parent - its parent
 * @param getById - looks up a block by id
 * @returns null when it takes a look at each later child to tell
 */
export const isReadOnlyAfter = (block: Block, parent: Block, getById: Lookup): boolean | null => {
  const askers = readOnlyAskers(block);

  if (askers === null || askers.size > parent.contentIds.length) {
    return null;
  }

  return [...askers].some((asker) => {
    const sibling = underParent(asker, parent.id, getById);
    const place = parent.contentIds.indexOf(block.id);

    return sibling !== undefined && place !== -1 && parent.contentIds.indexOf(sibling.id) > place && asker.toolReadOnly;
  });
};
