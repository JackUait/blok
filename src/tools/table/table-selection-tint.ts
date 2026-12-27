import { DATA_ATTR } from '../../components/constants/data-attributes';
import { runLayoutSteps, watchLayout } from '../../components/utils/layout-steps';
import type { LayoutStep } from '../../components/utils/layout-steps';
import { FULLSCREEN_ATTR } from './table-fullscreen';
import { TINT_INSETS } from './table-properties';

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
  const written = { host: null as HTMLElement | null, values: '' };

  const write = (host: HTMLElement | null, insets: number[] | null): void => {
    const values = insets?.join(',') ?? '';

    if (written.host === host && written.values === values) {
      return;
    }
    clear();
    written.host = host;
    written.values = values;
    if (host !== null && insets !== null) {
      TINT_INSETS.forEach((name, i) => host.style.setProperty(name, `${insets[i]}px`));
    }
  };

  const clear = (): void => {
    const host = written.host;

    TINT_INSETS.forEach((name) => host?.style.removeProperty(name));
    written.host = null;
    written.values = '';
  };

  const grid = (): Element | null => scroller.querySelector(':scope > table');

  const measure = (): LayoutStep => {
    const host = wrapper.parentElement;
    const table = grid();

    // Full screen animates with transforms, which skew rects: keep the plain box there.
    if (host === null || table === null || !host.hasAttribute(DATA_ATTR.elementContent) || host.hasAttribute(FULLSCREEN_ATTR)) {
      return () => {
        write(null, null);

        return undefined;
      };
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
    const insets = [
      Math.ceil(visible.top - boxTop),
      Math.ceil(boxLeft + host.clientWidth - visible.right),
      Math.ceil(boxTop + host.clientHeight - visible.bottom),
      Math.ceil(visible.left - boxLeft),
    ];

    return () => {
      write(host, insets);

      return undefined;
    };
  };

  const observer = watchLayout([wrapper, scroller, grid()].filter((el): el is Element => el !== null), measure);
  const onScroll = (): void => runLayoutSteps([measure]);

  scroller.addEventListener('scroll', onScroll, { passive: true });

  return () => {
    observer.disconnect();
    scroller.removeEventListener('scroll', onScroll);
    clear();
  };
};
