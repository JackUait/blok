import type { TextDirection } from '../portal-direction';

/**
 * Input for popover position resolution.
 * All rects/sizes are in viewport coordinates unless noted.
 */
export interface PositionInput {
  /** Bounding rect of the anchor element (trigger or popover container) */
  anchor: DOMRect;
  /** Measured popover dimensions */
  popoverSize: { width: number; height: number };
  /** Bounding rect of the scope element that constrains the popover */
  scopeBounds: DOMRect;
  /** Viewport dimensions */
  viewportSize: { width: number; height: number };
  /** Current scroll offset */
  scrollOffset: { x: number; y: number };
  /** Gap between anchor and popover edge (default 8) */
  offset?: number;
  /** Element rect whose start edge overrides the anchor's for horizontal alignment */
  leftAlignRect?: DOMRect;
  /** Below or above the anchor, with the popover's end edge on the anchor's end edge, kept inside the boundary. */
  alignEnd?: boolean;
  /** Below or above the anchor, centred on it, kept inside the boundary. Wins over `alignEnd`. */
  alignCenter?: boolean;
  /**
   * Reading direction of the popover. In RTL the below/above placement aligns
   * to the anchor's right edge and flips rightward. Defaults to `ltr`.
   */
  direction?: TextDirection;
  /**
   * When true, the popover is placed to the left of the anchor (when it fully
   * fits there) and is vertically centered on the anchor, shifted up or down
   * only as far as needed to stay inside the viewport/scope.
   */
  placeLeftOfAnchor?: boolean;
  /**
   * Which side of the anchor the `placeLeftOfAnchor` placement uses.
   * Defaults to `'left'` — correct while the six-dots handle sits in the
   * editor's start gutter, with the block content to its right. With the block
   * controls docked to the opposite gutter (`config.toolbarPosition: 'right'`)
   * that geometry mirrors: the content is now LEFT of the handle, so a
   * left-side menu would cover the very block it belongs to.
   */
  asideSide?: 'left' | 'right';
  /**
   * Minimum distance (in pixels) between the popover and the viewport top/bottom
   * edges. Applied only when placeLeftOfAnchor is true. Keeps the popover
   * within the viewport — shifting it vertically when centered placement would
   * overflow either edge. Has no effect when 0. Also applies to `cover`.
   */
  viewportMargin?: number;
  /**
   * With `placeLeftOfAnchor`: when the popover does not fit on `asideSide`, it
   * stays there anyway, slid in over the anchor until it is this far from the
   * boundary, instead of falling back to below/above. Unset: it falls back.
   */
  asideStayMargin?: number;
  /**
   * With `placeLeftOfAnchor`: when the popover does not fit on `asideSide` but
   * fits on the other side, it opens there instead.
   */
  asideFlip?: boolean;
  /**
   * With `placeLeftOfAnchor`: the popover's top sits this far below the
   * anchor's top instead of being centred on it. Unset: centred.
   */
  asideTopOffset?: number;
  /**
   * When true, the popover's start corner sits on the anchor's start corner
   * and slides only as far as needed to stay inside the viewport/scope.
   */
  cover?: boolean;
  /**
   * With `cover`: how far above the anchor's top the popover's bottom sits when it opens above.
   * It opens above only when it does not fit below and does fit above. Unset: it never flips.
   */
  coverFlipOffset?: number;
  /** With `coverFlipOffset`: it opened above, so it stays there, its bottom kept, while it is open. */
  coverStayAbove?: boolean;
  /** With `cover`: the gap to the viewport's top and bottom edges. Defaults to `viewportMargin`. */
  coverVerticalMargin?: number;
}

export interface ResolvedPosition {
  /** Final top coordinate in document (scroll-adjusted) coordinates */
  top: number;
  /** Final left coordinate in document (scroll-adjusted) coordinates */
  left: number;
  /** True if popover opens above the anchor */
  openTop: boolean;
  /** True if popover opens to the left of the anchor */
  openLeft: boolean;
}

/**
 * Determines whether the popover should flip to the alternate side.
 * Returns true only when the popover fits on the alternate side but not the preferred side.
 * When neither side fits, stays on the preferred side so the popover remains adjacent
 * to the anchor instead of getting clamped to a distant boundary edge.
 */
export function shouldFlip(popoverDimension: number, spaceOnPreferred: number, spaceOnAlternate: number): boolean {
  if (popoverDimension <= spaceOnPreferred) {
    return false;
  }

  if (popoverDimension <= spaceOnAlternate) {
    return true;
  }

  return false;
}

