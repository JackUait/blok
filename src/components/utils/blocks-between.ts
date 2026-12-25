import type { Block } from '../block';
import { childrenIn, indexIn, structureStamp } from './block-structure';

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

/**
 * The stretch of `blocks` drawn between two heights, with the nearest shown
 * top-level block above it and below it. Top-level blocks are stacked in array
 * order and hold what is nested in them, so it measures a few of them, not
 * every block: this runs on every pointer move. The whole array when the page is
 * not in array order.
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

  const rects = new Map<number, DOMRect>();
  const rectOf = (at: number): DOMRect => {
    const rect = rects.get(at) ?? roots[at].holder.getBoundingClientRect();

    rects.set(at, rect);

    return rect;
  };

  /** The first root from `low` on whose top is below `y`; hidden ones have no place of their own. */
  const firstBelow = (y: number, low: number, high: number): number => {
    if (low >= high) {
      return low;
    }

    const middle = Math.floor((low + high) / 2);
    const probe = { at: middle };

    while (probe.at < high && !isShown(rectOf(probe.at))) {
      probe.at++;
    }

    return probe.at === high || rectOf(probe.at).top > y
      ? firstBelow(y, low, middle)
      : firstBelow(y, probe.at + 1, high);
  };

  const isNeighbor = (at: number): boolean => isShown(rectOf(at)) && counts(roots[at], rectOf(at));
  const start = { at: firstBelow(top, 0, roots.length), left: 2 };
  const end = { at: firstBelow(bottom, start.at, roots.length) };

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
