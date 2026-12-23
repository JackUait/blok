import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('../../../../src/tools/table/table-cell-color-picker', () => ({
  createCellColorPicker: () => ({ element: document.createElement('div') }),
}));

import { TableCellSelection } from '../../../../src/tools/table/table-cell-selection';
import { markEscapeConsumed } from '../../../../src/components/utils/consumed-escape';

const ROW_ATTR = 'data-blok-table-row';
const CELL_ATTR = 'data-blok-table-cell';
const CELL_BLOCKS_ATTR = 'data-blok-table-cell-blocks';
const SELECTED_ATTR = 'data-blok-table-cell-selected';

/**
 * RULES C6: Escape in a cell selects the cell, again the row, again the table.
 */
const createGrid = (rows: number, cols: number): HTMLElement => {
  const grid = document.createElement('div');

  Array.from({ length: rows }).forEach((_, r) => {
    const row = document.createElement('div');

    row.setAttribute(ROW_ATTR, '');
    Array.from({ length: cols }).forEach((__, c) => {
      const cell = document.createElement('div');
      const blocks = document.createElement('div');
      const holder = document.createElement('div');
      const input = document.createElement('div');

      cell.setAttribute(CELL_ATTR, '');
      blocks.setAttribute(CELL_BLOCKS_ATTR, '');
      holder.setAttribute('data-blok-id', `b${r}${c}`);
      input.setAttribute('contenteditable', 'true');
      // jsdom focuses a contenteditable only with a tabindex.
      input.tabIndex = -1;
      input.textContent = `R${r}C${c}`;
      holder.appendChild(input);
      blocks.appendChild(holder);
      cell.appendChild(blocks);
      row.appendChild(cell);
    });
    grid.appendChild(row);
  });
  document.body.appendChild(grid);

  return grid;
};

const i18n = {
  t: vi.fn((key: string) => key),
  has: vi.fn(() => false),
  getEnglishTranslation: vi.fn((key: string) => key),
  getLocale: vi.fn(() => 'en'),
};

const press = (key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });

  (document.activeElement ?? document.body).dispatchEvent(event);

  return event;
};

const cellAt = (grid: HTMLElement, row: number, col: number): HTMLElement => {
  const cell = grid.querySelectorAll(`[${ROW_ATTR}]`)[row]?.querySelectorAll<HTMLElement>(`[${CELL_ATTR}]`)[col];

  if (cell === undefined) {
    throw new Error(`no cell ${row},${col}`);
  }

  return cell;
};

const caretIn = (grid: HTMLElement, row: number, col: number): HTMLElement => {
  const input = cellAt(grid, row, col).querySelector<HTMLElement>('[contenteditable="true"]');

  if (input === null) {
    throw new Error('no input');
  }
  input.focus();
  const range = document.createRange();

  range.selectNodeContents(input);
  range.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);

  return input;
};

const selectedCoords = (grid: HTMLElement): string[] => Array.from(grid.querySelectorAll(`[${ROW_ATTR}]`)).flatMap((row, r) =>
  Array.from(row.querySelectorAll(`[${CELL_ATTR}]`)).flatMap((cell, c) => (cell.hasAttribute(SELECTED_ATTR) ? [ `${r},${c}` ] : []))
);

