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
 * Pans the part of the page the side peek still covers once the page is pushed as far
 * as the database allows. A scrollbar under the uncovered part pans it. The page moves by
 * a relative offset, never by a document scroll, so no scrollbar runs under the peek.
 */
export class PeekPagePan {
  private host: HTMLElement | null = null;
  private bar: HTMLElement | null = null;
  private pan = 0;
  private travel = 0;
  private rtl = false;

  /** How far the page is panned now. A resize re-measures the page with this added back. */
  get offset(): number {
    return this.pan;
  }

  /** Places the page and its bar for `travel` px of page under a peek `width` wide. */
  fit(host: HTMLElement, mount: HTMLElement, width: number, rtl: boolean, travel: number): void {
    if (this.host !== host) {
      this.release();
      this.host = host;
      host.addEventListener('wheel', this.onWheel, { passive: false });
      // Capture on window runs before the window capture listeners of menus opened later, so they place against the panned page.
      window.addEventListener('scroll', this.onScroll, { capture: true, passive: true });
    }
    this.rtl = rtl;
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
    if (this.pan === 0) {
      this.host?.style.removeProperty('inset-inline-start');

      return;
    }
    this.host?.style.setProperty('inset-inline-start', `${-this.pan}px`, 'important');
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
