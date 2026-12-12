/**
 * Whether the observed element has a box, from its last ResizeObserver entry.
 * A drawing that is not rendered (display:none, zero size) reports 0 x 0 here,
 * so a frame loop can skip its layout reads without forcing one to find out.
 * No entry keeps `shown` as it was.
 */
export const boxShownIn = (entries: readonly ResizeObserverEntry[], shown: boolean): boolean => {
  const last = entries[entries.length - 1];

  if (last === undefined) return shown;
  const size = last.borderBoxSize?.[0];

  return size === undefined
    ? last.contentRect.width > 0 && last.contentRect.height > 0
    : size.inlineSize > 0 && size.blockSize > 0;
};
