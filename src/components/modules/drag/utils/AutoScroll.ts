/**
 * AutoScroll utility for drag operations
 * Handles scrolling the viewport or a scrollable container when the cursor is near edges
 */

import { DRAG_CONFIG } from './drag.constants';

/** The client-px band the zones hug, on one axis. */
export interface ScrollBand {
  start: number;
  end: number;
  /** Where the window ends. Default: the inner size of the window. */
  windowEnd?: number;
}

/**
 * The part of a scroller the window shows.
 * @param scroller - what scrolls, or null for the window
 * @param axis - the scroll direction
 * @param windowEnd - the window's size on that axis
 */
export const visibleBand = (
  scroller: HTMLElement | null,
  axis: 'x' | 'y' = 'y',
  windowEnd = axis === 'y' ? window.innerHeight : window.innerWidth
): Required<ScrollBand> => {
  const rect = scroller?.getBoundingClientRect();

  if (rect === undefined) {
    return { start: 0, end: windowEnd, windowEnd };
  }

  return axis === 'y'
    ? { start: Math.max(0, rect.top), end: Math.min(windowEnd, rect.bottom), windowEnd }
    : { start: Math.max(0, rect.left), end: Math.min(windowEnd, rect.right), windowEnd };
};

/**
 * Speed-curve mode. Without it, AutoScroll keeps the block drag's fixed
 * 50px zone and 10px per frame.
 */
export interface AutoScrollOptions {
  /** Default 'y'. */
  axis?: 'x' | 'y';
  /** The client-px band whose edges the zones hug. Default: the window. */
  bounds?: () => ScrollBand;
  /** px/ms at a distance from the nearest edge; 0 means out of the zone. */
  speed: (distance: number) => number;
  /** Least time between two steps. Default: every frame. */
  stepMs?: number;
  /** After a step that moved the scroller: a still pointer fires no move, so re-run hit tests here. */
  onStep?: () => void;
  /**
   * Notion's block drag: the move that enters the band does not scroll; the
   * next move inside it does, and from then on a still pointer keeps scrolling.
   */
  armOnSecondMove?: boolean;
  /**
   * A pointer past the scroller's edge scrolls at full speed. With this set, a
   * pointer still in the window (over a top bar) does not. 'window': one past
   * the window does. 'running': one past the window keeps a scroll going and
   * starts none.
   */
  pastEdge?: 'window' | 'running';
  /** The most time one step makes up for, so a stalled frame makes no jump. Default: all of it. */
  longestStepMs?: number;
  /** Whole pixels, moved at once: a host's `scroll-behavior: smooth` would defer the move and read as the end. */
  instant?: boolean;
  /** At the end of the content, wait for the next move. */
  stopsAtEnd?: boolean;
}

/**
 * Notion's steps land about 72 times a second live, whatever the pointer
 * does (r8: 37px steps and 269px per 100ms 50px in). Speeds below are per ms.
 */
const NOTION_TICK_MS = 1000 / 72;

/**
 * Notion's edge-scroll speed for a scroller of `size` px: a band of 10% of the
 * size (at least 20px), and a speed that rises with the square of the depth
 * into the band, from size/600 px per tick to 3 * size / 60.
 * @param size - the scroller's height
 * @returns speed in px per ms for a distance from the edge
 */
export const notionEdgeScrollSpeed = (size: number) => (distance: number): number => {
  const band = Math.max(20, size * 0.1);

  if (distance >= band) {
    return 0;
  }

  const depth = (band - distance) / band;
  const slowest = size / 10 / 60;
  const perTick = slowest + (3 * size / 60 - slowest) * Math.min(depth * depth, 1);

  return perTick / NOTION_TICK_MS;
};

/**
 * Notion's lasso and text-drag bands end between 110 and 116px in on a 1556px
 * scroller (r14: none at 116 and 120, a scroll at 106 and 110), not at the block
 * drag's 10%. A fit from one scroller height.
 */
const SELECTION_BAND_FRACTION = 0.0725;

/**
 * Notion's edge-scroll speed for a lasso or a text drag: the block drag's
 * speeds, in a narrower band.
 * @param size - the scroller's height
 * @returns speed in px per ms for a distance from the edge
 */
export const notionSelectionScrollSpeed = (size: number) => {
  const speed = notionEdgeScrollSpeed(size);
  const band = size * SELECTION_BAND_FRACTION;

  return (distance: number): number => distance < band ? speed(distance) : 0;
};

export class AutoScroll {
  private scrollContainer: HTMLElement | null;
  private animationFrameId: number | null = null;
  private scrollDirection: 'up' | 'down' | null = null;
  private readonly options: AutoScrollOptions | undefined;
  /** Latest pointer coordinate on the option's axis. */
  private coord = 0;
  /** Time of the last step; null until the loop's first frame. */
  private lastStep: number | null = null;
  /** Scroll asked for but not applied yet: Firefox keeps whole pixels, so a slow step's fraction is carried. */
  private pending = 0;
  /** Whether the previous pointer position was in the band (armOnSecondMove). */
  private wasInBand = false;

  constructor(scrollContainer: HTMLElement | null, options?: AutoScrollOptions) {
    this.scrollContainer = scrollContainer;
    this.options = options;
  }

