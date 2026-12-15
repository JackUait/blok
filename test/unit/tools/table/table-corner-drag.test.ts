import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TableCornerDrag } from '../../../../src/tools/table/table-corner-drag';
import { simulateMouseenter, simulateMouseleave } from '../../../helpers/simulate';
import type { I18n } from '../../../../types/api';

const mockShowTooltip = vi.fn();
const mockShowReadout = vi.fn();
const mockHideTooltip = vi.fn();

vi.mock('../../../../src/components/utils/tooltip', () => ({
  show: (...args: unknown[]): void => { mockShowTooltip(...args); },
  showReadout: (...args: unknown[]): void => { mockShowReadout(...args); },
  hide: (): void => { mockHideTooltip(); },
}));

const CORNER_DRAG_ATTR = 'data-blok-table-corner-drag';

const createWrapper = (): HTMLDivElement => {
  const wrapper = document.createElement('div');

  wrapper.style.position = 'relative';
  document.body.appendChild(wrapper);

  return wrapper;
};

const createGrid = (rows: number, cols: number): HTMLTableElement => {
  const table = document.createElement('table');
  const colgroup = document.createElement('colgroup');

  Array.from({ length: cols }).forEach(() => {
    const col = document.createElement('col');

    col.style.width = '100px';
    colgroup.appendChild(col);
  });

  table.appendChild(colgroup);

  const tbody = document.createElement('tbody');

  Array.from({ length: rows }).forEach((_, r) => {
    const row = document.createElement('tr');

    row.setAttribute('data-blok-table-row', '');

    Array.from({ length: cols }).forEach((__, c) => {
      const td = document.createElement('td');

      td.setAttribute('data-blok-table-cell', '');
      td.setAttribute('data-blok-table-cell-row', String(r));
      td.setAttribute('data-blok-table-cell-col', String(c));
      row.appendChild(td);
    });

    tbody.appendChild(row);
  });

  table.appendChild(tbody);

  return table;
};

const DRAG_HINT_KEY = 'tools.table.dragToAddRemoveRowsColumns';
const DRAG_HINT_TEXT = 'Drag to add or remove rows/columns';

const createI18nStub = (): I18n & { t: ReturnType<typeof vi.fn> } => ({
  t: vi.fn((key: string) => (key === DRAG_HINT_KEY ? DRAG_HINT_TEXT : key)),
  has: (key: string) => key === DRAG_HINT_KEY,
  getEnglishTranslation: (key: string) => (key === DRAG_HINT_KEY ? DRAG_HINT_TEXT : key),
  getLocale: () => 'en',
});

const createDefaultOptions = (wrapper: HTMLElement, gridEl: HTMLElement) => ({
  wrapper,
  gridEl,
  i18n: createI18nStub(),
  onAddRow: vi.fn(),
  onAddColumn: vi.fn(),
  onRemoveLastRow: vi.fn(),
  onRemoveLastColumn: vi.fn(),
  onDragStart: vi.fn(),
  onDragEnd: vi.fn(),
  getTableSize: vi.fn(() => ({ rows: 2, cols: 3 })),
  canRemoveLastRow: vi.fn(() => true),
  canRemoveLastColumn: vi.fn(() => true),
});

/**
 * Live geometry model behind the stubbed rects. The corner drag is
 * geometry-driven (Notion-style: the grid's corner follows the pointer), so the
 * tests have to expose real column widths / row heights that change as the
 * handlers add and remove them.
 */
interface Geometry {
  left: number;
  top: number;
  colWidths: number[];
  rowHeights: number[];
}

/** A stubbed scroll container plus a window into its live scroll offset. */
interface ScrollView {
  el: HTMLElement;
  width: number;
  scrollLeft: () => number;
}

const sum = (values: number[]): number => values.reduce((total, v) => total + v, 0);

const rectOf = (left: number, top: number, width: number, height: number): DOMRect => ({
  x: left,
  y: top,
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
  toJSON: () => ({}),
});

