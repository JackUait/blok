/** Whether the current task already saw this page without a selection. */
const none = { known: false, holds: 0 };

/** Synchronous work that puts no caret anywhere, and whether it already saw no selection. */
const steady = { runs: false, sawNone: false };

/** Call it after work that others may follow with a new selection in the same task: the next read asks the page. */
export const forgetNoSelection = (): void => {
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

  if (steady.sawNone || (none.known && (active === null || active === document.body))) {
    return null;
  }

  const selection = window.getSelection();

  if (selection !== null && selection.rangeCount > 0) {
    return selection;
  }
  steady.sawNone = steady.runs;
  if (!none.known) {
    none.known = true;
    queueMicrotask(() => {
      if (none.holds === 0) {
        forgetNoSelection();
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
  document.addEventListener('selectionchange', forgetNoSelection);

  try {
    return await work();
  } finally {
    none.holds--;
    if (none.holds === 0) {
      document.removeEventListener('selectionchange', forgetNoSelection);
      forgetNoSelection();
    }
  }
};

/**
 * Remembers "no selection" while `work` runs, also when a field has the focus.
 * Only for work that never puts a caret anywhere: it would not be seen.
 */
export const keepNoSelection = (work: () => void): void => {
  if (steady.runs) {
    work();

    return;
  }
  steady.runs = true;

  try {
    work();
  } finally {
    steady.runs = false;
    steady.sawNone = false;
  }
};

/**
 * Takes the page's selection away before work that changes many blocks and ends
 * without a caret. Taken away after the changes, it costs a layout of the whole page.
 * A focused field keeps its selection: without one, each read during the work would cost a layout.
 * @returns puts the selection back, if the page still has none
 */
export const setSelectionAside = (): (() => void) => {
  const active = document.activeElement;
  const selection = active === null || active === document.body ? pageSelection() : null;

  if (selection === null) {
    return () => undefined;
  }
  const range = selection.getRangeAt(0).cloneRange();
  const backward = !range.collapsed && selection.anchorNode === range.endContainer && selection.anchorOffset === range.endOffset;

  selection.removeAllRanges();
  // Asked while the page is clean, so the work's own reads find the answer.
  pageSelection();

  return () => {
    if (!range.startContainer.isConnected || !range.endContainer.isConnected || pageSelection() !== null) {
      return;
    }
    const start = [range.startContainer, range.startOffset] as const;
    const end = [range.endContainer, range.endOffset] as const;
    const [from, to] = backward ? [end, start] : [start, end];

    window.getSelection()?.setBaseAndExtent(...from, ...to);
  };
};
