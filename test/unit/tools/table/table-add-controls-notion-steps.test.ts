import type { I18n } from '../../../../types/api';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { TableAddControls } from '../../../../src/tools/table/table-add-controls';

const mockShow = vi.fn();

vi.mock('../../../../src/components/utils/tooltip', () => ({
  onHover: vi.fn(),
  hide: vi.fn(),
  showReadout: (...args: unknown[]): void => { mockShow(...args); },
}));

vi.mock('../../../../src/components/modules/toolbar/tooltip', () => ({
  createTooltipContent: (): HTMLElement => document.createElement('div'),
}));

const i18n = { t: (key: string) => key } as I18n;

/** A table whose size lives in a counter the add callbacks change. */
const setup = (): {
  size: { rows: number; cols: number };
  controls: TableAddControls;
  wrapper: HTMLElement;
  callbacks: Record<'onDragAddRow' | 'onDragRemoveRow' | 'onDragAddCol' | 'onDragRemoveCol', ReturnType<typeof vi.fn>>;
} => {
  const wrapper = document.createElement('div');
  const grid = document.createElement('div');

  wrapper.appendChild(grid);
  document.body.appendChild(wrapper);

  const size = { rows: 3, cols: 3 };
  const callbacks = {
    onDragAddRow: vi.fn(() => { size.rows += 1; return true; }),
    onDragRemoveRow: vi.fn(() => { size.rows -= 1; return true; }),
    onDragAddCol: vi.fn(() => { size.cols += 1; return true; }),
    onDragRemoveCol: vi.fn(() => { size.cols -= 1; return true; }),
  };
  const controls = new TableAddControls({
    wrapper,
    grid,
    i18n,
    onAddRow: vi.fn(),
    onAddColumn: vi.fn(),
    onDragStart: vi.fn(),
    onDragEnd: vi.fn(),
    getTableSize: () => ({ ...size }),
    ...callbacks,
  });

  return { size, controls, wrapper, callbacks };
};

const bar = (wrapper: HTMLElement, axis: 'row' | 'col'): HTMLElement => {
  const el = wrapper.querySelector<HTMLElement>(axis === 'row' ? '[data-blok-table-add-row]' : '[data-blok-table-add-col]');

  if (!el) {
    throw new Error('no add bar');
  }
  el.setPointerCapture = vi.fn();
  el.releasePointerCapture = vi.fn();

  return el;
};

const drag = (el: HTMLElement, axis: 'row' | 'col', distances: number[]): void => {
  el.dispatchEvent(new PointerEvent('pointerdown', { clientX: 100, clientY: 100, pointerId: 1, bubbles: true }));
  distances.forEach(d => {
    el.dispatchEvent(new PointerEvent('pointermove', {
      clientX: axis === 'col' ? 100 + d : 100,
      clientY: axis === 'row' ? 100 + d : 100,
      pointerId: 1,
    }));
  });
};

const move = (el: HTMLElement, axis: 'row' | 'col', d: number): void => {
  el.dispatchEvent(new PointerEvent('pointermove', {
    clientX: axis === 'col' ? 100 + d : 100,
    clientY: axis === 'row' ? 100 + d : 100,
    pointerId: 1,
  }));
};

describe('TableAddControls, Notion steps', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('adds a row per 32px after an 8px dead zone', () => {
    const { wrapper, size, controls } = setup();
    const el = bar(wrapper, 'row');

    drag(el, 'row', [6, 8]);
    expect(size.rows).toBe(3);

    move(el, 'row', 10);
    expect(size.rows).toBe(4);

    move(el, 'row', 45);
    expect(size.rows).toBe(5);

    move(el, 'row', 105);
    expect(size.rows).toBe(7);

    move(el, 'row', 20);
    expect(size.rows).toBe(4);

    controls.destroy();
  });

  it('adds one column per 120px after a 30px dead zone', () => {
    const { wrapper, size, controls } = setup();
    const el = bar(wrapper, 'col');

    drag(el, 'col', [6, 25]);
    expect(size.cols).toBe(3);

    move(el, 'col', 35);
    expect(size.cols).toBe(4);

    move(el, 'col', 130);
    expect(size.cols).toBe(4);

    move(el, 'col', 151);
    expect(size.cols).toBe(5);

    controls.destroy();
  });

  it('stops removing at the first refused column', () => {
    const { wrapper, size, controls, callbacks } = setup();
    const el = bar(wrapper, 'col');

    callbacks.onDragRemoveCol.mockImplementation(() => false);
    drag(el, 'col', [6, -200]);

    expect(size.cols).toBe(3);
    expect(callbacks.onDragRemoveCol).toHaveBeenCalledTimes(1);

    controls.destroy();
  });

  it('reads out the size with spaces around the times sign', () => {
    const { wrapper, controls } = setup();
    const el = bar(wrapper, 'row');

    drag(el, 'row', [6, 10]);

    expect(mockShow).toHaveBeenLastCalledWith(el, '3 × 4', expect.anything());

    controls.destroy();
  });
});

describe('TableAddControls, Notion bar size', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('draws each bar 14px thick, 9px off the table', () => {
    const { wrapper, controls } = setup();
    const row = bar(wrapper, 'row');
    const col = bar(wrapper, 'col');

    expect((row.firstElementChild as HTMLElement).style.height).toBe('14px');
    expect((col.firstElementChild as HTMLElement).style.width).toBe('14px');
    // 32px hit area + 9px gap below the grid.
    expect(row.style.bottom).toBe('-41px');
    expect(col.style.right).toBe('-41px');

    controls.destroy();
  });
});

describe('TableAddControls, Notion held bar', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('marks the bar as held from press to release, so it shows its pressed shade', () => {
    const { wrapper, controls } = setup();
    const row = bar(wrapper, 'row');

    drag(row, 'row', [20]);

    expect(row.hasAttribute('data-blok-dragging')).toBe(true);

    row.dispatchEvent(new PointerEvent('pointerup', { clientX: 100, clientY: 120, pointerId: 1 }));

    expect(row.hasAttribute('data-blok-dragging')).toBe(false);

    controls.destroy();
  });

  it('lets go of the held mark when the browser cancels the press', () => {
    const { wrapper, controls } = setup();
    const col = bar(wrapper, 'col');

    drag(col, 'col', [40]);
    col.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 }));

    expect(col.hasAttribute('data-blok-dragging')).toBe(false);

    controls.destroy();
  });
});
