import { twMerge } from '../../components/utils/tw';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import { setAttributeIfChanged } from '../../components/utils/write-if-changed';

import { CELL_BLOCKS_ATTR } from './table-cell-blocks';
import type { TableModel } from './table-model';
import type { LegacyCellContent } from './types';

export const ROW_ATTR = 'data-blok-table-row';

/**
 * This table's own rows, the direct children of the grid or its tbody. Read
 * from children: a `:scope >` query still walks every cell's content.
 */
export const ownRows = (grid: HTMLElement): HTMLElement[] =>
  Array.from(grid.children).flatMap(child => (child.tagName === 'TBODY' ? Array.from(child.children) : [child]))
    .filter((child): child is HTMLElement => child instanceof HTMLElement && child.hasAttribute(ROW_ATTR));

/** True for one of {@link ownRows}, without a list of them all. */
export const isOwnRow = (grid: HTMLElement, row: Element | null): boolean =>
  row?.hasAttribute(ROW_ATTR) === true
    && (row.parentElement === grid || (row.parentElement?.tagName === 'TBODY' && row.parentElement.parentElement === grid));

/**
 * One of {@link ownRows}, without a list of them all. The grid also holds a
 * resize handle a column, so its children are not walked either.
 */
export const ownRowAt = (grid: HTMLElement, index: number): HTMLElement | undefined => {
  const bodies = grid instanceof HTMLTableElement ? grid.tBodies : null;
  const row = bodies?.length === 1 ? bodies[0].children[index] : undefined;

  return row instanceof HTMLElement && row.hasAttribute(ROW_ATTR) ? row : ownRows(grid)[index];
};

export const CELL_ATTR = 'data-blok-table-cell';
/** A row's own cells, read from its children: a `:scope >` query walks every cell's content. */
export const rowCells = (row: Element): HTMLTableCellElement[] =>
  Array.from(row.children).filter((child): child is HTMLTableCellElement => child instanceof HTMLElement && child.hasAttribute(CELL_ATTR));
/** A row's cell at a logical column. The child at that index is the answer in every row without a merge. */
export const cellInRow = (row: Element, col: number): HTMLTableCellElement | null => {
  const isWanted = (child: Element | undefined): child is HTMLTableCellElement =>
    child instanceof HTMLElement && child.hasAttribute(CELL_ATTR) && child.getAttribute(CELL_COL_ATTR) === String(col);
  const direct = row.children[col];

  return isWanted(direct) ? direct : Array.from(row.children).find(isWanted) ?? null;
};
/** Leaves `parent` with exactly `wanted`, in order, moving as few of them as it can: a moved node loses its scroll place and frames. */
const arrangeChildren = (parent: Element, wanted: readonly Element[]): void => {
  const staying = new Set(wanted);

  Array.from(parent.children).filter(child => !staying.has(child)).forEach(child => child.remove());

  wanted.reduce<Element | null>((cursor, node) => {
    if (cursor === node) {
      return node.nextElementSibling;
    }
    // One node left its place: take it out, not every node after it.
    if (cursor !== null && cursor.nextElementSibling === node) {
      cursor.remove();

      return node.nextElementSibling;
    }
    parent.insertBefore(node, cursor);

    return cursor;
  }, parent.firstElementChild);
};
export const setIfChanged = (element: Element, name: string, value: string): void => {
  if (element.getAttribute(name) !== value) {
    element.setAttribute(name, value);
  }
};
/** Grid-relative selector for this table's own cells; a nested table's cells sit inside ours. */
export const ownCells = (tail = ''): string =>
  `:scope > tbody > [${ROW_ATTR}] > [${CELL_ATTR}]${tail}, :scope > [${ROW_ATTR}] > [${CELL_ATTR}]${tail}`;
export const CELL_ROW_ATTR = 'data-blok-table-cell-row';
export const CELL_COL_ATTR = 'data-blok-table-cell-col';
/** Corners of the grid a cell touches, as tokens: top-start top-end bottom-start bottom-end. */
export const CORNER_ATTR = 'data-blok-table-corner';

export const BORDER_WIDTH = 1;
const BORDER_STYLE = `${BORDER_WIDTH}px solid var(--blok-line)`;

