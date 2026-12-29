import { vi } from 'vitest';

/** The page's size reports, sent by hand: jsdom draws no frames. Undone by `vi.restoreAllMocks`. */
export const stubFrames = (): { next: () => void } => {
  const watching = new Set<() => void>();

  vi.spyOn(window, 'ResizeObserver').mockImplementation(function (report: ResizeObserverCallback): ResizeObserver {
    const observer: ResizeObserver = {
      observe: () => {
        watching.add(send);
      },
      unobserve: () => undefined,
      disconnect: () => {
        watching.delete(send);
      },
    };
    const send = (): void => report([], observer);

    return observer;
  });

  return { next: () => [...watching].forEach((send) => send()) };
};
