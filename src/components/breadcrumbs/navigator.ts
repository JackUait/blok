import type { PageConfig, PageSearchResult } from '../../tools/page/types';
import {
  IconChart20, IconForm20, IconGallery20, IconListBulleted20, IconMap20, IconTable20,
  IconViewBoard20, IconViewCalendar20, IconViewDashboard20, IconViewFeed20, IconViewTimeline20,
} from '../icons';
import { opensSubmenu, PageMenu, type PageMenuOptions, type PageMenuRow } from './page-menu';

/*
 * Notion's top bar, measured 2026-12-14. These are menus, not hints: USER chose
 * Notion's delays over the 300ms hint minimum.
 */
/** A crumb's menu opens this long after the pointer reaches it. */
export const CRUMB_OPEN_DELAY = 115;
/** A row's children open this long after the pointer reaches the row. */
export const ROW_OPEN_DELAY = 110;
/** Every card closes this long after the pointer leaves the crumbs and the cards. */
export const CLOSE_DELAY = 200;
/** The gap between a crumb and its menu. */
const CRUMB_GAP = 4;
/** The database tool's view glyphs, kept here so the navigator does not load the database tool. */
const VIEW_GLYPHS: Record<string, string> = {
  table: IconTable20,
  board: IconViewBoard20,
  list: IconListBulleted20,
  gallery: IconGallery20,
  calendar: IconViewCalendar20,
  timeline: IconViewTimeline20,
  chart: IconChart20,
  feed: IconViewFeed20,
  form: IconForm20,
  map: IconMap20,
  dashboard: IconViewDashboard20,
};

/** A row's edge to its card's edge: the card's padding, --blok-menu-plate-inset. */
const ROW_TO_CARD_EDGE = 4;
/** A level shows this many pages before its "N more" row. */
const LEVEL_LIMIT = 5;

export interface PageNavigatorOptions {
  children: NonNullable<PageConfig['children']>;
  href?: PageConfig['href'];
  open?: PageConfig['open'];
  /** The grey label over the top-level pages. */
  label?: string;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

/**
 * The hover menus of a breadcrumb bar. A crumb lists its siblings; a row with
 * pages under it lists them in a card beside it, and so on down.
 */
export class PageNavigator {
  private readonly options: PageNavigatorOptions;
  /** levels[0] is the crumb's card, levels[1] its row's children, and so on. */
  private levels: PageMenu[] = [];
  /** The page each open level hangs from: a crumb's page for level 0, a row's page after. */
  private owners: string[] = [];
  private openTimer: number | null = null;
  private closeTimer: number | null = null;
  private crumbs = new Map<HTMLElement, string>();

  constructor(options: PageNavigatorOptions) {
    this.options = options;
  }

