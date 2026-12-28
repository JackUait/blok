import { DATA_ATTR } from '../../constants';
import type { Block } from '../../block';
import { getElementDirection } from '../../utils/direction';
import { findAllOwn } from '../../utils/own-element';
import { findScrollableAncestor } from '../drag/utils/findScrollableAncestor';

import { POSITION_TOLERANCE } from './constants';
import type { PositioningOptions, ToolbarNodes } from './types';

/** The room around a block on a phone, in viewport px. */
interface PhoneRoom {
  /** The block's content column. */
  content: DOMRect;
  /** Its lines of text, top to bottom. */
  lines: DOMRect[];
  barWidth: number;
  windowWidth: number;
  rtl: boolean;
  /** The host docks the buttons past the far edge: no use of the near margin. */
  dockedToEnd?: boolean;
}

interface PhoneDock {
  dock: 'margin' | 'line-end';
  /** Which line of text the buttons sit on. */
  line: number;
}

/** One box per line of text: marks split a line into several rects. */
const textLines = (element: Element): DOMRect[] => {
  const range = document.createRange();

  range.selectNodeContents(element);

  return [...range.getClientRects()].filter((rect) => rect.width > 0).reduce<DOMRect[]>((lines, rect) => {
    const line = lines.at(-1);

    if (line === undefined || rect.top >= line.bottom - rect.height / 2) {
      return [...lines, rect];
    }
    const left = Math.min(line.left, rect.left);
    const top = Math.min(line.top, rect.top);

    return [...lines.slice(0, -1), new DOMRect(left, top, Math.max(line.right, rect.right) - left, Math.max(line.bottom, rect.bottom) - top)];
  }, []);
};

const CONTROLS = 'a, button, input, textarea, select, [role="button"]';

/**
 * Whether the phone buttons at the end of a line would take the press of one of the block's own controls.
 * Its middle decides: a row that is one wide link is still easy to press beside them.
 */
const coversControl = (root: Element, bar: DOMRect): boolean => findAllOwn(root, CONTROLS).some((control) => {
  // A link in text that can be edited is text.
  if (control.closest('[contenteditable="true"]') !== null) {
    return false;
  }
  const rect = control.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;

  return rect.width > 0 && x > bar.left && x < bar.right && y > bar.top && y < bar.bottom;
});

/** The page above an element, up to where its scroller starts: nothing can be reached past that. */
const roomAbove = (element: HTMLElement, rect: DOMRect): number => {
  const scroller = findScrollableAncestor(element);

  return Math.max(0, scroller === null
    ? rect.top + window.scrollY
    : rect.top - scroller.getBoundingClientRect().top + scroller.scrollTop);
};

/**
 * ToolbarPositioner handles toolbar positioning calculations and movements.
 * Calculates Y position, moves toolbar, applies content offset, and repositions on block changes.
 */
export class ToolbarPositioner {
  /**
   * Last calculated toolbar Y position
   * Used to avoid unnecessary repositioning when the position hasn't changed
   */
  private lastToolbarY: number | null = null;

  /**
   * The actual element being hovered (could be a nested element like a list item)
   */
  private hoveredTarget: Element | null = null;

  /**
   * Observer that fires when the hovered block's holder changes size so the
   * toolbar can recompute Y + content offset mid-drag (e.g. image resize).
   */
  private targetResizeObserver: ResizeObserver | null = null;

  /** Where the last placement put the phone buttons; null on a wide screen. */
  private phoneDock: PhoneDock['dock'] | null = null;

  /**
   * Gets the current last toolbar Y position
   */
  public get lastY(): number | null {
    return this.lastToolbarY;
  }

  /**
   * Gets the current hovered target element
   */
  public get target(): Element | null {
    return this.hoveredTarget;
  }

  /**
   * Sets the hovered target element
   */
  public setHoveredTarget(target: Element | null): void {
    this.hoveredTarget = target;
  }

  /**
   * Resets the cached toolbar Y position
   */
  public resetCachedPosition(): void {
    this.lastToolbarY = null;
  }

  /**
   * Observe an element (e.g. the hovered block holder) and fire `onResize`
   * when its box changes. Replaces any previous observer.
   */
  public watchTargetResize(target: Element, onResize: () => void): void {
    this.stopWatchingTargetResize();
    if (typeof ResizeObserver === 'undefined') return;
    this.targetResizeObserver = new ResizeObserver(() => onResize());
    this.targetResizeObserver.observe(target);
  }

  /**
   * Stops the current resize observer, if any.
   */
  public stopWatchingTargetResize(): void {
    this.targetResizeObserver?.disconnect();
    this.targetResizeObserver = null;
  }

