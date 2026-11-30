import { DATA_ATTR } from '../constants/data-attributes';

/** Options for {@link ScrollThumb}. */
export interface ScrollThumbOptions {
  /**
   * The card the thumb is drawn in. It must be positioned and must not scroll.
   * The thumb stays out of its rounded corners.
   */
  host: HTMLElement;
  /** The element that scrolls. Its native scrollbar is hidden. */
  scroller: HTMLElement;
  /**
   * Names the element that scrolls right now, when a part inside `scroller`
   * may scroll in its place. Scrolls are caught on `scroller` either way.
   */
  find?: () => HTMLElement | null;
  /** A thumb the caller already has in `host`. One is made when left out. */
  thumb?: HTMLElement;
}

/** A thumb stays grabbable on a very long list. */
const MIN_THUMB_HEIGHT = 24;

/** The thumb stays shown this long after the last scroll, as a system scrollbar does. */
const SCROLL_ACTIVITY_MS = 600;

/**
 * Blok's own scrollbar: a thumb drawn over a card's edge, the same in every
 * engine. Use it for every vertical scroll area inside a rounded card: a
 * native scrollbar runs into the card's corners and is clipped by them, and
 * this thumb's track stops short of each corner.
 *
 * Make it when the scroll area is built, before a block starts watching its
 * DOM: it writes an attribute on `scroller`. Styles are in slash-search.css.
 */
export class ScrollThumb {
  public readonly element: HTMLElement;

  private readonly host: HTMLElement;
  private readonly scroller: HTMLElement;
  private readonly find: () => HTMLElement | null;
  private readonly ownsThumb: boolean;
  private readonly resizeObserver: ResizeObserver | null;
  private readonly rowsObserver: MutationObserver;
  private drag: { startY: number; startScrollTop: number; pointerId: number } | null = null;
  private activityTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor({ host, scroller, find, thumb }: ScrollThumbOptions) {
    this.host = host;
    this.scroller = scroller;
    this.find = find ?? ((): HTMLElement => scroller);
    this.ownsThumb = thumb === undefined;
    this.element = thumb ?? document.createElement('div');
    this.element.setAttribute(DATA_ATTR.scrollThumb, '');
    this.element.hidden = true;
    if (this.ownsThumb) {
      host.append(this.element);
    }
    scroller.setAttribute(DATA_ATTR.thumbScroller, '');

    // Captured: scroll does not bubble, and `find` may name a part inside.
    scroller.addEventListener('scroll', this.handleScroll, true);
    this.element.addEventListener('pointerdown', this.startDrag);
    // A list can change size with no scroll, as when a filter hides rows.
    this.resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.update());
    this.resizeObserver?.observe(scroller);
    // Rows can change under a capped height, which resizes nothing.
    this.rowsObserver = new MutationObserver(() => this.update());
    this.rowsObserver.observe(scroller, { childList: true, subtree: true });
  }

  /** Sizes and places the thumb from the scroller's metrics. Hides it when the content fits. */
  public update(): void {
    const scroller = this.find();

    if (scroller === null) {
      return;
    }

    const viewport = scroller.clientHeight;
    const content = scroller.scrollHeight;

    if (content <= viewport || viewport === 0) {
      this.element.hidden = true;

      return;
    }
    this.element.hidden = false;

    const track = this.track(scroller);
    const height = this.thumbHeight(scroller, track.height);
    const travel = track.height - height;
    const top = (scroller.scrollTop / (content - viewport)) * travel;

    this.element.style.height = `${height}px`;
    this.element.style.transform = `translateY(${Math.round(track.top + top)}px)`;
  }

  public destroy(): void {
    this.scroller.removeEventListener('scroll', this.handleScroll, true);
    this.scroller.removeAttribute(DATA_ATTR.thumbScroller);
    this.element.removeEventListener('pointerdown', this.startDrag);
    this.endDrag();
    this.resizeObserver?.disconnect();
    this.rowsObserver.disconnect();
    if (this.activityTimeout !== null) {
      clearTimeout(this.activityTimeout);
      this.activityTimeout = null;
    }
    if (this.ownsThumb) {
      this.element.remove();
    }
  }

  /**
   * Where the thumb may travel, from the host's top: the scroller's box, cut
   * short where it reaches into the host's rounded corners.
   */
  private track(scroller: HTMLElement): { top: number; height: number } {
    const top = this.offsetInHost(scroller);
    const height = scroller.clientHeight;
    const style = getComputedStyle(this.host);
    const radius = (value: string): number => parseFloat(value) || 0;
    const start = Math.max(0, radius(style.borderTopRightRadius) - top);
    const below = this.host.clientHeight - top - height;
    // A host not laid out yet reports no height: nothing to clear.
    const end = below < 0 ? 0 : Math.max(0, radius(style.borderBottomRightRadius) - below);

    return { top: top + start,
      height: Math.max(0, height - start - end) };
  }

  /** Offsets, not rects: a card scaling in as it opens would give scaled rects. */
  private offsetInHost(element: HTMLElement): number {
    const parent = element.offsetParent;

    return element.offsetTop + (parent instanceof HTMLElement && parent !== this.host && this.host.contains(parent)
      ? this.offsetInHost(parent)
      : 0);
  }

  /** The thumb covers the same share of its track as the viewport does of the content. */
  private thumbHeight(scroller: HTMLElement, trackHeight: number): number {
    return Math.max(MIN_THUMB_HEIGHT, Math.round((trackHeight * scroller.clientHeight) / scroller.scrollHeight));
  }

  private readonly handleScroll = (): void => {
    this.update();
    this.element.setAttribute(DATA_ATTR.scrolling, '');
    if (this.activityTimeout !== null) {
      clearTimeout(this.activityTimeout);
    }
    this.activityTimeout = setTimeout(() => {
      this.element.removeAttribute(DATA_ATTR.scrolling);
      this.activityTimeout = null;
    }, SCROLL_ACTIVITY_MS);
  };

  private readonly startDrag = (event: PointerEvent): void => {
    const scroller = this.find();

    if (scroller === null) {
      return;
    }
    event.preventDefault();
    this.drag = { startY: event.clientY, startScrollTop: scroller.scrollTop, pointerId: event.pointerId };
    this.element.setAttribute(DATA_ATTR.popoverScrollbarDragging, '');
    this.element.setPointerCapture?.(event.pointerId);
    this.element.addEventListener('pointermove', this.moveDrag);
    this.element.addEventListener('pointerup', this.endDrag);
    this.element.addEventListener('pointercancel', this.endDrag);
  };

  private readonly moveDrag = (event: PointerEvent): void => {
    const scroller = this.find();

    if (this.drag === null || scroller === null) {
      return;
    }

    const trackHeight = this.track(scroller).height;
    const travel = trackHeight - this.thumbHeight(scroller, trackHeight);

    if (travel <= 0) {
      return;
    }
    scroller.scrollTop = this.drag.startScrollTop +
      (event.clientY - this.drag.startY) * ((scroller.scrollHeight - scroller.clientHeight) / travel);
  };

  private readonly endDrag = (): void => {
    const drag = this.drag;

    this.drag = null;
    this.element.removeAttribute(DATA_ATTR.popoverScrollbarDragging);
    if (drag !== null) {
      this.element.releasePointerCapture?.(drag.pointerId);
    }
    this.element.removeEventListener('pointermove', this.moveDrag);
    this.element.removeEventListener('pointerup', this.endDrag);
    this.element.removeEventListener('pointercancel', this.endDrag);
  };
}
