import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TableAddControls } from '../../../../src/tools/table/table-add-controls';

const tooltip = vi.hoisted(() => ({ onHover: vi.fn(), hide: vi.fn(), show: vi.fn(), showReadout: vi.fn() }));

vi.mock('../../../../src/components/utils/tooltip', () => tooltip);

const i18n = { t: (key: string) => key, has: () => false, getEnglishTranslation: (key: string) => key, getLocale: () => 'en' };

describe('the hints and the readout of the add bars', () => {
  let wrapper: HTMLElement;
  let grid: HTMLElement;
  let controls: TableAddControls;
  let bars: Record<'row' | 'col', HTMLElement>;

  const pointer = (target: EventTarget, type: string, clientX: number, clientY: number, pointerType = 'mouse'): void => {
    target.dispatchEvent(new PointerEvent(type, { clientX, clientY, pointerId: 1, pointerType, bubbles: true }));
  };
  const barAt = (axis: 'row' | 'col', rect: DOMRect): void => {
    vi.spyOn(bars[axis], 'getBoundingClientRect').mockReturnValue(rect);
    vi.spyOn(bars[axis].firstElementChild as HTMLElement, 'getBoundingClientRect').mockReturnValue(rect);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    wrapper = document.createElement('div');
    grid = document.createElement('div');
    wrapper.appendChild(grid);
    document.body.appendChild(wrapper);
    vi.spyOn(grid, 'getBoundingClientRect').mockImplementation(() => new DOMRect(100, 100, 360, 140));
    vi.spyOn(wrapper, 'getBoundingClientRect').mockImplementation(() => new DOMRect(100, 100, 700, 180));
    controls = new TableAddControls({
      wrapper, grid, i18n,
      onAddRow: vi.fn(), onAddColumn: vi.fn(), onDragStart: vi.fn(),
      onDragAddRow: () => true, onDragRemoveRow: () => true, onDragAddCol: () => true, onDragRemoveCol: () => true,
      onDragEnd: vi.fn(), getTableSize: () => ({ rows: 4, cols: 3 }),
    });
    bars = {
      row: wrapper.querySelector('[data-blok-table-add-row]') as HTMLElement,
      col: wrapper.querySelector('[data-blok-table-add-col]') as HTMLElement,
    };
    Object.values(bars).forEach(bar => Object.assign(bar, { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn() }));
  });

  afterEach(() => {
    controls.destroy();
    wrapper.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each(['row', 'col'] as const)('gives the %s hint back when a drag ends on the bar', (axis) => {
    barAt(axis, new DOMRect(500, 100, 32, 140));
    pointer(bars[axis], 'pointerdown', 470, 110);
    pointer(bars[axis], 'pointermove', 510, 150);
    pointer(bars[axis], 'pointerup', 510, 150);
    vi.advanceTimersByTime(50);

    const [, content, options] = tooltip.onHover.mock.calls.find(([el]) => el === bars[axis]) as unknown[];

    expect(tooltip.show).toHaveBeenCalledTimes(1);
    expect(tooltip.show).toHaveBeenCalledWith(bars[axis], content, options);
  });

  it('shows no hint when the drag ends off the bar, or when a finger ended it', () => {
    barAt('col', new DOMRect(500, 100, 32, 140));
    pointer(bars.col, 'pointerdown', 470, 110);
    pointer(bars.col, 'pointermove', 560, 150);
    pointer(bars.col, 'pointerup', 560, 150);
    pointer(bars.col, 'pointerdown', 470, 110, 'touch');
    pointer(bars.col, 'pointermove', 510, 150, 'touch');
    pointer(bars.col, 'pointerup', 510, 150, 'touch');
    vi.advanceTimersByTime(50);

    expect(tooltip.show).not.toHaveBeenCalled();
  });

  it('shows no hint after a plain click', () => {
    barAt('col', new DOMRect(500, 100, 32, 140));
    pointer(bars.col, 'pointerdown', 510, 110);
    pointer(bars.col, 'pointerup', 510, 110);
    vi.advanceTimersByTime(50);

    expect(tooltip.show).not.toHaveBeenCalled();
  });

  it('takes the size readout out of the window with its bar', () => {
    barAt('row', new DOMRect(100, window.innerHeight - 20, 360, 14));
    pointer(bars.row, 'pointerdown', 200, 110);
    pointer(bars.row, 'pointermove', 200, 200);
    expect(tooltip.showReadout).toHaveBeenCalledTimes(1);

    tooltip.hide.mockClear();
    barAt('row', new DOMRect(100, window.innerHeight + 9, 360, 14));
    pointer(bars.row, 'pointermove', 200, 300);

    expect(tooltip.showReadout).toHaveBeenCalledTimes(1);
    expect(tooltip.hide).toHaveBeenCalled();
  });

  it('writes the whole hint in the light ink', () => {
    const [, content] = tooltip.onHover.mock.calls.find(([el]) => el === bars.row) as [unknown, HTMLElement];

    expect(content.style.color).toBe('var(--blok-text-on-accent)');
  });

  it.each([['mouse', '1'], ['touch', '0']])('after a block drop by %s, the bar at that spot has opacity %s', (pointerType, opacity) => {
    const editor = document.createElement('div');

    editor.setAttribute('data-blok-dragging', 'true');
    wrapper.replaceWith(editor);
    editor.appendChild(wrapper);

    // The table lands under the pointer: at pickup it was far from the grid.
    pointer(document.body, 'pointermove', 200, 255, pointerType);
    pointer(document.body, 'pointerup', 200, 255, pointerType);
    editor.removeAttribute('data-blok-dragging');
    expect(bars.row.style.opacity).toBe('0');
    vi.advanceTimersByTime(50);

    // A lifted finger points at nothing.
    expect(bars.row.style.opacity).toBe(opacity);
    editor.remove();
  });

  it.each([['mouse', '1'], ['touch', '0']])('after a row drop by %s, the bar at that spot has opacity %s', (pointerType, opacity) => {
    controls.setDisplay(false);
    pointer(document.body, 'pointermove', 200, 255, pointerType);
    pointer(document.body, 'pointerup', 200, 255, pointerType);
    controls.setDisplay(true);

    expect(bars.row.style.opacity).toBe(opacity);
  });

  it('shows no bar under a finger still down when a second one ends a row drag', () => {
    controls.setDisplay(false);
    pointer(document.body, 'pointermove', 200, 255, 'touch');
    controls.setDisplay(true);

    expect(bars.row.style.opacity).toBe('0');
  });

  it.each([['touch', '1'], ['mouse', '0']])('after a press by %s, a leave at 0,0 ends with the bar at opacity %s', (pointerType, opacity) => {
    pointer(document.body, 'pointerup', 200, 255, pointerType);
    document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 200, clientY: 255 }));
    expect(bars.row.style.opacity).toBe('1');

    // Chrome on Linux sends this right after the click of a tap.
    wrapper.dispatchEvent(new MouseEvent('mouseleave', { clientX: 0, clientY: 0 }));
    vi.advanceTimersByTime(400);

    expect(bars.row.style.opacity).toBe(opacity);
  });

  it('reads no layout on a release that ends no block drag', () => {
    vi.mocked(grid.getBoundingClientRect).mockClear();
    pointer(document.body, 'pointerup', 200, 255);
    vi.advanceTimersByTime(50);

    expect(grid.getBoundingClientRect).not.toHaveBeenCalled();
  });

  it('draws the + in the soft icon ink', () => {
    const css = readFileSync(resolve(__dirname, '../../../../src/styles/tables.css'), 'utf8');

    expect(css).toMatch(/:is\(\[data-blok-table-add-row\], \[data-blok-table-add-col\]\) \.border-gray-300 svg \{\s*color: var\(--blok-icon-soft\)/);
  });

  it('hides the row and column grips while a block is dragged', () => {
    const css = readFileSync(resolve(__dirname, '../../../../src/styles/main.css'), 'utf8');

    expect(css).toMatch(/\[data-blok-dragging="true"\] :is\([^)]*\[data-blok-table-grip\][^)]*\)[^{]*\{[^}]*visibility: hidden/);
  });
});
