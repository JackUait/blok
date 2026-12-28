/** The box a press-drag draws from its press to the pointer, in client coordinates (database.css fixes it). */
export class LassoBand {
  private readonly el = document.createElement('div');

  /** @param host - an element inside the editor, where the color tokens resolve */
  constructor(host: HTMLElement, private readonly x: number, private readonly y: number) {
    this.el.setAttribute('data-blok-database-table-lasso', '');
    this.el.setAttribute('aria-hidden', 'true');
    host.appendChild(this.el);
  }

  /** Draws the band to the pointer, never smaller than Notion's 2x2, and returns the box it covers. */
  to(x: number, y: number): { left: number; top: number; right: number; bottom: number } {
    const band = { left: Math.min(this.x, x), top: Math.min(this.y, y), right: Math.max(this.x, x), bottom: Math.max(this.y, y) };

    Object.assign(this.el.style, {
      left: `${band.left}px`, top: `${band.top}px`, width: `${Math.max(2, band.right - band.left)}px`, height: `${Math.max(2, band.bottom - band.top)}px`,
    });

    return band;
  }

  remove(): void {
    this.el.remove();
  }
}
