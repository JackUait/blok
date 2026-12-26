import type { Block } from '../block';
import { childrenIn, indexIn, structureStamp } from './block-structure';
import { HeightList } from './window/height-list';

const isShown = (rect: DOMRect): boolean => rect.width > 0 && rect.height > 0;

const stacks = new WeakMap<readonly Block[], { stamp: number; roots: readonly Block[] | null }>();

/** The top-level blocks when the page shows them in array order, else null. Checked once after each change. */
const stackedRoots = (blocks: readonly Block[]): readonly Block[] | null => {
  const stamp = structureStamp(blocks);
  const known = stacks.get(blocks);

  if (stamp === null) {
    return null;
  }
  if (known?.stamp === stamp) {
    return known.roots;
  }

  const roots = childrenIn(blocks, null);
  const isStacked = roots.every(({ holder }, at) =>
    at === 0 || roots[at - 1].holder.compareDocumentPosition(holder) === Node.DOCUMENT_POSITION_FOLLOWING);

  stacks.set(blocks, { stamp, roots: isStacked ? roots : null });

  return isStacked ? roots : null;
};

/** What earlier looks learned about the heights of the top-level blocks. Only a guess: every answer is checked on the page. */
interface Known {
  roots: readonly Block[];
  heights: HeightList;
  /** Client y of the first one, as far as the last look can tell; null before the first look. */
  origin: number | null;
}

const knownHeights = new WeakMap<readonly Block[], Known>();

/** Keeps what is known about the blocks before and after the ones that came or went. */
const heightsOf = (blocks: readonly Block[], roots: readonly Block[]): Known => {
  const known = knownHeights.get(blocks) ?? { roots: [], heights: new HeightList(), origin: null };

  if (known.roots === roots) {
    return known;
  }

  const old = known.roots;
  const shorter = Math.min(old.length, roots.length);
  const same = { before: 0, after: 0 };

  while (same.before < shorter && old[same.before] === roots[same.before]) {
    same.before++;
  }
  while (same.after < shorter - same.before && old[old.length - 1 - same.after] === roots[roots.length - 1 - same.after]) {
    same.after++;
  }
  known.heights.remove(same.before, old.length - same.before - same.after);
  known.heights.insert(same.before, roots.length - same.before - same.after);
  known.roots = roots;
  knownHeights.set(blocks, known);

  return known;
};

/** After this many guesses, halve what is left: a wrong guess then costs little. */
const GUESSES = 6;

/**
 * The stretch of `blocks` drawn between two heights, with the nearest shown
 * top-level block above it and below it. Top-level blocks are stacked in array
 * order and hold what is nested in them, so it measures the few next to the
 * heights, not every block: this runs on every pointer move. The whole array
 * when the page is not in array order.
 * @param blocks - a store's live array
 * @param top - client y
 * @param bottom - client y, not above `top`
 * @param counts - whether a top-level block may be the one above or below
 */
export const blocksBetween = (
  blocks: readonly Block[],
  top: number,
  bottom: number,
  counts: (block: Block, rect: DOMRect) => boolean = () => true
): { from: number; to: number } => {
  const roots = stackedRoots(blocks);

  if (roots === null) {
    return { from: 0, to: blocks.length };
  }

  const known = heightsOf(blocks, roots);
  const rects = new Map<number, DOMRect>();
  const rectOf = (at: number): DOMRect => {
    const rect = rects.get(at) ?? roots[at].holder.getBoundingClientRect();

    rects.set(at, rect);

    return rect;
  };

  /** The first shown root in `[at, end)`, or `end`; hidden ones have no place of their own. */
  const shownFrom = (at: number, end: number): number => {
    const probe = { at };

    while (probe.at < end && !isShown(rectOf(probe.at))) {
      probe.at++;
    }
    known.heights.fit(at, probe.at, 0);

    return probe.at;
  };

  /** Keeps the height between two measured roots. `next` means only hidden ones lie between them. */
  const learn = (above: number, below: number, next: boolean): void => {
    if (above === -1 || below === -1) {
      return;
    }

    const height = rectOf(below).top - rectOf(above).top;

    known.heights.fit(above, next ? above + 1 : below, height);
    if (next) {
      known.heights.fit(above + 1, below, 0);
    }
  };

  /** The first root from `low` on whose top is below `y`. */
  const firstBelow = (y: number, low: number): number => {
    // Roots before `low` start at or above y, roots from `high` on start below it.
    const range = { low, high: roots.length, above: -1, below: -1, tries: 0 };

    while (range.low < range.high) {
      const guess = range.tries++ < GUESSES
        ? known.heights.rowAt(y - (known.origin ?? 0))
        : Math.floor((range.low + range.high) / 2);
      const at = Math.min(Math.max(guess, range.low), range.high - 1);
      const shown = shownFrom(at, range.high);

      if (shown === range.high) {
        range.high = at;
        continue;
      }
      if (rectOf(shown).top > y) {
        range.high = at;
        range.below = shown;
      } else {
        range.low = shown + 1;
        range.above = shown;
      }
      learn(range.above, range.below, range.low >= range.high);
      known.origin = rectOf(shown).top - known.heights.topOf(shown);
    }

    return range.low;
  };

  // The two ends give the usual height of a row, so the first guess is a good one.
  if (known.origin === null && roots.length > 1 && isShown(rectOf(0)) && isShown(rectOf(roots.length - 1))) {
    known.origin = rectOf(0).top;
    learn(0, roots.length - 1, false);
  }

  const isNeighbor = (at: number): boolean => isShown(rectOf(at)) && counts(roots[at], rectOf(at));
  const start = { at: firstBelow(top, 0), left: 2 };
  const end = { at: firstBelow(bottom, start.at) };

  // Two above: the one at `top`, and the one it may share an edge with.
  while (start.at > 0 && start.left > 0) {
    start.at--;
    start.left -= isNeighbor(start.at) ? 1 : 0;
  }
  while (end.at < roots.length && !isNeighbor(end.at)) {
    end.at++;
  }

  const from = start.at === 0 ? 0 : indexIn(blocks, roots[start.at]);
  const to = end.at + 1 >= roots.length ? blocks.length : indexIn(blocks, roots[end.at + 1]);

  return { from, to };
};

/**
 * The blocks that do not sit in a table cell, at any depth. Use it on a
 * stretch before you measure it: the stretch holds every cell of a table at
 * that height, and the box of an off-screen cell costs a layout of its own.
 * @param blocks - the blocks to look through
 */
export const outsideCells = (blocks: readonly Block[]): Block[] =>
  blocks.filter(({ holder }) => holder.closest('[data-blok-table-cell-blocks]') === null);
