import { whenNearViewport } from '../../utils/near-viewport';

/**
 * How far beyond the window marks are still drawn. About five screens: the
 * browser can scroll the picture before any code runs. Must stay larger than
 * the margin of `whenNearViewport`, or its holder would be called far again.
 */
const REACH = 4000;

/**
 * Is this block close enough to the window to draw marks on it?
 * @param holder - the block's holder
 * @param box - its box, when already measured
 */
export const isInReach = (holder: HTMLElement, box: DOMRect = holder.getBoundingClientRect()): boolean =>
  // Without an observer a far block could be missed when the page around the editor moves.
  typeof IntersectionObserver === 'undefined' ||
  (box.bottom >= -REACH && box.top <= window.innerHeight + REACH);

export interface FarHolders {
  /** Wait for exactly these holders; the ones left out are forgotten. */
  waitFor(holders: Set<HTMLElement>): void;
}

/**
 * Marks for people whose block is far from the screen are not drawn. This says
 * when one of those blocks comes near.
 *
 * Asks on every scroll, because an observer answers only after the paint and a
 * jump would show one frame without the marks. A scroll event comes before the
 * frame callbacks of the same frame, so `onNear` may wait for one of those. The
 * observer is for everything else that moves the editor.
 * @param onNear - called when a holder came near; may be called more than once
 */
export const createFarHolders = (onNear: () => void): FarHolders => {
  const waiting = new Map<HTMLElement, () => void>();
  const roots = new Set<EventTarget>();

  const check = (): void => {
    if ([...waiting.keys()].some((holder) => isInReach(holder))) {
      onNear();
    }
  };

  const listen = (): void => {
    // A shadow root keeps the scroll events of what is inside it to itself.
    const needed = new Set<EventTarget>(waiting.size === 0
      ? []
      : [window, document, ...Array.from(waiting.keys(), (holder) => holder.getRootNode())]);

    roots.forEach((root) => {
      if (!needed.has(root)) {
        root.removeEventListener('scroll', check, { capture: true });
        root.removeEventListener('resize', check);
        roots.delete(root);
      }
    });

    needed.forEach((root) => {
      if (roots.has(root)) {
        return;
      }
      roots.add(root);
      if (root === window) {
        root.addEventListener('resize', check);
      } else {
        root.addEventListener('scroll', check, { capture: true, passive: true });
      }
    });
  };

  return {
    waitFor(holders: Set<HTMLElement>): void {
      waiting.forEach((stop, holder) => {
        if (!holders.has(holder)) {
          stop();
          waiting.delete(holder);
        }
      });

      holders.forEach((holder) => {
        if (!waiting.has(holder)) {
          waiting.set(holder, whenNearViewport(holder, () => {
            waiting.delete(holder);
            onNear();
          }));
        }
      });

      listen();
    },
  };
};
