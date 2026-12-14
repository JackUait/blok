import type { I18nDictionary } from './configs/i18n-dictionary';
import type { PageConfig, PageSearchResult } from './tools/page';

/** The pages from the top down to the current one, that page last. */
export type BreadcrumbTrail = readonly PageSearchResult[];

export interface BreadcrumbsOptions {
  /** The element the bar is drawn in. Its content is replaced. */
  holder: HTMLElement;
  /**
   * The trail. A function is called once, and again on `refresh()` or when
   * `pages.subscribe` reports a change to a page on it.
   */
  trail: BreadcrumbTrail | (() => BreadcrumbTrail | Promise<BreadcrumbTrail>);
  /**
   * The host's page hooks: the object the page tool takes works as is.
   * `children` lists a page's sub-pages (`null`: the top-level pages) for the
   * hover menus; set `hasChildren` on a result to give its row a "›" and a
   * submenu. `href` and `open` make crumbs and rows links.
   */
  pages?: Pick<PageConfig, 'children' | 'href' | 'open' | 'subscribe'>;
  /** Hover menus of each crumb's sibling pages. On by default when `pages.children` is set. */
  navigator?: boolean;
  /** The grey label over the top-level pages, e.g. "Private" or the workspace's name. */
  label?: string;
  /** `'bar'` (default): Notion's top bar, 14px. `'block'`: the Breadcrumb block's 16px row. */
  look?: 'bar' | 'block';
  /** Messages to use instead of English, e.g. `(await loadLocale('fr')).dictionary`. */
  messages?: I18nDictionary;
  /** CSP nonce for the stylesheet Blok adds to the page. */
  nonce?: string;
}

/**
 * Notion's breadcrumb bar, for use outside the editor. Past 3 pages it folds
 * into "…", which unfolds them in place. With `pages.children`, hovering a
 * crumb lists its sibling pages, and hovering a row lists the pages under it.
 *
 * @example
 * const crumbs = new Breadcrumbs({
 *   holder: document.getElementById('topbar'),
 *   trail: () => api.trail(pageId),
 *   pages: { children: (id) => api.children(id), href: (id) => `/p/${id}` },
 *   label: 'Workspace',
 * });
 */
export declare class Breadcrumbs {
  constructor(options: BreadcrumbsOptions);
  /** Draws a new trail. */
  setTrail(trail: BreadcrumbTrail): void;
  /** Reads the trail again from the `trail` function. */
  refresh(): Promise<void>;
  /** Removes the bar and closes its menus. */
  destroy(): void;
}
