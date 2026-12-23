import type { Block } from '../block';

/**
 * Lookups in an editor's flat block array that would otherwise walk the whole
 * document per call. Only arrays a `Blocks` store registered are indexed; any
 * other list is scanned, so a caller never has to know which one it holds.
 */

interface Placed {
  parentId: string | null;
}

interface ChildIndex {
  revision: number;
  length: number;
  byParent: Map<string | null, Placed[]>;
}

/**
 * Bumped when any block changes its parent or any store changes its array.
 * One counter for all editors: another editor's change only costs a rebuild.
 */
const structure = { revision: 0 };

/** Must be called on every write to a registered array and to a block's parent. */
export const noteStructureChange = (): void => {
  structure.revision++;
};

const indexes = new WeakMap<readonly Placed[], ChildIndex | null>();

/** Lets {@link childrenIn} index this live array. */
export const registerBlockArray = (blocks: readonly Placed[]): void => {
  indexes.set(blocks, null);
};

const buildIndex = (blocks: readonly Placed[]): ChildIndex => {
  const byParent = new Map<string | null, Placed[]>();

  for (const block of blocks) {
    const siblings = byParent.get(block.parentId);

    if (siblings === undefined) {
      byParent.set(block.parentId, [ block ]);
    } else {
      siblings.push(block);
    }
  }

  return { revision: structure.revision, length: blocks.length, byParent };
};

/**
 * The blocks whose parent is `parentId` (null = the root), in array order.
 * The result is shared: never change it.
 * @param blocks - the store's live array, or any list of blocks
 * @param parentId - id of the parent block
 */
export const childrenIn = <T extends Placed>(blocks: readonly T[], parentId: string | null): readonly T[] => {
  const known = indexes.get(blocks);

  if (known === undefined) {
    return blocks.filter((block) => block.parentId === parentId);
  }

  const index = known !== null && known.revision === structure.revision && known.length === blocks.length
    ? known
    : buildIndex(blocks);

  if (index !== known) {
    indexes.set(blocks, index);
  }

  return (index.byParent.get(parentId) ?? []) as T[];
};

const holders = new WeakMap<Element, Block>();

/** Called once per block, by its constructor: a holder never changes owner. */
export const registerBlockHolder = (holder: Element, block: Block): void => {
  holders.set(holder, block);
};

/**
 * The block that owns a holder element, in whichever editor it lives and even
 * after it left its store. Check the store before you trust it.
 * @param holder - a block's holder element
 */
export const blockOfHolder = (holder: Element): Block | undefined => holders.get(holder);
