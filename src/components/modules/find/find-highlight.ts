/**
 * Paints find matches with the CSS Custom Highlight API, so the editor's DOM is
 * never touched: wrapping matches in spans would be a content mutation, synced
 * to Yjs and recorded as an undo step.
 */

/** Registry keys; must match the `::highlight()` rules in find.css. */
const MATCH = 'blok-find-match';
const ACTIVE = 'blok-find-match-active';

/** A stroke part-way across matches: the parts painted in place of the whole ranges. */
export interface FindSweep {
  /** The matches the stroke is crossing. Left out of both highlights while it does. */
  whole: Range[];
  soft: Range[];
  solid: Range[];
}

interface Paint {
  matches: Range[];
  active: Range | null;
  sweep: FindSweep | null;
}

/** `CSS.highlights` is document-global; editors are not. Each owner keeps its own paint. */
const paints = new Map<unknown, Paint>();
/** The registered highlights, kept so a sweep can change a few ranges without rebuilding them. */
const live: { match: Highlight | null; active: Highlight | null } = { match: null, active: null };

export const isFindHighlightSupported = (): boolean =>
  typeof CSS !== 'undefined' && CSS.highlights !== undefined && typeof Highlight === 'function';

const repaint = (): void => {
  if (!isFindHighlightSupported()) {
    return;
  }

  const all = [...paints.values()];
  const isWhole = (paint: Paint, range: Range): boolean => paint.sweep?.whole.includes(range) === true;
  const active = all.flatMap((paint) => [
    ...(paint.active === null || isWhole(paint, paint.active) ? [] : [paint.active]),
    ...(paint.sweep?.solid ?? []),
  ]);
  const matches = all.flatMap((paint) => [
    ...paint.matches.filter((range) => range !== paint.active && !isWhole(paint, range)),
    ...(paint.sweep?.soft ?? []),
  ]);

  if (matches.length === 0 && active.length === 0) {
    CSS.highlights.delete(MATCH);
    CSS.highlights.delete(ACTIVE);
    live.match = null;
    live.active = null;

    return;
  }

  live.match = new Highlight(...matches);
  live.active = new Highlight(...active);
  live.active.priority = 1;
  CSS.highlights.set(MATCH, live.match);
  CSS.highlights.set(ACTIVE, live.active);
};

/**
 * Paint one editor's matches.
 * @param owner - token identifying the editor
 * @param matches - every match
 * @param active - the current match, drawn on top in its own colour
 * @param keepSweep - leave a stroke that is part-way across where it is
 */
export const paintFindHighlights = (owner: unknown, matches: Range[], active: Range | null, keepSweep = false): void => {
  paints.set(owner, { matches, active, sweep: keepSweep ? paints.get(owner)?.sweep ?? null : null });
  repaint();
};

/**
 * Paint a stroke part-way across one editor's matches, or end it.
 * @param owner - token identifying the editor
 * @param sweep - the parts to paint; null goes back to the whole matches
 */
export const sweepFindHighlights = (owner: unknown, sweep: FindSweep | null): void => {
  const paint = paints.get(owner);

  if (paint === undefined || (sweep === null && paint.sweep === null)) {
    return;
  }

  const before = paint.sweep;

  paint.sweep = sweep;

  // Same matches, the stroke only moved: swap its parts in place. A match list can be thousands long.
  if (before === null || sweep === null || before.whole !== sweep.whole || live.match === null || live.active === null) {
    repaint();

    return;
  }

  const { match, active } = live;

  before.soft.forEach((range) => match.delete(range));
  before.solid.forEach((range) => active.delete(range));
  sweep.soft.forEach((range) => match.add(range));
  sweep.solid.forEach((range) => active.add(range));
};

/**
 * Remove one editor's paint.
 * @param owner - token identifying the editor
 */
export const clearFindHighlights = (owner: unknown): void => {
  if (paints.delete(owner)) {
    repaint();
  }
};
