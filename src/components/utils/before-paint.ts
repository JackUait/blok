/**
 * Runs `work` once, when the browser has laid the page out and before it paints.
 * A layout read there is free, and a scroll there is never seen as a jump.
 * With no paint to wait for (a hidden tab) it runs at once.
 * @param work - runs once
 * @returns forgets the work
 */
export const beforePaint = (work: () => void): (() => void) => {
  if (typeof ResizeObserver === 'undefined' || document.hidden) {
    work();

    return () => undefined;
  }

  // The first report comes for every observed element, in the frame that follows.
  const observer = new ResizeObserver(() => {
    observer.disconnect();
    work();
  });

  observer.observe(document.documentElement);

  return () => observer.disconnect();
};
