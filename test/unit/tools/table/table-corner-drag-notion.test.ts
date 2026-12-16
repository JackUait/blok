import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TableCornerDrag } from '../../../../src/tools/table/table-corner-drag';
import type { I18n } from '../../../../types/api';

const mockShowReadout = vi.fn();

vi.mock('../../../../src/components/utils/tooltip', () => ({
  show: vi.fn(),
  showReadout: (...args: unknown[]): void => { mockShowReadout(...args); },
  hide: vi.fn(),
}));

const i18n = { t: (key: string) => key } as unknown as I18n;

const setup = (): { size: { rows: number; cols: number }; corner: TableCornerDrag; hit: HTMLElement; frame: number[] } => {
  const wrapper = document.createElement('div');
  const grid = document.createElement('div');

  wrapper.appendChild(grid);
  document.body.appendChild(wrapper);

  const size = { rows: 4, cols: 3 };
  const corner = new TableCornerDrag({
    wrapper,
    gridEl: grid,
    i18n,
    onAddRow: () => { size.rows += 1; },
    onAddColumn: () => { size.cols += 1; },
    onRemoveLastRow: () => { size.rows -= 1; },
    onRemoveLastColumn: () => { size.cols -= 1; },
    onDragStart: vi.fn(),
    onDragEnd: vi.fn(),
    getTableSize: () => ({ ...size }),
    canRemoveLastRow: () => size.rows > 1,
    canRemoveLastColumn: () => size.cols > 1,
  });
  const hit = wrapper.querySelector<HTMLElement>('[data-blok-table-corner-drag]');

  if (!hit) {
    throw new Error('no corner');
  }
  hit.setPointerCapture = vi.fn();
  hit.releasePointerCapture = vi.fn();

  return { size, corner, hit, frame: [] };
};

const press = (hit: HTMLElement): void => {
  hit.dispatchEvent(new PointerEvent('pointerdown', { clientX: 500, clientY: 300, pointerId: 1, bubbles: true }));
};

const moveTo = (hit: HTMLElement, dx: number, dy: number): void => {
  hit.dispatchEvent(new PointerEvent('pointermove', { clientX: 500 + dx, clientY: 300 + dy, pointerId: 1 }));
};

describe('TableCornerDrag, Notion steps and look', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('adds one column for 130px and three rows for 75px', () => {
    const { size, corner, hit } = setup();

    press(hit);
    moveTo(hit, 130, 75);

    expect(size).toEqual({ rows: 7, cols: 4 });

    corner.destroy();
  });

  it('removes rows and columns when dragged back past the dead zones', () => {
    const { size, corner, hit } = setup();

    press(hit);
    moveTo(hit, 151, 45);
    expect(size).toEqual({ rows: 6, cols: 5 });

    moveTo(hit, -31, -9);
    expect(size).toEqual({ rows: 3, cols: 2 });

    corner.destroy();
  });

  it('reads out the size with spaces', () => {
    const { corner, hit } = setup();

    press(hit);
    moveTo(hit, 130, 75);

    expect(mockShowReadout).toHaveBeenLastCalledWith(hit, '4 × 7', expect.anything());

    corner.destroy();
  });

  it('holds still when the pointer stays put at the screen edge', () => {
    vi.useFakeTimers();
    const { size, corner, hit } = setup();

    press(hit);
    moveTo(hit, 130, 75);
    vi.advanceTimersByTime(3000);

    expect(size).toEqual({ rows: 7, cols: 4 });

    corner.destroy();
    vi.useRealTimers();
  });

  it('is a 16px hit area with a visible rounded mark', () => {
    const { corner, hit } = setup();

    expect(hit.style.width).toBe('16px');
    expect(hit.style.height).toBe('16px');

    const mark = hit.querySelector<HTMLElement>('[data-blok-table-corner-mark]');

    expect(mark?.style.backgroundColor).toBe('var(--blok-gray-fill-hover-overlay)');
    expect(mark?.style.border).toBe('1px solid var(--blok-gray-line-overlay)');
    expect(mark?.style.borderRadius).toBe('var(--blok-radius-control-sm)');
    expect(mark?.style.color).toBe('var(--blok-icon-soft)');
    expect(mark?.querySelector('svg')).not.toBeNull();
    expect(mark?.style.opacity).toBe('0');

    hit.dispatchEvent(new MouseEvent('mouseenter'));
    expect(mark?.style.opacity).toBe('1');

    hit.dispatchEvent(new MouseEvent('mouseleave'));
    expect(mark?.style.opacity).toBe('0');

    corner.destroy();
  });

  it('shows the mark only near the corner, not on any table hover', () => {
    const { corner, hit } = setup();
    const mark = hit.querySelector<HTMLElement>('[data-blok-table-corner-mark]');

    hit.parentElement?.dispatchEvent(new MouseEvent('mouseenter'));

    expect(mark?.style.opacity).toBe('0');

    corner.destroy();
  });

  it('keeps the table where it is while a drag adds columns', () => {
    const { corner, hit } = setup();
    const scroller = document.createElement('div');

    Object.defineProperty(scroller, 'scrollWidth', { value: 2000 });
    hit.parentElement?.appendChild(scroller);
    corner.attachScrollContainer(scroller);

    press(hit);
    moveTo(hit, 400, 0);

    expect(scroller.scrollLeft).toBe(0);

    corner.destroy();
  });

  it('follows the grid when it grows by other means', () => {
    const observed: Element[] = [];

    vi.stubGlobal('ResizeObserver', class {
      public observe(el: Element): void {
        observed.push(el);
      }

      public disconnect(): void {}
    });

    const { corner, hit } = setup();
    const grid = hit.parentElement?.firstElementChild;

    expect(observed).toContain(grid);

    corner.destroy();
    vi.unstubAllGlobals();
  });
});
