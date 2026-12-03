import { prefersReducedMotion } from '../../components/utils/reduced-motion';
import { getElementDirection } from '../../components/utils/direction';

/** Where a pill sits, measured from the strip's inline start. */
export interface PillBox {
  start: number;
  width: number;
}

/** Which way the strip runs: along the line (tabs on top) or down the column (tabs on the side). */
export type StripAxis = 'inline' | 'block';

const ENTER_MS = 300;
// --blok-ease-popover: fast out, long settle. WAAPI cannot read a CSS var.
const EASE_SETTLE = 'cubic-bezier(0.16, 1, 0.3, 1)';

const canAnimate = (element: Element): boolean =>
  typeof (element as HTMLElement).animate === 'function' && !prefersReducedMotion();

/**
 * The pill's box from the start of its offset parent (the scroller), along
 * the strip. Uses offset metrics, so the result ignores transforms and scroll position.
 * @param pill - a tab pill inside the scroller
 * @param axis - the way the strip runs
 */
export const measurePill = (pill: HTMLElement, axis: StripAxis = 'inline'): PillBox => {
  if (axis === 'block') {
    return { start: pill.offsetTop, width: pill.offsetHeight };
  }

  const parent = pill.offsetParent instanceof HTMLElement ? pill.offsetParent : null;
  const isRtl = getElementDirection(pill) === 'rtl';
  const start = isRtl && parent !== null
    ? parent.clientWidth - (pill.offsetLeft + pill.offsetWidth)
    : pill.offsetLeft;

  return { start, width: pill.offsetWidth };
};

/**
 * Put the open tab's sheet behind a pill. The slide itself is a CSS
 * transition on the position (tabs.css), so one sheet moves and lands once.
 * @param indicator - the shared active-pill backdrop
 * @param from - its current box, or null to place it without a slide
 * @param to - the active pill's box
 * @param onSettled - runs once the position is written
 * @param axis - the way the strip runs
 */
export const moveIndicator = (
  indicator: HTMLElement,
  from: PillBox | null,
  to: PillBox,
  onSettled?: () => void,
  axis: StripAxis = 'inline'
): void => {
  const unchanged = from !== null && from.start === to.start && from.width === to.width;

  indicator.toggleAttribute('data-still', from === null || unchanged);

  // Only writes, no reads: a layout read between clearing one view's position
  // and writing the other's would start the slide from "auto", which never animates.
  const [startProperty, sizeProperty, otherStart, otherSize] = axis === 'block'
    ? ['inset-block-start', 'height', 'inset-inline-start', 'width']
    : ['inset-inline-start', 'width', 'inset-block-start', 'height'];

  indicator.style.removeProperty(otherStart);
  indicator.style.removeProperty(otherSize);
  indicator.style.setProperty(startProperty, `${to.start}px`);
  indicator.style.setProperty(sizeProperty, `${to.width}px`);
  onSettled?.();
};

// --blok-tabs-settle: lands once, never passes its place. WAAPI cannot read a CSS var.
const EASE_LAND = 'cubic-bezier(0.22, 1, 0.36, 1)';
const TURN_MS = 380;
const TURN_STAGGER_MS = 16;
const TURN_STAGGER_MAX = 8;
const SHEET_MS = 440;

/**
 * A part of the block flies from where it stood before the strip turned to
 * where it stands now.
 * @param element - the part, already in its new place
 * @param from - its box before the turn
 * @param order - its place in the line of tabs: each leaves a moment after the one before
 */
export const flyFrom = (element: HTMLElement, from: DOMRect, order = 0): void => {
  if (!canAnimate(element)) {
    return;
  }

  const to = element.getBoundingClientRect();
  const dx = from.left - to.left;
  const dy = from.top - to.top;

  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
    return;
  }

  element.animate(
    [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
    // backwards: a late tab waits at its old place, not its new one.
    { duration: TURN_MS, delay: Math.min(order, TURN_STAGGER_MAX) * TURN_STAGGER_MS, easing: EASE_LAND, fill: 'backwards' }
  );
};

/**
 * The open tab's sheet stays out of sight while the tabs travel, then comes in.
 * @param indicator - the shared active-pill backdrop
 * @param ms - the whole wait and fade
 * @param hold - the part of it spent out of sight
 */
export const revealIndicator = (indicator: HTMLElement, ms = SHEET_MS, hold = 0.6): void => {
  if (!canAnimate(indicator)) {
    return;
  }

  indicator.animate([{ opacity: 0 }, { opacity: 0, offset: hold }, { opacity: 1 }], { duration: ms, easing: 'ease' });
};

/**
 * A new pill grows out of the strip.
 * @param pill - the pill that was just added
 */
export const popInPill = (pill: HTMLElement): void => {
  if (!canAnimate(pill)) {
    return;
  }

  pill.animate(
    [
      { opacity: 0, transform: 'scale(0.6)', filter: 'blur(2px)' },
      { opacity: 1, transform: 'none', filter: 'none' },
    ],
    { duration: ENTER_MS, easing: EASE_SETTLE }
  );
};

/**
 * A pill folds away, then `done` runs. Runs `done` at once when motion is off.
 * @param pill - the pill being removed
 * @param done - called after the fold
 */
export const foldPill = (pill: HTMLElement, done: () => void): void => {
  if (!canAnimate(pill)) {
    done();

    return;
  }

  const animation = pill.animate(
    [
      { opacity: 1, width: `${pill.offsetWidth}px`, transform: 'none' },
      { opacity: 0, width: '0px', paddingInline: '0px', marginInline: '0px', transform: 'scale(0.7)' },
    ],
    { duration: 200, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }
  );

  animation.onfinish = done;
  animation.oncancel = done;
};
