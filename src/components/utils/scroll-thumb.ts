import { DATA_ATTR } from '../constants/data-attributes';
import { getElementDirection, scrollFromInlineStart } from './direction';
import { runLayoutSteps, watchLayout } from './layout-steps';
import type { LayoutStep } from './layout-steps';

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
  /**
   * `'x'` makes a sideways thumb. `host` is then a rail made for it: the thumb
   * runs the rail's whole width, a press beside it glides there, and the rail
   * is hidden with the thumb. Content changes are not watched: call `update`.
   */
  axis?: 'x' | 'y';
  /** False while the card is closed: `updateBeforePaint` then measures nothing. */
  shown?: () => boolean;
}

/** A thumb stays grabbable on a very long list. */
const MIN_THUMB_HEIGHT = 24;

/** A press on the rail glides this long, easing out, and lands once. */
const GLIDE_MS = 380;

/** The thumb stays shown this long after the last scroll, as a system scrollbar does. */
const SCROLL_ACTIVITY_MS = 600;

/**
 * Blok's own scrollbar: a thumb drawn over a card's edge, the same in every
 * engine. Use it for every vertical scroll area inside a rounded card: a
 * native scrollbar runs into the card's corners and is clipped by them, and
 * this thumb's track stops short of each corner. With `axis: 'x'` it is a
 * sideways thumb on a rail of its own, as under a wide table.
 *
 * Make it when the scroll area is built, before a block starts watching its
 * DOM: it writes an attribute on `scroller` and on `host`. Styles are in slash-search.css.
 */
export class ScrollThumb {
  public readonly element: HTMLElement;

  private readonly host: HTMLElement;
  private readonly scroller: HTMLElement;
  private readonly find: () => HTMLElement | null;
  private readonly shown: () => boolean;
  private readonly ownsThumb: boolean;
  private readonly resizes: ReturnType<typeof watchLayout>;
  private readonly rowsObserver: MutationObserver | null;
  private readonly sideways: boolean;
  /** False when the scroller came marked: a write on it can count as an edit of its block. */
  private readonly ownsMark: boolean;
  /** False when the host came marked. */
  private readonly ownsHostMark: boolean;
  private drag: { start: number; startScroll: number; pointerId: number } | null = null;
  private activityTimeout: ReturnType<typeof setTimeout> | null = null;
  private glideFrame: number | null = null;
  private updateFrame: number | null = null;

  constructor({ host, scroller, find, thumb, axis, shown }: ScrollThumbOptions) {
    this.host = host;
    this.scroller = scroller;
    this.find = find ?? ((): HTMLElement => scroller);
    this.shown = shown ?? ((): boolean => true);
    this.sideways = axis === 'x';
    this.ownsThumb = thumb === undefined;
    this.element = thumb ?? document.createElement('div');
    this.element.setAttribute(DATA_ATTR.scrollThumb, this.sideways ? 'x' : '');
    this.element.hidden = true;
    if (this.ownsThumb) {
      host.append(this.element);
    }
    this.ownsMark = !scroller.hasAttribute(DATA_ATTR.thumbScroller);
    if (this.ownsMark) {
      scroller.setAttribute(DATA_ATTR.thumbScroller, '');
    }
    // Positions the host (slash-search.css), in place of a :has(> thumb) rule.
    this.ownsHostMark = !host.hasAttribute(DATA_ATTR.thumbHost);
    if (this.ownsHostMark) {
      host.setAttribute(DATA_ATTR.thumbHost, '');
    }

    // Captured: scroll does not bubble, and `find` may name a part inside.
    scroller.addEventListener('scroll', this.handleScroll, true);
    this.element.addEventListener('pointerdown', this.startDrag);
    // A list can change size with no scroll, as when a filter hides rows.
    this.resizes = watchLayout([scroller], () => this.measure());
    if (this.sideways) {
      // No rows observer: every keystroke in a big table would force a layout read.
      this.rowsObserver = null;
      this.host.hidden = true;
      this.host.addEventListener('pointerdown', this.pressRail);
      scroller.addEventListener('wheel', this.stopGlide, { passive: true });
      scroller.addEventListener('pointerdown', this.stopGlide);

      return;
    }
    // Rows can change under a capped height, which resizes nothing.
    this.rowsObserver = new MutationObserver(() => this.updateBeforePaint());
    this.rowsObserver.observe(scroller, { childList: true, subtree: true });
  }

  /**
   * `update` once before the next paint, however often this is called. It reads
   * the layout: right after a change of the page, that lays the whole page out
   * one time more than the paint needs.
   */
  public updateBeforePaint(): void {
    this.updateFrame ??= requestAnimationFrame(() => {
      this.updateFrame = null;
      if (this.shown()) {
        this.update();
      }
    });
  }

  /** Sizes and places the thumb from the scroller's metrics. Hides it when the content fits. */
  public update(): void {
    runLayoutSteps([() => this.measure()]);
  }

  /** The first step of {@link update}, for {@link runLayoutSteps}. The job always ends on a writing step. */
  public measure(): LayoutStep {
    const scroller = this.find();

    if (scroller === null) {
      return () => undefined;
    }
    if (this.sideways) {
      return this.measureSideways(scroller);
    }

    const viewport = scroller.clientHeight;
    const content = scroller.scrollHeight;

    if (content <= viewport || viewport === 0) {
      return () => {
        this.element.hidden = true;

        return undefined;
      };
    }

    const track = this.track(scroller);
    const height = this.thumbHeight(scroller, track.height);
    const travel = track.height - height;
    const top = (scroller.scrollTop / (content - viewport)) * travel;

    return () => {
      this.element.hidden = false;
      this.element.style.height = `${height}px`;
      this.element.style.transform = `translateY(${Math.round(track.top + top)}px)`;

      return undefined;
    };
  }