  /**
   * Starts auto-scrolling based on cursor position
   * @param clientY - Current cursor position: Y, or X with the 'x' axis option
   */
  start(clientY: number): void {
    if (this.options !== undefined) {
      this.coord = clientY;
      const armed = this.options.armOnSecondMove !== true || this.wasInBand;

      this.wasInBand = this.options.armOnSecondMove === true && this.velocity() !== 0;
      // Notion's database drag ends at once; the block drag's next frame ends it.
      if (this.options.pastEdge === 'running' && !this.wasInBand) {
        this.stop();

        return;
      }
      if (armed && this.animationFrameId === null) {
        this.animationFrameId = requestAnimationFrame(this.tick);
      }

      return;
    }
    // Determine scroll zones based on viewport
    const viewportHeight = window.innerHeight;
    const scrollUp = clientY < DRAG_CONFIG.autoScrollZone;
    const scrollDown = clientY > viewportHeight - DRAG_CONFIG.autoScrollZone;

    // Stop if we're not in a scroll zone or direction changed
    if (!scrollUp && !scrollDown) {
      this.stop();
      return;
    }

    const newDirection: 'up' | 'down' = scrollUp ? 'up' : 'down';

    // If direction changed, restart
    if (this.scrollDirection !== newDirection) {
      this.stop();
      this.scrollDirection = newDirection;
    }

    // Don't start a new loop if one is already running
    if (this.animationFrameId !== null) {
      return;
    }

    this.animationFrameId = requestAnimationFrame(this.scroll.bind(this));
  }

  /**
   * Stops auto-scrolling
   */
  stop(): void {
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    this.scrollDirection = null;
    this.lastStep = null;
    this.pending = 0;
    this.wasInBand = false;
  }

  /** px/ms toward the nearer edge at the latest pointer position; 0 outside the band. */
  private velocity(): number {
    const options = this.options;

    if (options === undefined) {
      return 0;
    }
    const axis = options.axis ?? 'y';
    const { start, end, windowEnd = axis === 'y' ? window.innerHeight : window.innerWidth } = options.bounds?.() ?? visibleBand(null, axis);

    if (options.pastEdge !== undefined && !this.reaches(options.pastEdge, start, end, windowEnd)) {
      return 0;
    }

    const toEnd = end - this.coord;
    const toStart = this.coord - start;

    return toEnd <= toStart ? options.speed(Math.max(0, toEnd)) : -options.speed(Math.max(0, toStart));
  }

  /** Whether the pointer may scroll from where it is: see {@link AutoScrollOptions.pastEdge}. */
  private reaches(pastEdge: 'window' | 'running', start: number, end: number, windowEnd: number): boolean {
    if (this.coord < 0 || this.coord > windowEnd) {
      return pastEdge === 'window' || this.animationFrameId !== null;
    }

    return this.coord >= start && this.coord <= end;
  }

  /** One frame of the speed-curve mode. */
  private readonly tick = (now: number): void => {
    const options = this.options;

    if (options === undefined) {
      return;
    }
    const axis = options.axis ?? 'y';
    const velocity = this.velocity();

    if (velocity === 0) {
      this.animationFrameId = null;
      this.lastStep = null;
      this.pending = 0;

      return;
    }
    this.animationFrameId = requestAnimationFrame(this.tick);
    if (this.lastStep === null) {
      this.lastStep = now;

      return;
    }
    const elapsed = now - this.lastStep;

    if (elapsed < (options.stepMs ?? 0)) {
      return;
    }
    this.lastStep = now;

    const { moved, atEnd } = this.scrollBy(axis, velocity * Math.min(elapsed, options.longestStepMs ?? Infinity));

    if (atEnd && options.stopsAtEnd === true) {
      this.stop();
    }
    if (moved) {
      options.onStep?.();
    }
  };

  private scrollBy(axis: 'x' | 'y', delta: number): { moved: boolean; atEnd: boolean } {
    const el = this.scrollContainer;
    const want = this.pending + delta;
    const step = this.options?.instant === true ? Math.trunc(want) : want;
    const read = (): number => {
      if (el !== null) {
        return axis === 'y' ? el.scrollTop : el.scrollLeft;
      }

      return axis === 'y' ? window.scrollY : window.scrollX;
    };
    const before = read();

    if (this.options?.instant === true) {
      this.scrollAtOnce(axis, step);
    } else if (el === null) {
      window.scrollBy(axis === 'x' ? step : 0, axis === 'y' ? step : 0);
    } else if (axis === 'y') {
      el.scrollTop = before + step;
    } else {
      el.scrollLeft = before + step;
    }

    const moved = read() - before;
    // A whole pixel asked for and none moved: the scroller is at its end, so drop the carry.
    const atEnd = moved === 0 && Math.abs(want) >= 1;

    this.pending = atEnd ? 0 : want - moved;

    return { moved: moved !== 0, atEnd };
  }

  private scrollAtOnce(axis: 'x' | 'y', step: number): void {
    if (step !== 0) {
      (this.scrollContainer ?? window).scrollBy({ [axis === 'y' ? 'top' : 'left']: step, behavior: 'instant' });
    }
  }

  /**
   * Performs the actual scroll operation
   */
  private scroll(): void {
    if (this.scrollDirection === null) {
      return;
    }

    const direction = this.scrollDirection === 'up' ? -1 : 1;
    const scrollAmount = direction * DRAG_CONFIG.autoScrollSpeed;

    if (this.scrollContainer) {
      this.scrollContainer.scrollTop += scrollAmount;
    } else {
      window.scrollBy(0, scrollAmount);
    }

    this.animationFrameId = requestAnimationFrame(this.scroll.bind(this));
  }

  /**
   * Destroys the AutoScroll instance and cleans up
   */
  destroy(): void {
    this.stop();
  }
}