/**
 * Floor for a single column, in pixels.
 *
 * Used twice, and both uses are load-bearing:
 *  - a resize drag clamps the dragged column here (table-resize.ts);
 *  - a FLUID (percent) table gets `min-width: cols * MIN_COL_WIDTH` so it
 *    scrolls instead of squeezing its columns to nothing. Percent mode has no
 *    other floor — `table-layout: fixed` + `width: 100%` + N equal percent
 *    <col>s happily renders 20 columns at 5% each, and every pasted wide table
 *    lands in exactly that regime (onPaste clears colWidths).
 */
export const MIN_COL_WIDTH = 50;

/**
 * Apply the fluid-mode floor. Percent tables only — pixel tables carry an
 * explicit width, so applyPixelWidths clears this.
 */
export const applyFluidMinWidth = (table: HTMLElement, colCount: number): void => {
  const el: HTMLElement = table;

  el.style.minWidth = `${colCount * MIN_COL_WIDTH}px`;
};

// The end padding is 1px short of the start on purpose: it is the design's text width.
const CELL_CLASSES = [
  'pt-1.5',
  'pb-[7px]',
  'ps-[9px]',
  'pe-2',
  'min-h-[2em]',
  'outline-hidden',
  'leading-none',
  'cursor-text',
];

/**
 * Generate equal column widths that sum to 100
 */
export const equalWidths = (cols: number): number[] => {
  const width = Math.round((100 / cols) * 100) / 100;

  return Array.from({ length: cols }, () => width);
};

interface TableGridOptions {
  readOnly: boolean;
}

/**
 * Manages the table grid DOM structure.
 * Creates, deletes, moves, and queries rows, columns, and cells.
 *
 * Uses native HTML `<table>` elements with `<colgroup>/<col>` for widths,
 * `<tbody>/<tr>/<td>` for rows/cells. This enables native colspan/rowspan
 * rendering and accessible table navigation.
 */
export class TableGrid {
  private readOnly: boolean;

  constructor(options: TableGridOptions) {
    this.readOnly = options.readOnly;
  }

  /**
   * Create a grid element with specified rows and columns.
   * Returns an HTML <table> with <colgroup> for widths and <tbody> for rows.
   */
  public createGrid(rows: number, cols: number, colWidths?: number[]): HTMLTableElement {
    const table = document.createElement('table');

    table.style.tableLayout = 'fixed';
    table.style.width = '100%';
    table.style.borderCollapse = 'separate';
    table.style.borderSpacing = '0px';
    table.style.borderTop = BORDER_STYLE;
    table.style.borderLeft = BORDER_STYLE;

    const widths = colWidths ?? equalWidths(cols);

    if (!colWidths) {
      applyFluidMinWidth(table, cols);
    }

    // <colgroup> holds column widths
    const colgroup = document.createElement('colgroup');

    widths.forEach(w => {
      colgroup.appendChild(this.createCol(w));
    });
    table.appendChild(colgroup);

    // <tbody> holds rows
    const tbody = document.createElement('tbody');

    Array.from({ length: rows }).forEach((_, rowIndex) => {
      tbody.appendChild(this.createRow(cols, rowIndex));
    });
    table.appendChild(tbody);
    this.markCornerCells(table);

    return table;
  }

  /**
   * No-op. Cell content is populated by TableCellBlocks.initializeCells().
   * Kept for API compatibility with render() callers.
   */
  public fillGrid(_table: HTMLElement, _content: LegacyCellContent[][]): void {
    // Content is populated by TableCellBlocks.initializeCells()
  }

  /**
   * Create a grid from a TableModel, rendering colspan/rowspan for merged cells.
   * Covered (spanned) cells are omitted from the DOM; the origin cell gets
   * the appropriate colSpan/rowSpan attributes.
   */
  public createGridFromModel(model: TableModel): HTMLTableElement {
    const table = document.createElement('table');

    table.style.tableLayout = 'fixed';
    table.style.width = '100%';
    table.style.borderCollapse = 'separate';
    table.style.borderSpacing = '0px';
    table.style.borderTop = BORDER_STYLE;
    table.style.borderLeft = BORDER_STYLE;

    // <colgroup>
    const colgroup = document.createElement('colgroup');
    const widths = model.colWidths ?? equalWidths(model.cols);

    if (!model.colWidths) {
      applyFluidMinWidth(table, model.cols);
    }

    widths.forEach(w => colgroup.appendChild(this.createCol(w)));
    table.appendChild(colgroup);

    // <tbody>
    const tbody = document.createElement('tbody');

    Array.from({ length: model.rows }).forEach((_, r) => {
      const row = document.createElement('tr');

      row.setAttribute(ROW_ATTR, '');

      Array.from({ length: model.cols }).forEach((__, c) => {
        if (!model.isSpannedCell(r, c)) {
          row.appendChild(this.createModelCell(model, r, c));
        }
      });

      tbody.appendChild(row);
    });

    table.appendChild(tbody);
    this.markCornerCells(table);

    return table;
  }

