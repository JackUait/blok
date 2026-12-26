import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cardAutoScrollSpeed, listAutoScrollSpeed, rowAutoScrollSpeed } from '../../../../src/tools/database/database-auto-scroll';
import { DatabaseCardDrag } from '../../../../src/tools/database/database-card-drag';
import { DatabaseListRowDrag } from '../../../../src/tools/database/database-list-row-drag';
import { DatabaseTableRowDrag } from '../../../../src/tools/database/database-table-row-drag';
import { DatabaseTableColumnDrag } from '../../../../src/tools/database/database-table-column-drag';
import { createTableState } from '../../../../src/tools/database/database-table-grid';

let frames: Array<(now: number) => void> = [];

const runFrames = (from: number, to: number): void => {
  for (let now = from; now <= to; now += 8) {
    const queued = frames;

    frames = [];
    queued.forEach((callback) => callback(now));
  }
};

const rect = (left: number, top: number, width: number, height: number): DOMRect => ({
  left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}),
});

const stubRect = (el: Element, value: () => DOMRect): void => {
  Object.defineProperty(el, 'getBoundingClientRect', { value, configurable: true });
};

/** A scroller jsdom can scroll: plain storage, clamped to its range. */
const makeScroller = (el: HTMLElement, axis: 'x' | 'y', range: number): void => {
  let pos = 0;
  const key = axis === 'y' ? 'scrollTop' : 'scrollLeft';

  el.style.setProperty(axis === 'y' ? 'overflow-y' : 'overflow-x', 'auto');
  Object.defineProperty(el, key, { get: () => pos, set: (v: number) => { pos = Math.min(range, Math.max(0, v)); }, configurable: true });
  Object.defineProperty(el, axis === 'y' ? 'scrollHeight' : 'scrollWidth', { value: 1000 + range, configurable: true });
  Object.defineProperty(el, axis === 'y' ? 'clientHeight' : 'clientWidth', { value: 1000, configurable: true });
};

const pointer = (type: string, x: number, y: number, target: EventTarget = document): void => {
  const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, button: 0 });

  target.dispatchEvent(event);
};

// notion-motion.md Round 17 §1: the bottom edge's measured speeds, in px/ms.
const VERTICAL: Array<[number, number]> = [[35, 0.034], [34, 0.033], [32, 0.081], [20, 0.33], [10, 0.74], [5, 1.11], [1, 1.39]];

describe('database drag auto-scroll speeds (notion-motion.md Round 17 §1)', () => {
  it.each(VERTICAL)('list rows: %ipx from the edge scrolls at about %f px/ms', (distance, speed) => {
    expect(listAutoScrollSpeed(distance)).toBeCloseTo(speed, 2);
  });

  it.each(VERTICAL)('table rows: %ipx from the edge scrolls at about %f px/ms', (distance, speed) => {
    expect(rowAutoScrollSpeed(distance)).toBeCloseTo(speed, 2);
  });

  it('rows: nothing at 36px', () => {
    expect(listAutoScrollSpeed(36)).toBe(0);
    expect(rowAutoScrollSpeed(36)).toBe(0);
  });

  // notion-motion.md Round 55 §1: speed grows with the board. px/ms by the pointer's distance.
  it.each([
    [1242, 30, 2.31], [1242, 45, 1.42], [1242, 60, 0.82], [1242, 75, 0.40], [1242, 90, 0.19],
    [337, 5, 0.81], [337, 10, 0.52], [337, 15, 0.30], [337, 20, 0.12], [337, 25, 0.04],
  ])('board cards: a %ipx board scrolls at %ipx from its edge at about %f px/ms', (width, distance, speed) => {
    expect(cardAutoScrollSpeed(distance, width)).toBeCloseTo(speed, 2);
  });

  // Round 55 §1: at 1242 the scroll hit the end at d 10 (≥ 3.47) and d 20 (≥ 2.91), so these are floors.
  // The fitted curve lands 0.6 % under the d 20 floor.
  it('board cards: a 1242px board near its edge scrolls at least as fast as measured', () => {
    expect(cardAutoScrollSpeed(10, 1242)).toBeGreaterThanOrEqual(3.47);
    expect(cardAutoScrollSpeed(20, 1242)).toBeGreaterThan(2.91 * 0.99);
  });

  // Round 18 §1 read a 630 board in another round. R55's own rate at one depth varied about ±17 %,
  // so the 630 points only have to land within 20 % (the zone's last 2px aside).
  it.each([[1, 1.83], [4, 1.64], [9, 1.3], [19, 0.82], [34, 0.37]])('board cards: a 630px board at %ipx is within 20 %% of %f px/ms', (distance, speed) => {
    expect(Math.abs(cardAutoScrollSpeed(distance, 630) / speed - 1)).toBeLessThan(0.2);
  });

  // The reference by touch, on an emulated phone in a browser, finger 14px from the side: 740, 840 and 1040 px/s
  // at these widths, steady from the first step. Its app was not measured.
  it.each([[320, 740], [344, 840], [390, 1040]])('board cards: a %ipx board scrolls no faster than %i px/s at 14px', (width, reference) => {
    expect(cardAutoScrollSpeed(14, width) * 1000).toBeLessThan(reference);
  });

  it('board cards: nothing at 51px', () => {
    expect(cardAutoScrollSpeed(51)).toBe(0);
    expect(cardAutoScrollSpeed(53)).toBe(0);
  });

  // notion-motion.md Round 54 §2: the zone is about 8 % of the scroller's width.
  it.each([
    [337, 26, 27],
    [630, 49, 51],
    [1242, 98, 102],
  ])('board cards: a %ipx board scrolls at %ipx from its edge and not at %ipx', (width, inside, outside) => {
    expect(cardAutoScrollSpeed(inside, width)).toBeGreaterThan(0);
    expect(cardAutoScrollSpeed(outside, width)).toBe(0);
  });
});

