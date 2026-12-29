/**
 * What the browser already found under the pointer for a mouse event: its
 * target. `elementFromPoint` would search the whole page for it a second time.
 *
 * Null when the target may be something else, so ask the browser: an event from
 * outside `root` (also past the window's edge or through a shadow root), or a
 * target whose box does not hold the pointer (a scroller that captured the mouse).
 * @param event - the mouse event, before anything is written
 * @param root - the part of the page to trust the target in
 */
export const eventHit = ({ target, clientX, clientY }: MouseEvent, root: Element): Element | null => {
  if (!(target instanceof Element) || !root.contains(target)) {
    return null;
  }

  const { left, right, top, bottom } = target.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const isInBox = clientX >= left && clientX < right && clientY >= top && clientY < bottom;
  const isInWindow = clientX >= 0 && clientX < clientWidth && clientY >= 0 && clientY < clientHeight;

  return isInBox && isInWindow ? target : null;
};
