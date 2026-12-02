import { promoteToTopLayer, removeFromTopLayer } from '../../components/utils/top-layer';

const isHorizontalScroller = (el: Element): boolean => {
  const overflowX = getComputedStyle(el).overflowX;

  return overflowX === 'auto' || overflowX === 'scroll';
};

/** Whether `el` can still scroll by `delta` on its own. RTL scrollLeft runs from 0 down to negative. */
const canScrollBy = (el: Element, delta: number): boolean => {
  const position = Math.abs(el.scrollLeft);
  const max = el.scrollWidth - el.clientWidth;
  const forward = getComputedStyle(el).direction === 'rtl' ? delta < 0 : delta > 0;

  return max > 0 && (forward ? position < max - 1 : position > 0);
};

/** Whether something between `el` and `host` can still scroll by `delta` on its own, like a board. */
const innerScrollerTakes = (el: Element | null, host: Element, delta: number): boolean =>
  el !== null && el !== host && ((isHorizontalScroller(el) && canScrollBy(el, delta)) || innerScrollerTakes(el.parentElement, host, delta));

/**
 * How far the text column starts from the window's start edge.
 * A stretched block (a database) spans the page, so it reads the first unstretched
 * top-level block, else a database title, which sits on the column. Else the page's own box.
 */
export const pageColumnStart = (host: HTMLElement, rtl: boolean): number => {
  const column = host.querySelector<HTMLElement>('[data-blok-redactor] > [data-blok-element]:not([data-blok-stretched="true"]) > [data-blok-element-content]')
    ?? host.querySelector<HTMLElement>('[data-blok-database-title]')
    ?? host;
  const rect = column.getBoundingClientRect();

  return rtl ? window.innerWidth - rect.right : rect.left;
};

/**
 * Moves the page beside a side peek without narrowing it: first by a resting `shift`,
 * then a scrollbar under the uncovered part pans the rest out from under the peek.
 * The page moves by a relative offset, never by a document scroll, so no scrollbar runs under the peek.
 */
export class PeekPagePan {
  private host: HTMLElement | null = null;
  private bar: HTMLElement | null = null;
  private shift = 0;
  private pan = 0;
  private travel = 0;
  private rtl = false;

  /** How far the page is moved now. A resize re-measures the page with this added back. */
  get offset(): number {
    return this.shift + this.pan;
  }

  /** Moves the page by `shift`, then lets the bar pan it `travel` px further, beside a peek `width` wide. */
  fit(host: HTMLElement, mount: HTMLElement, width: number, rtl: boolean, shift: number, travel: number): void {
    if (this.host !== host) {
      this.release();
      this.host = host;
      host.addEventListener('wheel', this.onWheel, { passive: false });
      // Capture on window runs before the window capture listeners of menus opened later, so they place against the panned page.
      window.addEventListener('scroll', this.onScroll, { capture: true, passive: true });
    }
    this.rtl = rtl;
    this.shift = Math.max(0, Math.round(shift));
    this.travel = Math.max(0, Math.round(travel));
    this.pan = Math.min(this.pan, this.travel);
    this.syncBar(mount, width);
    this.apply();
  }

  /** Drops the bar and the offset. */
  release(): void {
    const host = this.host;

    host?.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('scroll', this.onScroll, { capture: true });
    this.removeBar();
    host?.style.removeProperty('inset-inline-start');
    this.host = null;
    this.shift = 0;
    this.pan = 0;
    this.travel = 0;
  }

  private syncBar(mount: HTMLElement, width: number): void {
    if (this.travel === 0) {
      this.removeBar();

      return;
    }
    if (this.bar === null) {
      const bar = document.createElement('div');

      bar.setAttribute('data-blok-database-peek-scrollbar', '');
      bar.setAttribute('aria-hidden', 'true');
      bar.appendChild(document.createElement('div'));
      mount.appendChild(bar);
      promoteToTopLayer(bar);
      this.bar = bar;
    }
    this.bar.style.setProperty('--_blok-peek-width', `${width}px`);
    this.bar.style.setProperty('--_blok-peek-travel', `${this.travel}px`);
    this.bar.scrollLeft = this.rtl ? -this.pan : this.pan;
  }

  private removeBar(): void {
    if (this.bar === null) {
      return;
    }
    removeFromTopLayer(this.bar);
    this.bar.remove();
    this.bar = null;
  }

  /**
   * Written as the offset itself: any custom property on the editor host, even a registered
   * non-inherited one, makes Chrome restyle every element under it (~95ms a step on the playground).
   * !important beats the host's `all: initial !important` reset (isolation.css).
   */
  private apply(): void {
    if (this.offset === 0) {
      this.host?.style.removeProperty('inset-inline-start');

      return;
    }
    this.host?.style.setProperty('inset-inline-start', `${-this.offset}px`, 'important');
  }

  private panTo(next: number): void {
    this.pan = Math.max(0, Math.min(this.travel, next));
    this.apply();
  }

  private readonly onScroll = (event: Event): void => {
    if (this.bar !== null && event.target === this.bar) {
      this.panTo(Math.abs(this.bar.scrollLeft));
    }
  };

  private readonly onWheel = (event: WheelEvent): void => {
    const host = this.host;
    const dx = event.deltaX === 0 && event.shiftKey ? event.deltaY : event.deltaX;

    if (host === null || this.bar === null || dx === 0 || !(event.target instanceof Element)) {
      return;
    }
    if (event.target.closest('[data-blok-database-drawer]') !== null) {
      return;
    }
    // Over the bar the handler pans too: the browser does not always deliver a wheel to a scroller at the window's bottom edge.
    const start = this.bar.contains(event.target) ? null : event.target;

    if (innerScrollerTakes(start, host, dx)) {
      return;
    }
    const before = this.pan;

    this.panTo(this.pan + (this.rtl ? -dx : dx));
    if (this.pan === before) {
      return;
    }
    event.preventDefault();
    this.bar.scrollLeft = this.rtl ? -this.pan : this.pan;
  };
}
