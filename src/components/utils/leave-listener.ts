/**
 * Runs `send` when the page is about to be left, only while it is wanted. A
 * page that keeps a `beforeunload` listener can miss the back/forward cache.
 * @param send - puts what still waits on its way; the person can still stay
 * @returns turns listening on or off
 */
export const createLeaveListener = (send: () => void): ((wanted: boolean) => void) => {
  const state = { on: false };

  return (wanted) => {
    if (wanted === state.on || typeof window === 'undefined') {
      return;
    }
    state.on = wanted;
    if (wanted) {
      window.addEventListener('beforeunload', send);
    } else {
      window.removeEventListener('beforeunload', send);
    }
  };
};
