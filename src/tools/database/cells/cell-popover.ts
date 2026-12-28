import { PopoverDesktop, PopoverSheet } from '../../../components/utils/popover';
import { markSheetCards } from '../../../components/utils/popover/sheet-form';
import type { SheetHead } from '../../../components/utils/popover/popover-sheet';
import { DATA_ATTR } from '../../../components/constants/data-attributes';
import { isMobileScreen } from '../../../components/utils/browser';
import type { PopoverDesktopParams } from '../../../components/utils/popover/popover-desktop';
import { PopoverItemType } from '../../../components/utils/popover/components/popover-item';
import { PopoverEvent } from '../../../../types/utils/popover/popover-event';
import type { PopoverParams } from '../../../../types/utils/popover/popover';

export interface CellPopoverOptions {
  anchor: HTMLElement;
  content: HTMLElement;
  minWidth?: string;
  /** A set width, from the menu width table; `minWidth` is ignored then. */
  width?: string;
  /** Open over the anchor instead of below it (see CellEditorContext.coverCell). */
  cover?: boolean | 'value';
  /** With `cover: true`, open under the anchor instead of over it, still kept inside the window. */
  below?: boolean;
  /**
   * Dock at the window's end edge, top level with the anchor, like Notion's view settings (research/26 §1a).
   * `'page'`: a full-page database's side panel, from under `dockRow` to the window bottom (research/35 §2.3).
   */
  docked?: boolean | 'page';
  /** With `docked: true`: opens this far under the anchor instead of level with its top. */
  dockGap?: number;
  /** With `docked: 'page'`: the toolbar row the panel starts under. */
  dockRow?: HTMLElement;
  /** A menu-like panel (DatabasePanel), not a cell editor: Notion's menu corner (database.css). */
  panel?: boolean;
  /** One more popover class, for CSS that sizes one surface. */
  surfaceClass?: string;
  /** Space under the anchor, PANEL_GAP when unset. */
  gap?: number;
  /** Opens beside the anchor instead: this far right of it, top level with it. */
  beside?: number;
  /** With `beside`: the element it sits beside, when not the anchor. */
  besideOf?: HTMLElement;
  /** With `beside`: the popover's width. It opens on the left, `beside` from it, when only the left has room. */
  besideFlipWidth?: number;
  /** Opens on this side of the anchor, `gap` from it, vertically centred on it. `flip`: the other side when this one has no room. */
  aside?: { side: 'left' | 'right'; gap: number; flip?: boolean };
  /** Opens above the anchor, `gap` over it, when it fits there and not below. */
  flip?: boolean;
  /** With `flip`: the space over the anchor when above, when it is not `gap`. */
  flipGap?: number;
  /** Moves the box this far along x from the anchor's left. */
  shiftX?: number;
  /**
   * The anchor is a zero-size point: the top-left on it, or above it, its bottom there, when only that fits.
   * No entrance motion (database.css).
   */
  point?: boolean;
  /** The gap to the window's top and bottom, when it is not the usual 12. */
  verticalMargin?: number;
  /** Under the anchor, its end edge on the anchor's end edge. */
  alignEnd?: boolean;
  /** Below the anchor or docked: what the popover follows on scroll, when the anchor may be redrawn away while open. */
  positionContext?: HTMLElement;
  /** Focus may sit here, outside the popover, without closing it. */
  focusHost?: HTMLElement;
  /** On a phone the editor is a sheet with this name. Without it, it stays over its cell. */
  sheet?: { title: string; close: string; full?: boolean };
  /** Escape pressed while open. The owner decides: close, or step back a panel. */
  onEscape: () => void;
  /** The popover closed itself: an outside press, or focus moved away. */
  onDismiss: () => void;
}

