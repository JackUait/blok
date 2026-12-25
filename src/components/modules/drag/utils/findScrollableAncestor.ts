interface ScrollerOptions {
  /** Look at the page itself too, for a host whose body is the scrolling box. */
  page?: boolean;
  /** Take a fixed box, like a full-screen dialog, before it overflows: it scrolls the moment its content outgrows it. */
  fixed?: boolean;
}

/**
 * The nearest ancestor that scrolls. For everything that scrolls to a block or along with a drag.
 * @param element - where to start; the element itself is not looked at
 * @param axis - the scroll direction to look for
 * @param options - which boxes count besides one that overflows now
 * @returns the box, or null when the window scrolls
 */
export const findScrollableAncestor = (
  element: Element | null,
  axis: 'x' | 'y' = 'y',
  options: ScrollerOptions = {}
): HTMLElement | null => {
  const parent = element?.parentElement ?? null;
  const isPage = element === document.body || parent === document.body || parent === document.documentElement;

  if (parent === null || (isPage && options.page !== true)) {
    return null;
  }

  const style = window.getComputedStyle(parent);
  const overflow = axis === 'y' ? style.overflowY : style.overflowX;
  // Older browsers still report the retired `overlay`.
  const isScrollable = overflow === 'auto' || overflow === 'scroll' || overflow === 'overlay';
  const canScroll = axis === 'y' ? parent.scrollHeight > parent.clientHeight : parent.scrollWidth > parent.clientWidth;

  if (isScrollable && (canScroll || (options.fixed === true && style.position === 'fixed'))) {
    return parent;
  }

  return findScrollableAncestor(parent, axis, options);
};
