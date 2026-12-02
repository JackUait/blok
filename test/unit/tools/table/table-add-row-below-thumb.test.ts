import type { I18n } from '../../../../types/api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TableAddControls } from '../../../../src/tools/table/table-add-controls';

const mockI18n: I18n = { t: (key: string) => key } as I18n;

vi.mock('../../../../src/components/utils/tooltip', () => ({
  onHover: vi.fn(),
  hide: vi.fn(),
  showReadout: vi.fn(),
}));

/** A 178px tall grid at the wrapper's top, with the scroll thumb's rail under it. */
const mount = (rail: { hidden: boolean; height: number } | null): { addRow: HTMLElement; controls: TableAddControls; railEl: HTMLElement | null } => {
  const wrapper = document.createElement('div');
  const grid = document.createElement('div');
  const railEl = rail === null ? null : document.createElement('div');

  wrapper.append(grid);
  if (railEl !== null && rail !== null) {
    railEl.setAttribute('data-blok-table-thumb-rail', '');
    railEl.hidden = rail.hidden;
    // 4px under the grid (its top margin), then its own height.
    vi.spyOn(railEl, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 282, 700, rail.height));
    wrapper.append(railEl);
  }
  document.body.append(wrapper);
  vi.spyOn(grid, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 700, 178));
  vi.spyOn(wrapper, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 720, 196));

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
  const addRow = wrapper.querySelector<HTMLElement>('[data-blok-table-add-row]');

  if (addRow === null) {
    throw new Error('no add-row bar');
  }
  controls.syncRowButtonWidth();

  return { addRow, controls, railEl };
};

describe('the add-row bar and the scroll thumb under a wide table', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('sits 6px under the grid when the table has no thumb rail', () => {
    expect(mount(null).addRow.style.top).toBe('184px');
  });

  it('sits 6px under the grid while the rail is hidden: the table fits', () => {
    expect(mount({ hidden: true, height: 14 }).addRow.style.top).toBe('184px');
  });

  it('moves below the rail while the thumb is shown, so the two never overlap', () => {
    // The rail ends 196px under the wrapper's top; the bar starts 2px below it.
    expect(mount({ hidden: false, height: 14 }).addRow.style.top).toBe('198px');
  });

  it('comes back up when the rail goes away', () => {
    const { addRow, controls, railEl } = mount({ hidden: false, height: 14 });

    if (railEl !== null) {
      railEl.hidden = true;
    }
    controls.syncRowButtonWidth();

    expect(addRow.style.top).toBe('184px');
  });
});
