import { DATA_ATTR } from '../constants/data-attributes';
import { IconArrowTurnDownRight16, IconChevronRight16, IconPage20 } from '../icons';
import { safeHref } from '../utils/sanitize-url';
import { ScrollThumb } from '../utils/scroll-thumb';
import { createPositionTracker, positionFixedAnchored, type PositionTracker } from '../utils/popover/anchored-position';
import { promoteToTopLayer, removeFromTopLayer } from '../utils/top-layer';
import { pageIconNode } from '../../tools/page/icon-node';
import type { PageSearchResult } from '../../tools/page/types';

export interface PageMenuRow {
  page: PageSearchResult;
  /** Draws "↳" before the icon: a page under the row above. */
  arrow?: boolean;
  /** The page being shown. */
  current?: boolean;
  /** A row that stands for one view of the page: its icon markup and its id, handed to `open`. */
  view?: { viewId: string; glyph: string };
}

/** A row with pages or views under it gets a "›" and opens them beside it. */
export const opensSubmenu = (page: PageSearchResult): boolean =>
  page.hasChildren === true || (page.views?.length ?? 0) > 0;

export interface PageMenuOptions {
  /** What the card hangs off: a crumb or "…" (below it), or a row (beside it). Focus goes back here on Escape. */
  anchor: HTMLElement;
  /** `bottom`: under the anchor, its left edge on the anchor's. `right`: its top on the anchor's top. */
  side: 'bottom' | 'right';
  /** The gap to the anchor. */
  offset: number;
  rows: readonly PageMenuRow[] | Promise<readonly PageMenuRow[]>;
  untitled: string;
  /** The text of the row standing for `count` more pages. */
  more: (count: number) => string;
  /** The accessible name of the spinner while the rows load. */
  loading: string;
  /** A grey label over the pages. */
  label?: string;
  /** How many pages show before the "N more" row. All by default. */
  limit?: number;
  href?: (pageId: string) => string;
  open?: (pageId: string, ctx: { event: MouseEvent | KeyboardEvent; viewId?: string }) => void;
  /** The pointer, or the keyboard, is on a row: the navigator opens its children. */
  onRowActive?: (row: HTMLElement, page: PageSearchResult, by: 'pointer' | 'keyboard') => void;
  /** ArrowLeft in the card: the navigator goes back to the menu it came from. */
  onBack?: () => void;
  onClose?: () => void;
}

/** Whether a wheel on `target` scrolls a card's body: it is in one and the body has room that way. */
const scrollsInCard = (target: EventTarget | null, deltaY: number): boolean => {
  const body = target instanceof Element ? target.closest<HTMLElement>('[data-blok-page-menu-body]') : null;

  if (body === null || deltaY === 0) {
    return false;
  }

  return deltaY > 0 ? body.scrollTop + body.clientHeight < body.scrollHeight : body.scrollTop > 0;
};

/** Keys that scroll the page when focus is on no control. */
const SCROLL_KEYS = new Set([' ', 'PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown']);

const isPlainClick = (event: MouseEvent): boolean =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/** Icon markup is indented: its blank text nodes would leak into the row's text. */
const textNodes = (walker: TreeWalker, found: Node[] = []): Node[] => {
  const next = walker.nextNode();

  return next === null ? found : textNodes(walker, [...found, next]);
};

const dropBlankText = (node: Node): Node => {
  textNodes(document.createTreeWalker(node, NodeFilter.SHOW_TEXT))
    .filter((text) => text.textContent?.trim() === '')
    .forEach((text) => text.parentNode?.removeChild(text));

  return node;
};

const svg = (markup: string): Node => {
  const template = document.createElement('template');

  // A trusted constant from the icon module, not user input.
  template.innerHTML = markup.trim();

  return dropBlankText(template.content);
};

/**
 * A card of pages: the breadcrumb's "…" list and each level of the navigator.
 * It is not a Popover: the navigator stacks one card per level, and the
 * popover registry keeps only one popover open at a time.
 */
export class PageMenu {
  public readonly element: HTMLElement;
  private readonly list: HTMLElement;
  private readonly options: PageMenuOptions;
  private rows: readonly PageMenuRow[] = [];
  private expanded = false;
  private readonly entries = new WeakMap<HTMLElement, PageMenuRow>();
  private closed = false;
  private tracker: PositionTracker | null = null;
  /** Scrolls the label and rows once the card meets its 70vh cap. */
  private readonly body: HTMLElement;
  private readonly thumb: ScrollThumb;