/** The rows that stand in cards on a sheet. */
const SHEET_ROWS = [
  'panel-row', 'panel-list-item', 'select-option', 'select-create', 'person-option', 'relation-option', 'file-row', 'files-upload',
  'date-end-toggle', 'date-time-toggle', 'date-remind', 'date-setting', 'date-remind-option', 'date-setting-option', 'date-clear',
].map((name) => `[data-blok-database-${name}]`).join(', ');
/** Lines of buttons side by side, which are rows elsewhere. */
const SHEET_LINES = '[data-blok-database-filter-rule], [data-blok-database-sort-row], [data-blok-database-panel-list-item]';
const SHEET_ROW_ICONS = '[data-blok-database-panel-icon], [data-blok-database-select-option-handle], [data-blok-database-panel-handle], [data-blok-database-checkbox]';

/** Styles the box: radius, shadow and padding live in database.css. */
const CELL_EDITOR_CLASS = 'blok-database-cell-editor';
/** The row page's look on top of it (database.css). */
const VALUE_EDITOR_CLASS = 'blok-database-value-editor';
/** research/08 Motion: a table cell editor mounts at its final size, with no fade (database.css). */
const TABLE_EDITOR_CLASS = 'blok-database-table-cell-editor';
/** notion-motion.md Round 67 §3: an editor at a right-click point (database.css). */
const POINT_EDITOR_CLASS = 'blok-database-point-editor';
/** On the anchor while its editor is open. */
const EDITOR_OPEN_ATTR = 'data-blok-database-editor-open';
/** On a table cell while its editor lies over it; its ring hides (database.css). */
const COVERED_ATTR = 'data-blok-database-cell-covered';

/**
 * research/22 §4: the box's corner sits 1px past the cell's, so its 1px ring
 * lands on the cell border. A box that does not fit slides and stops 12px from
 * the viewport edge.
 */
const COVER_OUTSET = 1;
const COVER_VIEWPORT_MARGIN = 12;

const coverPlacement = (anchor: HTMLElement, value: boolean, below: boolean): Pick<PopoverParams, 'cover' | 'viewportMargin'> & { position: DOMRect; positionContext: HTMLElement } => {
  const cell = anchor.getBoundingClientRect();
  // notion-spec §7: a row page value has no border to land on, so the box keeps its top.
  const top = value ? 0 : COVER_OUTSET;
  // notion-spec-2 §19.9: the box's top sits 1px over the cell's bottom line.
  const y = below ? cell.bottom - COVER_OUTSET : cell.y - top;

  return {
    cover: true,
    viewportMargin: COVER_VIEWPORT_MARGIN,
    position: new DOMRect(
      cell.x - COVER_OUTSET,
      y,
      cell.width + 2 * COVER_OUTSET,
      cell.height + 2 * top
    ),
    positionContext: anchor,
  };
};

/** The usual gap under a trigger (PopoverDesktop's default offset). */
const PANEL_GAP = 8;

/**
 * Under the anchor, as a trigger menu opens, but through the cover clamp: a
 * panel that would run past the window slides up to stay inside it, as view
 * settings does (side-by-side-v1.md "Filter / Sort popovers").
 */
const fitPlacement = (anchor: HTMLElement, gap = PANEL_GAP, flip = false, verticalMargin?: number, context = anchor, flipGap = gap, shiftX = 0): Pick<PopoverDesktopParams, 'cover' | 'viewportMargin' | 'coverFlipOffset' | 'coverVerticalMargin'> & { position: DOMRect; positionContext: HTMLElement } => {
  const rect = anchor.getBoundingClientRect();

  return {
    cover: true,
    viewportMargin: COVER_VIEWPORT_MARGIN,
    position: new DOMRect(rect.x + shiftX, rect.bottom + gap, rect.width, 0),
    positionContext: context,
    // Above, its bottom sits `flipGap` over the anchor's top (r21-cc-date-val.raw, r21-cc-add3.raw).
    ...(flip ? { coverFlipOffset: rect.height + gap + flipGap } : {}),
    ...(verticalMargin !== undefined ? { coverVerticalMargin: verticalMargin } : {}),
  };
};

