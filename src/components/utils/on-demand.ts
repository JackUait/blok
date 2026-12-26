/** Code or data that is downloaded when it is first needed. */
export interface OnDemand<T> {
  /** The result once it has arrived, for callers that cannot wait. */
  readonly loaded: T | null;
  load: () => Promise<T>;
}

/**
 * One shared download. A failed one is dropped, so the next call tries again.
 * @param download - keep the `import()` inside, or it runs at once
 */
export const onDemand = <T>(download: () => Promise<T>): OnDemand<T> => {
  const state: { loaded: T | null; pending: Promise<T> | null } = { loaded: null, pending: null };

  return {
    get loaded(): T | null {
      return state.loaded;
    },
    load: (): Promise<T> => {
      state.pending ??= download().then((result) => {
        state.loaded = result;

        return result;
      }, (error: unknown) => {
        state.pending = null;
        throw error;
      });

      return state.pending;
    },
  };
};
