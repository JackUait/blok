import { promoteToTopLayer } from './top-layer';
import { visibleArea, watchVisibleArea } from './visible-area';

/**
 * Keeps a bar right above the keyboard of a phone, or at the window's foot
 * with no keyboard. mobile-bar.css draws it.
 * @param bar - the bar, already in the page
 * @param onMove - called now and on each change of the visible area
 * @returns stops following the keyboard
 */
export const standOnKeyboard = (bar: HTMLElement, onMove?: () => void): (() => void) => {
  const fit = (): void => {
    bar.style.setProperty('--_blok-bar-covered', `${visibleArea().covered}px`);
    onMove?.();
  };

  promoteToTopLayer(bar);
  fit();

  return watchVisibleArea(fit);
};