  /** Hooks a freshly drawn row of crumbs. `trail` is the whole trail it was drawn from. */
  public attach(row: HTMLElement, trail: readonly PageSearchResult[]): void {
    this.closeAll();
    this.crumbs.clear();
    row.querySelectorAll<HTMLElement>('[data-blok-crumb]').forEach((crumb) => {
      const pageId = crumb.getAttribute('data-blok-crumb-page');
      const index = trail.findIndex((page) => page.pageId === pageId);

      if (pageId === null || index === -1) {
        return;
      }
      const parentId = index === 0 ? null : trail[index - 1].pageId;

      this.crumbs.set(crumb, pageId);
      crumb.addEventListener('pointerenter', () => this.enterCrumb(crumb, pageId, parentId));
      crumb.addEventListener('pointerleave', this.leave);
      crumb.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowDown') {
          return;
        }
        event.preventDefault();
        this.openCrumb(crumb, pageId, parentId, true);
      });
    });
  }

  public destroy(): void {
    this.closeAll();
    this.crumbs.clear();
  }

  private enterCrumb(crumb: HTMLElement, pageId: string, parentId: string | null): void {
    this.cancelClose();
    if (this.owners[0] === pageId && this.levels[0]?.isOpen) {
      return;
    }
    this.schedule(CRUMB_OPEN_DELAY, () => this.openCrumb(crumb, pageId, parentId, false));
  }

  private openCrumb(crumb: HTMLElement, pageId: string, parentId: string | null, focus: boolean): void {
    const rows = this.options.children(parentId).then((pages) =>
      pages.filter((page) => page.access !== 'none').map((page) => ({ page, current: page.pageId === pageId })));

    this.closeFrom(0);
    this.openLevel(0, pageId, {
      anchor: crumb,
      side: 'bottom',
      offset: CRUMB_GAP,
      rows,
      label: parentId === null ? this.options.label : undefined,
    }, focus);
  }

  private openLevel(
    level: number,
    owner: string,
    look: Pick<PageMenuOptions, 'anchor' | 'side' | 'offset' | 'label'> & { rows: Promise<PageMenuRow[]> },
    focus: boolean
  ): void {
    const { t } = this.options;
    const menu = new PageMenu({
      ...look,
      limit: LEVEL_LIMIT,
      untitled: t('tools.page.untitled'),
      more: (count) => t('tools.breadcrumb.more', { count }),
      loading: t('tools.breadcrumb.loading'),
      href: this.options.href,
      open: (pageId, ctx) => {
        this.options.open?.(pageId, ctx);
        this.closeAll();
      },
      onRowActive: (row, page, by) => this.enterRow(level, row, page, by),
      onBack: level === 0 ? undefined : () => {
        const parent = this.levels[level - 1];
        const owner = this.owners[level];

        this.closeFrom(level);
        parent?.rowOf(owner)?.focus({ preventScroll: true });
      },
      onClose: () => {
        const at = this.levels.indexOf(menu);

        if (at !== -1) {
          this.closeFrom(at + 1);
          this.levels.splice(at);
          this.owners.splice(at);
        }
      },
    });

    menu.element.addEventListener('pointerenter', () => this.cancelClose());
    menu.element.addEventListener('pointerleave', this.leave);
    this.levels[level] = menu;
    this.owners[level] = owner;
    menu.show({ focus });
  }

  private enterRow(level: number, row: HTMLElement, page: PageSearchResult, by: 'pointer' | 'keyboard'): void {
    const child = level + 1;

    this.cancelClose();
    if (this.owners[child] === page.pageId && this.levels[child]?.isOpen) {
      return;
    }
    const open = (): void => {
      this.closeFrom(child);
      if (!opensSubmenu(page)) {
        return;
      }
      row.setAttribute('data-open', '');
      this.openLevel(child, page.pageId, {
        // The submenu's edge meets its card's edge: the card's padding past the row.
        anchor: row,
        side: 'right',
        offset: ROW_TO_CARD_EDGE,
        ...this.submenuOf(page),
      }, by === 'keyboard');
    };

    if (by === 'keyboard') {
      this.cancelOpen();
      open();

      return;
    }
    this.schedule(ROW_OPEN_DELAY, open);
  }

  /** A database page lists its views under "Views", as in Notion; any other page lists its pages. */
  private submenuOf(page: PageSearchResult): { rows: Promise<PageMenuRow[]>; label?: string } {
    const views = page.views ?? [];

    if (views.length > 0) {
      return {
        label: this.options.t('tools.breadcrumb.views'),
        rows: Promise.resolve(views.map((view) => ({
          page: { pageId: page.pageId, title: view.name },
          view: { viewId: view.viewId, glyph: VIEW_GLYPHS[view.type ?? ''] ?? IconTable20 },
        }))),
      };
    }

    return {
      rows: this.options.children(page.pageId).then((pages) =>
        pages.filter((entry) => entry.access !== 'none').map((entry) => ({ page: entry }))),
    };
  }

  private readonly leave = (): void => {
    this.cancelOpen();
    this.cancelClose();
    this.closeTimer = window.setTimeout(() => {
      this.closeTimer = null;
      this.closeAll();
    }, CLOSE_DELAY);
  };

  private schedule(delay: number, run: () => void): void {
    this.cancelOpen();
    this.openTimer = window.setTimeout(() => {
      this.openTimer = null;
      run();
    }, delay);
  }

  private cancelOpen(): void {
    if (this.openTimer !== null) {
      window.clearTimeout(this.openTimer);
      this.openTimer = null;
    }
  }

  private cancelClose(): void {
    if (this.closeTimer !== null) {
      window.clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
  }

  /** Closes `level` and every level under it, and clears the open mark on the row above. */
  private closeFrom(level: number): void {
    const closing = this.levels.slice(level);

    this.levels = this.levels.slice(0, level);
    this.owners = this.owners.slice(0, level);
    this.levels[level - 1]?.element.querySelectorAll('[data-open]').forEach((row) => row.removeAttribute('data-open'));
    closing.reverse().forEach((menu) => menu.close());
  }

  private closeAll(): void {
    this.cancelOpen();
    this.cancelClose();
    this.closeFrom(0);
  }
}
