import { DATA_ATTR } from '../../../constants';

/**
 * Whether a list row's child slot sits on the row, above its root line: Notion
 * draws it so when a block that is not a list row follows (a heading, callout,
 * image, table, divider, paragraph), and under the last block on the page. The
 * two lines are then 6px apart, so they never stack and the nearer one wins.
 * The last row inside a container is not raised: Notion was not measured there.
 */
export const raisesChildSlot = (holder: HTMLElement): boolean => {
  // block-neighbors.ts: the row below closes up to this one.
  const below = holder.getAttribute('data-blok-precedes');
  const next = holder.nextElementSibling;

  if (below === 'list' || below === 'list-tail') {
    return false;
  }

  if (next === null) {
    return holder.parentElement?.closest(`[${DATA_ATTR.element}]`) == null;
  }

  return next instanceof HTMLElement && next.hasAttribute(DATA_ATTR.element);
};
