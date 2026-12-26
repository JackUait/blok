import { DATA_ATTR } from '../constants/data-attributes';
import { safeHref } from '../utils/sanitize-url';
import { pageIconNode } from '../../tools/page/icon-node';
import type { PageSearchResult } from '../../tools/page/types';
import { splitTrail, type TrailLook } from './trail';

export interface CrumbRowOptions {
  look: TrailLook;
  /** The name of a page with no title. */
  untitled: string;
  /** The accessible name of "…". */
  moreLabel: string;
  href?: (pageId: string) => string;
  /** Opens a page on a plain click. Without it the link navigates to `href`. */
  open?: (pageId: string, ctx: { event: MouseEvent }) => void;
  /** "…" was pressed. `hidden` are the pages it stands for, top first. */
  onMore: (button: HTMLElement, hidden: PageSearchResult[]) => void;
  /** The current page's crumb was clicked, or Enter or Space pressed on it. */
  onCurrent?: (crumb: HTMLElement) => void;
  /** Shows every page, even past the fold: the bar after its "…" is pressed. */
  unfolded?: boolean;
}

const isPlainClick = (event: MouseEvent): boolean =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

const separator = (): HTMLElement => {
  const sep = document.createElement('span');

  sep.setAttribute('data-blok-crumb-separator', '');
  sep.setAttribute('aria-hidden', 'true');
  sep.textContent = '/';

  return sep;
};

const fillCrumb = (crumb: HTMLElement, page: PageSearchResult, untitled: string): void => {
  if (page.icon !== undefined) {
    const icon = document.createElement('span');

    icon.setAttribute('data-blok-crumb-icon', '');
    icon.setAttribute('aria-hidden', 'true');
    icon.append(pageIconNode(page.icon, undefined, { lazy: true }));
    crumb.setAttribute('data-icon', '');
    crumb.append(icon);
  }

  const title = document.createElement('span');

  title.setAttribute('data-blok-crumb-title', '');
  title.textContent = page.title !== undefined && page.title !== '' ? page.title : untitled;
  crumb.append(title);
};

const ancestorCrumb = (page: PageSearchResult, options: CrumbRowOptions): HTMLElement => {
  const link = document.createElement('a');
  const href = options.href === undefined ? null : safeHref(options.href(page.pageId));

  link.setAttribute('data-blok-crumb', '');
  link.setAttribute('data-blok-crumb-page', page.pageId);
  link.setAttribute(DATA_ATTR.dropPage, page.pageId);
  if (href !== null && href !== '') {
    link.href = href;
  }
  fillCrumb(link, page, options.untitled);
  link.addEventListener('click', (event) => {
    if (options.open === undefined || !isPlainClick(event)) {
      return;
    }
    event.preventDefault();
    options.open(page.pageId, { event });
  });

  return link;
};

const currentCrumb = (page: PageSearchResult, options: CrumbRowOptions): HTMLElement => {
  const crumb = document.createElement('span');

  crumb.setAttribute('data-blok-crumb', '');
  crumb.setAttribute('data-blok-crumb-current', '');
  crumb.setAttribute('data-blok-crumb-page', page.pageId);
  crumb.setAttribute('aria-current', 'page');
  // Notion's current crumb is a button too.
  crumb.setAttribute('role', 'button');
  crumb.tabIndex = 0;
  fillCrumb(crumb, page, options.untitled);
  crumb.addEventListener('click', () => options.onCurrent?.(crumb));
  crumb.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }
    event.preventDefault();
    options.onCurrent?.(crumb);
  });

  return crumb;
};

const moreButton = (hidden: PageSearchResult[], options: CrumbRowOptions): HTMLElement => {
  const button = document.createElement('button');

  button.type = 'button';
  button.setAttribute('data-blok-crumb-more', '');
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-label', options.moreLabel);
  // Notion writes three dots, not the ellipsis character.
  button.textContent = '...';
  button.addEventListener('click', () => options.onMore(button, hidden));

  return button;
};

/**
 * One row of crumbs: the pages above the current one as links, then the
 * current page. A long trail folds into "…" (see {@link splitTrail}).
 */
export const buildCrumbRow = (trail: readonly PageSearchResult[], options: CrumbRowOptions): HTMLElement => {
  const row = document.createElement('div');
  const { head, hidden, tail } = options.unfolded === true
    ? { head: [...trail], hidden: [], tail: [] }
    : splitTrail(trail, options.look);
  const last = trail[trail.length - 1];
  const crumbFor = (page: PageSearchResult): HTMLElement =>
    page === last ? currentCrumb(page, options) : ancestorCrumb(page, options);
  const parts: HTMLElement[] = head.map(crumbFor);

  if (hidden.length > 0) {
    parts.push(moreButton(hidden, options), ...tail.map(crumbFor));
  }

  row.setAttribute('data-blok-breadcrumb', options.look);
  parts.forEach((part, index) => {
    if (index > 0) {
      row.append(separator());
    }
    row.append(part);
  });

  return row;
};
