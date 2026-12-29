/**
 * ColumnDropAnimation — Notion's motion when a drag adds a column to a row:
 * the new column is in place at its final width at once, and only the old
 * columns shrink to the new split. A new row from a plain block plays nothing,
 * and the blocks below and the ghost never animate.
 *
 * The motion registers an instant-finish handle so a new drag can flush it
 * before it starts measuring rects.
 */

export const COLUMN_DROP_ANIMATION_MS = 200;
export const COLUMN_DROP_EASING = 'cubic-bezier(0.2, 0, 0, 1)';
/** Set on the columns row while the width interpolation runs; e2e hooks onto it. */
export const COLUMN_DROP_ANIMATING_ATTR = 'data-blok-column-drop-animating';

/** Transitionend can stall (tab hidden, interrupted property) — hard stop after this. */
const FALLBACK_TIMEOUT_MS = COLUMN_DROP_ANIMATION_MS + 150;

const prefersReducedMotion = (): boolean =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Below the project's mobile breakpoint columns stack vertically — width motion is meaningless. */
const isStackedLayout = (): boolean =>
  window.matchMedia?.('(max-width: 650px)').matches ?? false;

/** Instant-finish handles for every animation currently in flight. */
const activeFinishers = new Set<() => void>();

/**
 * Register a cleanup that runs exactly once — on the element's own
 * transitionend, on the fallback timer, or when a new drag flushes all
 * in-flight animations via {@link finishColumnDropAnimations}.
 */
const runOnce = (element: HTMLElement, cleanup: () => void): void => {
  const state = { done: false };

  const finish = (): void => {
    if (state.done) {
      return;
    }

    state.done = true;
    clearTimeout(timer);
    element.removeEventListener('transitionend', onTransitionEnd);
    activeFinishers.delete(finish);
    cleanup();
  };

  // Children may run their own transitions (e.g. embed alignment slides);
  // only the element's own transition may complete this animation.
  const onTransitionEnd = (event: Event): void => {
    if (event.target === element) {
      finish();
    }
  };

  const timer = setTimeout(finish, FALLBACK_TIMEOUT_MS);

  element.addEventListener('transitionend', onTransitionEnd);
  activeFinishers.add(finish);
};

/** Instantly complete every in-flight column-drop animation. Call before a new drag measures rects. */
export const finishColumnDropAnimations = (): void => {
  for (const finish of [...activeFinishers]) {
    finish();
  }
};

/**
 * Shrink the old columns from their pre-drop widths to the post-drop split,
 * with the new column already at its final width. Each holder is pinned by
 * min/max-width for the motion; its inline `flex-grow` (the persisted width,
 * read back by Column.save) is never touched.
 *
 * @param params.holders - every column holder in the row, in DOM order
 * @param params.startWidths - pre-drop pixel width per holder (0 for the new column)
 * @param params.newColumnHolder - the freshly created column; it does not move
 */
export const animateColumnWidths = (params: {
  holders: HTMLElement[];
  startWidths: number[];
  newColumnHolder?: HTMLElement | null;
}): void => {
  const { holders, startWidths, newColumnHolder } = params;
  const widthSum = startWidths.reduce((sum, width) => sum + width, 0);

  if (
    holders.length !== startWidths.length ||
    holders.length === 0 ||
    widthSum <= 0 ||
    prefersReducedMotion() ||
    isStackedLayout()
  ) {
    return;
  }

  const finalWidths = holders.map(holder => holder.getBoundingClientRect().width);
  const container = holders[0].parentElement;

  // The old columns start wider than they end, so the row briefly overflows.
  // Pin its settled height and clip it, so nothing below moves. On one line: a
  // row that wraps would drop its last column under the first.
  const settledHeight = container?.getBoundingClientRect().height ?? 0;

  if (container !== null && container !== undefined && settledHeight > 0) {
    container.style.height = `${settledHeight}px`;
    container.style.overflow = 'hidden';
  }

  container?.style.setProperty('flex-wrap', 'nowrap');

  holders.forEach((holder, index) => {
    const el = holder;
    const start = holder === newColumnHolder ? finalWidths[index] : startWidths[index];

    el.style.minWidth = `${start}px`;
    el.style.maxWidth = `${start}px`;
  });

  // Force a reflow so the pinned widths become the transition's start keyframe.
  holders[0].offsetWidth;

  holders.forEach((holder, index) => {
    const el = holder;

    if (holder !== newColumnHolder) {
      el.style.transition = `min-width ${COLUMN_DROP_ANIMATION_MS}ms ${COLUMN_DROP_EASING}, max-width ${COLUMN_DROP_ANIMATION_MS}ms ${COLUMN_DROP_EASING}`;
    }
    el.style.minWidth = `${finalWidths[index]}px`;
    el.style.maxWidth = `${finalWidths[index]}px`;
  });

  container?.setAttribute(COLUMN_DROP_ANIMATING_ATTR, '');

  const moving = holders.find(holder => holder !== newColumnHolder) ?? holders[0];

  runOnce(moving, () => {
    holders.forEach((holder) => {
      holder.style.removeProperty('transition');
      holder.style.removeProperty('min-width');
      holder.style.removeProperty('max-width');
    });
    container?.style.removeProperty('height');
    container?.style.removeProperty('overflow');
    container?.style.removeProperty('flex-wrap');
    container?.removeAttribute(COLUMN_DROP_ANIMATING_ATTR);
  });
};
