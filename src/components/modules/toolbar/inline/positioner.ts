import {
  INLINE_TOOLBAR_COLUMN_RISE,
  INLINE_TOOLBAR_NOTION_GAP,
  INLINE_TOOLBAR_VERTICAL_MARGIN_DESKTOP,
  INLINE_TOOLBAR_VERTICAL_MARGIN_MOBILE,
} from './constants';
import type { InlinePositioningOptions } from './types';
import { visibleArea } from '../../../utils/visible-area';

/** Gap between the selected text and a tethered menu. MUST match the stem height in popover-animation.css. */
const TETHER_GAP = 11;

/** MUST match the 8px in the clamp in popover-animation.css. */
const TETHER_VIEWPORT_MARGIN = 8;

/** The card keeps this far from the window's sides. */
const VIEWPORT_MARGIN = 8;

interface TetherOptions {
  /** The toolbar wrapper; already placed by `apply`. */
  wrapper: HTMLElement;
  /** The popover root, which draws the stem. */
  root: HTMLElement;
  selectionRect: DOMRect;
  wrapperRect: DOMRect;
  /** Layout height of the menu box; a rect would be scaled by its entrance animation. */
  menuHeight: number;
}

/**
 * InlinePositioner handles positioning of the inline toolbar.
 *
 * Responsibilities:
 * - Calculate toolbar position based on selection
 * - Apply position to wrapper element
 * - Keep it inside the viewport horizontally
 */
export class InlinePositioner {
  /**
   * Margin above/below the Toolbar
   */
  private readonly toolbarVerticalMargin: number;

  private readonly isMobile: boolean;

  constructor(isMobile: boolean) {
    this.isMobile = isMobile;
    this.toolbarVerticalMargin = isMobile ? INLINE_TOOLBAR_VERTICAL_MARGIN_MOBILE : INLINE_TOOLBAR_VERTICAL_MARGIN_DESKTOP;
  }

  /**
   * Calculate and apply position to wrapper element
   * @returns which side of the selection the toolbar landed on
   */
  public apply(options: InlinePositioningOptions): 'below' | 'above' {
    const { wrapper, selectionRect, wrapperOffset, popoverWidth, popoverHeight = 0, direction = 'ltr', at, underSelection = false } = options;
    const anchor: { x: number; y: number; beside?: true } = at ?? (this.isMobile || underSelection
      ? {
        x: direction === 'rtl' ? selectionRect.right : selectionRect.x,
        y: selectionRect.bottom + this.toolbarVerticalMargin,
      }
      : this.notionAnchor(options));
    const startX = direction === 'rtl' ? anchor.x - popoverWidth : anchor.x;

    const newCoords = {
      x: startX - wrapperOffset.x,
      y: anchor.y - wrapperOffset.top,
    };

    // Constrain to the viewport, not the editor column, to preserve selection alignment.
    newCoords.x = Math.max(VIEWPORT_MARGIN, Math.min(newCoords.x + wrapperOffset.x, window.innerWidth - popoverWidth - VIEWPORT_MARGIN)) - wrapperOffset.x;

    const bottomTop = newCoords.y + wrapperOffset.top;
    // Beside the column the card never covers the range, so it only slides up to fit.
    const side = at === undefined && anchor.beside !== true && popoverHeight > 0 && bottomTop + popoverHeight > visibleArea().bottom - 8 ? 'above' : 'below';

    if (popoverHeight > 0) {
      const top = side === 'above'
        ? selectionRect.top - popoverHeight - this.toolbarVerticalMargin
        : bottomTop;

      newCoords.y = Math.max(8, Math.min(top, visibleArea().bottom - popoverHeight - 8)) - wrapperOffset.top;
    }

    wrapper.style.left = Math.floor(newCoords.x) + 'px';
    wrapper.style.top = Math.floor(newCoords.y) + 'px';

    return side;
  }

  /**
   * Notion's place for the card: 16px past the selection's end and 16px under
   * it. Across blocks, 16px past the column and 3px above the range; when the
   * window has no room there, 16px inside the column, under the range.
   * Returns the card's start corner: its left edge, or in RTL its right edge.
   */
  private notionAnchor(options: InlinePositioningOptions): { x: number; y: number; beside?: true } {
    const { selectionRect, endRect = selectionRect, column, popoverWidth, direction = 'ltr' } = options;
    const gap = INLINE_TOOLBAR_NOTION_GAP;
    const rtl = direction === 'rtl';

    if (column === null || column === undefined) {
      return { x: rtl ? endRect.left - gap : endRect.right + gap, y: endRect.bottom + gap };
    }
    const outside = rtl ? column.left - gap : column.right + gap;
    const fits = rtl
      ? outside - popoverWidth >= VIEWPORT_MARGIN
      : outside + popoverWidth <= window.innerWidth - VIEWPORT_MARGIN;

    if (fits) {
      return { x: outside, y: selectionRect.top - INLINE_TOOLBAR_COLUMN_RISE, beside: true };
    }

    return {
      x: rtl ? column.left + gap + popoverWidth : column.right - gap - popoverWidth,
      y: selectionRect.bottom + gap,
    };
  }

  /**
   * Moves an already positioned menu's origin onto the selected text: its
   * horizontal centre, a fixed gap below it, or above when there is no room.
   * popover-animation.css centres the menu on that origin and draws the stem.
   */
  public tether(options: TetherOptions): void {
    const { wrapper, root, selectionRect, wrapperRect, menuHeight } = options;
    const centre = selectionRect.left + selectionRect.width / 2;
    const fitsBelow = selectionRect.bottom + TETHER_GAP + menuHeight <= visibleArea().bottom - TETHER_VIEWPORT_MARGIN;
    const fitsAbove = selectionRect.top - TETHER_GAP - menuHeight >= TETHER_VIEWPORT_MARGIN;
    const isBelow = fitsBelow || !fitsAbove;
    const top = isBelow ? selectionRect.bottom + TETHER_GAP : selectionRect.top - TETHER_GAP;

    wrapper.style.left = `${parseFloat(wrapper.style.left) + centre - wrapperRect.left}px`;
    wrapper.style.top = `${parseFloat(wrapper.style.top) + top - wrapperRect.top}px`;

    // Viewport x of the origin: the stylesheet clamps the centred menu to the viewport with it.
    root.style.setProperty('--_blok-tether-centre-x', `${centre}px`);
    root.setAttribute('data-blok-inline-tether', isBelow ? 'below' : 'above');
  }
}