  /**
   * Calculates the Y position for the toolbar, centered on the first line of the block
   * @param options - Positioning options containing target block, hovered target, and mobile state
   * @param plusButton - The plus button element (used to get toolbar height)
   * @returns the Y position in pixels, or null if calculation is not possible
   */
  public calculateToolbarY(
    options: PositioningOptions,
    plusButton: HTMLElement
  ): number | null {
    const { targetBlock, hoveredTarget, isMobile } = options;

    if (!targetBlock || !plusButton) {
      return null;
    }

    const targetBlockHolder = targetBlock.holder;
    const holderRect = targetBlockHolder.getBoundingClientRect();

    /**
     * Use the hovered target element (e.g., a nested list item) if available,
     * otherwise fall back to the block's pluginsContent
     */
    const listItemElement = hoveredTarget?.closest('[role="listitem"]');
    /**
     * For list items, find the actual text content element ([contenteditable]) and use its position
     * to properly center the toolbar on the text, not on the marker which may have different font-size
     */
    const textElement = listItemElement?.querySelector('[contenteditable]:not([data-blok-mutation-free])');
    const pluginsContent = targetBlock.pluginsContent;
    /**
     * If the tool provides a toolbar anchor element, use it instead of searching
     * for a contenteditable descendant. This allows tools with deeply nested
     * editable areas (e.g., code block with a header above the code) to control
     * where the toolbar centers vertically.
     * It also beats a hovered list item with no text: a database's list rows and
     * cards are list items, and their own gutter sits where the toolbar would go.
     */
    const toolbarAnchor = !textElement
      ? targetBlock.getToolbarAnchorElement()
      : undefined;
    /**
     * If pluginsContent is a non-editable container (e.g. a toggle heading wrapper <div>),
     * use its first contenteditable descendant for accurate line-height centering.
     */
    const editableDescendant =
      !toolbarAnchor && !pluginsContent.matches('[contenteditable]')
        ? (pluginsContent.querySelector('[contenteditable]:not([data-blok-mutation-free])') ?? null)
        : null;
    const contentElement = textElement ?? toolbarAnchor ?? listItemElement ?? editableDescendant ?? pluginsContent;
    const contentRect = contentElement.getBoundingClientRect();
    const contentOffset = contentRect.top - holderRect.top;

    const contentStyle = window.getComputedStyle(contentElement);
    // A card (a rounded frame across the column) takes the handle on its top
    // row, past none of its padding, as Notion's callout and code do.
    const isCard = toolbarAnchor !== undefined && contentElement === toolbarAnchor && toolbarAnchor.hasAttribute(DATA_ATTR.frameSpans);
    // A filled block turns most of its top padding into a clear border (main.css, "Block fill").
    const contentPaddingTop = isCard ? 0 : (parseInt(contentStyle.borderTopWidth, 10) || 0) + (parseInt(contentStyle.paddingTop, 10) || 0);
    const lineHeight = parseFloat(contentStyle.lineHeight) || 24;
    const toolbarHeight = parseInt(window.getComputedStyle(plusButton).height, 10);

    // Hidden buttons have no box yet. Read as 0 wide they would seem to fit any margin, and open over a toggle's arrow.
    const buttonWidth = plusButton.offsetWidth || parseInt(window.getComputedStyle(plusButton).width, 10) || 0;
    const barWidth = buttonWidth * 2;
    const lines = isMobile ? textLines(contentElement) : [];
    const rtl = isMobile && getElementDirection(targetBlockHolder.parentElement) === 'rtl';
    const column = (targetBlockHolder.querySelector(`[${DATA_ATTR.elementContent}]`) ?? targetBlockHolder).getBoundingClientRect();
    const { dock, line } = isMobile
      ? this.dockOnPhone({
        content: column,
        lines,
        barWidth,
        windowWidth: window.innerWidth,
        rtl,
        dockedToEnd: options.dockedToEnd,
      })
      : { dock: null, line: 0 };

    this.phoneDock = dock;

    const lineShift = line === 0 ? 0 : lines[line].top - lines[0].top;
    const firstLineTop = contentOffset + contentPaddingTop + lineShift;
    const firstLineCenterY = firstLineTop + (lineHeight / 2);
    const onLine = firstLineCenterY - (toolbarHeight / 2);
    const bar = new DOMRect(rtl ? column.left : column.right - barWidth, holderRect.top + onLine, barWidth, toolbarHeight);

    // A table has its own buttons at its end and text in every cell, so there is no free spot inside it.
    if (dock === 'line-end' && (targetBlock.name === 'table' || coversControl(pluginsContent, bar))) {
      const blockRect = pluginsContent.getBoundingClientRect();

      return blockRect.top - holderRect.top - Math.min(toolbarHeight, roomAbove(targetBlockHolder, blockRect));
    }

    return onLine;
  }

