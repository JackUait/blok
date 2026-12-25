import { DATA_ATTR } from '../constants/data-attributes';
import { prefersReducedMotion } from './reduced-motion';

/**
 * Longest wait for a smooth scroll to report its end. Browsers without
 * `scrollend` never report it, so the light comes on after this instead.
 */
export const SCROLL_SETTLE_MS = 700;

/**
 * How long the spotlight stays on: the flash in spotlight.css.
 */
export const SPOTLIGHT_MS = 1200;

const motion = (): ScrollBehavior => (prefersReducedMotion() ? 'instant' : 'smooth');

const isInView = (el: Element): boolean => {
  const { top, bottom } = el.getBoundingClientRect();

  return top >= 0 && bottom <= window.innerHeight;
};

const light = (target: HTMLElement): void => {
  // Removing first restarts the pulse when Show is pressed again.
  target.removeAttribute(DATA_ATTR.spotlight);
  target.offsetWidth;
  target.setAttribute(DATA_ATTR.spotlight, 'true');
  window.setTimeout(() => target.removeAttribute(DATA_ATTR.spotlight), SPOTLIGHT_MS);
};

/**
 * Brings a block's point of interest to the middle of the screen, then
 * spotlights it once the user can see it, and focuses its marked control.
 * @param holder - the block holder
 * @param fallback - lit when the tool marks no spotlight target
 */
export const revealBlock = (holder: HTMLElement, fallback: HTMLElement): void => {
  const target = holder.querySelector<HTMLElement>(`[${DATA_ATTR.spotlightTarget}]`) ?? fallback;

  target.querySelector<HTMLElement>(`[${DATA_ATTR.spotlightFocus}]`)?.focus({ preventScroll: true });

  if (isInView(target)) {
    light(target);

    return;
  }

  const state = { done: false };
  const settle = (): void => {
    if (state.done) {
      return;
    }
    state.done = true;
    window.removeEventListener('scrollend', settle);
    light(target);
  };

  window.addEventListener('scrollend', settle, { once: true });
  window.setTimeout(settle, SCROLL_SETTLE_MS);
  target.scrollIntoView({ block: 'center', behavior: motion() });
};

/**
 * Glides the window until the element's top is `topOffset` below the window's top.
 * @param element - the block holder, or a heading that a link names
 * @param topOffset - the host's `scrollToBlock.topOffset`
 */
export const jumpToTop = (element: Element, topOffset = 0): void => {
  const top = element.getBoundingClientRect().top + window.scrollY - topOffset;

  window.scrollTo({ top, behavior: motion() });
};

/**
 * Scrolls as little as shows the whole block. Stays still when it shows already.
 * @param holder - the block holder
 * @param options - `glide: false` jumps, for a held key
 */
export const showNearest = (holder: HTMLElement, { glide = true }: { glide?: boolean } = {}): void => {
  holder.scrollIntoView({ block: 'nearest', ...(glide ? { behavior: motion() } : {}) });
};

/** Room between a caret and the window's edge after a scroll. */
const CARET_ROOM = 30;

/** Scrolls the window as little as shows a caret or a range, with some room around it. */
export const showCaret = ({ top, bottom }: Pick<DOMRect, 'top' | 'bottom'>): void => {
  if (top < 0) {
    window.scrollBy(0, top - CARET_ROOM);
  } else if (bottom > window.innerHeight) {
    window.scrollBy(0, bottom - window.innerHeight + CARET_ROOM);
  }
};

/**
 * Puts the window back where it was before work that can move it, such as a redraw.
 * @param scrollY - `window.scrollY` before that work
 * @param slack - a smaller move is left alone
 */
export const restoreScroll = (scrollY: number, slack = 0): void => {
  if (Math.abs(window.scrollY - scrollY) > slack) {
    window.scrollTo(0, scrollY);
  }
};