const installGeometry = (
  wrapper: HTMLElement,
  grid: HTMLElement,
  geo: Geometry,
  view?: ScrollView
): void => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement): DOMRect {
    const width = sum(geo.colWidths);
    const height = sum(geo.rowHeights);
    // Scrolling the container slides the grid left in viewport coordinates.
    const left = geo.left - (view?.scrollLeft() ?? 0);

    if (view !== undefined && this === view.el) {
      return rectOf(geo.left, geo.top, view.width, height);
    }

    if (this === grid || this === wrapper) {
      return rectOf(left, geo.top, width, height);
    }

    if (this.hasAttribute('data-blok-table-row')) {
      const index = Array.from(grid.querySelectorAll('[data-blok-table-row]')).indexOf(this);

      return rectOf(left, geo.top + sum(geo.rowHeights.slice(0, index)), width, geo.rowHeights[index] ?? 0);
    }

    if (this.hasAttribute('data-blok-table-cell')) {
      const col = Number(this.getAttribute('data-blok-table-cell-col'));
      const row = Number(this.getAttribute('data-blok-table-cell-row'));

      return rectOf(
        left + sum(geo.colWidths.slice(0, col)),
        geo.top + sum(geo.rowHeights.slice(0, row)),
        geo.colWidths[col] ?? 0,
        geo.rowHeights[row] ?? 0,
      );
    }

    return rectOf(0, 0, 0, 0);
  });
};

/**
 * A scroll container whose scrollLeft clamps the way a real one does, so the
 * auto-scroll cannot pretend to scroll further than the content allows.
 *
 * The clamp also applies when the content SHRINKS under a scrolled container:
 * removing the last column then slides the grid right instead of moving its
 * right edge, which is the geometry the corner drag has to survive.
 */
const createScrollContainer = (visibleWidth: number, contentWidth: () => number): ScrollView => {
  const scroll = { left: 0 };
  const el = document.createElement('div');
  const clamp = (value: number): number => Math.max(0, Math.min(value, contentWidth() - visibleWidth));
  // A clamped offset stays clamped: growing the content again does not restore it.
  const read = (): number => {
    scroll.left = clamp(scroll.left);

    return scroll.left;
  };

  Object.defineProperty(el, 'clientWidth', { get: () => visibleWidth });
  Object.defineProperty(el, 'scrollWidth', { get: contentWidth });
  Object.defineProperty(el, 'scrollLeft', {
    get: read,
    set: (value: number) => {
      scroll.left = clamp(value);
    },
  });

  return { el,
    width: visibleWidth,
    scrollLeft: read };
};

/**
 * Wire the add/remove callbacks so they mutate both the DOM and the geometry,
 * the way the real table does — otherwise a geometry-driven drag can never
 * settle.
 */
const wireGeometryOps = (
  options: ReturnType<typeof createDefaultOptions>,
  grid: HTMLTableElement,
  geo: Geometry,
  newColWidth = 60,
  newRowHeight = 30
): void => {
  const rows = (): HTMLElement[] => Array.from(grid.querySelectorAll<HTMLElement>('[data-blok-table-row]'));

  options.onAddColumn.mockImplementation(() => {
    const col = geo.colWidths.length;

    rows().forEach((row, r) => {
      const td = document.createElement('td');

      td.setAttribute('data-blok-table-cell', '');
      td.setAttribute('data-blok-table-cell-row', String(r));
      td.setAttribute('data-blok-table-cell-col', String(col));
      row.appendChild(td);
    });
    geo.colWidths.push(newColWidth);
  });

  options.onRemoveLastColumn.mockImplementation(() => {
    rows().forEach(row => row.lastElementChild?.remove());
    geo.colWidths.pop();
  });

  options.onAddRow.mockImplementation(() => {
    const row = document.createElement('tr');
    const r = geo.rowHeights.length;

    row.setAttribute('data-blok-table-row', '');
    geo.colWidths.forEach((_, c) => {
      const td = document.createElement('td');

      td.setAttribute('data-blok-table-cell', '');
      td.setAttribute('data-blok-table-cell-row', String(r));
      td.setAttribute('data-blok-table-cell-col', String(c));
      row.appendChild(td);
    });
    grid.querySelector('tbody')?.appendChild(row);
    geo.rowHeights.push(newRowHeight);
  });

  options.onRemoveLastRow.mockImplementation(() => {
    grid.querySelectorAll('[data-blok-table-row]')[geo.rowHeights.length - 1]?.remove();
    geo.rowHeights.pop();
  });

  options.getTableSize.mockImplementation(() => ({ rows: geo.rowHeights.length,
    cols: geo.colWidths.length }));
};