  constructor(options: PageMenuOptions) {
    this.options = options;
    this.element = document.createElement('div');
    this.list = document.createElement('div');
    this.element.setAttribute('data-blok-page-menu', '');
    this.element.setAttribute('data-blok-interface', 'page-menu');
    this.element.setAttribute('role', 'menu');
    // Its arrow keys are its own: the editor would move its current block instead.
    this.element.setAttribute(DATA_ATTR.keyboardOwner, '');
    this.list.setAttribute('data-blok-page-menu-list', '');
    this.element.addEventListener('keydown', this.onKeydown);
    this.body = document.createElement('div');
    this.body.setAttribute('data-blok-page-menu-body', '');
    if (options.label !== undefined) {
      this.body.append(this.buildLabel(options.label));
    }
    this.body.append(this.list);
    this.element.append(this.body);
    // The native bar would run into the card's round corners.
    this.thumb = new ScrollThumb({ host: this.element, scroller: this.body });
  }

  /** Whether the card is still on screen. */
  public get isOpen(): boolean {
    return !this.closed;
  }

  public show({ focus = false }: { focus?: boolean } = {}): void {
    document.body.append(this.element);
    promoteToTopLayer(this.element);
    this.place();
    this.tracker = createPositionTracker(this.element, this.place, this.options.anchor);
    this.tracker.attach();
    // The page holds still while a card is open; the card would drift off its crumb.
    document.addEventListener('wheel', this.onWheel, { capture: true, passive: false });
    document.addEventListener('touchmove', this.onTouchMove, { capture: true, passive: false });
    document.addEventListener('keydown', this.onScrollKey, true);

    const { rows } = this.options;

    if (Array.isArray(rows)) {
      this.setRows(rows);
      if (focus) {
        this.focusRow(0);
      }

      return;
    }
    this.element.setAttribute('aria-busy', 'true');
    this.element.querySelector('[data-blok-page-menu-label]')?.append(this.buildSpinner());
    void Promise.resolve(rows).then((loaded) => {
      if (this.closed) {
        return;
      }
      this.element.removeAttribute('aria-busy');
      this.element.querySelector('[data-blok-page-menu-spinner]')?.remove();
      this.setRows(loaded);
      if (focus) {
        this.focusRow(0);
      }
    }, () => {
      this.element.removeAttribute('aria-busy');
      this.element.querySelector('[data-blok-page-menu-spinner]')?.remove();
    });
  }

  /** Whether `node` sits in this card. */
  public contains(node: Node | null): boolean {
    return node !== null && this.element.contains(node);
  }

  public focusRow(index: number): void {
    const rows = this.rowElements();
    const row = rows[Math.max(0, Math.min(index, rows.length - 1))];

    row?.focus({ preventScroll: true });
  }

  /** The row of `pageId`, to hang a submenu off. */
  public rowOf(pageId: string): HTMLElement | null {
    return this.rowElements().find((row) => row.getAttribute('data-blok-page-menu-page') === pageId) ?? null;
  }

