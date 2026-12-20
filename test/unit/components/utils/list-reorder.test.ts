import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LIST_REORDER_ROW_ATTR, startListReorder } from '../../../../src/components/utils/list-reorder';

/** Three 28px rows, 1px apart, from y 100: Notion's option list pitch. */
const makeRows = (count = 3, axis: 'x' | 'y' = 'y'): HTMLElement[] => Array.from({ length: count }, (_, index) => {
  const row = document.createElement('div');
  const start = 100 + index * 29;

  document.body.appendChild(row);
  vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(axis === 'y' ? new DOMRect(0, start, 200, 28) : new DOMRect(start, 0, 28, 20));

  return row;
});

const press = (row: HTMLElement, rows: HTMLElement[], at: number, onDrop = vi.fn(), axis: 'x' | 'y' = 'y'): typeof onDrop => {
  const event = new PointerEvent('pointerdown', { button: 0, clientX: axis === 'x' ? at : 0, clientY: axis === 'y' ? at : 0, cancelable: true });

  startListReorder(event, { rows, source: row, axis, onDrop });

  return onDrop;
};
const move = (at: number, axis: 'x' | 'y' = 'y'): void => {
  document.dispatchEvent(new PointerEvent('pointermove', { clientX: axis === 'x' ? at : 0, clientY: axis === 'y' ? at : 0 }));
};
const up = (): void => {
  document.dispatchEvent(new PointerEvent('pointerup', {}));
};

describe('startListReorder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('waits until the pointer is more than 6px away', () => {
    const rows = makeRows();

    press(rows[0], rows, 114);
    move(120);
    expect(rows[0].hasAttribute('data-dragging')).toBe(false);
    expect(rows[0].style.transform).toBe('');

    move(121);
    expect(rows[0].hasAttribute('data-dragging')).toBe(true);
    expect(rows[0].style.transform).toBe('translateY(7px)');
    up();
  });

  it('marks the source once it has left its own slot, and clears the mark on release', () => {
    const rows = makeRows();

    press(rows[0], rows, 114);
    move(125);
    expect(rows[0].hasAttribute('data-blok-list-reorder-moved')).toBe(false);
    move(160);
    expect(rows[0].hasAttribute('data-blok-list-reorder-moved')).toBe(true);
    move(120);
    expect(rows[0].hasAttribute('data-blok-list-reorder-moved')).toBe(false);
    move(160);
    up();
    expect(rows[0].hasAttribute('data-blok-list-reorder-moved')).toBe(false);
  });

  it('marks every row so they slide, and clears the marks on release', () => {
    const rows = makeRows();

    press(rows[0], rows, 114);
    move(130);
    expect(rows.every((row) => row.hasAttribute(LIST_REORDER_ROW_ATTR))).toBe(true);

    up();
    expect(rows.some((row) => row.hasAttribute(LIST_REORDER_ROW_ATTR) || row.style.transform !== '')).toBe(false);
    expect(rows[0].hasAttribute('data-dragging')).toBe(false);
  });

  it('slides a row one pitch once the pointer passes the end of the row before it', () => {
    const rows = makeRows();

    press(rows[0], rows, 114);
    move(128);
    expect(rows[1].style.transform).toBe('');
    move(129);
    expect(rows[1].style.transform).toBe('translateY(-29px)');
    expect(rows[2].style.transform).toBe('');
    up();
  });

  it('holds the row inside the list and drops it at the end', () => {
    const rows = makeRows();
    const onDrop = press(rows[0], rows, 114);

    move(400);
    expect(rows[0].style.transform).toBe('translateY(58px)');
    expect(rows[2].style.transform).toBe('translateY(-29px)');
    up();
    expect(onDrop.mock.calls).toEqual([[2]]);
  });

  it('moves rows the other way when dragged up', () => {
    const rows = makeRows();
    const onDrop = press(rows[2], rows, 172);

    move(100);
    expect(rows[0].style.transform).toBe('translateY(29px)');
    expect(rows[1].style.transform).toBe('translateY(29px)');
    expect(rows[2].style.transform).toBe('translateY(-58px)');
    up();
    expect(onDrop.mock.calls).toEqual([[0]]);
  });

  it('does not pass a row behind a heading until the pointer nears it', () => {
    const rows = makeRows();

    vi.spyOn(rows[2], 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 200, 200, 28));
    const onDrop = press(rows[0], rows, 114);

    move(190);
    expect(rows[2].style.transform).toBe('');
    move(200);
    expect(rows[2].style.transform).toBe('translateY(-29px)');
    up();
    expect(onDrop.mock.calls).toEqual([[2]]);
  });

  it('works across, for a row of pills', () => {
    const rows = makeRows(2, 'x');
    const onDrop = press(rows[0], rows, 114, vi.fn(), 'x');

    move(140, 'x');
    expect(rows[0].style.transform).toBe('translateX(26px)');
    expect(rows[1].style.transform).toBe('translateX(-29px)');
    up();
    expect(onDrop.mock.calls).toEqual([[1]]);
  });

  it('does not drop when the row comes back home, or on a click', () => {
    const rows = makeRows();
    const onDrop = press(rows[0], rows, 114);

    move(140);
    move(114);
    up();
    press(rows[1], rows, 143, onDrop);
    up();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('cancels on Escape and on pointercancel', () => {
    const rows = makeRows();
    const onDrop = press(rows[0], rows, 114);

    move(160);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(rows[0].style.transform).toBe('');
    up();
    press(rows[0], rows, 114, onDrop);
    move(160);
    document.dispatchEvent(new PointerEvent('pointercancel', {}));
    up();
    expect(onDrop).not.toHaveBeenCalled();
    expect(rows[1].style.transform).toBe('');
  });

  // Notion's colour-rule cards: on release the card eases into its slot (~158ms), then the order commits. No overshoot.
  it('with a settle time, glides the row into its slot before it drops', () => {
    vi.useFakeTimers();
    const rows = makeRows();
    const onDrop = vi.fn();

    startListReorder(new PointerEvent('pointerdown', { button: 0, clientY: 114, cancelable: true }), { rows, source: rows[0], onDrop, settleMs: 158 });
    move(150);
    up();
    expect(onDrop).not.toHaveBeenCalled();
    expect(rows[0].style.transform).toBe('translateY(29px)');
    expect(rows[0].style.transition).toBe('transform 158ms ease-out');
    vi.advanceTimersByTime(158);
    expect(onDrop.mock.calls).toEqual([[1]]);
    expect(rows[0].style.transform).toBe('');
    expect(rows[0].style.transition).toBe('');
    vi.useRealTimers();
  });

  it('swallows the click the release makes on the dragged row', () => {
    const rows = makeRows();
    const clicked = vi.fn();

    rows[0].addEventListener('click', clicked);
    press(rows[0], rows, 114);
    move(160);
    up();
    rows[0].click();
    expect(clicked).not.toHaveBeenCalled();
  });
});
