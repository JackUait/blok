import { DATA_ATTR } from '../../components/constants/data-attributes';
import { FULLSCREEN_ATTR } from './table-fullscreen';

/** Read by the selection layer in main.css. */
const SIDES = ['top', 'right', 'bottom', 'left'] as const;
const varName = (side: typeof SIDES[number]): string => `--_blok-selection-${side}`;

const registration = { done: false };

/** Not inherited, so a write on scroll restyles the selection layer only, not every cell. */
const registerTintProperties = (): void => {
  if (registration.done || typeof CSS === 'undefined' || typeof CSS.registerProperty !== 'function') {
    return;
  }
  registration.done = true;
  SIDES.forEach((side) => {
    try {
      CSS.registerProperty({ name: varName(side), syntax: '<length>', inherits: false, initialValue: '0px' });
    } catch {
      // Already registered: another Blok bundle on the page did it.
    }
  });
};

/**
 * Fits the selected-block tint to the part of the grid a user sees. The scroller
 * reaches past the block's content box (table-bleed.ts) and can hold a scrollbar
 * under the grid, so the content box is the wrong shape for it.
 *
 * Writes go on the block's content element: one inside the tool root counts as a document change.
 *
 * @param wrapper - The table root, the scroller's parent
 * @param scroller - The table's scroll container
 * @returns stops watching and clears the writes
 */
export const watchTableTint = (wrapper: HTMLElement, scroller: HTMLElement): (() => void) => {
  registerTintProperties();
  const written = { host: null as HTMLElement | null, values: '' };

  const write = (host: HTMLElement | null, insets: number[] | null): void => {
    const values = insets?.map((px) => `${px}px`).join(' ') ?? '';

    if (written.host === host && written.values === values) {
      return;
    }
    clear();
    written.host = host;
    written.values = values;
    if (host !== null && insets !== null) {
      SIDES.forEach((side, i) => host.style.setProperty(varName(side), `${insets[i]}px`));
    }
  };

  const clear = (): void => {
    const host = written.host;

    SIDES.forEach((side) => host?.style.removeProperty(varName(side)));
    written.host = null;
    written.values = '';
  };

  const grid = (): Element | null => scroller.querySelector(':scope > table');

  const measure = (): void => {
    const host = wrapper.parentElement;
    const table = grid();

    // Full screen animates with transforms, which skew rects: keep the plain box there.
    if (host === null || table === null || !host.hasAttribute(DATA_ATTR.elementContent) || host.hasAttribute(FULLSCREEN_ATTR)) {
      write(null, null);

      return;
    }

    const c = host.getBoundingClientRect();
    const s = scroller.getBoundingClientRect();
    const t = table.getBoundingClientRect();
    const clipLeft = s.left + scroller.clientLeft;
    const clipTop = s.top + scroller.clientTop;
    const boxLeft = c.left + host.clientLeft;
    const boxTop = c.top + host.clientTop;
    const visible = {
      left: Math.max(t.left, clipLeft),
      right: Math.min(t.right, clipLeft + scroller.clientWidth),
      top: Math.max(t.top, clipTop),
      bottom: Math.min(t.bottom, clipTop + scroller.clientHeight),
    };

    // Rounded inward: a pixel past the scroller's edge would make the page scroll sideways.
    write(host, [
      Math.ceil(visible.top - boxTop),
      Math.ceil(boxLeft + host.clientWidth - visible.right),
      Math.ceil(boxTop + host.clientHeight - visible.bottom),
      Math.ceil(visible.left - boxLeft),
    ]);
  };

  const observer = new ResizeObserver(measure);
  const observed = [wrapper, scroller, grid()].filter((el): el is Element => el !== null);

  observed.forEach((el) => observer.observe(el));
  scroller.addEventListener('scroll', measure, { passive: true });

  return () => {
    observer.disconnect();
    scroller.removeEventListener('scroll', measure);
    clear();
  };
};