  private createModelCell(model: TableModel, r: number, c: number): HTMLTableCellElement {
    const cell = this.createCell(r, c) as HTMLTableCellElement;
    const span = model.getCellSpan(r, c);

    if (span.colspan > 1) {
      cell.colSpan = span.colspan;
    }
    if (span.rowspan > 1) {
      cell.rowSpan = span.rowspan;
    }

    return cell;
  }

  /**
   * Turn a drawn grid into the model's grid around the cells that stay: only
   * the other cells are made new, and they start empty.
   * @param table - the drawn grid
   * @param model - the grid to draw
   * @param kept - drawn cells to use again, by their new `row:col`
   */
  public patchFromModel(table: HTMLElement, model: TableModel, kept: ReadonlyMap<string, HTMLTableCellElement>): void {
    const tbody = table.querySelector(':scope > tbody') ?? table;
    const taken = new Set<Element>();
    // Rows are picked before any cell moves: a cell's own row is known only until then.
    const rows = Array.from({ length: model.rows }, (_, r) => {
      const cells = Array.from({ length: model.cols }, (__, c) => c)
        .filter(c => !model.isSpannedCell(r, c))
        .map(c => kept.get(`${r}:${c}`) ?? this.createModelCell(model, r, c));
      const home = cells.map(cell => cell.parentElement).find(parent => parent !== null && !taken.has(parent)) ?? this.createRow(0);

      taken.add(home);

      return { home, cells };
    });

    rows.forEach(({ home, cells }) => arrangeChildren(home, cells));
    arrangeChildren(tbody, rows.map(({ home }) => home));
    this.syncColumnCount(table, model.colWidths?.length ?? model.cols);
    this.reindexCoordinates(table);
  }

  private syncColumnCount(table: HTMLElement, count: number): void {
    const colgroup = table.querySelector(':scope > colgroup');
    const cols = Array.from(colgroup?.children ?? []);

    cols.slice(count).forEach(col => col.remove());
    Array.from({ length: count - cols.length }).forEach(() => colgroup?.appendChild(document.createElement('col')));
  }

  /**
   * Add a row. If index is provided, inserts before that row.
   * Otherwise appends at the end.
   */
  public addRow(table: HTMLElement, index?: number): HTMLElement {
    const cols = this.getColumnCount(table);
    const row = this.createRow(cols);
    const tbody = table.querySelector('tbody') ?? table;
    const rows = this.getRows(table);

    if (index !== undefined && index < rows.length) {
      tbody.insertBefore(row, rows[index]);
    } else {
      tbody.appendChild(row);
    }

    this.reindexCoordinates(table);

    return row;
  }

  /**
   * Append `count` rows at the end, reindexing once.
   */
  public appendRows(table: HTMLElement, count: number): void {
    const cols = this.getColumnCount(table);
    const tbody = table.querySelector('tbody') ?? table;
    const rows = document.createDocumentFragment();

    Array.from({ length: count }).forEach(() => rows.appendChild(this.createRow(cols)));
    tbody.appendChild(rows);
    this.reindexCoordinates(table);
  }

  /**
   * Append one pixel-width column per entry of `newWidths`, reindexing once.
   * Same result as {@link addColumn} in px mode once per width.
   * @param table - the grid
   * @param colWidths - pixel widths of the columns already there
   * @param newWidths - pixel width of each new column
   */
  public appendColumns(table: HTMLElement, colWidths: number[], newWidths: number[]): void {
    const colgroup = table.querySelector('colgroup');

    if (colgroup) {
      if (colWidths.length === colgroup.querySelectorAll('col').length) {
        this.applyWidthsToCols(colgroup, colWidths);
      }
      newWidths.forEach(width => {
        const col = document.createElement('col');

        col.style.width = `${width}px`;
        colgroup.appendChild(col);
      });
    }

    this.getRows(table).forEach(row => {
      const cells = document.createDocumentFragment();

      newWidths.forEach(() => cells.appendChild(this.createCell()));
      row.appendChild(cells);
    });

    this.reindexCoordinates(table);
  }

