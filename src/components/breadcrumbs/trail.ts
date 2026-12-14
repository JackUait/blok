/**
 * Where a trail of pages is drawn. Notion folds the Breadcrumb block after 4
 * pages and its top bar after 3, keeping the first page and the last few.
 */
export type TrailLook = 'block' | 'bar';

const SHOWN: Record<TrailLook, number> = { block: 4, bar: 3 };

export interface SplitTrail<T> {
  /** The pages before "…", or the whole trail when nothing folds. */
  head: T[];
  /** The pages "…" stands for. Empty when nothing folds. */
  hidden: T[];
  /** The pages after "…". */
  tail: T[];
}

/** Splits a top-first trail into the pages shown around "…" and the pages it hides. */
export const splitTrail = <T>(trail: readonly T[], look: TrailLook): SplitTrail<T> => {
  const shown = SHOWN[look];

  if (trail.length <= shown) {
    return { head: [...trail], hidden: [], tail: [] };
  }

  const tailStart = trail.length - (shown - 1);

  return { head: trail.slice(0, 1), hidden: trail.slice(1, tailStart), tail: trail.slice(tailStart) };
};