describe('TableCellSelection, the Escape ladder (RULES C6)', () => {
  let grid: HTMLElement;
  let selection: TableCellSelection;
  const onSelectTable = vi.fn();
  const onDeleteRows = vi.fn();
  const onCaretToCellEnd = vi.fn();
  const onClearContent = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    grid = createGrid(3, 3);
    selection = new TableCellSelection({ grid, i18n, onSelectTable, onDeleteRows, onCaretToCellEnd, onClearContent });
  });

  afterEach(() => {
    selection.destroy();
    grid.remove();
    vi.restoreAllMocks();
  });

  it('selects the caret cell and drops the caret', () => {
    caretIn(grid, 1, 1);

    expect(selection.escapeFromCaret()).toBe(true);
    expect(selectedCoords(grid)).toEqual([ '1,1' ]);
    expect(grid.contains(document.activeElement)).toBe(false);
    expect(window.getSelection()?.rangeCount ?? 0).toBe(0);
  });

  it('does not take Escape when the caret is outside the grid', () => {
    const outside = document.createElement('div');

    outside.setAttribute('contenteditable', 'true');
    outside.tabIndex = -1;
    document.body.appendChild(outside);
    outside.focus();

    expect(selection.escapeFromCaret()).toBe(false);
    outside.remove();
  });

  it('climbs cell, row, table', () => {
    caretIn(grid, 1, 1);
    selection.escapeFromCaret();

    const toRow = press('Escape');

    expect(toRow.defaultPrevented).toBe(true);
    expect(selectedCoords(grid)).toEqual([ '1,0', '1,1', '1,2' ]);

    press('Escape');

    expect(onSelectTable).toHaveBeenCalledTimes(1);
    expect(selectedCoords(grid)).toEqual([]);
  });

  it('does not climb on an Escape another layer already took', () => {
    caretIn(grid, 1, 1);
    selection.escapeFromCaret();

    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });

    markEscapeConsumed(event);
    document.body.dispatchEvent(event);

    expect(selectedCoords(grid)).toEqual([ '1,1' ]);
  });

  // The editor's document capture listener reads a body Enter as "add a block".
  it('takes its keys before the editor\'s document capture listener', () => {
    const editorKeydown = vi.fn();

    document.addEventListener('keydown', editorKeydown, true);
    caretIn(grid, 1, 1);
    selection.escapeFromCaret();

    press('ArrowRight');
    press('Enter');
    document.removeEventListener('keydown', editorKeydown, true);

    expect(editorKeydown).not.toHaveBeenCalled();
  });

  it('moves a selected cell with the arrows and never leaves the table', () => {
    caretIn(grid, 0, 0);
    selection.escapeFromCaret();

    press('ArrowRight');
    expect(selectedCoords(grid)).toEqual([ '0,1' ]);
    press('ArrowDown');
    expect(selectedCoords(grid)).toEqual([ '1,1' ]);
    press('ArrowUp');
    press('ArrowUp');
    const blocked = press('ArrowUp');

    expect(selectedCoords(grid)).toEqual([ '0,1' ]);
    expect(blocked.defaultPrevented).toBe(true);
  });

  it('moves a selected cell with Tab, row by row, and stops at the last cell', () => {
    caretIn(grid, 0, 2);
    selection.escapeFromCaret();

    press('Tab');
    expect(selectedCoords(grid)).toEqual([ '1,0' ]);
    press('Tab', { shiftKey: true });
    expect(selectedCoords(grid)).toEqual([ '0,2' ]);
  });

  it('extends a selected cell with Shift+arrows', () => {
    caretIn(grid, 0, 0);
    selection.escapeFromCaret();

    press('ArrowRight', { shiftKey: true });
    press('ArrowDown', { shiftKey: true });

    expect(selectedCoords(grid)).toEqual([ '0,0', '0,1', '1,0', '1,1' ]);

    press('Escape');
    expect(selectedCoords(grid)).toEqual([ '0,0', '0,1', '0,2', '1,0', '1,1', '1,2' ]);
  });

  it('clears a selected cell with Backspace and keeps it selected', () => {
    caretIn(grid, 2, 1);
    selection.escapeFromCaret();

    const event = press('Backspace');

    expect(event.defaultPrevented).toBe(true);
    expect(onClearContent).toHaveBeenCalledWith([ cellAt(grid, 2, 1) ], { keepRange: true });
    expect(selectedCoords(grid)).toEqual([ '2,1' ]);
  });

  it('puts the caret at the end of a selected cell on Enter', () => {
    caretIn(grid, 2, 1);
    selection.escapeFromCaret();

    expect(press('Enter').defaultPrevented).toBe(true);
    expect(onCaretToCellEnd).toHaveBeenCalledWith(cellAt(grid, 2, 1));
  });

  it('lets a typed letter through to the cell after moving the caret to its end', () => {
    caretIn(grid, 2, 1);
    selection.escapeFromCaret();

    const event = press('x');

    expect(onCaretToCellEnd).toHaveBeenCalledWith(cellAt(grid, 2, 1));
    expect(event.defaultPrevented).toBe(false);
  });

  it('moves and extends a selected row, and Enter does nothing', () => {
    caretIn(grid, 1, 0);
    selection.escapeFromCaret();
    press('Escape');

    press('ArrowUp');
    expect(selectedCoords(grid)).toEqual([ '0,0', '0,1', '0,2' ]);
    press('ArrowDown', { shiftKey: true });
    expect(selectedCoords(grid)).toEqual([ '0,0', '0,1', '0,2', '1,0', '1,1', '1,2' ]);

    const enter = press('Enter');

    expect(enter.defaultPrevented).toBe(true);
    expect(onCaretToCellEnd).not.toHaveBeenCalled();
    expect(selectedCoords(grid)).toHaveLength(6);
  });

  it('deletes a selected row with Backspace', () => {
    caretIn(grid, 1, 0);
    selection.escapeFromCaret();
    press('Escape');

    press('Backspace');

    expect(onDeleteRows).toHaveBeenCalledWith(1, 1);
  });

  it('never deletes the last row left', () => {
    selection.destroy();
    grid.remove();
    grid = createGrid(1, 2);
    selection = new TableCellSelection({ grid, i18n, onSelectTable, onDeleteRows, onCaretToCellEnd, onClearContent });
    caretIn(grid, 0, 0);
    selection.escapeFromCaret();
    press('Escape');

    press('Backspace');

    expect(onDeleteRows).not.toHaveBeenCalled();
  });

  it('stands down once a click clears the selection', () => {
    caretIn(grid, 1, 1);
    selection.escapeFromCaret();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));

    const event = press('ArrowRight');

    expect(event.defaultPrevented).toBe(false);
    expect(selectedCoords(grid)).toEqual([]);
  });

  it('ends when a click puts the caret back in the selected cell', () => {
    caretIn(grid, 1, 1);
    selection.escapeFromCaret();

    const input = cellAt(grid, 1, 1).querySelector<HTMLElement>('[contenteditable="true"]');

    input?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    caretIn(grid, 1, 1);
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));

    expect(press('Backspace').defaultPrevented).toBe(false);
    expect(onClearContent).not.toHaveBeenCalled();
    expect(press('ArrowRight').defaultPrevented).toBe(false);
    press('x');
    expect(onCaretToCellEnd).not.toHaveBeenCalled();
  });

  it('ends when focus comes back into the grid without a click', () => {
    caretIn(grid, 1, 1);
    selection.escapeFromCaret();
    caretIn(grid, 1, 1);

    expect(press('Delete').defaultPrevented).toBe(false);
    expect(onClearContent).not.toHaveBeenCalled();
  });

  it('leaves a caret-only box alone: Backspace and arrows stay text keys', () => {
    caretIn(grid, 1, 1);
    selection.selectRange({ minRow: 1, maxRow: 1, minCol: 1, maxCol: 1 });

    expect(press('ArrowRight').defaultPrevented).toBe(false);
    expect(press('Backspace').defaultPrevented).toBe(false);
  });
});