  /**
   * Whether {@link appendColumns} matches what {@link addColumn} would do
   * with these widths: only in px mode.
   */
  public canAppendColumnsPx(table: HTMLElement, colWidths: number[]): boolean {
    const colgroup = table.querySelector('colgroup');
    const colCount = colgroup ? colgroup.querySelectorAll('col').length : 0;

    return colWidths.length === colCount || this.detectWidthUnit(table) === 'px';
  }

  /**
   * Delete a row at index
   */
  public deleteRow(table: HTMLElement, index: number): void {
    const rows = this.getRows(table);

    if (index < rows.length) {
      rows[index].remove();
    }

    this.reindexCoordinates(table);
  }

  /**
   * Add a column. If index is provided, inserts before that column.
   * Otherwise appends at the end.
   *
   * When colWidths (pixel widths) are provided, existing <col> elements are set to
   * those widths and the new column is added in px mode.
   */
  public addColumn(table: HTMLElement, index?: number, colWidths?: number[], newColWidth?: number): boolean {
    const colgroup = table.querySelector('colgroup');
    const cols = colgroup ? Array.from(colgroup.querySelectorAll('col')) : [];
    const oldColCount = cols.length;
    const hasValidColWidths = colWidths !== undefined && colWidths.length === oldColCount;
    const usePx = hasValidColWidths || this.detectWidthUnit(table) === 'px';

    if (hasValidColWidths && colgroup) {
      this.applyWidthsToCols(colgroup, colWidths);
    }

    if (usePx) {
      this.addColumnPx(table, oldColCount, index, newColWidth);
    } else {
      this.addColumnPercent(table, oldColCount, index);
    }

    this.reindexCoordinates(table);

    return true;
  }

  /**
   * Apply pixel widths to existing <col> elements
   */
  private applyWidthsToCols(colgroup: Element, colWidths: number[]): void {
    const cols = Array.from(colgroup.querySelectorAll('col')) as HTMLElement[];

    colWidths.forEach((w, i) => {
      if (i < cols.length) {
        cols[i].style.width = `${w}px`;
      }
    });
  }

  /**
   * Add column in px mode: keep existing widths, add new column at given width or half the average
   */
  private addColumnPx(table: HTMLElement, oldColCount: number, index?: number, newColWidth?: number): void {
    const computedWidth = newColWidth ?? this.computeHalfAvgWidth(table, oldColCount);
    const widthStr = `${computedWidth}px`;

    this.insertColumn(table, index, widthStr);
  }

  private computeHalfAvgWidth(table: HTMLElement, oldColCount: number): number {
    const colgroup = table.querySelector('colgroup');
    const cols = colgroup ? Array.from(colgroup.querySelectorAll('col')) : [];
    const totalWidth = cols.reduce(
      (sum, col) => sum + (parseFloat((col as HTMLElement).style.width) || 0),
      0
    );

    return oldColCount > 0
      ? Math.round((totalWidth / oldColCount / 2) * 100) / 100
      : 0;
  }

  /**
   * Add column in % mode: shrink existing columns slightly and add new column at half the average width
   */
  private addColumnPercent(table: HTMLElement, oldColCount: number, index?: number): void {
    const halfColFraction = 0.5 / oldColCount;
    const scaleFactor = 1 - halfColFraction;

    // Shrink existing <col> widths
    const colgroup = table.querySelector('colgroup');
    const existingCols = colgroup ? Array.from(colgroup.querySelectorAll('col')) : [];

    existingCols.forEach(col => {
      const el = col as HTMLElement;
      const oldWidth = parseFloat(el.style.width) || (100 / oldColCount);
      const newWidth = Math.round(oldWidth * scaleFactor * 100) / 100;

      el.style.width = `${newWidth}%`;
    });

    const newColWidth = Math.round((100 / oldColCount / 2) * 100) / 100;

    this.insertColumn(table, index, `${newColWidth}%`);
  }

  /**
   * Insert a <col> and a <td> per row at the given index
   */
  private insertColumn(table: HTMLElement, index: number | undefined, widthStr: string): void {
    // Insert <col>
    const colgroup = table.querySelector('colgroup');

    if (colgroup) {
      const col = document.createElement('col');

      col.style.width = widthStr;

      const existingCols = colgroup.querySelectorAll('col');
      const isAppend = index === undefined || index >= existingCols.length;

      if (!isAppend) {
        colgroup.insertBefore(col, existingCols[index]);
      } else {
        colgroup.appendChild(col);
      }
    }

    // Insert <td> in each row
    const rows = this.getRows(table);

    rows.forEach(row => {
      const cells = Array.from(row.children).filter(child => child.hasAttribute(CELL_ATTR));
      const isAppend = index === undefined || index >= cells.length;
      const cell = this.createCell();

      if (!isAppend) {
        row.insertBefore(cell, cells[index]);
      } else {
        row.appendChild(cell);
      }
    });
  }

