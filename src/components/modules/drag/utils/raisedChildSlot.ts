import { DATA_ATTR } from '../../../constants';
import { findOwn } from '../../../utils/own-element';

/**
 * Whether a list row's child slot sits on the row, above its root line: Notion
 * draws it so when a block that is not a list row follows (a heading, callout,
 * image, table, divider, paragraph), and under the last block on the page. The
 * two lines are then 6px apart, so they never stack and the nearer one wins.
 * In a callout its last row is raised too; in a toggle it is not.
 */
export const raisesChildSlot = (holder: HTMLElement): boolean => {
  // block-neighbors.ts: the row below closes up to this one.
  const below = holder.getAttribute('data-blok-precedes');
  const next = holder.nextElementSibling;

  if (below === 'list' || below === 'list-tail') {
    return false;
  }

  // The last row on the page, or in a callout's card (Notion r6 item 12). In a
  // toggle the child line stacks with the toggle's line instead.
  if (next === null) {
    const container = holder.parentElement?.closest<HTMLElement>(`[${DATA_ATTR.element}]`) ?? null;

    return container === null || findOwn(container, `[${DATA_ATTR.frameSpans}]`) !== null;
  }

  return next instanceof HTMLElement && next.hasAttribute(DATA_ATTR.element);
};