/** Beside the anchor, top level with it, through the same clamp (notion-motion.md Round 18 §2, the rule ⋯ menu). */
const besidePlacement = (anchor: HTMLElement, gap: number, flipWidth?: number): Pick<PopoverParams, 'cover' | 'viewportMargin'> & { position: DOMRect; positionContext: HTMLElement } => {
  const rect = anchor.getBoundingClientRect();
  const right = rect.right + gap;
  const left = rect.left - gap - (flipWidth ?? 0);
  // notion-motion.md Round 33 §1 (r33-form-move-w1000.raw): a form's Question options panel.
  const flip = flipWidth !== undefined && right + flipWidth > window.innerWidth - COVER_VIEWPORT_MARGIN && left >= COVER_VIEWPORT_MARGIN;

  return {
    cover: true,
    viewportMargin: COVER_VIEWPORT_MARGIN,
    position: new DOMRect(flip ? left : right, rect.top, 0, 0),
    positionContext: anchor,
  };
};

/** Beside the anchor and centred on it, as a menu's submenu flyout (notion-motion.md Round 32 §1). */
const asidePlacement = (aside: { side: 'left' | 'right'; gap: number; flip?: boolean }): Pick<PopoverDesktopParams, 'placeLeftOfAnchor' | 'asideSide' | 'offset' | 'viewportMargin' | 'asideFlip'> => ({
  placeLeftOfAnchor: true,
  asideSide: aside.side,
  offset: aside.gap,
  viewportMargin: COVER_VIEWPORT_MARGIN,
  ...(aside.flip === true ? { asideFlip: true } : {}),
});

/**
 * An editor's min-width: the cell's width, never under `floor`. Over a row
 * page value the box starts 1px left and still ends on the value's right edge.
 */
export const coverMinWidth = (anchor: HTMLElement, cover: boolean | 'value' | undefined, floor: number): string => {
  const width = anchor.getBoundingClientRect().width + (cover === 'value' ? COVER_OUTSET : 0);

  return `${Math.max(width, floor)}px`;
};

/** A title's editor narrower than this is too small to type in: it covers OPEN instead. */
const TITLE_MIN_WIDTH = 120;

/** Without hover OPEN always stands at the end of a title cell. The editor ends before it, so one tap still opens the row. A set width: a field's own width would stretch the box over OPEN. */
export const coverTitleWidth = (anchor: HTMLElement, cover: boolean | 'value' | undefined, floor: number): Pick<CellPopoverOptions, 'width' | 'minWidth'> => {
  const touch = typeof window.matchMedia === 'function' && window.matchMedia('(hover: none)').matches;
  const open = touch && cover === true ? anchor.querySelector('[data-blok-database-table-open]') : null;
  const free = open === null ? 0 : anchor.getBoundingClientRect().width - open.getBoundingClientRect().width;

  return free >= TITLE_MIN_WIDTH ? { width: `${free}px` } : { minWidth: coverMinWidth(anchor, cover, floor) };
};

/**
 * notion-motion.md Round 35: a table cell editor reaches from 1px over the
 * cell down to its bottom line (240x80 on a 79px row), so it is never shorter.
 */
export const coverMinHeight = (anchor: HTMLElement): string => `${anchor.getBoundingClientRect().height + COVER_OUTSET}px`;

/** research/26 §1a: the panel ends at x 1500 of a 1512 window. */
const DOCK_VIEWPORT_MARGIN = 12;
const DOCKED_CLASS = 'blok-database-docked-panel';
const DOCKED_PAGE_CLASS = 'blok-database-docked-page';
const PANEL_CLASS = 'blok-database-panel';

/**
 * Cover placement from a zero-size rect past the window's end: the clamp
 * pulls the box back in, so it hugs that edge and slides up only to fit.
 */
