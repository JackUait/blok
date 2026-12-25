/**
 * Wraps `run` so that many calls run it once, before the next paint.
 * For what follows the page but must not measure it in the middle of an event.
 * A hidden tab paints no frame, so nothing runs there until it is shown.
 * `cancel` drops a queued run.
 */
export const oncePerFrame = (run: () => void): (() => void) & { cancel: () => void } => {
  const state = { frame: null as number | null };

  const call = (): void => {
    if (state.frame !== null) {
      return;
    }
    state.frame = requestAnimationFrame(() => {
      state.frame = null;
      run();
    });
  };

  return Object.assign(call, {
    cancel: (): void => {
      if (state.frame !== null) {
        cancelAnimationFrame(state.frame);
        state.frame = null;
      }
    },
  });
};
