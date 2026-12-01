import { IconPage20, IconPage16, IconPageEmpty20, IconPageEmpty16 } from '../../components/icons';

import type { DatabaseRow, DatabaseViewConfig } from './types';

/** Whether a view shows row page icons. Notion shows them unless the view turns them off. */
export const showsPageIcon = (view: Pick<DatabaseViewConfig, 'showPageIcon'> | undefined): boolean =>
  view?.showPageIcon !== false;

/** The row's page icon before its title in a view, or null when it has none. */
export const pageIconElement = (row: Pick<DatabaseRow, 'icon'>): HTMLElement | null => {
  if (row.icon === undefined || row.icon === '') {
    return null;
  }
  const icon = document.createElement('span');

  icon.setAttribute('data-blok-database-page-icon', '');
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = row.icon;

  return icon;
};

/** The page glyph a table shows before a title with no icon (Notion's pageEmpty). `small` is for a 16px slot. */
export const pagePlaceholderIcon = (small = false): HTMLElement => {
  const icon = document.createElement('span');

  icon.setAttribute('data-blok-database-page-icon-placeholder', '');
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = small ? IconPageEmpty16 : IconPageEmpty20;

  return icon;
};

/**
 * The glyph a row with no icon of its own shows (notion-motion.md, Round 45
 * gap 2): the page with lines when its page has a body, else the blank page
 * where the view shows one (table, list) and nothing where it does not.
 * `small` is for a 16px slot.
 */
export const rowPageGlyph = (row: Pick<DatabaseRow, 'icon'>, hasBody: boolean, blank: boolean, small = false): HTMLElement | null => {
  const own = pageIconElement(row);

  if (own !== null || !hasBody) {
    return own ?? (blank ? pagePlaceholderIcon(small) : null);
  }
  const icon = pagePlaceholderIcon(small);

  icon.setAttribute('data-blok-database-page-icon-placeholder', 'content');
  icon.innerHTML = small ? IconPage16 : IconPage20;

  return icon;
};

/** The page glyph before a file name in a table's files cell (notion-spec-2 §18.1: pageEmpty). */
export const fileChipIcon = (): HTMLElement => {
  const icon = document.createElement('span');

  icon.setAttribute('data-blok-database-file-chip-icon', '');
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = IconPageEmpty20;

  return icon;
};

/**
 * Swaps a cell's relation chip glyphs for the 16px drawing. A card, gallery card
 * or calendar event shows them in a 16px slot; a table cell keeps the 20px one.
 */
export const shrinkRelationGlyphs = (cell: HTMLElement): void => {
  const drawing = document.createElement('template');

  // Without the markup's whitespace: the chip's text stays the bare title.
  drawing.innerHTML = IconPageEmpty16.trim().replace(/>\s+</g, '><');
  cell.querySelectorAll('[data-blok-database-relation-chip-icon]:not([data-emoji])').forEach((glyph) => {
    glyph.replaceChildren(drawing.content.cloneNode(true));
  });
};
