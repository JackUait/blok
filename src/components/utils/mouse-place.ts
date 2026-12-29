/**
 * Where the mouse was last seen, from one listener per document. Null until it
 * first moves: a page opened under a mouse at rest cannot ask for its place.
 */
export const mousePlace: { x: number | null; y: number | null; target: Element | null; isOnPage: boolean } = {
  x: null,
  y: null,
  /** What it was on. After a redraw this may be gone from the page. */
  target: null,
  /** False after it left the page, and while a finger is used: `x` and `y` then follow the move a browser sends for a tap. */
  isOnPage: false,
};

const INSTALLED_KEY = '__blokPopoverPointerTracker__';

if (typeof document !== 'undefined' && !(document as unknown as Record<string, unknown>)[INSTALLED_KEY]) {
  const options = { capture: true, passive: true };

  // `mousemove`, not `pointermove`: a popover compares a `mouseover` with this place, and `pointermove` comes before it.
  document.addEventListener('mousemove', ({ clientX, clientY, target }: MouseEvent) => {
    mousePlace.x = clientX;
    mousePlace.y = clientY;
    mousePlace.target = target instanceof Element ? target : null;
  }, options);
  document.addEventListener('pointermove', ({ pointerType }: PointerEvent) => {
    mousePlace.isOnPage = pointerType !== 'touch';
  }, options);
  document.addEventListener('pointerdown', ({ pointerType }: PointerEvent) => {
    mousePlace.isOnPage = pointerType !== 'touch';
  }, options);
  document.documentElement.addEventListener('mouseleave', () => {
    mousePlace.isOnPage = false;
  });
  (document as unknown as Record<string, unknown>)[INSTALLED_KEY] = true;
}
