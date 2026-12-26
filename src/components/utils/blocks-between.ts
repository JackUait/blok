import type { Block } from '../block';
import { childListIn, childrenIn, indexIn, structureStamp } from './block-structure';
import type { ChildList, ListEdit } from './child-list';
import { HeightList } from './window/height-list';

const isShown = (rect: DOMRect): boolean => rect.width > 0 && rect.height > 0;

/** What earlier looks learned about the top-level blocks. The heights are only a guess: every answer is checked on the page. */
interface Known {
  stamp: number;
  list: ChildList<Block> | null;
  version: number;
  roots: readonly Block[];
  /** Whether the page shows the top-level blocks in array order. */
  isStacked: boolean;
  heights: HeightList;
  /** Client y of the first one, as far as the last look can tell; null before the first look. */
  origin: number | null;
}

const lastKnown = new WeakMap<readonly Block[], Known>();

const isBelow = (roots: readonly Block[], at: number): boolean =>
  at <= 0 || at >= roots.length
  || roots[at - 1].holder.compareDocumentPosition(roots[at].holder) === Node.DOCUMENT_POSITION_FOLLOWING;

/** Where the added blocks are after all edits. */
const addedAt = (edits: readonly ListEdit[]): number[] => edits.reduce<number[]>((places, { at, added }) => {
  const shifted = places.filter((place) => added || place !== at).map((place) => {
    if (added) {
      return place >= at ? place + 1 : place;
    }

    return place > at ? place - 1 : place;
  });

  return added ? [ ...shifted, at ] : shifted;
}, []);

/** Follows the changes to the top-level blocks, so a change costs the same in a long document. Null for a list no store registered. */
const knownAbout = (blocks: readonly Block[]): Known | null => {
  const stamp = structureStamp(blocks);
  const last = lastKnown.get(blocks);

  if (stamp === null) {
    return null;
  }
  if (last?.stamp === stamp) {
    return last;
  }

  const list = childListIn(blocks, null);
  const roots = list?.rows ?? childrenIn(blocks, null);
  const edits = list !== null && last?.list === list ? list.since(last.version) : null;
  const kept = edits === null ? undefined : last;
  const heights = kept?.heights ?? new HeightList(roots.length);

  edits?.forEach(({ at, added }) => (added ? heights.insert(at, 1) : heights.remove(at, 1)));

  const isStacked = edits !== null && kept?.isStacked === true
    ? addedAt(edits).every((at) => isBelow(roots, at) && isBelow(roots, at + 1))
    : roots.every((_, at) => isBelow(roots, at));
  const known = { stamp, list, version: list?.version ?? 0, roots, isStacked, heights, origin: kept?.origin ?? null };

  lastKnown.set(blocks, known);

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
  const known = knownAbout(blocks);

  if (known === null || !known.isStacked) {
    return { from: 0, to: blocks.length };
  }

  const { roots } = known;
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
