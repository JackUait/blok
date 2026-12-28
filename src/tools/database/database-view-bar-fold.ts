import { tabsThatFit } from '../../components/utils/overflow-list';

/**
 * Notion hides Filter, Sort, Automations, AI Autofill and Search together once
 * the room left for tabs beside the full toolbar drops below this. Measured
 * between 218.7 (hidden) and 222.7 (shown) in two runs (notion-spec-2 §26.1:
 * tb-940-closed, tbp-1350-open). Plain fit would keep the icons ~115px longer
 * and skip the "two tabs come back" step.
 */
export const ICON_FOLD_TAB_ROOM = 220;

/**
 * Notion drops New and its chevron below this content width: shown at a 322px
 * bar, gone at 318, less the bar's 8px inset at each end (§26.1: tbp-1460-open,
 * tb-780-closed).
 */
export const NEW_FOLD_WIDTH = 304;

/**
 * With the toolbar's search open, the tabs become one pill once less than this is left for them,
 * though two would fit. Seen folded at 271 and with every tab kept at 568; the point between is Blok's choice.
 */
export const SEARCH_FOLD_TAB_ROOM = 300;

/** Widths the fold is planned from, in px. Each tab's width includes the 1px gap before it. */
export interface ViewBarParts {
  /** The bar from the first tab to the end of the toolbar: Notion's bar less its 8px insets. */
  width: number;
  /** The gap between the tabs and the toolbar; it costs the tabs, not the switches. */
  gap: number;
  tabs: readonly number[];
  /** The current view's index, or -1. */
  current: number;
  /** "+" with its gaps; 0 when it is not shown. */
  add: number;
  /** "N more…" at its widest count, with its gap. */
  more: number;
  /** The toolbar with everything, and without the icon group. */
  toolbar: { full: number; noIcons: number };
  /** The toolbar's search field is open. */
  searching?: boolean;
  /** A phone's window: one button with the open view, and every tool beside it (database.css). */
  phone?: boolean;
}

export interface ViewBarFold {
  /** Every tab with "+", the shown indices beside "N more…", or "Table ⌄". */
  tabs: 'all' | 'compact' | number[];
  icons: boolean;
  newButton: boolean;
}

/**
 * Notion's order as the bar narrows (§26.1): tabs fold one at a time into
 * "N more…" (keeping two), then become "Table ⌄"; then the icons go together and
 * the tabs get another go; New goes last. Settings never goes.
 */
export const planViewBarFold = (parts: ViewBarParts): ViewBarFold => {
  if (parts.phone === true) {
    return { tabs: 'compact', icons: true, newButton: true };
  }
  const icons = parts.width - parts.toolbar.full >= ICON_FOLD_TAB_ROOM;
  const newButton = icons || parts.width >= NEW_FOLD_WIDTH;
  // New's room is not handed to the tabs: Notion shows "Table ⌄" at every width
  // without New (§26.1, bars 178–318), though two tabs would fit at 318.
  const room = parts.width - parts.gap - (icons ? parts.toolbar.full : parts.toolbar.noIcons);
  const all = parts.tabs.reduce((sum, width) => sum + width, 0) + parts.add;

  if (parts.searching === true && parts.tabs.length >= 2 && room < SEARCH_FOLD_TAB_ROOM) {
    return { tabs: 'compact', icons, newButton };
  }
  if (all <= room) {
    return { tabs: 'all', icons, newButton };
  }
  const budget = room - parts.more;
  // notion-motion.md Round 32 §3: a current view past the fit takes the last slot, it never adds one.
  const slots = tabsThatFit(parts.tabs, -1, budget, 0).length;
  const fitted = tabsThatFit(parts.tabs, parts.current, budget, 0);
  const fit = fitted.length > slots ? [...fitted.slice(0, Math.max(0, slots - 1)), parts.current] : fitted;
  // Only "+" was short: one tab still folds, so "N more…" can offer New view.
  const dropped = fit.length < parts.tabs.length ? undefined : fit.filter((index) => index !== parts.current).at(-1);
  const shown = fit.filter((index) => index !== dropped);

  return { tabs: shown.length >= 2 ? shown : 'compact', icons, newButton };
};

/**
 * Notion folds a one-view title row at fixed widths of the database block, not
 * by what fits: Filter, Sort, Automations, AI Autofill and Search go together
 * below 480 even with room to spare, New below 320, and the title truncates
 * instead (notion-motion.md, Round 6 "Toolbar fold points"). Notion's width is
 * the database block's box, which ends 8px past its last button. Blok's row
 * content box is the same block box but ends at its last button, so these map
 * by block width, not by button span as NEW_FOLD_WIDTH does: a database of the
 * same width folds at the same point.
 */
export const TITLE_ROW_ICON_FOLD_WIDTH = 480;
export const TITLE_ROW_NEW_FOLD_WIDTH = 320;

/** The title row folds the same parts as the view bar: the icon group first, New last, Settings never. */
export const planTitleRowFold = (width: number): Omit<ViewBarFold, 'tabs'> => ({
  icons: width >= TITLE_ROW_ICON_FOLD_WIDTH,
  newButton: width >= TITLE_ROW_NEW_FOLD_WIDTH,
});

/**
 * Sets the fold marks database.css reads on a one-view title row. The marks go on
 * the toolbar, which is mutation-free (database-view-controls.ts): the row is
 * not, so a write there is a block change.
 */
export const foldTitleRow = (row: HTMLElement): void => {
  const toolbar = row.querySelector<HTMLElement>(':scope > [data-blok-database-view-toolbar]');

  if (toolbar === null || !row.isConnected) return;
  const style = getComputedStyle(row);
  const width = row.clientWidth - (Number.parseFloat(style.paddingLeft) || 0) - (Number.parseFloat(style.paddingRight) || 0);
  const fold = planTitleRowFold(width);

  toolbar.toggleAttribute('data-blok-database-fold-icons', !fold.icons);
  toolbar.toggleAttribute('data-blok-database-fold-new', !fold.newButton);
};

/** notion-motion.md Round 38 §5: the gap under the "N more…" menu once it slides up. */
const FOLD_MENU_WINDOW_MARGIN = 8.3;

/**
 * The "N more…" menu's top in the window (notion-motion.md Round 38 §5, r38-fold-flyout.raw):
 * below the button + 4 when it fits; else above it, its bottom 4 over the button, when it fits there;
 * else below, slid up until its bottom is 8.3 from the window, over the button.
 * The above side reuses the 8.3 gap: an assumption. Notion only bounds it (365.2 of room did not flip, 385.2 did).
 */
export const foldMenuTop = (button: { top: number; bottom: number }, height: number, windowHeight: number): number => {
  const below = button.bottom + 4;
  const above = button.top - 4 - height;

  if (below + height <= windowHeight - FOLD_MENU_WINDOW_MARGIN) {
    return below;
  }
  if (above >= FOLD_MENU_WINDOW_MARGIN) {
    return above;
  }

  return Math.max(FOLD_MENU_WINDOW_MARGIN, windowHeight - FOLD_MENU_WINDOW_MARGIN - height);
};
