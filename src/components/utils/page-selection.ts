/** Whether the current task already saw this page without a selection. */
const none = { known: false, holds: 0 };

const forget = (): void => {
  none.known = false;
};

/**
 * The page's selection, or null when it has no range.
 *
 * Chrome forces a full layout on each selection read while nothing is
 * selected, and loading a document moves thousands of holders in one task. So
 * "none" is remembered until the task's microtasks run. A focused element
 * drops it: code that puts a caret somewhere focuses its field.
 */
export const pageSelection = (): Selection | null => {
  if (typeof window === 'undefined') {
    return null;
  }

  const active = document.activeElement;

  if (none.known && (active === null || active === document.body)) {
    return null;
  }

  const selection = window.getSelection();

  if (selection !== null && selection.rangeCount > 0) {
    return selection;
  }
  if (!none.known) {
    none.known = true;
    queueMicrotask(() => {
      if (none.holds === 0) {
        forget();
      }
    });
  }

  return null;
};

/**
 * Remembers "no selection" across the awaits of `work`, which changes many
 * blocks: each read after a change would lay the whole page out again.
 */
export const holdNoSelection = async <T>(work: () => Promise<T>): Promise<T> => {
  none.holds++;
  document.addEventListener('selectionchange', forget);

  try {
    return await work();
  } finally {
    none.holds--;
    if (none.holds === 0) {
      document.removeEventListener('selectionchange', forget);
      forget();
    }
  }
};
