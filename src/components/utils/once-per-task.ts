/**
 * Wraps `run` so that many calls in one task run it once, in a microtask.
 * That is still before the browser paints. `cancel` drops a queued run.
 */
export const oncePerTask = (run: () => void): (() => void) & { cancel: () => void } => {
  const state = { queued: false };

  const call = (): void => {
    if (state.queued) {
      return;
    }
    state.queued = true;
    queueMicrotask(() => {
      if (state.queued) {
        state.queued = false;
        run();
      }
    });
  };

  return Object.assign(call, {
    cancel: (): void => {
      state.queued = false;
    },
  });
};
