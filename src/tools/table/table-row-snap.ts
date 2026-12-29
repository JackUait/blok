import { ownRows } from './table-core';

const ATTR = 'data-blok-table-row-half';
/** Said by the row itself: a rule that looks at the next row restyles every cell when a row is added. */
const ABOVE_ATTR = 'data-blok-table-row-above-half';

/**
 * Chromium paints a table row whose top sits on half a CSS pixel half a pixel low,
 * with the line above it (WebKit and Firefox paint it where layout put it). This marks
 * those rows so tables.css can move them back. Only where half a pixel is a whole
 * device pixel; elsewhere the rounding is the crisp choice.
 */
export class TableRowSnap {
  private readonly mutations: MutationObserver;
  private readonly resizes: ResizeObserver | null;
  private frame = 0;

  constructor(private readonly grid: HTMLElement) {
    this.mutations = new MutationObserver(() => this.schedule());
    this.mutations.observe(grid, { childList: true, characterData: true, subtree: true });
    this.resizes = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.schedule()) : null;
    this.resizes?.observe(grid);
    this.schedule();
  }

  public destroy(): void {
    cancelAnimationFrame(this.frame);
    this.mutations.disconnect();
    this.resizes?.disconnect();
  }

  private schedule(): void {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.sync());
  }

  private sync(): void {
    const engineRounds = 'userAgentData' in navigator && window.devicePixelRatio % 2 === 0;

    // Every read before the first write: a write between two reads lays the page out again for each row.
    const marks = ownRows(this.grid).map(row =>
      ({ row, isHalf: engineRounds && Math.abs(Math.abs(row.getBoundingClientRect().top % 1) - 0.5) < 0.01 }));

    marks.forEach(({ row, isHalf }, at) => {
      row.toggleAttribute(ATTR, isHalf);
      row.toggleAttribute(ABOVE_ATTR, marks[at + 1]?.isHalf ?? false);
    });
  }
}
