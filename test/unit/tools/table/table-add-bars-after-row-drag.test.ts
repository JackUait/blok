import type { I18n } from '../../../../types/api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TableAddControls } from '../../../../src/tools/table/table-add-controls';

const mockI18n: I18n = { t: (key: string) => key } as I18n;

vi.mock('../../../../src/components/utils/tooltip', () => ({
  onHover: vi.fn(),
  hide: vi.fn(),
  showReadout: vi.fn(),
}));

interface Mounted {
  addRow: HTMLElement;
  addCol: HTMLElement;
  controls: TableAddControls;
}

/** A 360x140 grid at (382, 243), so the bottom edge is at 383 and the end at 742. */
const mount = (): Mounted => {
  const wrapper = document.createElement('div');
  const grid = document.createElement('div');

  wrapper.append(grid);
  document.body.append(wrapper);

  vi.spyOn(grid, 'getBoundingClientRect').mockImplementation(() => new DOMRect(382, 243, 360, 140));
  vi.spyOn(wrapper, 'getBoundingClientRect').mockImplementation(() => new DOMRect(375, 243, 720, 180));

  const controls = new TableAddControls({
    wrapper,
    grid,
    i18n: mockI18n,
    onAddRow: vi.fn(),
    onAddColumn: vi.fn(),
    getTableSize: vi.fn(() => ({ rows: 4, cols: 3 })),
    onDragStart: vi.fn(),
    onDragAddRow: vi.fn(() => true),
    onDragRemoveRow: vi.fn(() => true),
    onDragAddCol: vi.fn(() => true),
    onDragRemoveCol: vi.fn(() => true),
    onDragEnd: vi.fn(),
  });

  const addRow = wrapper.querySelector<HTMLElement>('[data-blok-table-add-row]');
  const addCol = wrapper.querySelector<HTMLElement>('[data-blok-table-add-col]');

  if (addRow === null || addCol === null) {
    throw new Error('no add bars');
  }

  return { addRow, addCol, controls };
};

/** A grip drag sends pointer events only: its press called preventDefault, so no mouse event follows. */
const pointer = (type: 'pointermove' | 'pointerup', clientX: number, clientY: number): void => {
  document.body.dispatchEvent(new PointerEvent(type, { button: 0, clientX, clientY, pointerId: 1, bubbles: true }));
};

/** A row or column drag: the bars hide, the pointer travels, the bars come back on release. */
const dragTo = (controls: TableAddControls, clientX: number, clientY: number): void => {
  controls.setDisplay(false);
  pointer('pointermove', clientX, clientY);
  pointer('pointerup', clientX, clientY);
  controls.setDisplay(true);
};

describe('the add bars after a row or column drag, with the pointer still', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('shows the add-row bar when the drop leaves the pointer near the bottom edge', () => {
    const { addRow, addCol, controls } = mount();

    dragTo(controls, 412, 374);

    expect(addRow.style.opacity).toBe('1');
    expect(addCol.style.opacity).not.toBe('1');
  });

  it('shows the add-column bar when the drop leaves the pointer near the end edge', () => {
    const { addRow, addCol, controls } = mount();

    dragTo(controls, 712, 258);

    expect(addCol.style.opacity).toBe('1');
    expect(addRow.style.opacity).not.toBe('1');
  });

  it('shows neither bar when the drop leaves the pointer far from both edges', () => {
    const { addRow, addCol, controls } = mount();

    dragTo(controls, 500, 290);

    expect(addRow.style.opacity).not.toBe('1');
    expect(addCol.style.opacity).not.toBe('1');
  });

  it('shows nothing while the drag still hides the bars', () => {
    const { addRow, controls } = mount();

    controls.setDisplay(false);
    pointer('pointermove', 412, 374);

    expect(addRow.style.opacity).not.toBe('1');
  });

  // A bar drag ends with the pointer captured; its release sends the wrapper a
  // mouseleave when the pointer now sits just under the grid, and no move follows.
  it('keeps the add-row bar when the pointer leaves the wrapper still near the bottom edge', () => {
    const { addRow, controls } = mount();

    dragTo(controls, 412, 374);
    addRow.parentElement?.dispatchEvent(new MouseEvent('mouseleave', { clientX: 412, clientY: 384 }));
    vi.advanceTimersByTime(500);

    expect(addRow.style.opacity).toBe('1');
  });

  it('hides the bars when the pointer leaves the wrapper far from the grid', () => {
    const { addRow, controls } = mount();

    dragTo(controls, 412, 374);
    addRow.parentElement?.dispatchEvent(new MouseEvent('mouseleave', { clientX: 412, clientY: 600 }));
    vi.advanceTimersByTime(500);

    expect(addRow.style.opacity).toBe('0');
  });
});