  /**
   * Delete a column at index
   */
  public deleteColumn(table: HTMLElement, index: number): void {
    // Remove <col>
    const colgroup = table.querySelector('colgroup');

    if (colgroup) {
      const cols = colgroup.querySelectorAll('col');

      if (index < cols.length) {
        cols[index].remove();
      }
    }

    // Remove <td> per row
    const rows = this.getRows(table);

    rows.forEach(row => {
      const cells = Array.from(row.children).filter(child => child.hasAttribute(CELL_ATTR));

      if (index >= cells.length) {
        return;
      }

      cells[index].remove();
    });

    this.reindexCoordinates(table);
  }

  /**
   * Move a row from one index to another.
   * The row at fromIndex is removed and inserted at toIndex.
   */
  public moveRow(table: HTMLElement, fromIndex: number, toIndex: number): void {
    if (fromIndex === toIndex) {
      return;
    }

    const tbody = table.querySelector('tbody') ?? table;
    const rows = this.getRows(table);

    if (fromIndex >= rows.length || toIndex >= rows.length) {
      return;
    }

    const row = rows[fromIndex];

    row.remove();

    const updatedRows = this.getRows(table);

    if (toIndex >= updatedRows.length) {
      tbody.appendChild(row);
    } else {
      tbody.insertBefore(row, updatedRows[toIndex]);
    }

    this.reindexCoordinates(table);
  }

  /**
   * Move a column from one index to another.
   * Reorders <col> elements and cells across all rows.
   */
  public moveColumn(table: HTMLElement, fromIndex: number, toIndex: number): void {
    if (fromIndex === toIndex) {
      return;
    }

    this.reorderColElement(table, fromIndex, toIndex);

    // Move cells in each row
    const rows = this.getRows(table);

    rows.forEach(row => {
      const cells = Array.from(row.children).filter(child => child.hasAttribute(CELL_ATTR));

      if (fromIndex >= cells.length || toIndex >= cells.length) {
        return;
      }

      const cell = cells[fromIndex];

      cell.remove();

      const updatedCells = Array.from(row.children).filter(child => child.hasAttribute(CELL_ATTR));

      if (toIndex >= updatedCells.length) {
        row.appendChild(cell);
      } else {
        row.insertBefore(cell, updatedCells[toIndex]);
      }
    });

    this.reindexCoordinates(table);
  }

  /**
   * Reindex coordinate attributes on all cells after structural changes.
   * Sets data-blok-table-cell-row and data-blok-table-cell-col to match
   * each cell's model (logical) position, accounting for colspan and rowspan.
   *
   * Uses sparse table reconstruction: tracks columns blocked by rowspan cells
   * from previous rows so that each DOM cell gets the correct model column index
   * rather than its physical DOM index.
   */
  public reindexCoordinates(table: HTMLElement): void {
    const rows = this.getRows(table);

    // Map from rowIndex -> Set of columnIndices occupied by rowspan cells from earlier rows
    const occupiedCols: Map<number, Set<number>> = new Map();

    rows.forEach((row, r) => {
      const cells = Array.from(row.children).filter(
        (child): child is HTMLElement => child instanceof HTMLElement && child.hasAttribute(CELL_ATTR)
      );
      const blockedCols = occupiedCols.get(r) ?? new Set<number>();

      cells.reduce((modelCol, cell) => {
        const tdCell = cell as HTMLTableCellElement;

        // Skip columns that are occupied by rowspan cells from previous rows
        const skipBlocked = (c: number): number => (blockedCols.has(c) ? skipBlocked(c + 1) : c);
        const col = skipBlocked(modelCol);

        // Unchanged values are not rewritten: every write is a DOM record the
        // editor's observer walks, and growing a big table touches every cell.
        setAttributeIfChanged(cell, CELL_ROW_ATTR, String(r));
        setAttributeIfChanged(cell, CELL_COL_ATTR, String(col));

        const colSpan = tdCell.colSpan || 1;
        const rowSpan = tdCell.rowSpan || 1;

        // If this cell has rowspan > 1, mark those columns as blocked in subsequent rows
        if (rowSpan > 1) {
          this.blockRowspanCols(occupiedCols, r, col, rowSpan, colSpan);
        }

        // Advance by colspan
        return col + colSpan;
      }, 0);

      occupiedCols.delete(r);
    });

    this.markCornerCells(table);
  }