const dockPlacement = (anchor: HTMLElement, top: number, margin: number, context = anchor): Pick<PopoverParams, 'cover' | 'viewportMargin'> & { position: DOMRect; positionContext: HTMLElement } => {
  const rtl = getComputedStyle(anchor).direction === 'rtl';

  return {
    cover: true,
    viewportMargin: margin,
    position: new DOMRect(rtl ? 0 : window.innerWidth, top, 0, 0),
    positionContext: context,
  };
};

/**
 * The popover every cell editor sits in. One Html item, no flipper: each
 * editor owns its own keys under `data-blok-keyboard-owner`.
 */
export class CellPopover {
  private popover: PopoverDesktop | null = null;
  private readonly options: CellPopoverOptions;
  /** A surface opened from the editor owns focus, presses and Escape. */
  private held = false;

  /** The editor opens from the bottom of a phone. */
  readonly isSheet: boolean;

  constructor(options: CellPopoverOptions) {
    this.isSheet = options.sheet !== undefined && isMobileScreen();
    this.options = options;
    options.content.setAttribute('data-blok-database-cell-editor', '');
    options.content.setAttribute('data-blok-keyboard-owner', '');
  }

  get isOpen(): boolean {
    return this.popover !== null;
  }

  show(): void {
    const { anchor, cover, docked, panel } = this.options;
    const base: PopoverParams = {
      items: [{ type: PopoverItemType.Html, element: this.options.content }],
      trigger: anchor,
      flippable: false,
      width: this.options.width ?? 'auto',
      autoFocusFirstItem: false,
      // Fades out like the database menus; an editor with no motion (database.css) still goes at once.
      animateClose: true,
      class: [CELL_EDITOR_CLASS, ...(panel === true ? [PANEL_CLASS] : []), ...(docked !== undefined && docked !== false ? [DOCKED_CLASS] : []), ...(docked === 'page' ? [DOCKED_PAGE_CLASS] : []), ...(cover === 'value' ? [VALUE_EDITOR_CLASS] : []), ...(cover === true ? [TABLE_EDITOR_CLASS] : []), ...(this.options.point === true ? [POINT_EDITOR_CLASS] : []), ...(this.options.surfaceClass !== undefined ? [this.options.surfaceClass] : [])].join(' '),
      ...(this.options.minWidth !== undefined && this.options.width === undefined ? { minWidth: this.options.minWidth } : {}),
    };

    if (this.options.sheet !== undefined && this.isSheet) {
      const { minWidth: _minWidth, ...rest } = base;
      const sheet = new PopoverSheet({ ...rest, width: '100%', cover: true, position: anchor.getBoundingClientRect(), positionContext: anchor }, this.options.sheet.full === true);

      sheet.setHead(this.named(this.head ?? this.options.sheet));
      this.cardRows();
      this.redraws.observe(this.options.content, { childList: true, subtree: true });
      this.start(sheet);

      return;
    }
    const { aside, beside, besideOf, besideFlipWidth } = this.options;
    const below = (): ReturnType<typeof fitPlacement> | ReturnType<typeof besidePlacement> => (beside !== undefined
      ? besidePlacement(besideOf ?? anchor, beside, besideFlipWidth)
      : fitPlacement(anchor, this.options.point === true ? 0 : this.options.gap, this.options.point === true || this.options.flip === true, this.options.verticalMargin, this.options.positionContext, this.options.flipGap, this.options.shiftX));
    const fit = aside !== undefined ? asidePlacement(aside) : below();
    const coverOrFit = cover === true || cover === 'value' ? coverPlacement(anchor, cover === 'value', cover === true && this.options.below === true) : fit;
    const docks = {
      page: () => dockPlacement(anchor, (this.options.dockRow ?? anchor).getBoundingClientRect().bottom, 0, this.options.positionContext),
      card: () => {
        const rect = anchor.getBoundingClientRect();

        return dockPlacement(anchor, this.options.dockGap === undefined ? rect.top : rect.bottom + this.options.dockGap, DOCK_VIEWPORT_MARGIN, this.options.positionContext);
      },
    };
    const dock = docked === 'page' ? docks.page : docks.card;
    const placement = docked === undefined || docked === false ? coverOrFit : dock();
    const popover = new PopoverDesktop({ ...base, ...placement });

    popover.alignEnd = this.options.alignEnd === true;
    this.start(popover);
  }

