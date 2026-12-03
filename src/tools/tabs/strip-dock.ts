import { getElementDirection } from '../../components/utils/direction';
import { prefersReducedMotion } from '../../components/utils/reduced-motion';
import { TABS_ATTR } from './constants';
import { revealIndicator, type StripAxis } from './motion';
import type { TabsLayout } from './types';

// The column the tabs make on the side: --blok-tabs-side-width.
const COLUMN_PX = 168;
// The tray sits this far inside the place the tabs will take.
const TRAY_INSET_PX = 5;
// On top the tray stands in the gap above the card and reaches a little into it.
const TRAY_TOP_ABOVE_PX = 12;
const TRAY_TOP_HEIGHT_PX = 34;
const RETURN_MS = 300;
// --blok-tabs-settle. WAAPI cannot read a CSS var.
const EASE_SETTLE = 'cubic-bezier(0.22, 1, 0.36, 1)';

export interface StripDockOptions {
  /** The tabs block's root: the tray is measured against it. */
  root: HTMLElement;
  /** The view on screen. */
  view(): TabsLayout;
  /** False in a block too narrow for a column. */
  canLift(): boolean;
  /** The tabs were put down in the tray of the other view. */
  onDock(view: TabsLayout): void;
}

export interface StripDock {
  isLifted(): boolean;
  /** Every tab leaves the strip as one card, held where the pointer is. */
  lift(event: PointerEvent): void;
  /** Carry the card and light the tray when the pointer is over it. */
  move(event: PointerEvent): void;
  /** Put the tabs down: in the tray when over it and `commit`, else back where they were. */
  release(commit: boolean): void;
}

/**
 * The second drag of the strip: pulled away from it, all the tabs lift off as
 * one card and can be put down on the other side of the block.
 * The tray lives in the strip, which is mutation-free, so it is never a block edit.
 * @param strip - the tab strip
 * @param scroller - the element holding the pills; it becomes the card
 * @param options - the block and its callbacks
 */
export const createStripDock = (strip: HTMLElement, scroller: HTMLElement, options: StripDockOptions): StripDock => {
  const state = { lifted: false, over: false, grabX: 0, grabY: 0 };
  const target = (): TabsLayout => (options.view() === 'side' ? 'top' : 'side');

  const tray = (): HTMLElement => {
    const existing = strip.querySelector<HTMLElement>(`[${TABS_ATTR.tray}]`);

    if (existing !== null) {
      return existing;
    }

    const element = document.createElement('div');

    element.setAttribute(TABS_ATTR.tray, '');
    element.setAttribute('aria-hidden', 'true');
    strip.appendChild(element);

    return element;
  };

  /** The tray takes the place the tabs will take: a column, or a strip one tab tall. */
  const placeTray = (): void => {
    const element = tray();
    const stripBox = strip.getBoundingClientRect();
    const box = options.root.getBoundingClientRect();
    const toSide = target() === 'side';
    const place = toSide
      ? {
        start: TRAY_INSET_PX,
        top: stripBox.height - 1 + TRAY_INSET_PX,
        width: COLUMN_PX - TRAY_INSET_PX * 2,
        height: box.height - stripBox.height + 1 - TRAY_INSET_PX * 2,
      }
      : {
        start: stripBox.width - 1 + TRAY_INSET_PX,
        top: -TRAY_TOP_ABOVE_PX,
        width: box.width - stripBox.width + 1 - TRAY_INSET_PX * 2,
        height: TRAY_TOP_HEIGHT_PX,
      };

    element.setAttribute('data-to', target());
    element.style.insetInlineStart = `${place.start}px`;
    element.style.top = `${place.top}px`;
    element.style.width = `${place.width}px`;
    element.style.height = `${place.height}px`;
  };

  /** Is the pointer over the place the tabs would take on the other side? */
  const isOverTray = (event: PointerEvent): boolean => {
    const box = options.root.getBoundingClientRect();
    const fromStart = getElementDirection(strip) === 'rtl' ? box.right - event.clientX : event.clientX - box.left;
    const down = event.clientY - box.top;

    return target() === 'side'
      ? down > 44 && fromStart < 220
      : down < 48 && fromStart > 150;
  };

  const follow = (event: PointerEvent): void => {
    scroller.style.removeProperty('transform');

    const base = scroller.getBoundingClientRect();
    // The hold stays inside the card, however the card changed shape.
    const holdX = Math.max(12, Math.min(state.grabX, base.width - 12));
    const holdY = Math.max(8, Math.min(state.grabY, base.height - 8));

    scroller.style.setProperty('transform', `translate(${event.clientX - holdX - base.left}px, ${event.clientY - holdY - base.top}px)`);
  };

  return {
    isLifted: () => state.lifted,

    lift(event: PointerEvent): void {
      const box = scroller.getBoundingClientRect();

      state.lifted = true;
      state.over = false;
      state.grabX = event.clientX - box.left;
      state.grabY = event.clientY - box.top;
      strip.setAttribute('data-lifted', '');
      placeTray();
    },

    move(event: PointerEvent): void {
      if (!state.lifted) {
        return;
      }

      state.over = isOverTray(event);
      tray().toggleAttribute('data-on', state.over);
      follow(event);
    },

    release(commit: boolean): void {
      if (!state.lifted) {
        return;
      }

      const docked = commit && state.over;

      state.lifted = false;
      state.over = false;
      tray().removeAttribute('data-on');

      if (docked) {
        // The block reads where the card is before it turns, so the tabs fly from the pointer.
        options.onDock(target());
      }

      const back = scroller.style.transform;

      scroller.style.removeProperty('transform');
      strip.removeAttribute('data-lifted');

      if (docked || back === '' || typeof scroller.animate !== 'function' || prefersReducedMotion()) {
        return;
      }

      scroller.animate([{ transform: back }, { transform: 'none' }], { duration: RETURN_MS, easing: EASE_SETTLE });

      const indicator = scroller.querySelector<HTMLElement>(`[${TABS_ATTR.indicator}]`);

      if (indicator !== null) {
        revealIndicator(indicator, RETURN_MS + 40, 0.7);
      }
    },
  };
};

/** Distance of a pointer move across the strip: the way that lifts, never the way that reorders. */
export const awayFromStrip = (axis: StripAxis, dx: number, dy: number): number =>
  Math.abs(axis === 'block' ? dx : dy);