  /**
   * Stamp the cells that touch a corner of the grid, so CSS can round just
   * those. Reads the logical coordinates, so a merged cell from an earlier
   * row that reaches the last row still counts as a bottom corner.
   */
  private markCornerCells(table: HTMLElement): void {
    const rowCount = this.getRowCount(table);
    const colCount = this.getColumnCount(table);

    this.getRows(table).forEach(row => {
      rowCells(row).forEach(cell => {
        const r = Number(cell.getAttribute(CELL_ROW_ATTR));
        const c = Number(cell.getAttribute(CELL_COL_ATTR));
        const isTop = r === 0;
        const isBottom = r + (cell.rowSpan || 1) >= rowCount;
        const isStart = c === 0;
        const isEnd = c + (cell.colSpan || 1) >= colCount;
        const corners = [
          isTop && isStart && 'top-start',
          isTop && isEnd && 'top-end',
          isBottom && isStart && 'bottom-start',
          isBottom && isEnd && 'bottom-end',
        ].filter(Boolean).join(' ');

        if (corners) {
          setAttributeIfChanged(cell, CORNER_ATTR, corners);
        } else if (cell.hasAttribute(CORNER_ATTR)) {
          cell.removeAttribute(CORNER_ATTR);
        }
      });
    });
  }

  /**
   * Register blocked columns in occupiedCols for a cell with rowspan > 1.
   * All columns in [startCol, startCol + colSpan) are blocked for rows
   * [startRow + 1, startRow + rowSpan).
   */
  private blockRowspanCols(
    occupiedCols: Map<number, Set<number>>,
    startRow: number,
    startCol: number,
    rowSpan: number,
    colSpan: number
  ): void {
    Array.from({ length: rowSpan - 1 }, (_, i) => i + 1).forEach((dr) => {
      const futureRow = startRow + dr;

      if (!occupiedCols.has(futureRow)) {
        occupiedCols.set(futureRow, new Set());
      }

      const blocked = occupiedCols.get(futureRow) as Set<number>;

      Array.from({ length: colSpan }, (_, dc) => dc).forEach((dc) => {
        blocked.add(startCol + dc);
      });
    });
  }

  private getRows(table: HTMLElement): HTMLElement[] {
    return ownRows(table);
  }

  /**
   * Get number of rows
   */
  public getRowCount(table: HTMLElement): number {
    return this.getRows(table).length;
  }

  /**
   * Get number of columns (from colgroup)
   */
  public getColumnCount(table: HTMLElement): number {
    const colgroup = table.querySelector('colgroup');

    if (colgroup) {
      return colgroup.querySelectorAll('col').length;
    }

    // Fallback: count cells in first row
    const firstRow = table.querySelector(`[${ROW_ATTR}]`);

    if (!firstRow) {
      return 0;
    }

    return firstRow.querySelectorAll(`[${CELL_ATTR}]`).length;
  }

  /**
   * Get a specific cell element by logical coordinate.
   * A merge-covered coordinate has no <td>, so it returns null. The index
   * fallback is only for grids with no coordinate attributes at all: on a
   * merged grid it would return the next <td> in the row, a different cell.
   */
  public getCell(table: HTMLElement, row: number, col: number): HTMLElement | null {
    const rowEl = ownRowAt(table, row);
    const cell = rowEl === undefined ? null : cellInRow(rowEl, col);

    if (cell !== null) {
      return cell;
    }

    const stamped = this.getRows(table).flatMap(rowCells).filter(child => child.hasAttribute(CELL_ROW_ATTR));

    if (stamped.length > 0) {
      return stamped.find(child => child.getAttribute(CELL_ROW_ATTR) === String(row) && child.getAttribute(CELL_COL_ATTR) === String(col)) ?? null;
    }

    return rowEl === undefined ? null : rowCells(rowEl)[col] ?? null;
  }

