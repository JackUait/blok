import type { Block } from '../../../block';

/** Notion's nested block box ends this much further in on the inline-end side per level. */
export const NEST_END_STEP = 6;

type Lookup = (id: string) => Block | undefined;

const walkAncestors = (block: Block, getById: Lookup, counts: (parent: Block, child: Block) => boolean): number => {
  const seen = new Set<string>([block.id]);
  const step = (child: Block): number => {
    const parent = child.parentId === null ? undefined : getById(child.parentId);

    if (parent === undefined || seen.has(parent.id)) {
      return 0;
    }

    seen.add(parent.id);

    return (counts(parent, child) ? 1 : 0) + step(parent);
  };

  return step(block);
};

/**
 * Non-layout ancestors whose holder wraps the block's holder (toggle, callout, quote).
 * Columns and tabs are layout, not a level.
 */
export const containerLevel = (block: Block, getById: Lookup): number =>
  walkAncestors(block, getById, (parent, child) => !parent.tool.isLayout && parent.holder !== child.holder && parent.holder.contains(block.holder));

/** Non-layout ancestors, flat (list items, indented paragraphs) or wrapping. */
export const ancestorLevel = (block: Block, getById: Lookup): number =>
  walkAncestors(block, getById, parent => !parent.tool.isLayout);