  public close({ restoreFocus = false }: { restoreFocus?: boolean } = {}): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    document.removeEventListener('wheel', this.onWheel, true);
    document.removeEventListener('touchmove', this.onTouchMove, true);
    document.removeEventListener('keydown', this.onScrollKey, true);
    this.tracker?.detach();
    this.tracker = null;
    this.thumb.destroy();
    removeFromTopLayer(this.element);
    this.element.remove();
    if (restoreFocus) {
      this.options.anchor.focus({ preventScroll: true });
    }
    this.options.onClose?.();
  }

  /** Only a card's body may scroll, and never on into the page. */
  private readonly onWheel = (event: WheelEvent): void => {
    if (!scrollsInCard(event.target, event.deltaY)) {
      event.preventDefault();
    }
  };

  /** A body's `overscroll-behavior` keeps a touch scroll from reaching the page. */
  private readonly onTouchMove = (event: TouchEvent): void => {
    if (!(event.target instanceof Element && event.target.closest('[data-blok-page-menu-body]') !== null)) {
      event.preventDefault();
    }
  };

  /** A scroll key with focus on the page itself, not in a field or a card. */
  private readonly onScrollKey = (event: KeyboardEvent): void => {
    const target = event.target;

    if (SCROLL_KEYS.has(event.key) && (target === document.body || target === document.documentElement)) {
      event.preventDefault();
    }
  };

  /** Notion: a submenu's top meets its row's top, and the card's own edge meets the parent card's. */
  private readonly place = (): void => {
    const { anchor, side, offset } = this.options;

    if (!anchor.isConnected) {
      return;
    }
    // Beside an anchor the engine reads `overlap`, not `offset`: a negative overlap is a gap.
    positionFixedAnchored(this.element, anchor, { side, align: 'start', offset, overlap: side === 'right' ? -offset : 0 });
  };

  private setRows(rows: readonly PageMenuRow[]): void {
    this.rows = rows;
    this.render();
  }

  private render(): void {
    const limit = this.options.limit;
    const folded = limit !== undefined && !this.expanded && this.rows.length > limit;
    const shown = folded ? this.rows.slice(0, limit) : this.rows;
    const elements = shown.map((row) => this.buildRow(row));

    if (folded) {
      elements.push(this.buildMore(this.rows.length - shown.length));
    }
    this.list.replaceChildren(...elements);
  }

  private rowElements(): HTMLElement[] {
    return Array.from(this.list.querySelectorAll<HTMLElement>('[role="menuitem"]'));
  }

  private buildLabel(text: string): HTMLElement {
    const label = document.createElement('div');
    const name = document.createElement('span');

    label.setAttribute('data-blok-page-menu-label', '');
    label.setAttribute('role', 'presentation');
    name.textContent = text;
    label.append(name);

    return label;
  }

  private buildSpinner(): HTMLElement {
    const spinner = document.createElement('span');

    spinner.setAttribute('data-blok-page-menu-spinner', '');
    spinner.setAttribute('role', 'status');
    spinner.setAttribute('aria-label', this.options.loading);

    return spinner;
  }

  private buildRow(entry: PageMenuRow): HTMLElement {
    const { page, arrow = false, current = false, view } = entry;
    const row = document.createElement('a');
    const icon = document.createElement('span');
    const title = document.createElement('span');
    const href = this.options.href === undefined ? null : safeHref(this.options.href(page.pageId));

    row.setAttribute('role', 'menuitem');
    row.setAttribute('data-blok-page-menu-row', '');
    row.setAttribute('data-blok-page-menu-page', page.pageId);
    row.tabIndex = -1;
    if (href !== null && href !== '') {
      row.href = href;
    }
    if (current) {
      row.setAttribute('aria-current', 'page');
    }
    if (arrow) {
      const turn = document.createElement('span');

      turn.setAttribute('data-blok-page-menu-arrow', '');
      turn.setAttribute('aria-hidden', 'true');
      turn.append(svg(IconArrowTurnDownRight16));
      row.append(turn);
    }
    icon.setAttribute('data-blok-page-menu-icon', '');
    icon.setAttribute('aria-hidden', 'true');
    icon.append(view === undefined ? dropBlankText(pageIconNode(page.icon, IconPage20)) : svg(view.glyph));
    title.setAttribute('data-blok-page-menu-title', '');
    title.textContent = page.title !== undefined && page.title !== '' ? page.title : this.options.untitled;
    row.append(icon, title);
    // Only a card that opens submenus (the navigator's) shows where one opens.
    if (view === undefined && this.options.onRowActive !== undefined && opensSubmenu(page)) {
      const chevron = document.createElement('span');

      chevron.setAttribute('data-blok-page-menu-chevron', '');
      chevron.setAttribute('aria-hidden', 'true');
      chevron.append(svg(IconChevronRight16));
      row.setAttribute('aria-haspopup', 'menu');
      row.append(chevron);
    }
    row.addEventListener('click', (event) => {
      if (this.options.open === undefined || !isPlainClick(event)) {
        return;
      }
      event.preventDefault();
      this.options.open(page.pageId, { event, ...(view !== undefined && { viewId: view.viewId }) });
      this.close();
    });
    row.addEventListener('pointerenter', () => this.options.onRowActive?.(row, page, 'pointer'));
    this.entries.set(row, entry);

    return row;
  }

  private buildMore(count: number): HTMLElement {
    const more = document.createElement('div');

    more.setAttribute('role', 'menuitem');
    more.setAttribute('data-blok-page-menu-more', '');
    more.tabIndex = -1;
    more.textContent = this.options.more(count);
    more.addEventListener('click', () => this.expand());

    return more;
  }

  private expand(): void {
    const focused = this.rowElements().indexOf(document.activeElement as HTMLElement);

    this.expanded = true;
    this.render();
    if (focused !== -1) {
      this.focusRow(focused);
    }
  }

  private readonly onKeydown = (event: KeyboardEvent): void => {
    const rows = this.rowElements();
    const index = rows.indexOf(document.activeElement as HTMLElement);
    const row = rows[index];
    const entry = row === undefined ? undefined : this.entries.get(row);
    const page = entry?.page;

    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const next = index === -1 ? 0 : (index + step + rows.length) % rows.length;

        this.focusRow(next);
        break;
      }
      case 'Enter':
      case ' ':
        if (row === undefined) {
          return;
        }
        if (row.hasAttribute('data-blok-page-menu-more')) {
          this.expand();
          break;
        }
        if (page !== undefined) {
          this.options.open?.(page.pageId, { event, ...(entry?.view !== undefined && { viewId: entry.view.viewId }) });
          this.close();
        }
        break;
      case 'ArrowRight':
        if (row === undefined || page === undefined || entry?.view !== undefined || !opensSubmenu(page)) {
          return;
        }
        this.options.onRowActive?.(row, page, 'keyboard');
        break;
      case 'ArrowLeft':
        if (this.options.onBack === undefined) {
          return;
        }
        this.options.onBack();
        break;
      case 'Escape':
        this.close({ restoreFocus: true });
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  };
}
