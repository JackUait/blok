/** A hidden tab gets no frames. Long enough that a shown tab paints first. */
const WITHOUT_FRAMES_MS = 1000;

/**
 * Wraps `run` so that many calls run it once, before the next paint.
 * For what follows the page but must not measure it in the middle of an event.
 * In a hidden tab it runs about once a second.
 * `cancel` drops a queued run.
 */
export const oncePerFrame = (run: () => void): (() => void) & { cancel: () => void } => {
  const state = { queued: null as { frame: number; timer: ReturnType<typeof setTimeout> } | null };

  const cancel = (): void => {
    if (state.queued !== null) {
      cancelAnimationFrame(state.queued.frame);
      clearTimeout(state.queued.timer);
      state.queued = null;
    }
  };

  const start = (): void => {
    cancel();
    run();
  };

  const call = (): void => {
    state.queued ??= { frame: requestAnimationFrame(start), timer: setTimeout(start, WITHOUT_FRAMES_MS) };
  };

  return Object.assign(call, { cancel });
};
