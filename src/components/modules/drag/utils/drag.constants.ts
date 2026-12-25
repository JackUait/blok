/**
 * Configuration constants for drag operations
 */

export const DRAG_CONFIG = {
  /** A drag starts once the pointer is MORE than this far from the press (Notion: > 6). */
  dragThreshold: 6,
  /** Auto-scroll configuration */
  autoScrollZone: 50,
  autoScrollSpeed: 10,
  /** Throttle delay for drop position announcements (ms) */
  announcementThrottleMs: 300,
  /** Horizontal distance to the left of blocks where drop is still valid */
  leftDropZone: 50,
  /** An empty toggle takes a drop into itself in this central fraction of its title's height. */
  sideBandRatio: 0.6,
  /** Notion's block box is the content box plus this much on each side; its zones are measured from it. */
  blockBoxOutset: 6,
  /**
   * Notion's line band reaches this far out of a block box's inline start; further
   * out is its side zone. Its code says 30 from the block's left; its walks flip
   * 25-28px out of the box (beside a paragraph, a callout child, a column).
   */
  sideLineReach: 27,
  /**
   * Notion's child slot under a list row with no list row below sits this far
   * above the root line on the block's bottom edge, so the two never stack.
   */
  childSlotRise: 6,
  /**
   * Notion keeps this much of a top-level block under its last nested row, so at
   * the end of a top-level block every nested line sits this far over the root line.
   */
  topLevelTail: 1,
  /**
   * Beside a container's children, Notion's side bar starts this far out of the
   * outermost container's block box (r7 1px walk: bar to 31 out, line from 30).
   */
  containerSideReach: 30,
  /** Notion's code: a line takes a pointer from this far left of its start. */
  lineBandReach: 30,
  /**
   * Notion r10/r10b: in the gutter beside a container the line above it holds
   * while the pointer is less than this far under the holder's top. A fixed
   * offset: holders 202-466px tall, moved, or at another viewport all gave 126.
   */
  gutterAboveReach: 126,
  /** Notion r10/r10b: in the gutter the holder's last px drop after the container. */
  gutterAfterBand: 25,
  /**
   * Notion r10c: in the gutter the line under the block after a container shows
   * only while that block is at most this tall. A fit: 13px and 40px blocks
   * showed it, 64px and 79px did not; the cutoff between is not measured.
   */
  gutterNextMaxHeight: 40,
  /**
   * r10b's smallest container. From this height the line above a child holds to
   * 60% of it (r10 x 260), and a callout's or quote's inline end takes the gutter
   * zones. Shorter ones are not measured there and keep the older zones.
   */
  gutterTallHolder: 202,
  /** Notion's side zone reaches this far out from a block's edge. */
  sideReach: 200,
  /** Notion's "above the first block" zone reaches this far above it. */
  aboveFirstReach: 125,
  /**
   * Notion's onto zone starts past this far under the block box's top and ends
   * this far over its bottom. Its walks put the edges 7.8-9.8 and 5.2-7.2px in
   * on the core page, 8-10 and 6-8 on the containers page.
   */
  ontoTopBand: 9,
  ontoBottomBand: 7,
  /**
   * A page block's drop into its page starts sooner: past 7px under its top.
   * Notion's 1px walk (r12, holder at 637.59, whole-px mousemove y) is into from
   * 645 and not at 644, so the band is 6.41-7.41 there.
   */
  pageOntoTopBand: 7,
  /** Notion: a block taller than this keeps its bottom line for the edge band only. */
  tallBlock: 50,
  tallBlockEdgeBand: 25,
  /**
   * Notion r12 fit: a tall block's side band starts this far past its middle
   * (P5, P8 and both code blocks, within 1px). A picture's starts at
   * `aboveFirstReach` instead.
   */
  tallBandPastMiddle: 20,
  /**
   * Notion r12: mid-width on a picture's band nothing shows until this close to
   * its bottom, then the line under the next block. Fitted on Notion's holder
   * (bottom 1203.5, whole-px y: 1118 nothing, 1119 the line), so 85, not 84.
   */
  pictureNextLineReach: 85,
  /** Notion: the last px of an open toggle heading drop after it (117 of 119, 145 of 147.2, 136 of 138). */
  toggleHeadingAfterBand: 3,
  /** Notion: the last px of an open empty toggle's box drop after it (21 of its 75px box). */
  emptyToggleAfterBand: 21,
  /**
   * Notion: a callout's last px drop after it (its card pads its children).
   * Its 2px walk shows the root line at 71.8 of 82 and its zone engine only flips late, so the band is over 10.2.
   */
  framedAfterBand: 11,
  /** Notion: a callout's first child block starts this far into its title row; above it the drop goes before the callout. */
  calloutTitleTopBand: 10,
  /** Notion: the last px of a column row drop after the whole row. */
  columnRowBottomBand: 12,
  /**
   * Horizontal distance (px) the pointer must travel from the drag start before
   * a side-drop (new column) can fire. Hand wobble on a straight vertical drag
   * stays under it. Keep it below 18px: that is the move from the handle to a
   * root block's left content edge + 4px, the shortest deliberate left drop.
   */
  sideDropMinDisplacement: 12,
} as const;

/**
 * Styles for the drag preview element
 */
export const PREVIEW_STYLES = {
  base: 'fixed pointer-events-none z-10000 opacity-40 transition-none',
  content: 'relative mx-auto max-w-blok-content',
} as const;

/**
 * Checks if the mouse has moved past the threshold to start a drag operation
 * @param startX - Starting X position
 * @param startY - Starting Y position
 * @param currentX - Current X position
 * @param currentY - Current Y position
 * @param threshold - Minimum distance to pass (defaults to DRAG_CONFIG.dragThreshold)
 * @returns true if the drag threshold has been passed
 */
export const hasPassedThreshold = (
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  threshold: number = DRAG_CONFIG.dragThreshold
): boolean => {
  const dx = currentX - startX;
  const dy = currentY - startY;
  const distance = Math.sqrt(dx * dx + dy * dy);

  return distance > threshold;
};
