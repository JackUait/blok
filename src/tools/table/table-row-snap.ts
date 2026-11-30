const ROW = '[data-blok-table-row]';
const ATTR = 'data-blok-table-row-half';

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

    for (const row of this.grid.querySelectorAll<HTMLElement>(ROW)) {
      if (row.closest('table') !== this.grid) {
        continue;
      }

      const offset = row.getBoundingClientRect().top % 1;

      row.toggleAttribute(ATTR, engineRounds && Math.abs(Math.abs(offset) - 0.5) < 0.01);
    }
  }
}
