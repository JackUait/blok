/**
 * Re-export DATA_ATTR from the single source of truth
 */
export { DATA_ATTR, createSelector } from './constants/data-attributes';

/**
 * Re-export the stable public test-id hooks
 */
export { TEST_ID } from './constants/test-ids';

/**
 * Debounce timeout for selection change event
 * {@link modules/ui.ts}
 */
export const selectionChangeDebounceTimeout = 180;

/**
 * Wait before the selection toolbar shows, in ms: from the pointer's release,
 * or from the first key step of a selection.
 */
export const inlineToolbarShowDelay = 250;

/**
 * Timeout for batching of DOM changes used by the ModificationObserver
 * {@link modules/modificationsObserver.ts}
 */
export const modificationsObserverBatchTimeout = 400;

/**
 * Value for the data-blok-interface attribute on blok wrapper elements
 * Used as a single source of truth for blok identification
 */
export const BLOK_INTERFACE_VALUE = 'blok';

/**
 * Value for the data-blok-interface attribute on the page title header.
 * Not "blok": isolation.css resets every [data-blok-interface=blok] with `all: initial !important`.
 */
export const PAGE_TITLE_INTERFACE_VALUE = 'page-title';

/**
 * Value for the data-blok-interface attribute on inline toolbar elements
 * Used as a single source of truth for inline toolbar identification
 */
export const INLINE_TOOLBAR_INTERFACE_VALUE = 'inline-toolbar';

/**
 * Value for the data-blok-interface attribute on tooltip elements
 * Used as a single source of truth for tooltip identification
 */
export const TOOLTIP_INTERFACE_VALUE = 'tooltip';

/**
 * CSS selector for the main blok wrapper element
 * Used to identify the blok container in the DOM
 */
export const BLOK_INTERFACE_SELECTOR = '[data-blok-interface=blok]';

/**
 * CSS selector for tooltip elements
 * Used to identify tooltip elements in the DOM
 */
export const TOOLTIP_INTERFACE_SELECTOR = '[data-blok-interface="tooltip"]';

/**
 * CSS selector for inline toolbar elements
 * Used to identify inline toolbar elements in the DOM
 */
export const INLINE_TOOLBAR_INTERFACE_SELECTOR = '[data-blok-interface=inline-toolbar]';

/**
 * Platform-specific modifier key for keyboard shortcuts
 * Returns 'Meta' on macOS (darwin) and 'Control' on other platforms
 * Used in tests for keyboard shortcut interactions
 */
export const MODIFIER_KEY = (() => {
  // Check if we're in a Node.js environment
  if (typeof process !== 'undefined') {
    return process.platform === 'darwin' ? 'Meta' : 'Control';
  }

  // Browser environment: detect macOS using navigator
  if (typeof navigator !== 'undefined') {
    const userAgent = navigator.userAgent.toLowerCase();
    const isMacOS = userAgent.includes('mac');

    return isMacOS ? 'Meta' : 'Control';
  }

  // Fallback to Control if platform detection fails
  return 'Control';
})();
