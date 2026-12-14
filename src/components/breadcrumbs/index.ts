import type { I18nDictionary } from '../../../types/configs/i18n-dictionary';
import { LightweightI18n } from '../i18n/lightweight-i18n';
import englishCore from '../i18n/locales/english-core';
import { ensureBlokStyles } from '../utils/blok-styles';
import type { PageConfig, PageSearchResult } from '../../tools/page/types';
import { buildCrumbRow } from './crumb-row';
import { PageNavigator } from './navigator';
import { scrollPageToTop } from './scroll-to-top';
import type { TrailLook } from './trail';

export type BreadcrumbTrail = readonly PageSearchResult[];

export interface BreadcrumbsOptions {
  /** The element the bar is drawn in. Its content is replaced. */
  holder: HTMLElement;
  /** The pages from the top down to the current one, that page last. A function is called once, and again on `refresh()`. */
  trail: BreadcrumbTrail | (() => BreadcrumbTrail | Promise<BreadcrumbTrail>);
  /** The host's page hooks: the same object the page tool takes works here. */
  pages?: Pick<PageConfig, 'children' | 'href' | 'open' | 'subscribe'>;
  /** Hover menus of each crumb's sibling pages. On by default when `pages.children` is set. */
  navigator?: boolean;
  /** The grey label over the top-level pages, e.g. "Private" or the workspace's name. */
  label?: string;
  /** `'bar'` (default): Notion's top bar. `'block'`: the Breadcrumb block's larger row. */
  look?: TrailLook;
  /** Messages to use instead of English, e.g. a locale's from `loadLocale`. */
  messages?: I18nDictionary;
  /** CSP nonce for the stylesheet Blok adds to the page. */
  nonce?: string;
}

/**
 * Notion's breadcrumb bar, outside the editor: the trail of pages, folded
 * past 3 behind "…", and (with `pages.children`) a menu of each crumb's
 * sibling pages on hover, each row opening its own children beside it.
 */
export class Breadcrumbs {
  private readonly options: BreadcrumbsOptions;
  private readonly i18n = new LightweightI18n();
  private readonly nav: HTMLElement;
  private readonly navigator: PageNavigator | null;
  private trail: BreadcrumbTrail = [];
  private unfolded = false;
  private version = 0;
  private unsubscribers: Array<() => void> = [];
  private destroyed = false;

  constructor(options: BreadcrumbsOptions) {
    this.options = options;
    if (options.messages !== undefined) {
      this.i18n.setDictionary({ ...englishCore, ...options.messages });
    }
    ensureBlokStyles(options.nonce);
    this.nav = document.createElement('nav');
    this.nav.setAttribute('data-blok-interface', 'breadcrumbs');
    this.nav.setAttribute('aria-label', this.t('toolNames.breadcrumb'));
    options.holder.replaceChildren(this.nav);

    const children = options.pages?.children;

    this.navigator = options.navigator === false || children === undefined
      ? null
      : new PageNavigator({
        children,
        href: options.pages?.href,
        open: options.pages?.open,
        label: options.label,
        t: (key, vars) => this.t(key, vars),
      });

    if (typeof options.trail === 'function') {
      void this.refresh();
    } else {
      this.setTrail(options.trail);
    }
  }

  /** Draws a new trail. */
  public setTrail(trail: BreadcrumbTrail): void {
    if (this.destroyed) {
      return;
    }
    this.version++;
    this.trail = trail;
    this.unfolded = false;
    this.listen();
    this.paint();
  }

  /** Reads the trail again from the `trail` function. */
  public async refresh(): Promise<void> {
    const source = this.options.trail;

    if (typeof source !== 'function') {
      this.setTrail(source);

      return;
    }
    const version = ++this.version;
    const trail = await Promise.resolve(source()).catch((): BreadcrumbTrail => this.trail);

    if (version === this.version) {
      this.setTrail(trail);
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.version++;
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.unsubscribers = [];
    this.navigator?.destroy();
    this.nav.remove();
  }

  private t(key: string, vars?: Record<string, string | number>): string {
    return this.i18n.t(key, vars);
  }

  /** A rename or an icon change on the trail redraws it: the trail function is read again. */
  private listen(): void {
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.unsubscribers = [];
    const subscribe = this.options.pages?.subscribe;

    if (subscribe === undefined || typeof this.options.trail !== 'function') {
      return;
    }
    this.unsubscribers = this.trail.flatMap((page) => {
      const unsubscribe = subscribe(page.pageId, () => void this.refresh());

      return typeof unsubscribe === 'function' ? [unsubscribe] : [];
    });
  }

  private paint(): void {
    const look = this.options.look ?? 'bar';
    const row = buildCrumbRow(this.trail, {
      look,
      unfolded: this.unfolded,
      untitled: this.t('tools.page.untitled'),
      moreLabel: this.t('tools.breadcrumb.showHidden'),
      href: this.options.pages?.href,
      open: this.options.pages?.open === undefined ? undefined : (pageId, ctx) => this.options.pages?.open?.(pageId, ctx),
      onCurrent: (crumb) => scrollPageToTop(crumb),
      onMore: () => {
        this.unfolded = true;
        this.paint();
      },
    });

    this.navigator?.attach(row, this.trail);
    this.nav.replaceChildren(row);
  }
}
