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
 * How far in a holder's own box already ends, in px. Read from the drawn margin:
 * a quote's child carries a depth whose step is 0, so the depth alone lies.
 */
export const drawnEndInset = (holder: HTMLElement): number => {
  const style = getComputedStyle(holder);

  return parseFloat(style.direction === 'rtl' ? style.marginLeft : style.marginRight) || 0;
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

/**
 * How deep a block's box is nested: the containers wrapping it, plus every
 * level the innermost one sits at itself (a toggle that is a list item's flat child).
 */
export const boxLevel = (block: Block, getById: Lookup): number => {
  const seen = new Set<string>([block.id]);
  const innermost = (child: Block): Block | null => {
    const parent = child.parentId === null ? undefined : getById(child.parentId);

    if (parent === undefined || seen.has(parent.id)) {
      return null;
    }

    seen.add(parent.id);

    return !parent.tool.isLayout && parent.holder !== child.holder && parent.holder.contains(block.holder) ? parent : innermost(parent);
  };
  const container = innermost(block);

  return container === null ? 0 : 1 + ancestorLevel(container, getById);
};