  public destroy(): void {
    this.scroller.removeEventListener('scroll', this.handleScroll, true);
    this.scroller.removeEventListener('wheel', this.stopGlide);
    this.scroller.removeEventListener('pointerdown', this.stopGlide);
    this.host.removeEventListener('pointerdown', this.pressRail);
    if (this.ownsMark) {
      this.scroller.removeAttribute(DATA_ATTR.thumbScroller);
    }
    if (this.ownsHostMark) {
      this.host.removeAttribute(DATA_ATTR.thumbHost);
    }
    this.element.removeEventListener('pointerdown', this.startDrag);
    this.endDrag();
    this.stopGlide();
    if (this.updateFrame !== null) {
      cancelAnimationFrame(this.updateFrame);
      this.updateFrame = null;
    }
    this.resizes.disconnect();
    this.rowsObserver?.disconnect();
    if (this.activityTimeout !== null) {
      clearTimeout(this.activityTimeout);
      this.activityTimeout = null;
    }
    if (this.ownsThumb) {
      this.element.remove();
    }
  }

  /** The sideways thumb: its rail is the track, and inline start is where the scroll starts. */
  private measureSideways(scroller: HTMLElement): LayoutStep {
    const viewport = scroller.clientWidth;
    const content = scroller.scrollWidth;
    const fits = content <= viewport || viewport === 0;

    if (fits || this.host.hidden) {
      return () => {
        this.element.hidden = fits;
        this.host.hidden = fits;

        // Shown before it is measured: a hidden rail has no width.
        return fits ? undefined : () => this.placeSideways(scroller);
      };
    }

    return this.placeSideways(scroller);
  }

  private placeSideways(scroller: HTMLElement): LayoutStep {
    const viewport = scroller.clientWidth;
    const content = scroller.scrollWidth;
    const direction = getElementDirection(scroller);
    const width = this.thumbWidth(scroller);
    const travel = this.host.clientWidth - width;
    const offset = (scrollFromInlineStart(scroller, direction) / (content - viewport)) * travel;

    return () => {
      this.element.hidden = false;
      this.element.style.width = `${width}px`;
      this.element.style.transform = `translateX(${Math.round(offset) * (direction === 'rtl' ? -1 : 1)}px)`;

      return undefined;
    };
  }

  private thumbWidth(scroller: HTMLElement): number {
    return Math.max(MIN_THUMB_HEIGHT, Math.round((this.host.clientWidth * scroller.clientWidth) / scroller.scrollWidth));
  }

  /** Scrolls to a distance from the inline start, kept inside the scroll range. */
  private scrollToInline(scroller: HTMLElement, fromStart: number): void {
    const max = scroller.scrollWidth - scroller.clientWidth;
    const clamped = Math.min(max, Math.max(0, fromStart));

    Object.assign(scroller, { scrollLeft: getElementDirection(scroller) === 'rtl' ? -clamped : clamped });
  }

  /** A press on the rail beside the thumb brings that part of the content to the middle of the view. */
  private readonly pressRail = (event: PointerEvent): void => {
    const scroller = this.find();

    if (scroller === null || event.target === this.element) {
      return;
    }

    const direction = getElementDirection(scroller);
    const rect = this.host.getBoundingClientRect();
    const along = direction === 'rtl' ? rect.right - event.clientX : event.clientX - rect.left;
    const max = scroller.scrollWidth - scroller.clientWidth;
    const from = scrollFromInlineStart(scroller, direction);
    const to = Math.min(max, Math.max(0, Math.round((along / rect.width) * scroller.scrollWidth - scroller.clientWidth / 2)));

    this.stopGlide();
    // jsdom has no matchMedia.
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.scrollToInline(scroller, to);

      return;
    }

    const startedAt = performance.now();
    const step = (): void => {
      const progress = Math.min(1, (performance.now() - startedAt) / GLIDE_MS);

      // Ease-out cubic: it never passes the target.
      this.scrollToInline(scroller, from + (to - from) * (1 - (1 - progress) ** 3));
      this.glideFrame = progress < 1 ? requestAnimationFrame(step) : null;
    };

    this.glideFrame = requestAnimationFrame(step);
  };

  private readonly stopGlide = (): void => {
    if (this.glideFrame !== null) {
      cancelAnimationFrame(this.glideFrame);
      this.glideFrame = null;
    }
  };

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
    this.stopGlide();
    this.drag = this.sideways
      ? { start: event.clientX, startScroll: scrollFromInlineStart(scroller, getElementDirection(scroller)), pointerId: event.pointerId }
      : { start: event.clientY, startScroll: scroller.scrollTop, pointerId: event.pointerId };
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
    if (this.sideways) {
      const free = this.host.clientWidth - this.thumbWidth(scroller);
      const moved = (event.clientX - this.drag.start) * (getElementDirection(scroller) === 'rtl' ? -1 : 1);

      if (free > 0) {
        this.scrollToInline(scroller, this.drag.startScroll + moved * ((scroller.scrollWidth - scroller.clientWidth) / free));
      }

      return;
    }

    const trackHeight = this.track(scroller).height;
    const travel = trackHeight - this.thumbHeight(scroller, trackHeight);

    if (travel <= 0) {
      return;
    }
    scroller.scrollTop = this.drag.startScroll +
      (event.clientY - this.drag.start) * ((scroller.scrollHeight - scroller.clientHeight) / travel);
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
