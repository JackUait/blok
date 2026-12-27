import type { I18n } from '../../../../types/api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TableAddControls } from '../../../../src/tools/table/table-add-controls';

const mockI18n: I18n = { t: (key: string) => key } as I18n;

vi.mock('../../../../src/components/utils/tooltip', () => ({
  onHover: vi.fn(),
  hide: vi.fn(),
  showReadout: vi.fn(),
}));

/** A 700px wide grid in a scroller, with the thumb rail under it. */
const mount = (): { wrapper: HTMLElement; scroller: HTMLElement; rail: HTMLElement; addRow: HTMLElement; addCol: HTMLElement; onAddColumn: ReturnType<typeof vi.fn> } => {
  const wrapper = document.createElement('div');
  const scroller = document.createElement('div');
  const grid = document.createElement('div');
  const rail = document.createElement('div');

  rail.setAttribute('data-blok-table-thumb-rail', '');
  scroller.append(grid);
  wrapper.append(scroller, rail);
  document.body.append(wrapper);
  vi.spyOn(grid, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 700, 178));
  vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 700, 178));
  vi.spyOn(wrapper, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 720, 218));

  const onAddColumn = vi.fn();
  const controls = new TableAddControls({
    wrapper,
    grid,
    i18n: mockI18n,
    onAddRow: vi.fn(),
    onAddColumn,
    getTableSize: vi.fn(() => ({ rows: 2, cols: 2 })),
    onDragStart: vi.fn(),
    onDragAddRow: vi.fn(() => true),
    onDragRemoveRow: vi.fn(() => true),
    onDragAddCol: vi.fn(() => true),
    onDragRemoveCol: vi.fn(() => true),
    onDragEnd: vi.fn(),
  });

  controls.attachScrollContainer(scroller);

  const addRow = wrapper.querySelector<HTMLElement>('[data-blok-table-add-row]');
  const addCol = wrapper.querySelector<HTMLElement>('[data-blok-table-add-col]');

  if (addRow === null || addCol === null) {
    throw new Error('no add bars');
  }

  return { wrapper, scroller, rail, addRow, addCol, onAddColumn };
};

/** Shows both bars: first near the bottom edge, then near the end edge, before the row bar's hide delay runs out. */
const hoverCorner = (wrapper: HTMLElement): void => {
  wrapper.dispatchEvent(new MouseEvent('mousemove', { clientX: 300, clientY: 270, bubbles: true }));
  wrapper.dispatchEvent(new MouseEvent('mousemove', { clientX: 690, clientY: 120, bubbles: true }));
};

describe('the add bars while a wide table scrolls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.stubGlobal('ResizeObserver', class {
      public observe(): void {}
      public unobserve(): void {}
      public disconnect(): void {}
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('hides both bars at once when the table scrolls', () => {
    const { wrapper, scroller, addRow, addCol } = mount();

    hoverCorner(wrapper);
    expect(addRow.style.opacity).toBe('1');
    expect(addCol.style.opacity).toBe('1');

    scroller.dispatchEvent(new Event('scroll'));

    expect(addRow.style.opacity).toBe('0');
    expect(addCol.style.opacity).toBe('0');
    expect(addRow.style.pointerEvents).toBe('none');
    expect(addCol.style.pointerEvents).toBe('none');
  });

  it('keeps them hidden while the scroll goes on, and shows them on a move once it stops', () => {
    const { wrapper, scroller, addRow, addCol } = mount();

    scroller.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(100);
    hoverCorner(wrapper);

    expect(addRow.style.opacity).not.toBe('1');
    expect(addCol.style.opacity).not.toBe('1');

    vi.advanceTimersByTime(200);
    hoverCorner(wrapper);

    expect(addRow.style.opacity).toBe('1');
    expect(addCol.style.opacity).toBe('1');
  });

  it('keeps them hidden while the thumb is held, even when the scroll pauses', () => {
    const { wrapper, scroller, rail, addRow } = mount();
    const thumb = document.createElement('div');

    thumb.setAttribute('data-blok-scroll-thumb', 'x');
    thumb.setAttribute('data-blok-dragging', '');
    rail.append(thumb);
    scroller.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(1000);
    hoverCorner(wrapper);

    expect(addRow.style.opacity).not.toBe('1');
  });

  it('keeps the add-column bar when its own click scrolls the table to the new column', () => {
    const { wrapper, scroller, addCol, onAddColumn } = mount();

    hoverCorner(wrapper);
    addCol.setPointerCapture = vi.fn();
    addCol.releasePointerCapture = vi.fn();
    addCol.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 710, clientY: 150, pointerId: 1, bubbles: true }));
    addCol.dispatchEvent(new PointerEvent('pointerup', { button: 0, clientX: 710, clientY: 150, pointerId: 1, bubbles: true }));
    expect(onAddColumn).toHaveBeenCalledTimes(1);

    scroller.dispatchEvent(new Event('scroll'));

    expect(addCol.style.opacity).toBe('1');
    expect(addCol.style.pointerEvents).toBe('');
  });
});
