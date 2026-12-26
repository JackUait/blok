import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DatabaseCardDrag } from '../../../../src/tools/database/database-card-drag';
import type { CardDragResult } from '../../../../src/tools/database/database-card-drag';

const COLUMN = 276;
const GAP = 12;
const INSET = 26;
const COLUMNS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const Y = 130;

let frames: FrameRequestCallback[] = [];
let clock = 0;

/** Draws frames `gap` ms apart until `ms` have passed. */
const run = (ms: number, gap = 16): void => {
  for (const end = clock + ms; clock + gap <= end;) {
    clock += gap;
    const queued = frames;

    frames = [];
    queued.forEach((frame) => frame(clock));
  }
};

const touch = (type: string, target: EventTarget, x: number): void => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const point = { clientX: x, clientY: Y, identifier: 0, target };

  Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : [point] });
  Object.defineProperty(event, 'changedTouches', { value: [point] });
  target.dispatchEvent(event);
};

const node = (attributes: Record<string, string>, rect: () => DOMRect): HTMLElement => {
  const el = document.createElement('div');

  Object.entries(attributes).forEach(([name, value]) => el.setAttribute(name, value));
  Object.defineProperty(el, 'getBoundingClientRect', { value: rect });

  return el;
};

interface Board {
  scroller: HTMLElement;
  source: HTMLElement;
  drag: DatabaseCardDrag;
  /** The left and right of a column on the screen. */
  column: (id: string) => { left: number; right: number };
  /** How far the board has scrolled, forward being positive in both directions of writing. */
  scrolled: () => number;
  /** A point so many px in from the edge the board scrolls toward. */
  edge: (depth: number) => number;
}

describe('a board card moved by a finger', () => {
  const onDrop = vi.fn<(result: CardDragResult) => void>();
  const drags: DatabaseCardDrag[] = [];

  const makeBoard = (width: number, rtl: boolean): Board => {
    vi.stubGlobal('innerWidth', width);
    const range = INSET * 2 + COLUMNS.length * (COLUMN + GAP) - GAP - width;
    const state = { left: 0 };
    const column = (id: string): { left: number; right: number } => {
      const near = INSET + COLUMNS.indexOf(id) * (COLUMN + GAP);
      const left = (rtl ? width - near - COLUMN : near) - state.left;

      return { left, right: left + COLUMN };
    };
    const scroller = node({ 'data-blok-database-board': '' }, () => new DOMRect(0, 100, width, 400));

    scroller.dir = rtl ? 'rtl' : 'ltr';
    scroller.style.overflowX = 'auto';
    Object.defineProperty(scroller, 'scrollWidth', { value: width + range });
    Object.defineProperty(scroller, 'clientWidth', { value: width });
    Object.defineProperty(scroller, 'scrollLeft', {
      get: () => state.left,
      set: (value: number) => {
        state.left = rtl ? Math.max(-range, Math.min(0, value)) : Math.min(range, Math.max(0, value));
      },
    });
    COLUMNS.forEach((id) => {
      const el = node({ 'data-blok-database-column': '', 'data-option-id': id }, () => new DOMRect(column(id).left, 100, COLUMN, 400));

      el.append(node({ 'data-blok-database-card': '', 'data-row-id': `${id}-1` }, () => new DOMRect(column(id).left + 8, 120, 260, 60)));
      scroller.append(el);
    });
    const wrapper = document.createElement('div');

    wrapper.append(scroller);
    document.body.append(wrapper);
    const source = scroller.querySelector<HTMLElement>('[data-row-id="a-1"]') as HTMLElement;
    const drag = new DatabaseCardDrag({ wrapper, onDrop });

    drags.push(drag);
    source.addEventListener('touchstart', (event) => drag.beginTouch(event, 'a-1', source, vi.fn()));

    return {
      scroller, source, drag, column,
      scrolled: () => rtl ? -state.left : state.left,
      edge: (depth) => rtl ? depth : width - depth,
    };
  };

  const lift = (board: Board): void => {
    const { left } = board.column('a');

    touch('touchstart', board.source, left + 60);
    vi.advanceTimersByTime(500);
    touch('touchmove', board.source, left + 80);
  };

  const restAt = (board: Board, x: number): void => {
    touch('touchmove', board.source, x - 1);
    touch('touchmove', board.source, x);
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onDrop.mockClear();
    frames = [];
    clock = 0;
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal('cancelAnimationFrame', () => {
      frames = [];
    });
  });

  afterEach(() => {
    drags.splice(0).forEach((drag) => drag.destroy());
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const CASES = [320, 344, 390].flatMap((width) => [false, true].map((rtl) => ({ width, rtl })));

  describe.each(CASES)('$width wide, right to left: $rtl', ({ width, rtl }) => {
    it('drops a card let go in the gap in the nearest column, and the line shows it first', () => {
      const board = makeBoard(width, rtl);

      lift(board);
      board.scroller.scrollLeft = rtl ? -100 : 100;
      const { left, right } = board.column('b');
      const x = rtl ? right + 4 : left - 4;

      touch('touchmove', board.source, x);
      // The line of the slot before it is still fading out.
      const line = [...document.querySelectorAll<HTMLElement>('[data-blok-database-drop-line]')].at(-1);

      expect(line?.style.left).toBe(`${left + 8}px`);
      touch('touchend', board.source, x);
      expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'a-1', toOptionId: 'b' }));
    });
  });

  it('makes no jump after a frame that took long', () => {
    const board = makeBoard(390, false);

    lift(board);
    restAt(board, board.edge(2));
    run(160);
    const before = board.scrolled();

    run(467, 467);

    expect(board.scrolled() - before).toBeGreaterThan(0);
    expect(board.scrolled() - before).toBeLessThan(60);
  });

  it('leaves a mouse as it was: a lift in the gap moves nothing', () => {
    const board = makeBoard(390, false);
    const { left } = board.column('a');
    const mouse = (type: string, x: number): boolean => document.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: Y }));

    board.drag.beginTracking('a-1', left + 60, Y, board.source);
    mouse('pointermove', left + 100);
    mouse('pointermove', board.column('a').right + 8);
    mouse('pointerup', board.column('a').right + 8);

    expect(onDrop).not.toHaveBeenCalled();
  });
});