  /**
   * Where the phone buttons go so that they cover no text: in the margin beside
   * the column when they fit, else at the end of a line of the block's own text
   * with free room, the first line before the last one.
   */
  public dockOnPhone(room: PhoneRoom): PhoneDock {
    const { content, lines, barWidth, windowWidth, rtl } = room;
    const margin = rtl ? windowWidth - content.right : content.left;

    if (margin >= barWidth && room.dockedToEnd !== true) {
      return { dock: 'margin', line: 0 };
    }

    const isFree = (line: DOMRect | undefined): boolean =>
      line === undefined || (rtl ? line.left - content.left : content.right - line.right) >= barWidth;
    const last = Math.max(0, lines.length - 1);

    return { dock: 'line-end', line: !isFree(lines[0]) && isFree(lines[last]) ? last : 0 };
  }

  /** On a phone with no margin the buttons lie inside the block's own column. */
  public get isInsideColumn(): boolean {
    return this.phoneDock === 'line-end';
  }

  /**
   * Moves the toolbar to the specified Y position
   * @param nodes - Toolbar nodes containing wrapper element
   * @param toolbarY - The Y position to move to
   * @returns the new Y position, or null if movement failed
   */
  public moveToY(nodes: ToolbarNodes, toolbarY: number): number | null {
    const { wrapper } = nodes;

    if (!wrapper) {
      return null;
    }

    const newToolbarY = Math.floor(toolbarY);
    this.lastToolbarY = newToolbarY;
    wrapper.style.top = `${newToolbarY}px`;

    return newToolbarY;
  }

  /**
   * Repositions the toolbar to stay centered on the first line of the current block
   * without closing/opening toolbox or block settings
   * @param nodes - Toolbar nodes
   * @param options - Positioning options
   * @param plusButton - The plus button element
   * @returns true if position changed, false otherwise
   */
  public repositionToolbar(
    nodes: ToolbarNodes,
    options: PositioningOptions,
    plusButton: HTMLElement
  ): boolean {
    const { wrapper } = nodes;

    if (!wrapper || !plusButton) {
      return false;
    }

    const calculated = this.calculateToolbarY(options, plusButton);

    if (calculated === null) {
      return false;
    }
    // Floored like moveToY: a block's space can end on half a pixel, and the toolbar
    // must land on the same spot whichever path placed it.
    const newToolbarY = Math.floor(calculated);

    /**
     * Only update the toolbar position if it has actually changed significantly.
     * This prevents unnecessary repositioning when block changes don't affect
     * the toolbar's position (e.g., toggling checkbox styles in a checklist).
     *
     * We use a tolerance to account for:
     * - Floating-point precision issues in getBoundingClientRect()
     * - Minor layout changes that don't warrant toolbar repositioning
     * - Browser rendering differences during DOM mutations
     */
    const positionChanged = this.lastToolbarY === null ||
      Math.abs(newToolbarY - this.lastToolbarY) > POSITION_TOLERANCE;

    if (positionChanged) {
      this.lastToolbarY = newToolbarY;
      wrapper.style.top = `${newToolbarY}px`;
    }

    this.applyContentOffset(nodes, options.targetBlock, options.dockedToEnd === true, options.physicallyRight === true);

    return positionChanged;
  }

  /**
   * Nudges the actions bar toward nested content (e.g. an indented list item).
   * @param nodes - Toolbar nodes
   * @param targetBlock - The block to get the content offset from
   * @param dockedToEnd - true while the actions bar is docked past the content
   *   column's far edge (`toolbarPosition: 'right'`). Content is never inset from
   *   that edge, so no nudge applies there.
   * @param physicallyRight - true while the controls sit on the content column's
   *   physical right; the block's right inset applies then, its left one otherwise
   */
  public applyContentOffset(
    nodes: ToolbarNodes,
    targetBlock: Block,
    dockedToEnd = false,
    physicallyRight = false
  ): void {
    const { actions } = nodes;

    if (!actions) {
      return;
    }

    const onPhone = this.phoneDock !== null;
    const phoneInset = this.phoneDock === 'margin' ? '100%' : '0';

    actions.style.insetInlineEnd = onPhone ? phoneInset : '';
    actions.style.paddingInlineEnd = onPhone ? '0' : '';

    if (!this.hoveredTarget || dockedToEnd || this.phoneDock === 'line-end') {
      actions.style.transform = '';

      return;
    }

    const contentOffset = targetBlock.getContentOffset(this.hoveredTarget);
    const inset = (physicallyRight ? contentOffset?.right : contentOffset?.left) ?? 0;
    const sign = physicallyRight ? -1 : 1;

    actions.style.transform = inset > 0 ? `translateX(${sign * inset}px)` : '';
  }
}
