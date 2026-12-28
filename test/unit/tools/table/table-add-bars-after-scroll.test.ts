import type { I18n } from '../../../../types/api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TableAddControls } from '../../../../src/tools/table/table-add-controls';

const mockI18n: I18n = { t: (key: string) => key } as I18n;

vi.mock('../../../../src/components/utils/tooltip', () => ({
  onHover: vi.fn(),
  hide: vi.fn(),
  showReadout: vi.fn(),
}));

/** How long a scroll must be still before the bars are checked again (SCROLL_QUIET_MS). */
const SETTLE_MS = 150;

interface Mounted {
  wrapper: HTMLElement;
  scroller: HTMLElement;
  rail: HTMLElement;
  addRow: HTMLElement;
  addCol: HTMLElement;
  controls: TableAddControls;
  /** Moves the table by dy, as a page scroll does. */
  shiftTable: (dy: number) => void;
  gridRectReads: () => number;
}

/** A 700x178 grid at y=100 in a scroller, so the bottom edge is at 278 and the end at 700. */
const mount = (): Mounted => {
  const wrapper = document.createElement('div');
  const scroller = document.createElement('div');
  const grid = document.createElement('div');
  const rail = document.createElement('div');

  rail.setAttribute('data-blok-table-thumb-rail', '');
  scroller.append(grid);
  wrapper.append(scroller, rail);
  document.body.append(wrapper);

  let top = 100;

  const gridSpy = vi.spyOn(grid, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, top, 700, 178));

  vi.spyOn(scroller, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, top, 700, 178));
  vi.spyOn(wrapper, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, top, 720, 218));

  const controls = new TableAddControls({
    wrapper,
    grid,
    i18n: mockI18n,
    onAddRow: vi.fn(),
    onAddColumn: vi.fn(),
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

  return {
    wrapper,
    scroller,
    rail,
    addRow,
    addCol,
    controls,
    shiftTable: (dy: number): void => {
      top += dy;
    },
    gridRectReads: () => gridSpy.mock.calls.length,
  };
};

/** A pointer move over the wrapper, or over the page when target is the body. */
const pointAt = (target: HTMLElement, clientX: number, clientY: number): void => {
  target.dispatchEvent(new MouseEvent('mousemove', { clientX, clientY, bubbles: true }));
};

const scrollTable = (scroller: HTMLElement): void => {
  scroller.dispatchEvent(new Event('scroll'));
};

/** A pointer event with no mouse event after it, as while a press that called preventDefault is held. */
const press = (target: HTMLElement, type: 'pointerdown' | 'pointermove' | 'pointerup', clientX: number, clientY: number): void => {
  target.dispatchEvent(new PointerEvent(type, { button: 0, clientX, clientY, pointerId: 1, bubbles: true }));
};

/** A window scroll fires at the document. */
const scrollPage = (): void => {
  document.dispatchEvent(new Event('scroll'));
};

describe('the add bars after a scroll, with the pointer still', () => {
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

  describe('when the table scrolls across', () => {
    it('brings back the nearer bar once the scroll stops, when the pointer is in the corner zone', () => {
      const { wrapper, scroller, addRow, addCol } = mount();

      // 8px from the bottom, 10px from the end: Notion shows the row bar only.
      pointAt(wrapper, 690, 270);
      scrollTable(scroller);
      expect(addRow.style.opacity).toBe('0');
      expect(addCol.style.opacity).toBe('0');

      vi.advanceTimersByTime(SETTLE_MS);

      expect(addRow.style.opacity).toBe('1');
      expect(addCol.style.opacity).toBe('0');
      expect(addRow.style.pointerEvents).toBe('');
    });

    it('brings back only the add-row bar when the pointer is in the row zone', () => {
      const { wrapper, scroller, addRow, addCol } = mount();

      pointAt(wrapper, 300, 270);
      scrollTable(scroller);
      vi.advanceTimersByTime(SETTLE_MS);

      expect(addRow.style.opacity).toBe('1');
      expect(addCol.style.opacity).toBe('0');
    });

    it('brings back only the add-column bar when the pointer is in the column zone', () => {
      const { wrapper, scroller, addRow, addCol } = mount();

      pointAt(wrapper, 690, 120);
      scrollTable(scroller);
      vi.advanceTimersByTime(SETTLE_MS);

      expect(addCol.style.opacity).toBe('1');
      expect(addRow.style.opacity).toBe('0');
    });

    it('keeps both bars hidden when the pointer is outside both zones', () => {
      const { wrapper, scroller, addRow, addCol } = mount();

      pointAt(wrapper, 300, 120);
      scrollTable(scroller);
      vi.advanceTimersByTime(SETTLE_MS * 4);

      expect(addRow.style.opacity).toBe('0');
      expect(addCol.style.opacity).toBe('0');
    });

    it('does not show the bars between scroll frames', () => {
      const { wrapper, scroller, addRow } = mount();

      pointAt(wrapper, 690, 270);
      for (let i = 0; i < 10; i++) {
        scrollTable(scroller);
        vi.advanceTimersByTime(16);
        expect(addRow.style.opacity).toBe('0');
      }

      vi.advanceTimersByTime(SETTLE_MS);

      expect(addRow.style.opacity).toBe('1');
    });
  });

  describe('when the page scrolls', () => {
    it('shows the add-row bar once the scroll stops, when it brought the zone under the pointer', () => {
      const { addRow, addCol, shiftTable } = mount();

      pointAt(document.body, 300, 420);
      expect(addRow.style.opacity).toBe('0');

      shiftTable(150);
      scrollPage();
      vi.advanceTimersByTime(SETTLE_MS);

      expect(addRow.style.opacity).toBe('1');
      expect(addCol.style.opacity).toBe('0');
    });

    it('shows the add-column bar once the scroll stops, when it brought the zone under the pointer', () => {
      const { addRow, addCol, shiftTable } = mount();

      pointAt(document.body, 710, 340);
      expect(addCol.style.opacity).toBe('0');

      shiftTable(150);
      scrollPage();
      vi.advanceTimersByTime(SETTLE_MS);

      expect(addCol.style.opacity).toBe('1');
      expect(addRow.style.opacity).toBe('0');
    });

    it('hides a bar once the scroll carries its zone away from the pointer', () => {
      const { wrapper, addRow, shiftTable } = mount();

      pointAt(wrapper, 300, 270);
      expect(addRow.style.opacity).toBe('1');

      shiftTable(-150);
      scrollPage();
      vi.advanceTimersByTime(SETTLE_MS * 4);

      expect(addRow.style.opacity).toBe('0');
    });

    it('waits for the scroll to stop, and reads no layout on each scroll frame', () => {
      const { addRow, shiftTable, gridRectReads } = mount();

      pointAt(document.body, 300, 420);
      const readsBefore = gridRectReads();

      for (let i = 0; i < 10; i++) {
        shiftTable(15);
        scrollPage();
        vi.advanceTimersByTime(16);
      }

      expect(gridRectReads()).toBe(readsBefore);
      expect(addRow.style.opacity).toBe('0');

      vi.advanceTimersByTime(SETTLE_MS);

      expect(addRow.style.opacity).toBe('1');
    });

    it('keeps the bars hidden when the pointer has not moved over the page yet', () => {
      const { addRow, addCol } = mount();

      scrollPage();
      vi.advanceTimersByTime(SETTLE_MS * 4);

      expect(addRow.style.opacity).toBe('0');
      expect(addCol.style.opacity).toBe('0');
    });

    it('keeps the bars hidden when the pointer left the window', () => {
      const { addRow, shiftTable } = mount();

      pointAt(document.body, 300, 420);
      document.body.dispatchEvent(new MouseEvent('mouseout', { relatedTarget: null, bubbles: true }));

      shiftTable(150);
      scrollPage();
      vi.advanceTimersByTime(SETTLE_MS * 4);

      expect(addRow.style.opacity).toBe('0');
    });

    it('stops listening to page scrolls once destroyed', () => {
      const { controls, addRow, shiftTable } = mount();

      pointAt(document.body, 300, 420);
      controls.destroy();

      shiftTable(150);
      scrollPage();
      vi.advanceTimersByTime(SETTLE_MS * 4);

      expect(addRow.style.opacity).toBe('0');
    });
  });

  describe('after a held press that sent no mouse events', () => {
    it('checks the spot where a + drag that scrolled the page let go, not where it started', () => {
      const { wrapper, addRow, shiftTable } = mount();

      addRow.setPointerCapture = vi.fn();
      addRow.releasePointerCapture = vi.fn();
      pointAt(wrapper, 300, 290);
      press(addRow, 'pointerdown', 300, 290);
      press(addRow, 'pointermove', 300, 440);
      // The grid grew and the page scrolled: its bottom edge is now under the pointer.
      shiftTable(150);
      scrollPage();
      press(addRow, 'pointerup', 300, 440);
      vi.advanceTimersByTime(SETTLE_MS * 2);

      expect(addRow.style.opacity).toBe('1');
    });

    it('brings the bars back once a held scroll thumb is let go, with the pointer in their zone', () => {
      const { wrapper, scroller, rail, addRow } = mount();
      const thumb = document.createElement('div');

      thumb.setAttribute('data-blok-dragging', '');
      thumb.addEventListener('pointerup', () => thumb.removeAttribute('data-blok-dragging'));
      rail.append(thumb);
      pointAt(wrapper, 300, 290);
      press(thumb, 'pointerdown', 300, 300);
      scrollTable(scroller);
      press(thumb, 'pointermove', 400, 300);
      vi.advanceTimersByTime(1000);
      expect(addRow.style.opacity).toBe('0');

      press(thumb, 'pointerup', 400, 300);
      vi.advanceTimersByTime(SETTLE_MS);

      expect(addRow.style.opacity).toBe('1');
    });
  });
});
