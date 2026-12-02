const style = typeof document === 'undefined' ? null : document.createElement('style');

/**
 * jsdom 30+ has the UA rule that hides a closed `[popover]` but no Popover
 * API to open one, so nothing inside a popover can take focus. A suite that
 * stubs the API calls this so its popovers render, as an open one would.
 * Call it again after a suite clears document.head.
 */
export const renderPopovers = (): void => {
  if (style === null || style.isConnected) {
    return;
  }
  style.textContent = '[popover] { display: block; }';
  document.head.append(style);
};