  /** Names the page a sheet shows. */
  setHead(head: SheetHead): void {
    this.head = head;
    if (this.popover instanceof PopoverSheet) this.popover.setHead(this.named(head));
  }

  /** A page with no title takes the name of the control that opened it. */
  private named(head: SheetHead): SheetHead {
    const { anchor } = this.options;

    return head.title === '' ? { ...head, title: anchor.getAttribute('aria-label') ?? anchor.textContent?.trim() ?? '' } : head;
  }

  private head: SheetHead | null = null;

  private start(popover: PopoverDesktop): void {
    const { anchor, cover } = this.options;

    this.popover = popover;
    // Not flippable, so this only tells the registry's focus-out check; no aria-activedescendant is written.
    if (this.options.focusHost !== undefined) popover.setActiveDescendantHost(this.options.focusHost);
    popover.on(PopoverEvent.Closed, () => {
      if (this.popover === popover) {
        this.teardown();
        // Destroying inside the popover's own Closed emit would re-enter it.
        queueMicrotask(() => popover.destroy());
        this.options.onDismiss();
      }
    });
    // Window capture runs before the popover registry's document-capture
    // Escape and before the row drawer's document Escape, so one press
    // reaches only this editor.
    window.addEventListener('keydown', this.handleEscape, true);
    // database.css hides the anchor cell's hover box while this is set.
    anchor.setAttribute(EDITOR_OPEN_ATTR, '');
    if (cover === true && this.options.below !== true && !this.isSheet) anchor.setAttribute(COVERED_ATTR, '');
    popover.show();
  }

  /**
   * Closes without calling onDismiss.
   * @param atOnce - skip the fade-out
   */
  close(atOnce = false): void {
    const popover = this.popover;

    if (popover === null) {
      return;
    }
    this.teardown();
    if (atOnce) {
      popover.closesAtOnce = true;
    }
    popover.destroy();
  }

  /**
   * Keeps the editor open under a surface it opened, such as a row peek, until
   * the release. Outside presses, focus and Escape go to that surface meanwhile.
   */
  hold(): () => void {
    const popover = this.popover;

    if (popover === null) {
      return () => undefined;
    }
    const release = popover.holdOpen();

    this.held = true;

    return () => {
      if (this.popover !== popover || !this.held) return;
      this.held = false;
      release();
    };
  }

  /** Marks the runs of rows, again after each redraw. */
  private readonly cardRows = (): void => {
    const rows = [...this.options.content.querySelectorAll(SHEET_ROWS)];
    const lists = new Set(rows.map((row) => row.parentElement));

    for (const list of lists) {
      if (list !== null && !list.matches(SHEET_LINES)) {
        markSheetCards(list.children, (part) => part.matches(SHEET_ROWS));
      }
    }
    for (const row of rows) {
      row.toggleAttribute(DATA_ATTR.popoverSheetRowPlain, row.querySelector(SHEET_ROW_ICONS) === null);
    }
  };

  private readonly redraws = new MutationObserver(this.cardRows);

  private teardown(): void {
    this.redraws.disconnect();
    this.options.anchor.removeAttribute(EDITOR_OPEN_ATTR);
    this.options.anchor.removeAttribute(COVERED_ATTR);
    this.popover = null;
    this.held = false;
    window.removeEventListener('keydown', this.handleEscape, true);
  }

  private readonly handleEscape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.isComposing || this.popover === null || this.held) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.options.onEscape();
  };
}
