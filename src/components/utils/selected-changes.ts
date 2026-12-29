const changes = { count: 0 };

/** Call it when any block becomes selected or stops being it. */
export const noteSelectedChange = (): void => {
  changes.count++;
};

/**
 * Grows with each selected or deselected block of any editor on the page. The
 * same number twice: no block was selected or deselected in between.
 */
export const selectedChanges = (): number => changes.count;