/**
 * Pure function that resolves popover position.
 * Picks the direction with more available space when the popover doesn't fit on the preferred side.
 * Clamps to scope/viewport boundaries on both edges.
 */
export function resolvePosition(input: PositionInput): ResolvedPosition {
  const {
    anchor,
    popoverSize,
    scopeBounds,
    viewportSize,
    scrollOffset,
    offset = 8,
    leftAlignRect,
    alignEnd = false,
    alignCenter = false,
    placeLeftOfAnchor = false,
    asideSide = 'left',
    viewportMargin = 0,
    asideStayMargin,
    asideFlip = false,
    asideTopOffset,
    direction = 'ltr',
    cover = false,
    coverFlipOffset,
    coverStayAbove = false,
    coverVerticalMargin = viewportMargin,
  } = input;

  const boundaryBottom = Math.min(viewportSize.height, scopeBounds.bottom);
  const boundaryTop = Math.max(0, scopeBounds.top);
  const boundaryRight = Math.min(viewportSize.width, scopeBounds.right);
  const boundaryLeft = Math.max(0, scopeBounds.left);
  const scopeTopInDocCoords = scopeBounds.top + scrollOffset.y;

  // Placement mode: beside the anchor, vertically centered on the anchor
  // (the six-dots handle), shifted up/down only as far as needed to stay
  // inside the viewport/scope. `asideSide` names the side, mirroring with the
  // gutter the handle lives in. Used only when the popover fully fits there: a
  // clamped partial fit would slide the menu over its own trigger (the
  // six-dots handle must stay visible), and the anchor's other side is the
  // block content. When it does not fit, fall through to the standard
  // below/above placement — the handle stays clear and the menu covers only
  // content below, matching the context-menu behavior.
  const spaceOnRight = boundaryRight - anchor.right - offset;
  const spaceOnLeft = anchor.left - offset - boundaryLeft;
  const flipAside = asideFlip && (asideSide === 'right'
    ? shouldFlip(popoverSize.width, spaceOnRight, spaceOnLeft)
    : shouldFlip(popoverSize.width, spaceOnLeft, spaceOnRight));
  const asideOnRight = (asideSide === 'right') !== flipAside;
  const asideSpace = asideOnRight ? spaceOnRight : spaceOnLeft;

  if (placeLeftOfAnchor && (popoverSize.width <= asideSpace || asideStayMargin !== undefined)) {
    const anchorCenterInDocCoords = (anchor.top + anchor.bottom) / 2 + scrollOffset.y;
    const scopeBottomInDocCoords = scopeBounds.bottom + scrollOffset.y;
    // The viewport margin is an unconditional aesthetic gap: the menu must
    // never touch the screen border, even when the anchor itself sits at the
    // very edge. Callers keep the margin small (see BlockSettings) so the
    // 24px-tall handle still overlaps the menu's span in that extreme — a
    // large margin here would visibly detach the menu from its handle.
    const viewportTopFloor = scrollOffset.y + viewportMargin;
    const viewportBottomCeiling = scrollOffset.y + viewportSize.height - viewportMargin;

    const topFloor = Math.max(scopeTopInDocCoords, viewportTopFloor);
    const bottomCeiling = Math.min(scopeBottomInDocCoords, viewportBottomCeiling);
    const maxTop = bottomCeiling - popoverSize.height;
    // Centered on the anchor; when precise centering would overflow the
    // top/bottom boundary, shift vertically just enough to fit. When the
    // popover is taller than the available window, pin it to the top floor.
    const desiredTop = asideTopOffset === undefined
      ? anchorCenterInDocCoords - popoverSize.height / 2
      : anchor.top + asideTopOffset + scrollOffset.y;
    const top = maxTop < topFloor
      ? topFloor
      : Math.max(topFloor, Math.min(desiredTop, maxTop));

    // The menu sits on `asideSide` of the anchor, clamped to that boundary when
    // it does not fully fit. Never flip to the opposite side: the block content
    // always lies there, so flipping would cover the very content the menu
    // belongs to, while clamping merely compresses the gap between menu and
    // anchor. Only `asideFlip` opts in, for a submenu whose other side is free.
    const rawLeft = asideOnRight
      ? anchor.right + offset + scrollOffset.x
      : anchor.left - offset - popoverSize.width + scrollOffset.x;
    const edgeGap = asideStayMargin ?? 0;
    const left = asideOnRight
      ? Math.min(boundaryRight - edgeGap + scrollOffset.x - popoverSize.width, rawLeft)
      : Math.max(boundaryLeft + edgeGap + scrollOffset.x, rawLeft);

    return { top, left, openTop: false, openLeft: !asideOnRight };
  }

  if (cover) {
    const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(value, max));
    // `alignEnd` puts the end edge on the anchor's end edge instead of the start edges together.
    // The side it grows towards, which also sets the motion's transform-origin corner.
    const growsLeft = (direction === 'rtl') !== alignEnd;
    const start = growsLeft ? anchor.right - popoverSize.width : anchor.left;
    const left = clamp(start, boundaryLeft + viewportMargin, boundaryRight - viewportMargin - popoverSize.width);
    const aboveBottom = coverFlipOffset === undefined ? undefined : anchor.top - coverFlipOffset;
    const fitsBelow = anchor.top + popoverSize.height <= boundaryBottom - coverVerticalMargin;
    const fitsAbove = aboveBottom !== undefined && aboveBottom - popoverSize.height >= boundaryTop + coverVerticalMargin;

    if (aboveBottom !== undefined && (coverStayAbove || (!fitsBelow && fitsAbove))) {
      const top = Math.max(boundaryTop + coverVerticalMargin, aboveBottom - popoverSize.height);

      return { top: top + scrollOffset.y, left: left + scrollOffset.x, openTop: true, openLeft: growsLeft };
    }
    const top = clamp(anchor.top, boundaryTop + coverVerticalMargin, boundaryBottom - coverVerticalMargin - popoverSize.height);

    return { top: top + scrollOffset.y, left: left + scrollOffset.x, openTop: false, openLeft: growsLeft };
  }

  // --- Vertical ---
  const spaceBelow = boundaryBottom - anchor.bottom - offset;
  const spaceAbove = anchor.top - offset - boundaryTop;

  const openTop = shouldFlip(popoverSize.height, spaceBelow, spaceAbove);

  const rawTop = openTop
    ? anchor.top - offset - popoverSize.height + scrollOffset.y
    : anchor.bottom + offset + scrollOffset.y;

  // Clamp: ensure popover doesn't overflow above top boundary.
  // Use the scope's top in document coords (scopeBounds.top + scrollOffset.y) rather
  // than the viewport-clamped boundaryTop, so the clamp is correct when the page is
  // scrolled (boundaryTop is viewport-relative; adding scrollOffset converts it to
  // document coords but discards any negative scope top that was clamped to 0).
  const top = rawTop < scopeTopInDocCoords
    ? scopeTopInDocCoords
    : rawTop;

  // --- Horizontal ---
  const minLeft = boundaryLeft + scrollOffset.x;
  const maxRight = boundaryRight + scrollOffset.x;

  if (alignCenter) {
    const centred = (anchor.left + anchor.right) / 2 - popoverSize.width / 2 + scrollOffset.x;

    return { top, left: Math.max(minLeft, Math.min(centred, maxRight - popoverSize.width)), openTop, openLeft: false };
  }

  if (alignEnd) {
    const end = direction === 'rtl' ? anchor.left : anchor.right - popoverSize.width;

    return { top, left: Math.max(minLeft, Math.min(end + scrollOffset.x, maxRight - popoverSize.width)), openTop, openLeft: direction === 'ltr' };
  }

  if (direction === 'rtl') {
    const alignRight = (leftAlignRect?.right ?? anchor.right) + scrollOffset.x;
    const alignLeft = anchor.left + scrollOffset.x;
    const openRight = shouldFlip(popoverSize.width, alignRight - minLeft, maxRight - alignLeft);
    const rawLeft = openRight
      ? Math.min(maxRight - popoverSize.width, alignLeft)
      : alignRight - popoverSize.width;
    // Mirror of the LTR clamp: keep the start (right) edge inside the boundary.
    const left = rawLeft < minLeft
      ? Math.min(minLeft, maxRight - popoverSize.width)
      : rawLeft;

    return { top, left, openTop, openLeft: !openRight };
  }

  const alignLeft = (leftAlignRect?.left ?? anchor.left) + scrollOffset.x;
  const alignRight = anchor.right + scrollOffset.x;

  const spaceRight = maxRight - alignLeft;
  const spaceLeft = alignRight - minLeft;

  const openLeft = shouldFlip(popoverSize.width, spaceRight, spaceLeft);

  const rawLeft = openLeft
    ? Math.max(minLeft, anchor.right - popoverSize.width + scrollOffset.x)
    : alignLeft;

  // Clamp: ensure popover doesn't overflow right boundary
  const left = rawLeft + popoverSize.width > maxRight
    ? Math.max(minLeft, maxRight - popoverSize.width)
    : rawLeft;

  return { top, left, openTop, openLeft };
}
