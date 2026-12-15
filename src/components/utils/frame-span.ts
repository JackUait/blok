import { DATA_ATTR } from '../constants/data-attributes';

/**
 * Keeps `data-blok-frame-spans` on a tool root while its rounded frame is as wide
 * as the root's content box, so the selection plate shares the frame's centre
 * (main.css). For a frame whose width follows its media, not the column.
 * Sizes come only from ResizeObserver entries, so it never forces a layout.
 * @param root - the tool's root element
 * @param frame - the element that draws the rounded frame
 * @returns stops watching and clears the mark
 */
export const watchFrameSpan = (root: HTMLElement, frame: HTMLElement): (() => void) => {
  if (typeof ResizeObserver === 'undefined') {
    return () => undefined;
  }
  const widths = new Map<Element, number>();
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const width = entry.target === root ? entry.contentRect.width : entry.borderBoxSize[0]?.inlineSize ?? entry.contentRect.width;

      widths.set(entry.target, width);
    }
    const rootWidth = widths.get(root);
    const frameWidth = widths.get(frame);

    if (rootWidth === undefined || frameWidth === undefined) {
      return;
    }
    // A subpixel short of the column still spans it.
    const spans = frameWidth > 0 && frameWidth >= rootWidth - 1;

    if (root.hasAttribute(DATA_ATTR.frameSpans) !== spans) {
      root.toggleAttribute(DATA_ATTR.frameSpans, spans);
    }
  });

  observer.observe(root);
  observer.observe(frame);

  return () => {
    observer.disconnect();
    root.removeAttribute(DATA_ATTR.frameSpans);
  };
};