  /**
   * Read column widths from <col> elements
   */
  public getColWidths(table: HTMLElement): number[] {
    const colgroup = table.querySelector('colgroup');

    if (!colgroup) {
      return [];
    }

    const cols = colgroup.querySelectorAll('col');
    const widths: number[] = [];

    cols.forEach(col => {
      const w = parseFloat((col as HTMLElement).style.width);

      widths.push(isNaN(w) ? 0 : w);
    });

    return widths;
  }

  /**
   * Get the <colgroup> element from the table
   */
  public getColgroup(table: HTMLElement): HTMLElement | null {
    return table.querySelector('colgroup');
  }

  /**
   * Apply widths to <col> elements
   */
  public applyColWidths(table: HTMLElement, widths: number[]): void {
    const colgroup = table.querySelector('colgroup');

    if (!colgroup) {
      return;
    }

    const cols = Array.from(colgroup.querySelectorAll('col')) as HTMLElement[];

    widths.forEach((w, i) => {
      if (i < cols.length) {
        cols[i].style.width = `${w}px`;
      }
    });
  }

  /**
   * Reorder a <col> element within the <colgroup>
   */
  private reorderColElement(table: HTMLElement, fromIndex: number, toIndex: number): void {
    const colgroup = table.querySelector('colgroup');

    if (!colgroup) {
      return;
    }

    const cols = Array.from(colgroup.querySelectorAll('col'));

    if (fromIndex >= cols.length || toIndex >= cols.length) {
      return;
    }

    const col = cols[fromIndex];

    col.remove();

    const updatedCols = Array.from(colgroup.querySelectorAll('col'));

    if (toIndex >= updatedCols.length) {
      colgroup.appendChild(col);
    } else {
      colgroup.insertBefore(col, updatedCols[toIndex]);
    }
  }

  /**
   * Detect whether columns use 'px' or '%' widths
   */
  private detectWidthUnit(table: HTMLElement): string {
    const colgroup = table.querySelector('colgroup');

    if (!colgroup) {
      return '%';
    }

    const firstCol: HTMLElement | null = colgroup.querySelector('col');

    if (!firstCol) {
      return '%';
    }

    return firstCol.style.width.endsWith('px') ? 'px' : '%';
  }

  /**
   * Create a <col> element with a width
   */
  private createCol(width: number | string): HTMLElement {
    const col = document.createElement('col');

    col.style.width = typeof width === 'string' ? width : `${width}%`;

    return col;
  }

  /**
   * Create a single <tr> row with N cells
   */
  private createRow(cols: number, rowIndex?: number): HTMLElement {
    const row = document.createElement('tr');

    row.setAttribute(ROW_ATTR, '');

    Array.from({ length: cols }).forEach((_, colIndex) => {
      row.appendChild(this.createCell(rowIndex, rowIndex !== undefined ? colIndex : undefined));
    });

    return row;
  }

  /**
   * Create a single <td> cell.
   * When rowIndex and colIndex are provided, sets coordinate data attributes.
   */
  private createCell(rowIndex?: number, colIndex?: number): HTMLElement {
    const cell = document.createElement('td');

    cell.className = twMerge(CELL_CLASSES);
    cell.style.borderRight = BORDER_STYLE;
    cell.style.borderBottom = BORDER_STYLE;
    cell.style.overflow = 'hidden';
    cell.style.overflowWrap = 'break-word';
    cell.style.height = '0';

    cell.setAttribute(CELL_ATTR, '');

    if (rowIndex !== undefined && colIndex !== undefined) {
      cell.setAttribute(CELL_ROW_ATTR, String(rowIndex));
      cell.setAttribute(CELL_COL_ATTR, String(colIndex));
    }

    const blocksContainer = document.createElement('div');

    blocksContainer.setAttribute(CELL_BLOCKS_ATTR, '');
    blocksContainer.setAttribute(DATA_ATTR.nestedBlocks, '');
    // A cell holds child blocks; the table's data only records their IDS, and
    // TableCellBlocks maintains that from block events, not from DOM records.
    // Without this the table scored an edit on every keystroke and every child
    // holder write inside any cell — including a remote peer's presence label,
    // which repaints up to ~10x/s. Same declaration as
    // callout/toggle/toggle-heading make on their child containers.
    blocksContainer.setAttribute(DATA_ATTR.mutationFree, 'true');
    blocksContainer.style.display = 'flex';
    blocksContainer.style.flexDirection = 'column';
    blocksContainer.style.minHeight = '100%';
    cell.appendChild(blocksContainer);

    return cell;
  }
}
