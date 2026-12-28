/**
 * Scroll haze overlays for the Table tool.
 *
 * Adds gradient overlays on the left/right edges of the table wrapper
 * to indicate that the table content is horizontally scrollable.
 * Uses a passive scroll event listener with rAF throttling.
 */

import { DATA_ATTR } from '../../components/constants/data-attributes';
import { getElementDirection, scrollFromInlineStart } from '../../components/utils/direction';
import { runLayoutSteps, watchLayout } from '../../components/utils/layout-steps';
import type { LayoutStep } from '../../components/utils/layout-steps';

const HAZE_ATTR = 'data-blok-table-haze';
const HAZE_VISIBLE_ATTR = 'data-blok-table-haze-visible';

/** Minimum scrollLeft delta to consider "scrolled" (avoids sub-pixel flicker). */
const SCROLL_THRESHOLD = 1;

const HAZE_CLASSES = [
  'absolute',
  'top-0',
  'bottom-0',
  'w-12',
  'pointer-events-none',
  'opacity-0',
  'transition-opacity',
  'duration-150',
  'z-1',
];

const LEFT_HAZE_CLASSES = [
  'bg-linear-to-r',
  'from-white/80',
  'to-transparent',
];

const RIGHT_HAZE_CLASSES = [
  'bg-linear-to-l',
  'from-white/80',
  'to-transparent',
];

/**
 * Manages left/right gradient haze overlays that indicate
 * the table can be scrolled horizontally.
 */
export class TableScrollHaze {
  private leftHaze: HTMLDivElement | null = null;
  private rightHaze: HTMLDivElement | null = null;
  private scrollContainer: HTMLElement | null = null;
  private wrapper: HTMLElement | null = null;
  private boundOnScroll: (() => void) | null = null;
  private resizes: ReturnType<typeof watchLayout> | null = null;
  private ticking = false;

  /**
   * Create haze overlay elements and attach the scroll listener.
   *
   * @param wrapper - The table wrapper element (position: relative)
   * @param scrollContainer - The scroll container with overflow-x: auto
   */
  public init(wrapper: HTMLElement, scrollContainer: HTMLElement): void {
    this.scrollContainer = scrollContainer;
    this.wrapper = wrapper;

    this.leftHaze = this.createHazeElement('left');
    this.rightHaze = this.createHazeElement('right');

    wrapper.appendChild(this.leftHaze);
    wrapper.appendChild(this.rightHaze);

    this.boundOnScroll = (): void => {
      if (!this.ticking) {
        requestAnimationFrame(() => {
          this.syncVisibility();
          this.ticking = false;
        });
        this.ticking = true;
      }
    };

    scrollContainer.addEventListener('scroll', this.boundOnScroll, { passive: true });
    // A top-level table reaches the editor's edges only after its first layout (table-bleed.ts).
    this.resizes = watchLayout([scrollContainer], () => this.measure());

    this.syncVisibility();
  }

  /**
   * Recalculate haze visibility (e.g. after column resize or add/delete).
   */
  public update(): void {
    this.syncVisibility();
  }

  /**
   * Remove overlay elements and detach the scroll listener.
   */
  public destroy(): void {
    if (this.boundOnScroll && this.scrollContainer) {
      this.scrollContainer.removeEventListener('scroll', this.boundOnScroll);
    }

    this.resizes?.disconnect();
    this.resizes = null;
    this.leftHaze?.remove();
    this.rightHaze?.remove();

    this.leftHaze = null;
    this.rightHaze = null;
    this.scrollContainer = null;
    this.wrapper = null;
    this.boundOnScroll = null;
    this.ticking = false;
  }

  private createHazeElement(side: 'left' | 'right'): HTMLDivElement {
    const el = document.createElement('div');

    el.setAttribute(HAZE_ATTR, side);
    // Chrome, not content: showing or placing it on scroll is not an edit.
    el.setAttribute(DATA_ATTR.mutationFree, 'true');
    el.setAttribute('aria-hidden', 'true');
    el.classList.add(...HAZE_CLASSES, ...(side === 'left' ? LEFT_HAZE_CLASSES : RIGHT_HAZE_CLASSES));

    return el;
  }

  private syncVisibility(): void {
    runLayoutSteps([() => this.measure()]);
  }

  /** The first step of placing the hazes, for {@link runLayoutSteps}. */
  public measure(): LayoutStep | undefined {
    const sc = this.scrollContainer;

    if (!sc) {
      return undefined;
    }

    const { overflowX } = getComputedStyle(sc);
    const canScroll = overflowX === 'auto' || overflowX === 'scroll';
    const direction = getElementDirection(sc);
    const fromStart = canScroll ? scrollFromInlineStart(sc, direction) : 0;
    const maxScroll = canScroll ? sc.scrollWidth - sc.clientWidth : 0;
    const startHidden = fromStart > SCROLL_THRESHOLD;
    const endHidden = maxScroll > SCROLL_THRESHOLD && fromStart < maxScroll - SCROLL_THRESHOLD;
    const place = canScroll ? this.placeHazes() : null;

    return () => {
      place?.();
      this.setVisible(this.leftHaze, direction === 'rtl' ? endHidden : startHidden);
      this.setVisible(this.rightHaze, direction === 'rtl' ? startHidden : endHidden);

      return undefined;
    };
  }

  /**
   * Hazes hug the scroller's clip box. It is not the wrapper's content box:
   * the scroller hangs into the inline-end padding (pill room in tables.css),
   * and out to the editor's edges on a top-level table.
   * @returns what writes the places it measured
   */
  private placeHazes(): (() => void) | null {
    const { scrollContainer: sc, leftHaze, rightHaze, wrapper } = this;

    if (!leftHaze || !rightHaze || !sc || !wrapper) {
      return null;
    }

    const left = `${sc.offsetLeft}px`;
    const right = `${wrapper.clientWidth - sc.offsetLeft - sc.offsetWidth}px`;
    // The wrapper is taller than the scroller: the scroll thumb's rail is under it.
    const top = `${sc.offsetTop}px`;
    const bottom = `${Math.max(0, wrapper.clientHeight - sc.offsetTop - sc.offsetHeight)}px`;

    return () => {
      leftHaze.style.left = left;
      rightHaze.style.right = right;
      [leftHaze, rightHaze].forEach((haze) => {
        Object.assign(haze.style, { top, bottom });
      });
    };
  }

  private setVisible(el: HTMLElement | null, visible: boolean): void {
    if (!el) {
      return;
    }

    if (visible) {
      el.setAttribute(HAZE_VISIBLE_ATTR, '');
    } else {
      el.removeAttribute(HAZE_VISIBLE_ATTR);
    }
  }
}