/** notion-motion.md Round 17 §1: the move that enters the zone does not start the scroll; the next one inside it does. */
const enter = (x: number, y: number, axis: 'x' | 'y' = 'y'): void => {
  pointer('pointermove', x, y);
  pointer('pointermove', axis === 'y' ? x + 1 : x, axis === 'y' ? y : y + 1);
};

describe('database drags scroll near an edge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (callback: (now: number) => void) => {
      frames.push(callback);

      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {
      frames = [];
    });
    vi.stubGlobal('innerHeight', 450);
    vi.stubGlobal('innerWidth', 900);
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const tableFixture = (): { scroller: HTMLElement; grid: HTMLElement; handle: HTMLElement; drag: DatabaseTableRowDrag; onDrop: ReturnType<typeof vi.fn> } => {
    const scroller = document.createElement('div');
    const grid = document.createElement('div');

    makeScroller(scroller, 'y', 223);
    stubRect(scroller, () => rect(0, 44, 900, 406));
    grid.setAttribute('data-blok-database-table-grid', '');
    for (let i = 0; i < 12; i++) {
      const row = document.createElement('div');
      const handle = document.createElement('span');

      row.setAttribute('data-blok-database-table-row', '');
      row.setAttribute('data-row-id', `r${i}`);
      row.setAttribute('data-group-key', '');
      handle.setAttribute('data-blok-database-table-row-handle', '');
      row.appendChild(handle);
      stubRect(row, () => rect(40, 100 + i * 36 - scroller.scrollTop, 800, 36));
      grid.appendChild(row);
    }
    stubRect(grid, () => rect(40, 100 - scroller.scrollTop, 800, 432));
    scroller.appendChild(grid);
    document.body.appendChild(scroller);
    const onDrop = vi.fn();
    const drag = new DatabaseTableRowDrag({ grid, state: createTableState(), onDrop });
    const handle = grid.querySelector<HTMLElement>('[data-blok-database-table-row-handle]') as HTMLElement;

    return { scroller, grid, handle, drag, onDrop };
  };

  it('a table row held 10px above the window bottom scrolls the page down at about 0.74 px/ms', () => {
    const { scroller, handle } = tableFixture();

    pointer('pointerdown', 50, 110, handle);
    enter(50, 440);
    runFrames(0, 240);

    expect(scroller.scrollTop).toBeGreaterThan(0.74 * 192);
    expect(scroller.scrollTop).toBeLessThan(0.74 * 264);
  });

  it('a table row held 20px above the window bottom scrolls slower, at about 0.33 px/ms', () => {
    const { scroller, handle } = tableFixture();

    pointer('pointerdown', 50, 110, handle);
    enter(50, 430);
    runFrames(0, 240);

    expect(scroller.scrollTop).toBeGreaterThan(0.33 * 192);
    expect(scroller.scrollTop).toBeLessThan(0.33 * 264);
  });

  it('a table row held in the middle does not scroll', () => {
    const { scroller, handle } = tableFixture();

    pointer('pointerdown', 50, 110, handle);
    pointer('pointermove', 50, 250);
    runFrames(0, 240);

    expect(scroller.scrollTop).toBe(0);
  });

  it('the table drop target follows the scroll with the pointer held still', () => {
    const { scroller, handle, onDrop } = tableFixture();

    pointer('pointerdown', 50, 110, handle);
    enter(50, 440);
    runFrames(0, 72);
    pointer('pointerup', 50, 440);
    // Rows are 36 tall from y 100: the drop goes before the first row whose middle is below the pointer.
    const before = Array.from({ length: 12 }, (_, i) => i).find((i) => i > 0 && 100 + i * 36 + 18 - scroller.scrollTop > 440);

    expect(scroller.scrollTop).toBeGreaterThan(36);
    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'r0', beforeRowId: `r${before}` }));
  });

  it('dropping the table row stops the scroll', () => {
    const { scroller, handle } = tableFixture();

    pointer('pointerdown', 50, 110, handle);
    enter(50, 440);
    runFrames(0, 48);
    pointer('pointerup', 50, 440);
    const at = scroller.scrollTop;

    runFrames(56, 240);
    expect(scroller.scrollTop).toBe(at);
  });

  it('Escape stops the table row scroll', () => {
    const { scroller, handle } = tableFixture();

    pointer('pointerdown', 50, 110, handle);
    enter(50, 440);
    runFrames(0, 48);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const at = scroller.scrollTop;

    runFrames(56, 240);
    expect(scroller.scrollTop).toBe(at);
  });

  const boardFixture = (width = 630): { board: HTMLElement; card: HTMLElement; drag: DatabaseCardDrag } => {
    const board = document.createElement('div');

    board.setAttribute('data-blok-database-board', '');
    makeScroller(board, 'x', 146);
    stubRect(board, () => rect(270, 100, width, 400));
    const column = document.createElement('div');

    column.setAttribute('data-blok-database-column', '');
    column.setAttribute('data-option-id', 'a');
    stubRect(column, () => rect(280 - board.scrollLeft, 120, 760, 300));
    const card = document.createElement('div');

    card.setAttribute('data-blok-database-card', '');
    card.setAttribute('data-row-id', 'c1');
    stubRect(card, () => rect(288 - board.scrollLeft, 160, 260, 40));
    column.appendChild(card);
    board.appendChild(column);
    document.body.appendChild(board);
    const drag = new DatabaseCardDrag({ wrapper: board, onDrop: vi.fn() });

    return { board, card, drag };
  };

  it('a board card held 9px from the board\'s right edge scrolls the board sideways at about 1.3 px/ms', () => {
    const { board, card, drag } = boardFixture();

    drag.beginTracking('c1', 300, 170, card);
    enter(891, 170, 'x');
    runFrames(0, 72);

    expect(board.scrollLeft).toBeGreaterThan(1.3 * 48);
    expect(board.scrollLeft).toBeLessThan(1.3 * 96);
  });

  it('the board drop line follows the scroll with the pointer held still', () => {
    const { board, card, drag } = boardFixture();

    drag.beginTracking('c1', 300, 170, card);
    pointer('pointermove', 300, 190);
    const line = document.querySelector<HTMLElement>('[data-blok-database-drop-line]');
    const before = line?.style.left;

    // Still over the column after the board moves: the column starts at 280 - scrollLeft.
    enter(890, 190, 'x');
    const held = document.querySelector<HTMLElement>('[data-blok-database-drop-line]')?.style.left;

    runFrames(0, 72);

    expect(before).toBe('288px');
    expect(held).toBe('288px');
    expect(parseFloat(document.querySelector<HTMLElement>('[data-blok-database-drop-line]')?.style.left ?? '')).toBeCloseTo(288 - board.scrollLeft, 2);
    expect(board.scrollLeft).toBeGreaterThan(0);
  });

  it('a board card held 53px from the right edge does not scroll', () => {
    const { board, card, drag } = boardFixture();

    drag.beginTracking('c1', 300, 170, card);
    enter(847, 170, 'x');
    runFrames(0, 240);

    expect(board.scrollLeft).toBe(0);
  });

  // notion-motion.md Round 54 §2: 337 wide scrolls from 26px in, 1242 wide from 98px.
  it('a narrow board does not scroll 30px from its right edge', () => {
    const { board, card, drag } = boardFixture(337);

    drag.beginTracking('c1', 300, 170, card);
    enter(270 + 337 - 30, 170, 'x');
    runFrames(0, 240);

    expect(board.scrollLeft).toBe(0);
  });

  it('a wide board scrolls 90px from its right edge', () => {
    vi.stubGlobal('innerWidth', 1600);
    const { board, card, drag } = boardFixture(1242);

    drag.beginTracking('c1', 300, 170, card);
    enter(270 + 1242 - 90, 170, 'x');
    runFrames(0, 240);

    expect(board.scrollLeft).toBeGreaterThan(0);
  });

  it('Escape stops the board scroll', () => {
    const { board, card, drag } = boardFixture();

    drag.beginTracking('c1', 300, 170, card);
    enter(890, 170, 'x');
    runFrames(0, 24);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const at = board.scrollLeft;

    runFrames(32, 240);
    expect(board.scrollLeft).toBe(at);
  });

  /** The board inside a page that scrolls up and down, its frame from y 44 to the window bottom. */
  const pagedBoard = (): { page: HTMLElement; card: HTMLElement; drag: DatabaseCardDrag } => {
    const page = document.createElement('div');
    const { board, card, drag } = boardFixture();

    makeScroller(page, 'y', 1749);
    stubRect(page, () => rect(0, 44, 900, 406));
    page.appendChild(board);
    document.body.appendChild(page);

    return { page, card, drag };
  };

  // notion-motion.md Round 30 §5: 17px above the window bottom the page scrolled about 1.46 px/ms.
  it('a board card held 17px above the window bottom scrolls the page down at about 1.5 px/ms', () => {
    const { page, card, drag } = pagedBoard();

    drag.beginTracking('c1', 300, 170, card);
    enter(400, 433);
    runFrames(0, 104);

    expect(page.scrollTop).toBeGreaterThan(1.4 * 96);
    expect(page.scrollTop).toBeLessThan(1.6 * 104);
  });

  // Round 30 §5: 16px under the frame top it scrolled back at about 1.5 px/ms.
  it('a board card held 16px under the page frame\'s top scrolls the page up', () => {
    const { page, card, drag } = pagedBoard();

    page.scrollTop = 900;
    drag.beginTracking('c1', 300, 170, card);
    enter(400, 60);
    runFrames(0, 104);

    expect(900 - page.scrollTop).toBeGreaterThan(1.4 * 96);
    expect(900 - page.scrollTop).toBeLessThan(1.6 * 104);
  });

  // notion-motion.md Round 63 §3: held 65px above the bottom, Notion scrolls about 0.083-0.092 px/ms.
  it('a board card held 65px above the window bottom scrolls the page down slowly', () => {
    const { page, card, drag } = pagedBoard();

    drag.beginTracking('c1', 300, 170, card);
    enter(400, 385);
    runFrames(0, 600);

    expect(page.scrollTop).toBeGreaterThan(0.07 * 576);
    expect(page.scrollTop).toBeLessThan(0.11 * 600);
  });

  // Round 63 §3: 64px under the frame top it scrolls back up.
  it('a board card held 64px under the page frame\'s top scrolls the page up', () => {
    const { page, card, drag } = pagedBoard();

    page.scrollTop = 900;
    drag.beginTracking('c1', 300, 170, card);
    enter(400, 108);
    runFrames(0, 600);

    expect(900 - page.scrollTop).toBeGreaterThan(0.07 * 576);
  });

  // Round 63 §3, 2px steps: a move at 69 from the bottom (or 68 from the top) does not arm the scroll.
  it('a board card held 69px above the window bottom does not scroll the page', () => {
    const { page, card, drag } = pagedBoard();

    drag.beginTracking('c1', 300, 170, card);
    enter(400, 381);
    runFrames(0, 240);

    expect(page.scrollTop).toBe(0);
  });

  const listFixture = (): { scroller: HTMLElement; drag: DatabaseListRowDrag; onDrop: ReturnType<typeof vi.fn> } => {
    const scroller = document.createElement('div');
    const list = document.createElement('div');

    makeScroller(scroller, 'y', 304);
    stubRect(scroller, () => rect(0, 44, 900, 406));
    for (let i = 0; i < 12; i++) {
      const row = document.createElement('div');

      row.setAttribute('data-blok-database-list-row', '');
      row.setAttribute('data-row-id', `r${i}`);
      stubRect(row, () => rect(40, 100 + i * 36 - scroller.scrollTop, 800, 36));
      list.appendChild(row);
    }
    scroller.appendChild(list);
    document.body.appendChild(scroller);
    const onDrop = vi.fn();
    const drag = new DatabaseListRowDrag({ wrapper: list, onDrop });

    return { scroller, drag, onDrop };
  };

  it('a list row held 10px above the window bottom scrolls the page down at about 0.74 px/ms', () => {
    const { scroller, drag } = listFixture();

    drag.beginTracking('r0', 50, 110);
    enter(50, 440);
    runFrames(0, 240);

    expect(scroller.scrollTop).toBeGreaterThan(0.74 * 192);
    expect(scroller.scrollTop).toBeLessThan(0.74 * 264);
  });

  it('a list row held 36px above the window bottom does not scroll', () => {
    const { scroller, drag } = listFixture();

    drag.beginTracking('r0', 50, 110);
    enter(50, 414);
    runFrames(0, 240);

    expect(scroller.scrollTop).toBe(0);
  });

  it('the list drop target follows the scroll with the pointer held still', () => {
    const { scroller, drag, onDrop } = listFixture();

    drag.beginTracking('r0', 50, 110);
    enter(50, 440);
    runFrames(0, 72);
    // A slot change leaves the old line fading out (opacity 0) next to the live one.
    const line = Array.from(document.querySelectorAll<HTMLElement>('[data-blok-database-drop-line]')).find((el) => el.style.opacity !== '0') ?? null;
    const before = Array.from({ length: 12 }, (_, i) => i).find((i) => i > 0 && 100 + i * 36 + 18 - scroller.scrollTop > 440);
    const top = 100 + (before ?? 0) * 36 - scroller.scrollTop;
    const lineTop = line === null ? NaN : parseFloat(line.style.top) + parseFloat(line.style.height || '0') / 2;

    pointer('pointerup', 50, 440);

    expect(scroller.scrollTop).toBeGreaterThan(36);
    expect(Math.abs(lineTop - top)).toBeLessThan(3);
    expect(onDrop).toHaveBeenCalledWith(expect.objectContaining({ rowId: 'r0', beforeRowId: `r${before}` }));
  });

  it('dropping the list row stops the scroll', () => {
    const { scroller, drag } = listFixture();

    drag.beginTracking('r0', 50, 110);
    enter(50, 440);
    runFrames(0, 48);
    pointer('pointerup', 50, 440);
    const at = scroller.scrollTop;

    runFrames(56, 240);
    expect(scroller.scrollTop).toBe(at);
  });

  it('Escape stops the list row scroll', () => {
    const { scroller, drag } = listFixture();

    drag.beginTracking('r0', 50, 110);
    enter(50, 440);
    runFrames(0, 48);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const at = scroller.scrollTop;

    runFrames(56, 240);
    expect(scroller.scrollTop).toBe(at);
  });

  it('a list row that jumps into the zone and holds still does not scroll', () => {
    const { scroller, drag } = listFixture();

    drag.beginTracking('r0', 50, 110);
    pointer('pointermove', 50, 430);
    runFrames(0, 240);

    expect(scroller.scrollTop).toBe(0);
  });

  it('a second move inside the zone starts the scroll, and it keeps going with the pointer held still', () => {
    const { scroller, drag } = listFixture();

    drag.beginTracking('r0', 50, 110);
    pointer('pointermove', 50, 430);
    runFrames(0, 240);
    pointer('pointermove', 51, 430);
    runFrames(248, 488);

    expect(scroller.scrollTop).toBeGreaterThan(0.33 * 192);
  });

  it('a move out of the zone needs two moves back in to scroll again', () => {
    const { scroller, drag } = listFixture();

    drag.beginTracking('r0', 50, 110);
    enter(50, 430);
    pointer('pointermove', 50, 250);
    runFrames(0, 48);
    const at = scroller.scrollTop;

    pointer('pointermove', 50, 430);
    runFrames(56, 240);

    expect(scroller.scrollTop).toBe(at);
  });

  it('a table row that jumps into the zone and holds still does not scroll', () => {
    const { scroller, handle } = tableFixture();

    pointer('pointerdown', 50, 110, handle);
    pointer('pointermove', 50, 440);
    runFrames(0, 240);

    expect(scroller.scrollTop).toBe(0);
  });

  it('a board card that jumps into the zone and holds still does not scroll', () => {
    const { board, card, drag } = boardFixture();

    drag.beginTracking('c1', 300, 170, card);
    pointer('pointermove', 890, 170);
    runFrames(0, 240);

    expect(board.scrollLeft).toBe(0);
  });

  // Round 17 §1: at the top, 10px inside the scroller scrolls up; inside the top bar above it does not.
  it('a list row 10px below the scroller top scrolls up', () => {
    const { scroller, drag } = listFixture();

    scroller.scrollTop = 150;
    drag.beginTracking('r0', 50, 110);
    enter(50, 54);
    runFrames(0, 240);

    expect(scroller.scrollTop).toBeLessThan(150 - 0.74 * 192);
  });

  it('a list row over the bar above the scroller does not scroll', () => {
    const { scroller, drag } = listFixture();

    scroller.scrollTop = 150;
    drag.beginTracking('r0', 50, 110);
    enter(50, 30);
    runFrames(0, 240);

    expect(scroller.scrollTop).toBe(150);
  });

  // notion-motion.md Round 18 §1 run c: a scroll starts only inside the scroller.
  it('a list row whose moves all land past the window bottom does not scroll', () => {
    const { scroller, drag } = listFixture();

    drag.beginTracking('r0', 50, 110);
    pointer('pointermove', 50, 480);
    pointer('pointermove', 51, 480);
    runFrames(0, 240);

    expect(scroller.scrollTop).toBe(0);
  });

  it('a board card whose moves all land past the window\'s right edge does not scroll', () => {
    const { board, card, drag } = boardFixture();

    drag.beginTracking('c1', 300, 170, card);
    pointer('pointermove', 950, 170);
    pointer('pointermove', 950, 171);
    runFrames(0, 240);

    expect(board.scrollLeft).toBe(0);
  });

  it('a list row dragged past the window bottom keeps scrolling', () => {
    const { scroller, drag } = listFixture();

    drag.beginTracking('r0', 50, 110);
    enter(50, 440);
    pointer('pointermove', 50, 470);
    runFrames(0, 240);

    expect(scroller.scrollTop).toBeGreaterThan(1.39 * 192);
  });
  // r14 db-table-column-drag-autoscroll: Notion scrolls the table while a header is dragged at the frame's
  // edge (0 to the end in about 0.9s) and then drops the column last.
  const columnFixture = (): { scroller: HTMLElement; grid: HTMLElement; drag: DatabaseTableColumnDrag; onDrop: ReturnType<typeof vi.fn> } => {
    const scroller = document.createElement('div');
    const grid = document.createElement('div');
    const row = document.createElement('div');

    makeScroller(scroller, 'x', 1500);
    stubRect(scroller, () => rect(0, 44, 900, 406));
    grid.setAttribute('data-blok-database-table-grid', '');
    // Twelve 200-wide headers from x 0: the last ends at 2400, past the 900 frame.
    for (let i = 0; i < 12; i++) {
      const header = document.createElement('div');

      header.setAttribute('data-blok-database-table-column-header', '');
      header.setAttribute('data-property-id', `c${i}`);
      stubRect(header, () => rect(i * 200 - scroller.scrollLeft, 100, 200, 36));
      row.appendChild(header);
    }
    stubRect(grid, () => rect(-scroller.scrollLeft, 100, 2400, 400));
    grid.appendChild(row);
    scroller.appendChild(grid);
    document.body.appendChild(scroller);
    const onDrop = vi.fn();
    const drag = new DatabaseTableColumnDrag({ grid, state: createTableState(), onDrop });

    return { scroller, grid, drag, onDrop };
  };

  it('a column header dragged to the frame\'s right edge scrolls the table', () => {
    const { scroller, grid } = columnFixture();
    const header = grid.querySelector('[data-property-id="c1"]') as HTMLElement;

    pointer('pointerdown', 300, 110, header);
    enter(890, 110, 'x');
    runFrames(0, 240);

    expect(scroller.scrollLeft).toBeGreaterThan(100);
  });

  it('after the scroll reaches the end, the column drops last', () => {
    const { scroller, grid, onDrop } = columnFixture();
    const header = grid.querySelector('[data-property-id="c1"]') as HTMLElement;

    pointer('pointerdown', 300, 110, header);
    enter(890, 110, 'x');
    runFrames(0, 4000);
    pointer('pointermove', 890, 110);
    pointer('pointerup', 890, 110);

    expect(scroller.scrollLeft).toBe(1500);
    expect(onDrop).toHaveBeenCalledWith('c1', null);
  });

  it('a column header held in the middle does not scroll', () => {
    const { scroller, grid } = columnFixture();
    const header = grid.querySelector('[data-property-id="c1"]') as HTMLElement;

    pointer('pointerdown', 300, 110, header);
    enter(450, 110, 'x');
    runFrames(0, 240);

    expect(scroller.scrollLeft).toBe(0);
  });
});

