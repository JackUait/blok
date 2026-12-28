import { DRAG_CONFIG } from '../modules/drag/utils/drag.constants';
import { MOBILE_SCREEN_BREAKPOINT } from './constants';

/** Notion's touch drag starts after a press held this long (its raw drag module). */
const HOLD_MS = 500;

/**
 * A phone held by a finger: Notion shows no + and ⋮⋮ beside its blocks there.
 * main.css hides the block toolbar under the same query; keep the two equal.
 */
export const PHONE_TOUCH_QUERY = `(hover: none) and (pointer: coarse) and (max-width: ${MOBILE_SCREEN_BREAKPOINT}px)`;

export const isPhoneTouch = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia(PHONE_TOUCH_QUERY).matches;

export interface HeldPoint {
  clientX: number;
  clientY: number;
}

export interface TouchHoldHandlers {
  /** The press was held long enough: the finger now drags instead of scrolling. */
  onHold: (point: HeldPoint) => void;
  onMove: (point: HeldPoint) => void;
  onRelease: (point: HeldPoint, event: TouchEvent) => void;
  /** The system or a second finger ended the held touch. */
  onCancel: () => void;
}

interface Press {
  timer: ReturnType<typeof setTimeout>;
  start: HeldPoint;
  held: boolean;
  handlers: TouchHoldHandlers;
  ownMenu: boolean;
}

/** Touches that already have an owner. A card's touch bubbles on to the block that holds the board. */
const claimed = new WeakSet<Event>();

/**
 * Keeps a touch from every {@link TouchHold} above. For a control that starts
 * its own drag on the press: the block would be picked up too.
 * @param event - the control's touchstart
 */
export const claimTouch = (event: Event): void => {
  claimed.add(event);
};

const pointOf = (touch: Touch | undefined): HeldPoint | null =>
  touch === undefined ? null : { clientX: touch.clientX, clientY: touch.clientY };

/**
 * A drag by touch: a finger held still takes the thing under it, a finger
 * that moves first scrolls.
 */
export class TouchHold {
  private press: Press | null = null;

  /**
   * Watches one finger from its touchstart.
   * @param event - the touchstart
   * @param handlers - what the held finger does
   * @param options - ownMenu: the owner opens its own menu, so the platform's stays shut
   */
  public begin(event: TouchEvent, handlers: TouchHoldHandlers, options: { ownMenu?: boolean } = {}): void {
    this.cancel();

    const start = pointOf(event.touches[0]);

    if (event.touches.length !== 1 || start === null || claimed.has(event)) {
      return;
    }

    claimed.add(event);
    this.press = {
      timer: setTimeout(this.take, HOLD_MS),
      start,
      held: false,
      handlers,
      ownMenu: options.ownMenu === true,
    };
    this.listen(true);
  }

  /** Lets go of the finger without a word to the owner. */
  public cancel(): void {
    if (this.press === null) {
      return;
    }

    clearTimeout(this.press.timer);
    this.press = null;
    this.listen(false);
  }

  /**
   * On only while a press is watched: a non-passive touchmove on the document
   * makes every scroll wait for script.
   */
  private listen(on: boolean): void {
    if (on) {
      document.addEventListener('touchstart', this.abort, { capture: true, passive: true });
      document.addEventListener('touchmove', this.onMove, { passive: false });
      document.addEventListener('touchend', this.onEnd);
      document.addEventListener('touchcancel', this.abort);
      document.addEventListener('scroll', this.onScroll, { capture: true, passive: true });
      document.addEventListener('contextmenu', this.onContextMenu, true);
    } else {
      document.removeEventListener('touchstart', this.abort, { capture: true });
      document.removeEventListener('touchmove', this.onMove);
      document.removeEventListener('touchend', this.onEnd);
      document.removeEventListener('touchcancel', this.abort);
      document.removeEventListener('scroll', this.onScroll, { capture: true });
      document.removeEventListener('contextmenu', this.onContextMenu, true);
    }
  }

  private readonly take = (): void => {
    const press = this.press;

    if (press === null || press.held) {
      return;
    }

    clearTimeout(press.timer);
    press.held = true;
    press.handlers.onHold(press.start);
  };

  private readonly abort = (): void => {
    const press = this.press;

    this.cancel();

    if (press?.held === true) {
      press.handlers.onCancel();
    }
  };

  private readonly onScroll = (): void => {
    if (this.press?.held === false) {
      this.cancel();
    }
  };

  private readonly onMove = (event: TouchEvent): void => {
    const press = this.press;
    const point = pointOf(event.touches[0]);

    if (press === null || point === null) {
      return;
    }

    if (press.held) {
      event.preventDefault();
      press.handlers.onMove(point);
    } else if (Math.hypot(point.clientX - press.start.clientX, point.clientY - press.start.clientY) > DRAG_CONFIG.dragThreshold) {
      this.cancel();
    }
  };

  private readonly onEnd = (event: TouchEvent): void => {
    const press = this.press;
    const point = pointOf(event.changedTouches[0]);

    this.cancel();

    if (press?.held === true && point !== null) {
      press.handlers.onRelease(point, event);
    }
  };

  private readonly onContextMenu = (event: Event): void => {
    if (this.press?.ownMenu !== true) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    // The platform's own long press may be shorter: the finger felt it, so the hold counts from here.
    this.take();
  };
}