describe('TableCornerDrag', () => {
  let wrapper: HTMLDivElement;
  let grid: HTMLTableElement;
  let cornerDrag: TableCornerDrag;

  beforeEach(() => {
    vi.clearAllMocks();
    wrapper = createWrapper();
    grid = createGrid(2, 3);
    wrapper.appendChild(grid);

    /* Stub pointer capture APIs not available in jsdom */
    HTMLElement.prototype.setPointerCapture = vi.fn();
    HTMLElement.prototype.releasePointerCapture = vi.fn();
  });

  afterEach(() => {
    cornerDrag?.destroy();
    wrapper?.remove();
    vi.restoreAllMocks();
  });

  describe('construction and DOM', () => {
    it('creates a hit zone element with the correct attribute', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`);

      expect(hitZone).not.toBeNull();
    });

    it('positions hit zone absolutely at the bottom-right corner', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      expect(hitZone.style.position).toBe('absolute');
      expect(hitZone.style.cursor).toBe('nwse-resize');
      expect(hitZone.getAttribute('contenteditable')).toBe('false');
    });

    it('does not create an inline tooltip element', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);

      const tooltip = wrapper.querySelector('[data-blok-table-corner-tooltip]');

      expect(tooltip).toBeNull();
    });

    it('does not show tooltip on construction', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);

      expect(mockShowTooltip).not.toHaveBeenCalled();
    });
  });

  describe('hover tooltip', () => {
    /*
     * Hovering the corner has to teach the gesture \u2014 the handle itself is
     * invisible until the pointer is on it, so a bare "3x2" says nothing about
     * what dragging would do. The size readout is still the right content once
     * a drag is under way (see "tooltip updates during drag").
     */
    it('shows the drag hint on mouseenter', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      simulateMouseenter(hitZone);

      expect(options.i18n.t).toHaveBeenCalledWith(DRAG_HINT_KEY);

      const [target, content, opts] = mockShowTooltip.mock.calls[0];

      expect(target).toBe(hitZone);
      expect((content as HTMLElement).textContent).toBe(DRAG_HINT_TEXT);
      expect(opts).toEqual(expect.objectContaining({ placement: 'bottom' }));
    });

    it('emphasises the verb the way the add-control tooltips do', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      simulateMouseenter(hitZone);

      const content = mockShowTooltip.mock.calls[0][1] as HTMLElement;

      expect(content.querySelector('span')?.textContent).toBe('Drag');
    });

    it('hides singleton tooltip on mouseleave', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      simulateMouseenter(hitZone);
      simulateMouseleave(hitZone);

      expect(mockHideTooltip).toHaveBeenCalled();
      expect(hitZone.isConnected).toBe(true);
    });
  });

  describe('click (no drag)', () => {
    it('calls onAddRow and onAddColumn once each on click', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      hitZone.dispatchEvent(new PointerEvent('pointerdown', { clientX: 100, clientY: 100, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointerup', { clientX: 100, clientY: 100, pointerId: 1 }));

      expect(options.onAddRow).toHaveBeenCalledOnce();
      expect(options.onAddColumn).toHaveBeenCalledOnce();
    });

    it('does not call onDragStart or onDragEnd on click', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      hitZone.dispatchEvent(new PointerEvent('pointerdown', { clientX: 100, clientY: 100, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointerup', { clientX: 100, clientY: 100, pointerId: 1 }));

      expect(options.onDragStart).not.toHaveBeenCalled();
      expect(options.onDragEnd).not.toHaveBeenCalled();
    });
  });

  describe('drag to add', () => {
    /** 3x2 grid of 100px columns and 30px rows: corner at (300, 60). */
    const defaultGeometry = (): Geometry => ({ left: 0,
      top: 0,
      colWidths: [100, 100, 100],
      rowHeights: [30, 30] });

    it('adds a row as soon as the dragged corner passes the grid bottom edge', () => {
      const options = createDefaultOptions(wrapper, grid);
      const geo = defaultGeometry();

      installGeometry(wrapper, grid, geo);
      wireGeometryOps(options, grid, geo);
      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      hitZone.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, clientY: 60, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 75, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointerup', { clientX: 300, clientY: 75, pointerId: 1 }));

      expect(options.onAddRow).toHaveBeenCalledOnce();
      expect(options.onAddColumn).not.toHaveBeenCalled();
      expect(options.onDragEnd).toHaveBeenCalledOnce();
    });

    it('fires onDragStart after exceeding threshold', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      hitZone.dispatchEvent(new PointerEvent('pointerdown', { clientX: 100, clientY: 100, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointermove', { clientX: 103, clientY: 100, pointerId: 1 }));

      expect(options.onDragStart).not.toHaveBeenCalled();

      hitZone.dispatchEvent(new PointerEvent('pointermove', { clientX: 106, clientY: 100, pointerId: 1 }));

      expect(options.onDragStart).toHaveBeenCalledOnce();

      hitZone.dispatchEvent(new PointerEvent('pointerup', { clientX: 106, clientY: 100, pointerId: 1 }));
    });

    it('hides tooltip on pointerup after drag', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;
      const rows = grid.querySelectorAll('[data-blok-table-row]');

      Object.defineProperty(rows[rows.length - 1], 'offsetHeight', { value: 30 });

      hitZone.dispatchEvent(new PointerEvent('pointerdown', { clientX: 100, clientY: 100, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointermove', { clientX: 100, clientY: 136, pointerId: 1 }));

      mockHideTooltip.mockClear();

      hitZone.dispatchEvent(new PointerEvent('pointerup', { clientX: 100, clientY: 136, pointerId: 1 }));

      expect(mockHideTooltip).toHaveBeenCalled();
      expect(document.body.style.cursor).toBe('');
      expect(document.body.style.userSelect).toBe('');
    });

    it('does not trigger drag mode when movement is under threshold', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      hitZone.dispatchEvent(new PointerEvent('pointerdown', { clientX: 100, clientY: 100, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointermove', { clientX: 103, clientY: 102, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointerup', { clientX: 103, clientY: 102, pointerId: 1 }));

      expect(options.onAddRow).toHaveBeenCalledOnce();
      expect(options.onAddColumn).toHaveBeenCalledOnce();
      expect(options.onDragStart).not.toHaveBeenCalled();
    });
  });

  describe('drag to remove', () => {
    /** Last column is 300px wide (user-resized): corner at (500, 60). */
    const wideLastColumn = (): Geometry => ({ left: 0,
      top: 0,
      colWidths: [100, 100, 300],
      rowHeights: [30, 30] });

    it('removes rows by their real heights rather than a frozen step', () => {
      const options = createDefaultOptions(wrapper, grid);
      // A wrapped last row is taller than the one above it: corner at (300, 120).
      const geo: Geometry = { left: 0,
        top: 0,
        colWidths: [100, 100, 100],
        rowHeights: [30, 90] };

      installGeometry(wrapper, grid, geo);
      wireGeometryOps(options, grid, geo);
      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      hitZone.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, clientY: 120, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 25, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointerup', { clientX: 300, clientY: 25, pointerId: 1 }));

      expect(options.onRemoveLastRow).toHaveBeenCalledOnce();
      expect(geo.rowHeights).toEqual([30]);
    });

    it('does not call onRemoveLastRow when canRemoveLastRow returns false', () => {
      const options = createDefaultOptions(wrapper, grid);
      const geo: Geometry = { left: 0,
        top: 0,
        colWidths: [100, 100, 100],
        rowHeights: [30, 30] };

      installGeometry(wrapper, grid, geo);
      wireGeometryOps(options, grid, geo);
      options.canRemoveLastRow.mockReturnValue(false);
      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      hitZone.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, clientY: 60, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 10, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointerup', { clientX: 300, clientY: 10, pointerId: 1 }));

      expect(options.onRemoveLastRow).not.toHaveBeenCalled();
    });

    it('does not call onRemoveLastColumn when canRemoveLastColumn returns false', () => {
      const options = createDefaultOptions(wrapper, grid);
      const geo: Geometry = { left: 0,
        top: 0,
        colWidths: [100, 100, 100],
        rowHeights: [30, 30] };

      installGeometry(wrapper, grid, geo);
      wireGeometryOps(options, grid, geo);
      options.canRemoveLastColumn.mockReturnValue(false);
      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      hitZone.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, clientY: 60, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointermove', { clientX: 100, clientY: 60, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointerup', { clientX: 100, clientY: 60, pointerId: 1 }));

      expect(options.onRemoveLastColumn).not.toHaveBeenCalled();
    });

    it('does not remove below 1×1 minimum size', () => {
      const options = createDefaultOptions(wrapper, grid);
      const geo: Geometry = { left: 0,
        top: 0,
        colWidths: [100, 100, 100],
        rowHeights: [30, 30, 30] };
      let removeCount = 0;

      installGeometry(wrapper, grid, geo);
      wireGeometryOps(options, grid, geo);
      options.canRemoveLastRow.mockImplementation(() => {
        // Allow first removal, block second (simulating 1-row minimum)
        removeCount++;

        return removeCount <= 1;
      });
      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      hitZone.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, clientY: 90, pointerId: 1 }));
      // Far enough up to strip every row; the guard must stop it after one.
      hitZone.dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 0, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointerup', { clientX: 300, clientY: 0, pointerId: 1 }));

      expect(options.onRemoveLastRow).toHaveBeenCalledOnce();
    });
  });


  describe('setDisplay', () => {
    it('hides the hit zone when visible is false', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);
      cornerDrag.setDisplay(false);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      expect(hitZone.style.display).toBe('none');
    });

    it('shows the hit zone when visible is true', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);
      cornerDrag.setDisplay(false);
      cornerDrag.setDisplay(true);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      expect(hitZone.style.display).toBe('');
    });
  });

  describe('setInteractive', () => {
    it('disables pointer events when interactive is false', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);
      cornerDrag.setInteractive(false);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      expect(hitZone.style.pointerEvents).toBe('none');
    });

    it('restores pointer events when interactive is true', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);
      cornerDrag.setInteractive(false);
      cornerDrag.setInteractive(true);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      expect(hitZone.style.pointerEvents).toBe('auto');
    });
  });

  describe('pointer capture', () => {
    it('captures pointer on pointerdown and releases on pointerup', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;
      const setCapture = vi.spyOn(hitZone, 'setPointerCapture');
      const releaseCapture = vi.spyOn(hitZone, 'releasePointerCapture');

      hitZone.dispatchEvent(new PointerEvent('pointerdown', { clientX: 100, clientY: 100, pointerId: 42 }));

      expect(setCapture).toHaveBeenCalledWith(42);

      hitZone.dispatchEvent(new PointerEvent('pointerup', { clientX: 100, clientY: 100, pointerId: 42 }));

      expect(releaseCapture).toHaveBeenCalledWith(42);
    });
  });

  describe('destroy', () => {
    it('removes hit zone from DOM', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);
      cornerDrag.destroy();

      expect(wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`)).toBeNull();
    });

    it('does not call handlers after destroy', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      cornerDrag.destroy();

      hitZone.dispatchEvent(new PointerEvent('pointerdown', { clientX: 100, clientY: 100, pointerId: 1 }));

      expect(options.onAddRow).not.toHaveBeenCalled();
    });

    it('hides tooltip on destroy', () => {
      const options = createDefaultOptions(wrapper, grid);

      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      simulateMouseenter(hitZone);
      mockHideTooltip.mockClear();

      cornerDrag.destroy();

      expect(mockHideTooltip).toHaveBeenCalled();
      expect(hitZone.isConnected).toBe(false);
    });
  });

  describe('listener hygiene', () => {
    it('removes the pointercancel listener when a drag ends normally', () => {
      cornerDrag = new TableCornerDrag(createDefaultOptions(wrapper, grid));

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`);

      if (!(hitZone instanceof HTMLElement)) {
        throw new Error('hit zone not rendered');
      }

      const removeSpy = vi.spyOn(hitZone, 'removeEventListener');

      hitZone.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        clientX: 0,
        clientY: 0,
        pointerId: 1,
      }));
      hitZone.dispatchEvent(new PointerEvent('pointerup', {
        bubbles: true,
        clientX: 0,
        clientY: 0,
        pointerId: 1,
      }));

      const removedEvents = removeSpy.mock.calls.map(([eventName]) => eventName);

      expect(removedEvents).toContain('pointercancel');
    });
  });

  describe('auto-scroll past the container edge', () => {
    /**
     * The 3x2 grid built in beforeEach, at 180px per column inside a 400px
     * container: already overflowing, so its corner cannot reach a pointer parked
     * at the container's right edge without scrolling.
     *
     * The widths must match the real DOM column count — the drag measures the
     * last column off cell rects, and a geometry that invents extra columns puts
     * every cell edge out of line with the grid edge.
     */
    const overflowing = (): Geometry => ({ left: 0,
      top: 0,
      colWidths: [180, 180, 180],
      rowHeights: [30, 30] });

    /** Hand-driven animation frames: deterministic, no timer faking. */
    const captureFrames = (): { run: (frames: number) => void } => {
      const queue: FrameRequestCallback[] = [];
      let now = 1000;

      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback): number => {
        queue.push(cb);

        return queue.length;
      });
      vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((): void => {
        queue.length = 0;
      });

      return {
        run: (frames: number): void => {
          for (let i = 0; i < frames; i++) {
            const cb = queue.shift();

            if (cb === undefined) {
              return;
            }
            now += 16;
            cb(now);
          }
        },
      };
    };

    /** Drag the handle out past the container's visible right edge (400) and hold. */
    const startEdgeDrag = (hitZone: HTMLElement): void => {
      hitZone.dispatchEvent(new PointerEvent('pointerdown', { clientX: 380, clientY: 60, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointermove', { clientX: 405, clientY: 60, pointerId: 1 }));
    };

    /** Guard: growing on top of a corner that can already reach the pointer runs away from it. */
    it('does not auto-scroll while the grid still fits its container', () => {
      const options = createDefaultOptions(wrapper, grid);
      const geo: Geometry = { left: 0,
        top: 0,
        colWidths: [100, 100, 100],
        rowHeights: [30, 30] };
      const view = createScrollContainer(900, () => sum(geo.colWidths));

      installGeometry(wrapper, grid, geo, view);
      wireGeometryOps(options, grid, geo);

      const frames = captureFrames();

      cornerDrag = new TableCornerDrag(options);
      cornerDrag.attachScrollContainer(view.el);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      // Drag well right but stay inside the container, which the grid never fills.
      hitZone.dispatchEvent(new PointerEvent('pointerdown', { clientX: 300, clientY: 60, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointermove', { clientX: 600, clientY: 60, pointerId: 1 }));

      const addedByTheMove = options.onAddColumn.mock.calls.length;

      frames.run(20);

      expect(options.onAddColumn.mock.calls.length).toBe(addedByTheMove);
      expect(view.scrollLeft()).toBe(0);

      hitZone.dispatchEvent(new PointerEvent('pointerup', { clientX: 600, clientY: 60, pointerId: 1 }));
    });

    it('stops growing as soon as the pointer pulls back, even outside the container', () => {
      const options = createDefaultOptions(wrapper, grid);
      const geo = overflowing();
      const view = createScrollContainer(400, () => sum(geo.colWidths));

      installGeometry(wrapper, grid, geo, view);
      wireGeometryOps(options, grid, geo);

      const frames = captureFrames();

      cornerDrag = new TableCornerDrag(options);
      cornerDrag.attachScrollContainer(view.el);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      startEdgeDrag(hitZone);
      hitZone.dispatchEvent(new PointerEvent('pointermove', { clientX: 480, clientY: 60, pointerId: 1 }));
      frames.run(20);

      const grownBeforeThePullBack = options.onAddColumn.mock.calls.length;

      // Heading back toward the table, still 40px past the container edge.
      hitZone.dispatchEvent(new PointerEvent('pointermove', { clientX: 440, clientY: 60, pointerId: 1 }));
      frames.run(60);

      expect(options.onAddColumn.mock.calls.length).toBe(grownBeforeThePullBack);

      hitZone.dispatchEvent(new PointerEvent('pointerup', { clientX: 440, clientY: 60, pointerId: 1 }));
    });

  });

  describe('auto-scroll past the viewport bottom', () => {
    const VIEWPORT_HEIGHT = 300;
    const realViewportHeight = window.innerHeight;

    // defineProperty outlives restoreAllMocks, so put the viewport back by hand.
    afterEach(() => {
      Object.defineProperty(window, 'innerHeight', { value: realViewportHeight,
        configurable: true });
    });

    /**
     * A page whose geometry owns its own scroll offset, so scrolling can be fed
     * back into the stubbed rects without writing through a parameter.
     */
    const pageWithRows = (rowHeights: number[]): { geo: Geometry; scrollTop: (by: number) => void } => {
      const geo: Geometry = { left: 0,
        top: 0,
        colWidths: [100, 100],
        rowHeights };

      return { geo,
        // Scrolling the page down moves content up.
        scrollTop: (by: number): void => {
          geo.top -= by;
        } };
    };

    const installPageScroll = (scrollTop: (by: number) => void): ReturnType<typeof vi.fn> => {
      Object.defineProperty(window, 'innerHeight', { value: VIEWPORT_HEIGHT,
        configurable: true });

      return vi.spyOn(window, 'scrollBy').mockImplementation((_x?: unknown, y?: unknown): void => {
        scrollTop(typeof y === 'number' ? y : 0);
      });
    };

    const captureFrames = (): { run: (frames: number) => void } => {
      const queue: FrameRequestCallback[] = [];
      let now = 1000;

      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback): number => {
        queue.push(cb);

        return queue.length;
      });
      vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((): void => {
        queue.length = 0;
      });

      return {
        run: (frames: number): void => {
          for (let i = 0; i < frames; i++) {
            const cb = queue.shift();

            if (cb === undefined) {
              return;
            }
            now += 16;
            cb(now);
          }
        },
      };
    };

    it('does not auto-scroll while the corner is well above the viewport bottom', () => {
      const options = createDefaultOptions(wrapper, grid);
      const { geo, scrollTop } = pageWithRows([30, 30]);
      const scrollBy = installPageScroll(scrollTop);

      installGeometry(wrapper, grid, geo);
      wireGeometryOps(options, grid, geo);

      const frames = captureFrames();

      cornerDrag = new TableCornerDrag(options);

      const hitZone = wrapper.querySelector(`[${CORNER_DRAG_ATTR}]`) as HTMLElement;

      // Drag down, but both corner and pointer stay far from the viewport edge.
      hitZone.dispatchEvent(new PointerEvent('pointerdown', { clientX: 200, clientY: 60, pointerId: 1 }));
      hitZone.dispatchEvent(new PointerEvent('pointermove', { clientX: 200, clientY: 120, pointerId: 1 }));

      const addedByTheMove = options.onAddRow.mock.calls.length;

      frames.run(20);

      expect(options.onAddRow.mock.calls.length).toBe(addedByTheMove);
      expect(scrollBy).not.toHaveBeenCalled();

      hitZone.dispatchEvent(new PointerEvent('pointerup', { clientX: 200, clientY: 120, pointerId: 1 }));
    });
  });

});