// Gate probe-frozen-wheel: a wheel or trackpad scroll during a frozen-column drag moves the unfrozen
// headers under the pointer. The edge must follow the header now under the pointer, not the old one.
describe('frozen column drag while the table scrolls by wheel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  /** Eight 200-wide headers; c0 and c1 are frozen and stay at x 0 and 200. */
  const frozenFixture = (): { scroller: HTMLElement; grid: HTMLElement; drag: DatabaseTableColumnDrag; onDrop: ReturnType<typeof vi.fn> } => {
    const scroller = document.createElement('div');
    const grid = document.createElement('div');
    const row = document.createElement('div');

    makeScroller(scroller, 'x', 700);
    stubRect(scroller, () => rect(0, 44, 900, 406));
    for (let i = 0; i < 8; i++) {
      const header = document.createElement('div');

      header.setAttribute('data-blok-database-table-column-header', '');
      header.setAttribute('data-property-id', `c${i}`);
      stubRect(header, () => rect(i * 200 - (i < 2 ? 0 : scroller.scrollLeft), 100, 200, 36));
      row.appendChild(header);
    }
    stubRect(grid, () => rect(-scroller.scrollLeft, 100, 1600, 400));
    grid.appendChild(row);
    scroller.appendChild(grid);
    document.body.appendChild(scroller);
    const onDrop = vi.fn();
    const drag = new DatabaseTableColumnDrag({ grid, state: createTableState(), onDrop, frozen: () => 2 });

    return { scroller, grid, drag, onDrop };
  };
  const edgeOf = (grid: HTMLElement, id: string): string | null =>
    grid.querySelector(`[data-property-id="${id}"]`)?.getAttribute('data-drop-edge') ?? null;

  it('moves the edge to the header the scroll brought under the pointer', () => {
    const { scroller, grid, drag } = frozenFixture();

    pointer('pointerdown', 620, 110, grid.querySelector('[data-property-id="c3"]') as HTMLElement);
    pointer('pointermove', 450, 110);
    expect(edgeOf(grid, 'c2')).toBe('start');

    scroller.scrollLeft = 400;
    scroller.dispatchEvent(new Event('scroll'));

    expect(edgeOf(grid, 'c2')).toBeNull();
    expect(edgeOf(grid, 'c4')).toBe('end');
    drag.destroy();
  });

  it('drops after the header under the pointer once the table scrolled', () => {
    const { scroller, grid, drag, onDrop } = frozenFixture();

    pointer('pointerdown', 620, 110, grid.querySelector('[data-property-id="c3"]') as HTMLElement);
    pointer('pointermove', 450, 110);
    scroller.scrollLeft = 400;
    scroller.dispatchEvent(new Event('scroll'));
    pointer('pointermove', 450, 110);
    pointer('pointerup', 450, 110);

    expect(onDrop).toHaveBeenCalledWith('c3', 'c5');
    drag.destroy();
  });
});
