/** A finger that moved less than this is a tap. */
const TAP_SLOP = 8;
/** Pulled down by more than this part of what shows, the sheet closes. */
const CLOSE_PART = 0.4;
/** Pixels in a millisecond: a flick this fast decides on its own. */
const FLICK_SPEED = 0.5;
/** The time the speed of a flick is read over. */
const FLICK_MS = 100;

export interface SheetDragOptions {
  sheet: HTMLElement;
  /** The part that is always a grip. Anywhere else a list may scroll first. */
  head: HTMLElement;
  /** A finger takes the sheet: end any motion, so its place can be read. */
  onGrab: () => void;
  isFull: () => boolean;
  /** Whether the full height would show more. */
  canGrow: () => boolean;
  setFull: (full: boolean) => void;
  /** @param offset - how far under its highest place the sheet is now */
  onMove: (offset: number) => void;
  onClose: () => void;
  /** The finger let go and the sheet stays: at `offset`, full or not. */
  onSettle: (offset: number, full: boolean) => void;
}

interface Sample { y: number; time: number }

interface Pull {
  startX: number;
  startY: number;
  onHead: boolean;
  target: Element | null;
  samples: Sample[];
  /** Set once the finger moves the sheet. */
  active: { rest: number; visible: number; offset: number } | null;
}

/** A finger that pulls a sheet: down to close it, up to its full height. */
export class SheetDrag {
  private pull: Pull | null = null;

  constructor(private readonly options: SheetDragOptions) {
    const { sheet } = options;

    sheet.addEventListener('touchstart', this.onStart, { passive: true });
    // Not passive: a pull must hold the list still.
    sheet.addEventListener('touchmove', this.onMove, { passive: false });
    sheet.addEventListener('touchend', this.onEnd);
    sheet.addEventListener('touchcancel', this.giveUp);
  }

  public destroy(): void {
    const { sheet } = this.options;

    this.pull = null;
    sheet.removeEventListener('touchstart', this.onStart);
    sheet.removeEventListener('touchmove', this.onMove);
    sheet.removeEventListener('touchend', this.onEnd);
    sheet.removeEventListener('touchcancel', this.giveUp);
  }

  private readonly onStart = (event: TouchEvent): void => {
    if (event.touches.length !== 1) {
      this.giveUp();

      return;
    }
    const [ finger ] = event.touches;
    const target = event.target instanceof Element ? event.target : null;

    this.pull = {
      startX: finger.clientX,
      startY: finger.clientY,
      onHead: this.options.head.contains(target),
      target,
      samples: [ { y: finger.clientY, time: performance.now() } ],
      active: null,
    };
  };

  private readonly onMove = (event: TouchEvent): void => {
    const { pull } = this;

    if (pull === null || event.touches.length !== 1) {
      return;
    }
    const [ finger ] = event.touches;
    const down = finger.clientY - pull.startY;

    if (pull.active === null && !this.mayPull(pull, down, finger.clientX - pull.startX)) {
      this.pull = null;

      return;
    }
    if (event.cancelable) {
      event.preventDefault();
    }
    pull.samples.push({ y: finger.clientY, time: performance.now() });

    if (pull.active === null && Math.abs(down) < TAP_SLOP) {
      return;
    }
    pull.active ??= this.lift();
    pull.active.offset = Math.max(0, pull.active.rest + down);
    this.options.onMove(pull.active.offset);
  };

  private mayPull(pull: Pull, down: number, aside: number): boolean {
    if (pull.onHead) {
      return true;
    }

    return down > 0 && down > Math.abs(aside) && !this.isScrolled(pull.target);
  }

  /** Whether a list between the finger and the sheet is not at its top. */
  private isScrolled(part: Element | null): boolean {
    if (part === null || part === this.options.sheet) {
      return false;
    }

    return part.scrollTop > 0 || this.isScrolled(part.parentElement);
  }

  /** Takes the full height at once, moved down by what it added: only a transform changes from here on. */
  private lift(): { rest: number; visible: number; offset: number } {
    const { sheet, onGrab, isFull, canGrow, setFull } = this.options;

    onGrab();
    const visible = sheet.offsetHeight;

    if (isFull() || !canGrow()) {
      return { rest: 0, visible, offset: 0 };
    }
    setFull(true);
    const rest = sheet.offsetHeight - visible;

    return { rest, visible, offset: rest };
  }

  private readonly onEnd = (): void => {
    const { pull } = this;

    this.pull = null;
    if (pull === null || pull.active === null) {
      return;
    }
    const { rest, visible, offset } = pull.active;
    const speed = this.speedOf(pull.samples);

    if (speed > FLICK_SPEED || (speed > -FLICK_SPEED && offset - rest > visible * CLOSE_PART)) {
      this.options.onClose();

      return;
    }
    const grows = rest > 0 && (speed < -FLICK_SPEED || offset < rest / 2);

    this.settle(rest, grows);
  };

  private readonly giveUp = (): void => {
    const active = this.pull?.active;

    this.pull = null;
    if (active !== null && active !== undefined) {
      this.settle(active.rest, false);
    }
  };

  private settle(rest: number, grows: boolean): void {
    this.options.onSettle(grows ? 0 : rest, grows || (rest === 0 && this.options.isFull()));
  }

  /** Down is positive. A finger that rested before it let go has no speed. */
  private speedOf(samples: Sample[]): number {
    const now = performance.now();
    const recent = samples
      .filter(({ time }) => now - time <= FLICK_MS)
      // Only the last way it went: a finger that turned back does not flick.
      .reduce<Sample[]>((way, next) => {
        const before = way[way.length - 2];
        const last = way[way.length - 1];
        const turned = before !== undefined && Math.sign(last.y - before.y) !== Math.sign(next.y - last.y);

        return turned ? [last, next] : [...way, next];
      }, []);
    const first = recent[0];
    const last = recent[recent.length - 1];

    return recent.length < 2 || last.time === first.time ? 0 : (last.y - first.y) / (last.time - first.time);
  }
}
