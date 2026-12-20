import { DATA_ATTR } from '../../../constants';

/**
 * Whether a list row's child slot sits on the row, above its root line: Notion
 * draws it so when a block that is not a list row follows (the paragraph after
 * a list). The two lines are then 6px apart, so they never stack and the nearer
 * one wins. A row with no block below keeps the stacked lines: Notion was not
 * measured there.
 */
export const raisesChildSlot = (holder: HTMLElement): boolean => {
  // block-neighbors.ts: the row below closes up to this one.
  const below = holder.getAttribute('data-blok-precedes');
  const next = holder.nextElementSibling;

  return below !== 'list' && below !== 'list-tail' && next instanceof HTMLElement && next.hasAttribute(DATA_ATTR.element);
};
