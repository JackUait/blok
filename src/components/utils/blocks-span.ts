import type { Block } from '../block';
import { DATA_ATTR, createSelector } from '../constants/data-attributes';
import { largest, smallest } from '../../shared/large-arrays';
import { structureStamp } from './block-structure';
import { outsideCells } from './blocks-between';
import { SizeWatch } from './size-watch';

/** The left and right end of the widest blocks, in client coordinates. */
export interface Span {
  left: number;
  right: number;
}

/**
 * How far the widest blocks reach sideways, for a pointer beside the content
 * that asks on every move. Measured once, until the block list, a size or a
 * scroll inside a block changes. A block in a table cell is not measured: off
 * screen, each costs a layout of its own. A table's row stands for its cells,
 * also for the columns scrolled out of sight.
 */
export class BlocksSpan {
  private known: { layout: string; left: number; right: number } | null = null;
  private readonly measured = new SizeWatch(() => this.forget());

  /**
   * @param blocks - every block of the editor
   * @param beside - a box that moves with the blocks; the span is kept relative to it
   */
  public of(blocks: readonly Block[], beside: DOMRect): Span {
    const stamp = structureStamp(blocks);
    const layout = `${stamp},${beside.width}`;
    // Without a stamp nothing tells that a block came or went.
    const known = stamp !== null && this.known?.layout === layout ? this.known : this.measure(blocks, beside, layout);

    return { left: beside.left + known.left, right: beside.left + known.right };
  }

  public forget(): void {
    this.known = null;
    this.measured.clear();
    document.removeEventListener('scroll', this.onScroll, { capture: true });
  }

  private measure(blocks: readonly Block[], beside: DOMRect, layout: string): { left: number; right: number } {
    const holders = outsideCells(blocks).map(({ holder }) => holder);
    // Also a table inside a cell: its own columns may reach further.
    const tables = new Set(holders.flatMap((holder) => Array.from(holder.querySelectorAll('[data-blok-table-root]'))));
    const rows = Array.from(tables).flatMap((table) => table.querySelector('[data-blok-table-row]') ?? []);
    const boxes = [...holders, ...rows].map((element) => ({ element, rect: element.getBoundingClientRect() }));
    // A hidden block has no place.
    const rects = boxes.map(({ rect }) => rect).filter((rect) => rect.width > 0);

    this.forget();
    boxes.forEach(({ element, rect }) => this.measured.watch(element, rect));
    document.addEventListener('scroll', this.onScroll, { capture: true, passive: true });
    this.known = {
      layout,
      left: smallest(rects.map((rect) => rect.left)) - beside.left,
      right: largest(rects.map((rect) => rect.right)) - beside.left,
    };

    return this.known;
  }

  /** A scroll inside a block (a wide table) moves the blocks in it sideways. The page's scroll moves all alike. */
  private readonly onScroll = ({ target }: Event): void => {
    if (target instanceof Element && target.closest(createSelector(DATA_ATTR.element)) !== null) {
      this.forget();
    }
  };
}
