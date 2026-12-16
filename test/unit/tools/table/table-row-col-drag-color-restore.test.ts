import { describe, it, expect, vi, afterEach } from 'vitest';
import { TableRowColDrag } from '../../../../src/tools/table/table-row-col-drag';
import { TableGrid } from '../../../../src/tools/table/table-core';
import { TableModel } from '../../../../src/tools/table/table-model';

/**
 * Regression for M7: a drag once overwrote each source cell's inline
 * backgroundColor and cleanup blanked it, wiping a user-set cell color.
 */
describe('TableRowColDrag restores user cell color after a drag', () => {
  let drag: TableRowColDrag | undefined;

  afterEach(() => {
    drag = undefined;
    document.body.innerHTML = '';
  });

  it('keeps the user color through a drag', () => {
    const model = new TableModel({
      withHeadings: false,
      withHeadingColumn: false,
      content: [
        [{ blocks: [] }, { blocks: [] }],
        [{ blocks: [] }, { blocks: [] }],
      ],
    });
    const grid = new TableGrid({ readOnly: false });
    const table = grid.createGridFromModel(model);

    document.body.appendChild(table);

    // User colors column 0's first cell yellow (inline style, as the tool does).
    const coloredCell = table.querySelector<HTMLElement>(
      '[data-blok-table-cell-row="0"][data-blok-table-cell-col="0"]'
    );

    if (!coloredCell) {
      throw new Error('cell not found');
    }

    coloredCell.style.backgroundColor = 'rgb(255, 255, 0)';

    drag = new TableRowColDrag({ grid: table, onAction: vi.fn() });

    void drag.beginTracking('col', 0, 0, 0);

    document.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 100, clientY: 0 }));

    // Only the source's content hides while carried; the cell and its color stay.
    expect(coloredCell.style.visibility).toBe('');
    expect((coloredCell.firstElementChild as HTMLElement | null)?.style.visibility).toBe('hidden');
    expect(coloredCell.style.backgroundColor).toBe('rgb(255, 255, 0)');

    document.dispatchEvent(Object.assign(new Event('pointerup'), { clientX: 100, clientY: 0 }));

    expect(coloredCell.style.backgroundColor).toBe('rgb(255, 255, 0)');
  });
});
