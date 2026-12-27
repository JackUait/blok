import type { CellContent, CellPlacement, LegacyCellContent, TableData, TableTextSize } from './types';
import { isCellWithBlocks } from './types';
import { hasMerge, isKnownUnmerged, isSettledGrid } from './settled-grid';
import { alignRowsToColumns, ensureTableIdsWith, repairMintFor } from './table-ids';
import { isSafeCssColor } from '../css-color';
import { mintId } from '../mint-id';
import { repairMergeGrid } from '../table-merge-repair';

export interface SelectionRect {
  minRow: number;
  maxRow: number;
  minCol: number;
  maxCol: number;
}

export interface MergeResult {
  /** Block IDs that were moved from absorbed cells into the origin cell. */
  blocksToRelocate: string[];
}

/** The cell as saved data has it. settled-grid.ts knows the order of its fields. */
const cellCopy = (c: CellContent): CellContent => {
  const cell: CellContent = { blocks: [...c.blocks] };

  if (c.id !== undefined) {
    cell.id = c.id;
  }

  if (c.rowId !== undefined) {
    cell.rowId = c.rowId;
  }

  if (c.color !== undefined) {
    cell.color = c.color;
  }

  if (c.textColor !== undefined) {
    cell.textColor = c.textColor;
  }

  if (c.placement !== undefined) {
    cell.placement = c.placement;
  }

  if (c.colspan !== undefined && c.colspan > 1) {
    cell.colspan = c.colspan;
  }

  if (c.rowspan !== undefined && c.rowspan > 1) {
    cell.rowspan = c.rowspan;
  }

  if (c.mergedInto !== undefined) {
    cell.mergedInto = [...c.mergedInto];
  }

  return cell;
};

/**
 * Pure data model for table state.
 *
 * Holds the 2D grid of cells, column widths, and metadata flags.
 * Provides O(1) block-to-cell reverse lookup via an internal map.
 *
 * No DOM, no API — just data.
 */
export class TableModel {
  private contentGrid: CellContent[][] = [];
  /** The rows and cells this model may write to, or null when it may write to all. Any other belongs to the caller. */
  private own: { rows: Set<CellContent[]>; cells: Set<CellContent> } | null = null;
  private withHeadingsValue: boolean;
  private withHeadingColumnValue: boolean;
  private stretchedValue: boolean;
  private colWidthsValue: number[] | undefined;
  private initialColWidthValue: number | undefined;
  private textSizeValue: TableTextSize;
  private readonly mint: () => string;
  private readonly seededRepair: boolean;

  /** O(1) reverse lookup: blockId -> { row, col }. Null until asked for, in a model that shares its rows. */
  private blockCells: Map<string, { row: number; col: number }> | null = null;

  /**
   * @param data - the table data
   * @param options - `mintId` mints new row and column ids; `seededRepair`
   *   makes up the ids `data` lacks from the grid itself (see `repairMintFor`)
   *   instead of with `mintId`, so editors sharing a doc agree on them.
   *   `shareRows` keeps the rows of `data` until a write to one, if they need
   *   no repair (see `sharedContent`)
   */
  constructor(data?: Partial<TableData>, options: { mintId?: () => string; seededRepair?: boolean; shareRows?: boolean } = {}) {
    this.mint = options.mintId ?? (() => mintId());
    this.seededRepair = options.seededRepair === true;
    this.withHeadingsValue = data?.withHeadings ?? false;
    this.withHeadingColumnValue = data?.withHeadingColumn ?? false;
    this.stretchedValue = data?.stretched ?? false;
    this.colWidthsValue = data?.colWidths ? [...data.colWidths] : undefined;
    this.initialColWidthValue = data?.initialColWidth;
    this.textSizeValue = data?.textSize ?? 'compact';

    if (options.shareRows === true && isSettledGrid(data?.content)) {
      this.contentGrid = [...data.content];
      this.own = { rows: new Set(), cells: new Set() };
    } else {
      this.contentGrid = this.normalizeContent(data?.content);
    }
    this.rebuildBlockCellMap();
  }

  /** The row, for changing which cells are in it. */
  private ownRow(index: number): CellContent[] {
    const row = this.contentGrid[index];

    if (this.own === null || this.own.rows.has(row)) {
      return row;
    }
    const copy = [...row];

    this.contentGrid[index] = copy;
    this.own.rows.add(copy);

    return copy;
  }

  /** Every cell of the rows with a merge. */
  private visitMergeCells(visit: (cell: CellContent, row: number, col: number) => void): void {
    this.contentGrid.forEach((row, r) => {
      if (!isKnownUnmerged(row) && hasMerge(row)) {
        // Read each cell as it is now: a visit may have made the row this model's own.
        row.forEach((_cell, c) => visit(this.contentGrid[r][c], r, c));
      }
    });
  }

  /** The cell, for writing to it. */
  private ownCell(row: number, col: number): CellContent {
    const cells = this.ownRow(row);
    const cell = cells[col];

    if (this.own === null || this.own.cells.has(cell)) {
      return cell;
    }
    const copy = { ...cell, blocks: [...cell.blocks] };

    cells[col] = copy;
    this.own.cells.add(copy);

    return copy;
  }

  private get blockCellMap(): Map<string, { row: number; col: number }> {
    return this.blockCells ??= this.readBlockCells();
  }

  private readBlockCells(): Map<string, { row: number; col: number }> {
    const cells = new Map<string, { row: number; col: number }>();

    this.contentGrid.forEach((cellsOfRow, row) => {
      for (const [col, { blocks }] of cellsOfRow.entries()) {
        for (const id of blocks) {
          cells.set(id, { row, col });
        }
      }
    });

    return cells;
  }

  // ─── Dimension getters ──────────────────────────────────────────

  get rows(): number {
    return this.contentGrid.length;
  }

  get cols(): number {
    return this.contentGrid.length > 0 ? this.contentGrid[0].length : 0;
  }

  // ─── Metadata getters ────────────────────────────────────────────

  get withHeadings(): boolean {
    return this.withHeadingsValue;
  }

  get withHeadingColumn(): boolean {
    return this.withHeadingColumnValue;
  }

  get stretched(): boolean {
    return this.stretchedValue;
  }

  get colWidths(): number[] | undefined {
    return this.colWidthsValue ? [...this.colWidthsValue] : undefined;
  }

  get initialColWidth(): number | undefined {
    return this.initialColWidthValue;
  }

  get textSize(): TableTextSize {
    return this.textSizeValue;
  }

  // ─── Snapshot ───────────────────────────────────────────────────

  /**
   * Return a deep copy of the current state. Mutations to the returned
   * object do not affect the model.
   */
  snapshot(): TableData {
    const base: TableData = {
      withHeadings: this.withHeadingsValue,
      withHeadingColumn: this.withHeadingColumnValue,
      stretched: this.stretchedValue,
      content: this.contentGrid.map(row => row.map(cellCopy)),
    };

    if (this.colWidthsValue !== undefined) {
      base.colWidths = [...this.colWidthsValue];
    }

    if (this.initialColWidthValue !== undefined) {
      base.initialColWidth = this.initialColWidthValue;
    }

    if (this.textSizeValue !== 'compact') {
      base.textSize = this.textSizeValue;
    }

    return base;
  }

  /**
   * The content of `snapshot`, in which a row or cell of the given data that
   * nothing wrote to is that same row or cell. For reading only.
   */
  sharedContent(): CellContent[][] {
    const { own } = this;

    if (own === null) {
      return this.contentGrid.map(row => row.map(cellCopy));
    }

    return this.contentGrid.map((row) => {
      if (!own.rows.has(row)) {
        return row;
      }
      const cells: CellContent[] = [];

      for (const cell of row) {
        cells.push(own.cells.has(cell) ? cellCopy(cell) : cell);
      }

      return cells;
    });
  }

  /** Whether the data needed no repair, so every cell still is as it was given or was written to since. */
  get sharesRows(): boolean {
    return this.own !== null;
  }

  // ─── Cell operations ────────────────────────────────────────────

  /**
   * O(1) lookup of the cell containing a given block.
   */
  findCellForBlock(blockId: string): { row: number; col: number } | null {
    return this.blockCellMap.get(blockId) ?? null;
  }

  /**
   * Insert a block into the given cell at the given index (appends when
   * omitted). The index MUST reflect the block's visible position: the model
   * order is what save() persists, so an append where the DOM inserted at the
   * top silently reorders the cell on every save (WYSIWYG regression).
   */
  addBlockToCell(row: number, col: number, blockId: string, index?: number): void {
    if (!this.isInBounds(row, col)) {
      return;
    }

    if (this.isSpannedCell(row, col)) {
      return;
    }

    // Enforce invariant 5: no block in more than one cell
    const existing = this.blockCellMap.get(blockId);

    if (existing) {
      const oldCell = this.ownCell(existing.row, existing.col);

      oldCell.blocks = oldCell.blocks.filter(id => id !== blockId);
    }

    const { blocks } = this.ownCell(row, col);
    const insertAt = index === undefined
      ? blocks.length
      : Math.max(0, Math.min(index, blocks.length));

    blocks.splice(insertAt, 0, blockId);
    this.blockCellMap.set(blockId, { row, col });
  }

  /**
   * Remove a specific block from the given cell.
   */
  removeBlockFromCell(row: number, col: number, blockId: string): void {
    if (!this.isInBounds(row, col)) {
      return;
    }

    const cell = this.ownCell(row, col);
    const idx = cell.blocks.indexOf(blockId);

    if (idx === -1) {
      return;
    }

    cell.blocks.splice(idx, 1);
    this.blockCellMap.delete(blockId);
  }

  /**
   * Replace all blocks in a cell at once.
   */
  setCellBlocks(row: number, col: number, blockIds: string[]): void {
    if (!this.isInBounds(row, col)) {
      return;
    }

    if (this.isSpannedCell(row, col)) {
      return;
    }

    // Remove old entries from map
    for (const oldId of this.contentGrid[row][col].blocks) {
      this.blockCellMap.delete(oldId);
    }

    // Scrub each new ID from any other cell it previously occupied. Without this,
    // reassigning a block ID from cell A to cell B would leave a dangling copy in A,
    // producing the cross-cell duplicate references observed in the corrupted article.
    for (const id of blockIds) {
      const prior = this.blockCellMap.get(id);

      if (prior !== undefined && (prior.row !== row || prior.col !== col)) {
        const priorCell = this.ownCell(prior.row, prior.col);

        priorCell.blocks = priorCell.blocks.filter(existingId => existingId !== id);
      }
    }

    this.ownCell(row, col).blocks = [...blockIds];

    // Add new entries to map
    for (const id of blockIds) {
      this.blockCellMap.set(id, { row, col });
    }
  }

  /**
   * Get a copy of block IDs in a cell.
   */
  getCellBlocks(row: number, col: number): string[] {
    if (!this.isInBounds(row, col)) {
      return [];
    }

    return [...this.contentGrid[row][col].blocks];
  }

  /**
   * Get the column id and row id of a cell, or undefined outside the grid.
   */
  getCellIds(row: number, col: number): Pick<CellContent, 'id' | 'rowId'> | undefined {
    const cell = this.contentGrid[row]?.[col];

    return cell === undefined ? undefined : { id: cell.id, rowId: cell.rowId };
  }

  /**
   * Set the background color for a cell. Pass undefined to remove.
   */
  setCellColor(row: number, col: number, color: string | undefined): void {
    if (!this.isInBounds(row, col)) {
      return;
    }

    if (this.isSpannedCell(row, col)) {
      return;
    }

    if (color === undefined) {
      delete this.ownCell(row, col).color;
    } else if (isSafeCssColor(color)) {
      this.ownCell(row, col).color = color;
    }
  }

  /**
   * Get the background color for a cell, or undefined if none set.
   */
  getCellColor(row: number, col: number): string | undefined {
    if (!this.isInBounds(row, col)) {
      return undefined;
    }

    return this.contentGrid[row][col].color;
  }

  /**
   * Set the text color for a cell. Pass undefined to remove.
   */
  setCellTextColor(row: number, col: number, color: string | undefined): void {
    if (!this.isInBounds(row, col)) {
      return;
    }

    if (this.isSpannedCell(row, col)) {
      return;
    }

    if (color === undefined) {
      delete this.ownCell(row, col).textColor;
    } else if (isSafeCssColor(color)) {
      this.ownCell(row, col).textColor = color;
    }
  }

  /**
   * Get the text color for a cell, or undefined if none set.
   */
  getCellTextColor(row: number, col: number): string | undefined {
    if (!this.isInBounds(row, col)) {
      return undefined;
    }

    return this.contentGrid[row][col].textColor;
  }

  setCellPlacement(row: number, col: number, placement: CellPlacement | undefined): void {
    if (!this.isInBounds(row, col)) {
      return;
    }
    if (this.isSpannedCell(row, col)) {
      return;
    }
    if (placement === undefined) {
      delete this.ownCell(row, col).placement;
    } else {
      this.ownCell(row, col).placement = placement;
    }
  }

  getCellPlacement(row: number, col: number): CellPlacement | undefined {
    if (!this.isInBounds(row, col)) {
      return undefined;
    }

    return this.contentGrid[row][col].placement;
  }

  // ─── Row operations ─────────────────────────────────────────────

  /**
   * Insert an empty row. Returns instruction for the caller.
   */
  addRow(index?: number): { type: 'add-row'; index: number; cellsToPopulate: number } {
    const clampedIndex = index === undefined
      ? this.contentGrid.length
      : Math.min(Math.max(0, index), this.contentGrid.length);

    const colCount = this.cols;
    const rowId = this.mint();
    const newRow: CellContent[] = Array.from({ length: colCount }, (_, col) => ({
      blocks: [],
      id: this.contentGrid[0]?.[col]?.id,
      rowId,
    }));

    this.contentGrid.splice(clampedIndex, 0, newRow);
    this.own?.rows.add(newRow);
    this.shiftMergedIntoRows(clampedIndex, 1);
    this.expandSpansForInsertedRow(clampedIndex);
    this.rebuildBlockCellMap();

    return {
      type: 'add-row',
      index: clampedIndex,
      cellsToPopulate: colCount,
    };
  }

  /**
   * Remove a row. Returns the block IDs that were in it for cleanup.
   */
  deleteRow(index: number): { type: 'delete-row'; index: number; blocksToDelete: string[] } {
    if (!this.isRowInBounds(index)) {
      return { type: 'delete-row', index, blocksToDelete: [] };
    }

    this.contractSpansForDeletedRow(index);

    const blocksToDelete = this.collectBlocksInRow(index);

    this.contentGrid.splice(index, 1);

    this.shiftMergedIntoRows(index, -1);
    this.rebuildBlockCellMap();

    return { type: 'delete-row', index, blocksToDelete };
  }

  /**
   * Reorder a row. Returns instruction for the caller.
   */
  moveRow(from: number, to: number): { type: 'move-row'; index: number; toIndex: number } {
    if (!this.isRowInBounds(from) || !this.isRowInBounds(to) || from === to) {
      return { type: 'move-row', index: from, toIndex: to };
    }

    // Refuse only the moves that would tear a merge: the row itself being part
    // of one, or landing inside a rowspan's footprint. Rows clear of every
    // merge still reorder normally (the caller re-renders from this model).
    if (!this.canMoveRow(from, to)) {
      return { type: 'move-row', index: from, toIndex: to };
    }

    const [moved] = this.contentGrid.splice(from, 1);

    this.contentGrid.splice(to, 0, moved);
    this.rebuildMergedIntoRowCoordinates(from, to);
    this.rebuildBlockCellMap();

    return { type: 'move-row', index: from, toIndex: to };
  }

  // ─── Column operations ──────────────────────────────────────────

  /**
   * Insert an empty column. Returns instruction with cells to populate.
   */
  addColumn(index?: number, width?: number): {
    type: 'add-column';
    index: number;
    cellsToPopulate: Array<{ row: number; col: number }>;
  } {
    const clampedIndex = index === undefined
      ? this.cols
      : Math.min(Math.max(0, index), this.cols);

    const cellsToPopulate: Array<{ row: number; col: number }> = [];
    const columnId = this.mint();

    this.contentGrid.forEach((_row, r) => {
      const row = this.ownRow(r);

      row.splice(clampedIndex, 0, { blocks: [], id: columnId, rowId: row[0]?.rowId });
      cellsToPopulate.push({ row: r, col: clampedIndex });
    });

    if (this.colWidthsValue !== undefined) {
      const insertWidth = width ?? 0;

      this.colWidthsValue.splice(clampedIndex, 0, insertWidth);
    }

    this.shiftMergedIntoCols(clampedIndex, 1);
    this.expandSpansForInsertedCol(clampedIndex);
    this.rebuildBlockCellMap();

    return {
      type: 'add-column',
      index: clampedIndex,
      cellsToPopulate,
    };
  }

  /**
   * Remove a column. Returns block IDs for cleanup.
   */
  deleteColumn(index: number): { type: 'delete-column'; index: number; blocksToDelete: string[] } {
    if (!this.isColInBounds(index)) {
      return { type: 'delete-column', index, blocksToDelete: [] };
    }

    this.contractSpansForDeletedCol(index);

    const blocksToDelete = this.collectBlocksInColumn(index);

    this.contentGrid.forEach((_row, r) => this.ownRow(r).splice(index, 1));

    if (this.colWidthsValue !== undefined) {
      this.colWidthsValue.splice(index, 1);
    }

    if (this.colWidthsValue?.length === 0) {
      this.colWidthsValue = undefined;
    }

    this.shiftMergedIntoCols(index, -1);
    this.rebuildBlockCellMap();

    return { type: 'delete-column', index, blocksToDelete };
  }

  /**
   * Reorder a column. Returns instruction for the caller.
   */
  moveColumn(from: number, to: number): { type: 'move-column'; index: number; toIndex: number } {
    if (!this.isColInBounds(from) || !this.isColInBounds(to) || from === to) {
      return { type: 'move-column', index: from, toIndex: to };
    }

    // See moveRow: per-index guard, not a table-wide merge bail.
    if (!this.canMoveColumn(from, to)) {
      return { type: 'move-column', index: from, toIndex: to };
    }

    this.contentGrid.forEach((_row, r) => {
      const row = this.ownRow(r);
      const [moved] = row.splice(from, 1);

      row.splice(to, 0, moved);
    });

    if (this.colWidthsValue !== undefined) {
      const [movedWidth] = this.colWidthsValue.splice(from, 1);

      this.colWidthsValue.splice(to, 0, movedWidth);
    }

    this.rebuildMergedIntoColCoordinates(from, to);
    this.rebuildBlockCellMap();

    return { type: 'move-column', index: from, toIndex: to };
  }

  // ─── replaceAll ─────────────────────────────────────────────────

  /**
   * Replace the entire model state. Used for setData / undo / redo.
   */
  replaceAll(data: TableData): void {
    this.withHeadingsValue = data.withHeadings;
    this.withHeadingColumnValue = data.withHeadingColumn;
    this.stretchedValue = data.stretched ?? false;
    this.colWidthsValue = data.colWidths ? [...data.colWidths] : undefined;
    this.initialColWidthValue = data.initialColWidth;
    this.textSizeValue = data.textSize ?? 'compact';

    this.contentGrid = this.normalizeContent(data.content);
    this.own = null;
    this.rebuildBlockCellMap();
  }

  // ─── Merge / Split ──────────────────────────────────────────────

  /**
   * Check whether the given rectangle of cells can be merged.
   * Returns true when the selection contains at least 2 grid positions,
   * is fully in-bounds, and no existing merged cell partially overlaps
   * the selection boundary.
   */
  canMergeCells(rect: SelectionRect): boolean {
    const { minRow, maxRow, minCol, maxCol } = rect;

    // Must span at least 2 cells
    if (minRow === maxRow && minCol === maxCol) {
      return false;
    }

    // Bounds check
    if (minRow < 0 || maxRow >= this.rows || minCol < 0 || maxCol >= this.cols) {
      return false;
    }

    // A rect that is already exactly one merge has nothing to merge. Merging it
    // again would reset the origin's placement.
    const topLeft = this.contentGrid[minRow][minCol];

    if ((topLeft.colspan ?? 1) === maxCol - minCol + 1 && (topLeft.rowspan ?? 1) === maxRow - minRow + 1) {
      return false;
    }

    // Check that no merged cell partially overlaps the selection boundary.
    // A merged cell is allowed if it's fully inside the selection.
    return this.contentGrid.slice(minRow, maxRow + 1).every((row, ri) => {
      const r = minRow + ri;

      return row.slice(minCol, maxCol + 1).every((cell, ci) => {
        const c = minCol + ci;

        // Check origin cells whose span extends beyond the selection
        const colspan = cell.colspan ?? 1;
        const rowspan = cell.rowspan ?? 1;

        if (colspan > 1 || rowspan > 1) {
          if (r + rowspan - 1 > maxRow || c + colspan - 1 > maxCol) {
            return false;
          }
        }

        // Check spanned cells whose origin is outside the selection
        if (cell.mergedInto !== undefined) {
          const [originRow, originCol] = cell.mergedInto;

          if (originRow < minRow || originCol < minCol) {
            return false;
          }
        }

        return true;
      });
    });
  }

  /**
   * Merge cells in the given rectangle. The top-left cell becomes the
   * origin with colspan/rowspan set. All other cells in the rectangle
   * become spanned (mergedInto pointing to origin, blocks emptied).
   *
   * Blocks from absorbed cells are concatenated into the origin cell
   * in row-major order.
   */
  mergeCells(rect: SelectionRect): MergeResult {
    const { minRow, maxRow, minCol, maxCol } = rect;
    const result: MergeResult = { blocksToRelocate: [] };

    if (!this.canMergeCells(rect)) {
      return result;
    }

    const origin = this.ownCell(minRow, minCol);

    // First, if any cell in the selection is itself an origin of a merge,
    // split it so we work with flat cells
    this.contentGrid.slice(minRow, maxRow + 1).forEach((row, ri) => {
      const r = minRow + ri;

      row.slice(minCol, maxCol + 1).forEach((_cell, ci) => {
        const c = minCol + ci;
        const cell = this.contentGrid[r][c];

        if (r === minRow && c === minCol) {
          return;
        }

        if ((cell.colspan ?? 1) > 1 || (cell.rowspan ?? 1) > 1) {
          this.splitCellInternal(r, c);
        }
      });
    });

    // Also split the origin if it was previously merged
    if ((origin.colspan ?? 1) > 1 || (origin.rowspan ?? 1) > 1) {
      this.splitCellInternal(minRow, minCol);
    }

    // Collect blocks from all cells in row-major order and move to origin
    const collectedBlocks: string[] = [];

    this.contentGrid.slice(minRow, maxRow + 1).forEach((_row, ri) => {
      const r = minRow + ri;

      this.contentGrid[r].slice(minCol, maxCol + 1).forEach((_cell, ci) => {
        const c = minCol + ci;
        const gridCell = this.ownCell(r, c);

        for (const blockId of gridCell.blocks) {
          collectedBlocks.push(blockId);

          if (r !== minRow || c !== minCol) {
            result.blocksToRelocate.push(blockId);
          }
        }

        // Clear non-origin cells
        if (r !== minRow || c !== minCol) {
          gridCell.blocks = [];
          gridCell.mergedInto = [minRow, minCol];
          delete gridCell.colspan;
          delete gridCell.rowspan;
          // Scrub styling so it cannot resurface when the cell is later freed.
          delete gridCell.color;
          delete gridCell.textColor;
          delete gridCell.placement;
        }
      });
    });

    // Set origin cell
    origin.blocks = collectedBlocks;
    origin.colspan = maxCol - minCol + 1;
    origin.rowspan = maxRow - minRow + 1;
    delete origin.mergedInto;
    // Reset placement to default (top-left) on merge
    delete origin.placement;

    // Normalize: remove colspan/rowspan if 1
    if (origin.colspan === 1) {
      delete origin.colspan;
    }

    if (origin.rowspan === 1) {
      delete origin.rowspan;
    }

    this.rebuildBlockCellMap();

    return result;
  }

  /**
   * Split a merged cell at (row, col) back into individual cells.
   * All content stays in the origin cell; freed cells become empty.
   * No-op if the cell is not a merge origin.
   */
  splitCell(row: number, col: number): void {
    if (!this.isInBounds(row, col)) {
      return;
    }

    const cell = this.contentGrid[row][col];

    if ((cell.colspan ?? 1) <= 1 && (cell.rowspan ?? 1) <= 1) {
      return;
    }

    this.splitCellInternal(row, col);
    this.rebuildBlockCellMap();
  }

  /**
   * Returns true if the cell at (row, col) is the origin of a merge
   * (has colspan > 1 or rowspan > 1).
   */
  isMergedCell(row: number, col: number): boolean {
    if (!this.isInBounds(row, col)) {
      return false;
    }

    const cell = this.contentGrid[row][col];

    return (cell.colspan ?? 1) > 1 || (cell.rowspan ?? 1) > 1;
  }

  /**
   * Returns true if the cell at (row, col) is covered by another cell's merge
   * (has mergedInto set).
   */
  isSpannedCell(row: number, col: number): boolean {
    if (!this.isInBounds(row, col)) {
      return false;
    }

    return this.contentGrid[row][col].mergedInto !== undefined;
  }

  /**
   * Resolve the merge origin covering (row, col): the cell itself if it is a
   * merge origin, the cell pointed to by mergedInto if it is covered, or null
   * if the cell is not part of any merge.
   */
  getMergeOrigin(row: number, col: number): [number, number] | null {
    if (!this.isInBounds(row, col)) {
      return null;
    }

    const cell = this.contentGrid[row][col];

    if (cell.mergedInto !== undefined) {
      return [cell.mergedInto[0], cell.mergedInto[1]];
    }

    if ((cell.colspan ?? 1) > 1 || (cell.rowspan ?? 1) > 1) {
      return [row, col];
    }

    return null;
  }

  /**
   * Can row `index` be picked up at all? False when the row is part of a merge
   * that extends beyond it — relocating it would tear the merge apart.
   * Drives the drag affordance, so the user sees the row is not draggable
   * instead of watching it snap back.
   */
  isRowMovable(index: number): boolean {
    return this.isRowInBounds(index) && !this.isRowInvolvedInMerge(index);
  }

  /** Column counterpart of isRowMovable. */
  isColumnMovable(index: number): boolean {
    return this.isColInBounds(index) && !this.isColInvolvedInMerge(index);
  }

  /**
   * Can row `from` be dropped at `to`? Beyond `from` itself being movable, the
   * landing slot must not fall INSIDE a merged span: inserting the row between
   * two rows a rowspan covers would leave the merge non-contiguous.
   * `to` is an insert position in the array AFTER `from` has been removed —
   * the same index moveRow() splices at.
   */
  canMoveRow(from: number, to: number): boolean {
    if (!this.isRowInBounds(from) || !this.isRowInBounds(to)) {
      return false;
    }

    if (from === to) {
      return true;
    }

    if (!this.isRowMovable(from)) {
      return false;
    }

    return !this.moveSplitsSpan(this.collectRowSpans(), from, to);
  }

  /** Column counterpart of canMoveRow. */
  canMoveColumn(from: number, to: number): boolean {
    if (!this.isColInBounds(from) || !this.isColInBounds(to)) {
      return false;
    }

    if (from === to) {
      return true;
    }

    if (!this.isColumnMovable(from)) {
      return false;
    }

    return !this.moveSplitsSpan(this.collectColSpans(), from, to);
  }

  /** Row ranges [start, end) covered by a rowspan origin. */
  private collectRowSpans(): Array<[number, number]> {
    const spans: Array<[number, number]> = [];

    this.visitMergeCells((cell, r) => {
      const rowspan = cell.rowspan ?? 1;

      if (rowspan > 1) {
        spans.push([r, r + rowspan]);
      }
    });

    return spans;
  }

  /** Column ranges [start, end) covered by a colspan origin. */
  private collectColSpans(): Array<[number, number]> {
    const spans: Array<[number, number]> = [];

    this.visitMergeCells((cell, _r, c) => {
      const colspan = cell.colspan ?? 1;

      if (colspan > 1) {
        spans.push([c, c + colspan]);
      }
    });

    return spans;
  }

  /**
   * Does relocating index `from` to insert position `to` land inside any span?
   * The untouched indices keep their relative order, so a span survives unless
   * the moved index is inserted strictly between its first and last member.
   */
  private moveSplitsSpan(spans: Array<[number, number]>, from: number, to: number): boolean {
    // Position of an untouched index once `from` has been spliced out.
    const posAfterRemoval = (index: number): number => (index > from ? index - 1 : index);

    return spans.some(([start, end]) => {
      const first = posAfterRemoval(start);
      const last = posAfterRemoval(end - 1);

      return to > first && to <= last;
    });
  }

  /**
   * Returns true if the table contains ANY merged cell (a colspan/rowspan
   * origin or a covered cell). Structural ops on such a table must re-render
   * the body from the model rather than mutate the DOM at physical indices.
   */
  hasMerges(): boolean {
    return this.contentGrid.some(row =>
      row.some(cell =>
        (cell.colspan ?? 1) > 1 || (cell.rowspan ?? 1) > 1 || cell.mergedInto !== undefined
      )
    );
  }

  /**
   * Get the colspan and rowspan of the cell at (row, col).
   * Returns {colspan: 1, rowspan: 1} for regular/spanned cells.
   */
  getCellSpan(row: number, col: number): { colspan: number; rowspan: number } {
    if (!this.isInBounds(row, col)) {
      return { colspan: 1, rowspan: 1 };
    }

    const cell = this.contentGrid[row][col];

    return {
      colspan: cell.colspan ?? 1,
      rowspan: cell.rowspan ?? 1,
    };
  }

  /**
   * Internal split that doesn't rebuild the block cell map.
   * Used by mergeCells to flatten existing merges before re-merging.
   */
  private splitCellInternal(row: number, col: number): void {
    const cell = this.ownCell(row, col);
    const colspan = cell.colspan ?? 1;
    const rowspan = cell.rowspan ?? 1;

    // Clear spanned cells
    this.contentGrid.slice(row, Math.min(row + rowspan, this.rows)).forEach((_gridRow, ri) => {
      const r = row + ri;

      this.contentGrid[r].slice(col, Math.min(col + colspan, this.cols)).forEach((_spanned, ci) => {
        const c = col + ci;

        if (r === row && c === col) {
          return;
        }

        const spanned = this.ownCell(r, c);

        delete spanned.mergedInto;
        spanned.blocks = [];
        delete spanned.placement;
        // Scrub styling so a color set before the merge does not reappear.
        delete spanned.color;
        delete spanned.textColor;
      });
    });

    // Reset origin
    delete cell.colspan;
    delete cell.rowspan;
    delete cell.placement;
  }

  // ─── Metadata setters ──────────────────────────────────────────

  setWithHeadings(value: boolean): void {
    this.withHeadingsValue = value;
  }

  setWithHeadingColumn(value: boolean): void {
    this.withHeadingColumnValue = value;
  }

  setStretched(value: boolean): void {
    this.stretchedValue = value;
  }

  setColWidths(widths: number[] | undefined): void {
    this.colWidthsValue = widths ? [...widths] : undefined;
  }

  setInitialColWidth(value: number | undefined): void {
    this.initialColWidthValue = value;
  }

  setTextSize(value: TableTextSize): void {
    this.textSizeValue = value;
  }

  // ─── Invariant validation ───────────────────────────────────────

  /**
   * Validate all model invariants. Throws if any invariant is violated.
   * Useful for debugging and test assertions.
   *
   * Invariants checked:
   * 1. Rectangular grid: all rows have the same length
   * 2. colWidths sync: colWidths length matches column count when defined
   * 3. blockCellMap consistency: map matches grid contents
   * 4. No duplicate blocks: each block ID appears in exactly one cell
   */
  validateInvariants(): void {
    // Invariant 1: Rectangular grid
    if (this.contentGrid.length > 0) {
      const expectedCols = this.contentGrid[0].length;

      this.contentGrid.forEach((row, r) => {
        if (row.length !== expectedCols) {
          throw new Error(
            `Invariant violation: row ${r} has ${row.length} columns, expected ${expectedCols}`
          );
        }
      });
    }

    // Invariant 2: colWidths sync
    if (
      this.colWidthsValue !== undefined &&
      this.contentGrid.length > 0 &&
      this.colWidthsValue.length !== this.contentGrid[0].length
    ) {
      throw new Error(
        `Invariant violation: colWidths has ${this.colWidthsValue.length} entries but grid has ${this.contentGrid[0].length} columns`
      );
    }

    // Invariant 3 + 4: blockCellMap consistency and no duplicates
    const seenBlocks = new Set<string>();

    this.contentGrid.forEach((row, r) => {
      row.forEach((cell, c) => {
        for (const blockId of cell.blocks) {
          if (seenBlocks.has(blockId)) {
            throw new Error(
              `Invariant violation: block "${blockId}" appears in multiple cells`
            );
          }
          seenBlocks.add(blockId);

          const mapped = this.blockCellMap.get(blockId);

          if (!mapped) {
            throw new Error(
              `Invariant violation: block "${blockId}" at [${r},${c}] not in blockCellMap`
            );
          }
          if (mapped.row !== r || mapped.col !== c) {
            throw new Error(
              `Invariant violation: block "${blockId}" at [${r},${c}] mapped to [${mapped.row},${mapped.col}]`
            );
          }
        }
      });
    });

    // Invariant 5: merge spans in bounds
    this.contentGrid.forEach((row, r) => {
      row.forEach((cell, c) => {
        const colspan = cell.colspan ?? 1;
        const rowspan = cell.rowspan ?? 1;

        if (colspan > 1 || rowspan > 1) {
          if (r + rowspan > this.contentGrid.length || c + colspan > (this.contentGrid[0]?.length ?? 0)) {
            throw new Error(
              `Invariant violation: origin [${r},${c}] span extends beyond grid bounds (colspan=${colspan}, rowspan=${rowspan}, rows=${this.contentGrid.length}, cols=${this.contentGrid[0]?.length ?? 0})`
            );
          }
        }
      });
    });

    // Invariant 6: mergedInto references are valid
    this.contentGrid.forEach((row, r) => {
      row.forEach((cell, c) => {
        if (cell.mergedInto === undefined) {
          return;
        }

        const [originRow, originCol] = cell.mergedInto;

        // Must be in bounds
        if (originRow < 0 || originRow >= this.contentGrid.length ||
            originCol < 0 || originCol >= (this.contentGrid[0]?.length ?? 0)) {
          throw new Error(
            `Invariant violation: mergedInto at [${r},${c}] points to out-of-bounds [${originRow},${originCol}]`
          );
        }

        // Must point to a merge origin
        const origin = this.contentGrid[originRow][originCol];
        const oColspan = origin.colspan ?? 1;
        const oRowspan = origin.rowspan ?? 1;

        if (oColspan <= 1 && oRowspan <= 1) {
          throw new Error(
            `Invariant violation: mergedInto at [${r},${c}] points to [${originRow},${originCol}] which is not a merge origin`
          );
        }

        // Must be within the origin's span
        if (r < originRow || r >= originRow + oRowspan ||
            c < originCol || c >= originCol + oColspan) {
          throw new Error(
            `Invariant violation: mergedInto at [${r},${c}] is outside the span of origin [${originRow},${originCol}] (colspan=${oColspan}, rowspan=${oRowspan})`
          );
        }
      });
    });

    // Invariant 7: every cell within an origin's span has mergedInto (except the origin itself)
    this.contentGrid.forEach((row, r) => {
      row.forEach((cell, c) => {
        const colspan = cell.colspan ?? 1;
        const rowspan = cell.rowspan ?? 1;

        if (colspan <= 1 && rowspan <= 1) {
          return;
        }

        this.contentGrid.slice(r, r + rowspan).forEach((spanRow, dri) => {
          const dr = r + dri;

          spanRow.slice(c, c + colspan).forEach((spanned, dci) => {
            const dc = c + dci;

            if (dr === r && dc === c) {
              return;
            }

            if (!spanned?.mergedInto) {
              throw new Error(
                `Invariant violation: cell [${dr},${dc}] is within span of origin [${r},${c}] but has no mergedInto`
              );
            }
          });
        });
      });
    });

    // Check map doesn't have extra entries
    if (this.blockCellMap.size !== seenBlocks.size) {
      throw new Error(
        `Invariant violation: blockCellMap has ${this.blockCellMap.size} entries but grid has ${seenBlocks.size} blocks`
      );
    }
  }

  // ─── Merge-aware structural helpers ─────────────────────────────

  /**
   * Shift mergedInto row coordinates for all cells where mergedInto[0] >= startRow.
   * Called after inserting (delta=1) or deleting (delta=-1) a row.
   */
  private shiftMergedIntoRows(startRow: number, delta: number): void {
    this.visitMergeCells((gridCell, r, c) => {
      if (gridCell.mergedInto !== undefined && gridCell.mergedInto[0] >= startRow) {
        this.ownCell(r, c).mergedInto = [gridCell.mergedInto[0] + delta, gridCell.mergedInto[1]];
      }
    });
  }

  /**
   * Shift mergedInto col coordinates for all cells where mergedInto[1] >= startCol.
   * Called after inserting (delta=1) or deleting (delta=-1) a column.
   */
  private shiftMergedIntoCols(startCol: number, delta: number): void {
    this.visitMergeCells((gridCell, r, c) => {
      if (gridCell.mergedInto !== undefined && gridCell.mergedInto[1] >= startCol) {
        this.ownCell(r, c).mergedInto = [gridCell.mergedInto[0], gridCell.mergedInto[1] + delta];
      }
    });
  }

  /**
   * After inserting a row at insertedRow, find origin cells above whose rowspan
   * crosses the insertion point, increment their rowspan, and mark new cells as covered.
   */
  private expandSpansForInsertedRow(insertedRow: number): void {
    this.visitMergeCells((gridCell, r, c) => {
      const rowspan = gridCell.rowspan ?? 1;
      const colspan = gridCell.colspan ?? 1;

      if (rowspan <= 1 && colspan <= 1) {
        return;
      }

      if (r >= insertedRow || r + rowspan <= insertedRow) {
        return;
      }

      // Increment rowspan to absorb the new row
      this.ownCell(r, c).rowspan = rowspan + 1;

      // Mark the new row's cells within the colspan as covered
      this.markInsertedRowCells(insertedRow, r, c, colspan);
    });
  }

  private markInsertedRowCells(insertedRow: number, originRow: number, originCol: number, colspan: number): void {
    this.contentGrid[insertedRow].slice(originCol, originCol + colspan).forEach((_newCell, ci) => {
      const dc = originCol + ci;

      if (dc === originCol && originRow === insertedRow) {
        return;
      }
      const gridCell = this.ownCell(insertedRow, dc);

      gridCell.mergedInto = [originRow, originCol];
      gridCell.blocks = [];
    });
  }

  /**
   * After inserting a column at insertedCol, find origin cells to the left whose colspan
   * crosses the insertion point, increment their colspan, and mark new cells as covered.
   */
  private expandSpansForInsertedCol(insertedCol: number): void {
    this.visitMergeCells((gridCell, r, c) => {
      const rowspan = gridCell.rowspan ?? 1;
      const colspan = gridCell.colspan ?? 1;

      if (rowspan <= 1 && colspan <= 1) {
        return;
      }

      if (c >= insertedCol || c + colspan <= insertedCol) {
        return;
      }

      this.ownCell(r, c).colspan = colspan + 1;

      // Mark the new column's cells within the rowspan as covered
      this.markInsertedColCells(insertedCol, r, c, rowspan);
    });
  }

  private markInsertedColCells(insertedCol: number, originRow: number, originCol: number, rowspan: number): void {
    this.contentGrid.slice(originRow, originRow + rowspan).forEach((_gridRow, ri) => {
      const dr = originRow + ri;

      if (dr === originRow && insertedCol === originCol) {
        return;
      }
      const gridCell = this.ownCell(dr, insertedCol);

      gridCell.mergedInto = [originRow, originCol];
      gridCell.blocks = [];
    });
  }

  /**
   * Before deleting a row, handle merge origins and covered cells in that row.
   * - If a cell is a merge origin with rowspan > 1: transfer to the row below.
   * - If a cell has mergedInto pointing to a different row: decrement origin's rowspan.
   */
  private contractSpansForDeletedRow(rowIndex: number): void {
    const row = this.contentGrid[rowIndex];
    // A colspan puts several covered cells of one origin in this row; shrink it once.
    const contracted = new Set<string>();

    row.forEach((_cell, c) => {
      const gridCell = this.contentGrid[rowIndex][c];

      if ((gridCell.colspan ?? 1) > 1 || (gridCell.rowspan ?? 1) > 1) {
        this.handleOriginInDeletedRow(rowIndex, c);
      } else if (gridCell.mergedInto !== undefined && !contracted.has(gridCell.mergedInto.join(','))) {
        contracted.add(gridCell.mergedInto.join(','));
        this.handleCoveredInDeletedRow(rowIndex, c);
      }
    });
  }

  private handleOriginInDeletedRow(rowIndex: number, c: number): void {
    const cell = this.ownCell(rowIndex, c);
    const rowspan = cell.rowspan ?? 1;
    const colspan = cell.colspan ?? 1;

    if (rowspan <= 1) {
      return;
    }

    const newRowspan = rowspan - 1;
    const nextRow = rowIndex + 1;

    if (nextRow < this.contentGrid.length) {
      this.transferOriginToNextRow(rowIndex, c, nextRow, rowspan, colspan, newRowspan);
    }

    delete cell.colspan;
    delete cell.rowspan;
  }

  private transferOriginToNextRow(
    rowIndex: number, c: number, nextRow: number,
    rowspan: number, colspan: number, newRowspan: number
  ): void {
    const cell = this.ownCell(rowIndex, c);
    const newOrigin = this.ownCell(nextRow, c);

    newOrigin.blocks = [...cell.blocks];
    cell.blocks = [];
    this.carryOriginStyling(rowIndex, c, nextRow, c);

    delete newOrigin.mergedInto;

    if (newRowspan === 1 && colspan === 1) {
      delete newOrigin.colspan;
      delete newOrigin.rowspan;
      this.clearMergedIntoRefs(nextRow, rowIndex + rowspan, c, c + colspan, rowIndex, c, nextRow, c, undefined);

      return;
    }

    if (newRowspan > 1) {
      newOrigin.rowspan = newRowspan;
    } else {
      delete newOrigin.rowspan;
    }
    if (colspan > 1) {
      newOrigin.colspan = colspan;
    } else {
      delete newOrigin.colspan;
    }
    this.clearMergedIntoRefs(nextRow, rowIndex + rowspan, c, c + colspan, rowIndex, c, nextRow, c, [nextRow, c]);
  }

  /**
   * id and rowId are not carried: they name the grid slot, not the merged cell.
   */
  private carryOriginStyling(fromRow: number, fromCol: number, toRow: number, toCol: number): void {
    const { color, textColor, placement } = this.contentGrid[fromRow][fromCol];
    const target = this.ownCell(toRow, toCol);

    delete target.color;
    delete target.textColor;
    delete target.placement;
    Object.assign(target, {
      ...(color !== undefined ? { color } : {}),
      ...(textColor !== undefined ? { textColor } : {}),
      ...(placement !== undefined ? { placement } : {}),
    });
  }

  private handleCoveredInDeletedRow(rowIndex: number, c: number): void {
    const cell = this.contentGrid[rowIndex][c];
    const [originRow, originCol] = cell.mergedInto as [number, number];

    if (originRow === rowIndex) {
      return;
    }

    if (this.contentGrid[originRow]?.[originCol] === undefined) {
      return;
    }
    const origin = this.ownCell(originRow, originCol);

    const oRowspan = origin.rowspan ?? 1;
    const oColspan = origin.colspan ?? 1;
    const newRowspan = oRowspan - 1;

    if (newRowspan === 1 && oColspan === 1) {
      delete origin.colspan;
      delete origin.rowspan;

      this.clearMergedIntoRefsForDissolve(originRow, originRow + oRowspan, originCol, originCol + oColspan, originRow, originCol, rowIndex);
    } else {
      if (newRowspan > 1) {
        origin.rowspan = newRowspan;
      } else {
        delete origin.rowspan;
      }
    }
  }

  private clearMergedIntoRefs(
    startRow: number, endRow: number, startCol: number, endCol: number,
    oldOriginRow: number, oldOriginCol: number,
    skipRow: number, skipCol: number,
    newRef: [number, number] | undefined
  ): void {
    this.contentGrid.slice(startRow, endRow).forEach((_gridRow, ri) => {
      const dr = startRow + ri;

      this.contentGrid[dr].slice(startCol, endCol).forEach((_spanned, ci) => {
        const dc = startCol + ci;

        if (dr === skipRow && dc === skipCol) {
          return;
        }

        const spanned = this.contentGrid[dr]?.[dc];

        if (spanned?.mergedInto?.[0] === oldOriginRow && spanned?.mergedInto?.[1] === oldOriginCol) {
          if (newRef === undefined) {
            delete this.ownCell(dr, dc).mergedInto;
          } else {
            this.ownCell(dr, dc).mergedInto = newRef;
          }
        }
      });
    });
  }

  private clearMergedIntoRefsForDissolve(
    startRow: number, endRow: number, startCol: number, endCol: number,
    skipOriginRow: number, skipOriginCol: number, deletedRow: number
  ): void {
    this.contentGrid.slice(startRow, endRow).forEach((_gridRow, ri) => {
      const dr = startRow + ri;

      if (dr === deletedRow) {
        return;
      }

      this.contentGrid[dr].slice(startCol, endCol).forEach((_spanned, ci) => {
        const dc = startCol + ci;

        if (dr === skipOriginRow && dc === skipOriginCol) {
          return;
        }

        const spanned = this.contentGrid[dr]?.[dc];

        if (spanned?.mergedInto) {
          delete this.ownCell(dr, dc).mergedInto;
        }
      });
    });
  }

  /**
   * Before deleting a column, handle merge origins and covered cells in that column.
   * Symmetric to contractSpansForDeletedRow.
   */
  private contractSpansForDeletedCol(colIndex: number): void {
    // A rowspan puts several covered cells of one origin in this column; shrink it once.
    const contracted = new Set<string>();

    this.contentGrid.forEach((_row, r) => {
      const gridCell = this.contentGrid[r][colIndex];

      if ((gridCell.colspan ?? 1) > 1 || (gridCell.rowspan ?? 1) > 1) {
        this.handleOriginInDeletedCol(colIndex, r);
      } else if (gridCell.mergedInto !== undefined && !contracted.has(gridCell.mergedInto.join(','))) {
        contracted.add(gridCell.mergedInto.join(','));
        this.handleCoveredInDeletedCol(colIndex, r);
      }
    });
  }

  private handleOriginInDeletedCol(colIndex: number, r: number): void {
    const cell = this.ownCell(r, colIndex);
    const rowspan = cell.rowspan ?? 1;
    const colspan = cell.colspan ?? 1;

    if (colspan <= 1) {
      return;
    }

    const newColspan = colspan - 1;
    const nextCol = colIndex + 1;

    if (nextCol < (this.contentGrid[r]?.length ?? 0)) {
      this.transferOriginToNextCol(colIndex, r, nextCol, rowspan, colspan, newColspan);
    }

    delete cell.colspan;
    delete cell.rowspan;
  }

  private transferOriginToNextCol(
    colIndex: number, r: number, nextCol: number,
    rowspan: number, colspan: number, newColspan: number
  ): void {
    const cell = this.ownCell(r, colIndex);
    const newOrigin = this.ownCell(r, nextCol);

    newOrigin.blocks = [...cell.blocks];
    cell.blocks = [];
    this.carryOriginStyling(r, colIndex, r, nextCol);
    delete newOrigin.mergedInto;

    if (newColspan === 1 && rowspan === 1) {
      delete newOrigin.colspan;
      delete newOrigin.rowspan;
      this.clearMergedIntoRefs(r, r + rowspan, nextCol, colIndex + colspan, r, colIndex, r, nextCol, undefined);

      return;
    }

    if (newColspan > 1) {
      newOrigin.colspan = newColspan;
    } else {
      delete newOrigin.colspan;
    }
    if (rowspan > 1) {
      newOrigin.rowspan = rowspan;
    } else {
      delete newOrigin.rowspan;
    }
    this.clearMergedIntoRefs(r, r + rowspan, nextCol, colIndex + colspan, r, colIndex, r, nextCol, [r, nextCol]);
  }

  private handleCoveredInDeletedCol(colIndex: number, r: number): void {
    const cell = this.contentGrid[r][colIndex];
    const [originRow, originCol] = cell.mergedInto as [number, number];

    if (originCol === colIndex) {
      return;
    }

    if (this.contentGrid[originRow]?.[originCol] === undefined) {
      return;
    }
    const origin = this.ownCell(originRow, originCol);

    const oColspan = origin.colspan ?? 1;
    const oRowspan = origin.rowspan ?? 1;
    const newColspan = oColspan - 1;

    if (newColspan === 1 && oRowspan === 1) {
      delete origin.colspan;
      delete origin.rowspan;

      this.clearMergedIntoRefsForDissolveCol(originRow, originRow + oRowspan, originCol, originCol + oColspan, originRow, originCol, colIndex);
    } else {
      if (newColspan > 1) {
        origin.colspan = newColspan;
      } else {
        delete origin.colspan;
      }
    }
  }

  private clearMergedIntoRefsForDissolveCol(
    startRow: number, endRow: number, startCol: number, endCol: number,
    skipOriginRow: number, skipOriginCol: number, deletedCol: number
  ): void {
    this.contentGrid.slice(startRow, endRow).forEach((_gridRow, ri) => {
      const dr = startRow + ri;

      this.contentGrid[dr].slice(startCol, endCol).forEach((_spanned, ci) => {
        const dc = startCol + ci;

        if (dr === skipOriginRow && dc === skipOriginCol) {
          return;
        }

        if (dc === deletedCol) {
          return;
        }

        const spanned = this.contentGrid[dr]?.[dc];

        if (spanned?.mergedInto) {
          delete this.ownCell(dr, dc).mergedInto;
        }
      });
    });
  }

  /**
   * Check if any cell in a row is involved in a merge that extends beyond the row.
   */
  private isRowInvolvedInMerge(rowIndex: number): boolean {
    const row = this.contentGrid[rowIndex];

    return row.some(cell => {
      // Origin with rowspan > 1 means it extends to other rows
      if ((cell.rowspan ?? 1) > 1) {
        return true;
      }

      // Covered by a merge from a different row
      return cell.mergedInto !== undefined && cell.mergedInto[0] !== rowIndex;
    });
  }

  /**
   * Check if any cell in a column is involved in a merge that extends beyond the column.
   */
  private isColInvolvedInMerge(colIndex: number): boolean {
    return this.contentGrid.some(row => {
      const cell = row[colIndex];

      // Origin with colspan > 1 means it extends to other columns
      if ((cell.colspan ?? 1) > 1) {
        return true;
      }

      // Covered by a merge from a different column
      return cell.mergedInto !== undefined && cell.mergedInto[1] !== colIndex;
    });
  }

  /**
   * After a row move (splice from, splice to), rebuild mergedInto row coordinates
   * by computing the index remapping.
   */
  private rebuildMergedIntoRowCoordinates(from: number, to: number): void {
    const rowCount = this.contentGrid.length;
    const mapping = this.buildMoveMapping(rowCount, from, to);

    this.visitMergeCells((gridCell, r, c) => {
      if (gridCell.mergedInto !== undefined) {
        const originRow = mapping[gridCell.mergedInto[0]];

        if (originRow !== gridCell.mergedInto[0]) {
          this.ownCell(r, c).mergedInto = [originRow, gridCell.mergedInto[1]];
        }
      }
    });
  }

  /**
   * After a column move (splice from, splice to), rebuild mergedInto col coordinates
   * by computing the index remapping.
   */
  private rebuildMergedIntoColCoordinates(from: number, to: number): void {
    const colCount = this.cols;
    const mapping = this.buildMoveMapping(colCount, from, to);

    this.visitMergeCells((gridCell, r, c) => {
      if (gridCell.mergedInto !== undefined) {
        const originCol = mapping[gridCell.mergedInto[1]];

        if (originCol !== gridCell.mergedInto[1]) {
          this.ownCell(r, c).mergedInto = [gridCell.mergedInto[0], originCol];
        }
      }
    });
  }

  private buildMoveMapping(count: number, from: number, to: number): number[] {
    return Array.from({ length: count }, (_, oldIdx) => {
      if (oldIdx === from) {
        return to;
      }

      const afterRemove = oldIdx > from ? oldIdx - 1 : oldIdx;

      return afterRemove >= to ? afterRemove + 1 : afterRemove;
    });
  }

  // ─── Private helpers ────────────────────────────────────────────

  /**
   * Normalize legacy content (strings) into CellContent objects.
   *
   * Also scrubs duplicate block IDs: if the same block ID appears in more than
   * one cell (as in a corrupted saved document), the first occurrence in
   * row-major order keeps it and later occurrences drop it. This preserves the
   * invariant that every block belongs to at most one cell.
   */
  private normalizeContent(content?: LegacyCellContent[][]): CellContent[][] {
    if (!content || !Array.isArray(content)) {
      return [];
    }

    const seen = new Set<string>();

    const cells = content.map(row =>
      (Array.isArray(row) ? row : []).map(c => {
        const normalized = this.normalizeCell(c);

        normalized.blocks = normalized.blocks.filter(blockId => {
          if (seen.has(blockId)) {
            return false;
          }
          seen.add(blockId);

          return true;
        });

        return normalized;
      })
    );

    // Concurrent col-insert + row-insert can merge into a ragged grid; pad
    // short rows to the widest row (cols and column ops derive from row 0).
    // Rows carrying column ids are first laid out by id, so the gap lands
    // under the column the row missed, not at its end.
    const grid = alignRowsToColumns(cells);
    const maxCols = grid.reduce((max, row) => Math.max(max, row.length), 0);

    for (const row of grid) {
      while (row.length < maxCols) {
        row.push({ blocks: [] });
      }
    }

    const repaired = repairMergeGrid(grid);

    // A covered cell has no <td>, so styling on it is invisible until a split
    // brings it back. mergeCells clears it for the same reason.
    repaired.forEach((row, r) => row.forEach((_cell, c) => {
      const cell = repaired[r][c];

      if (cell.mergedInto !== undefined) {
        delete cell.color;
        delete cell.textColor;
        delete cell.placement;
      }
    }));

    return ensureTableIdsWith(repaired, this.seededRepair ? repairMintFor(repaired) : this.mint);
  }

  /**
   * Normalize a single cell: legacy strings become empty blocks arrays.
   */
  private normalizeCell(cell: LegacyCellContent): CellContent {
    if (isCellWithBlocks(cell)) {
      const normalized: CellContent = { blocks: [...cell.blocks] };

      if (typeof cell.id === 'string') {
        normalized.id = cell.id;
      }

      if (typeof cell.rowId === 'string') {
        normalized.rowId = cell.rowId;
      }

      if (isSafeCssColor(cell.color)) {
        normalized.color = cell.color;
      }

      if (isSafeCssColor(cell.textColor)) {
        normalized.textColor = cell.textColor;
      }

      if (cell.placement !== undefined) {
        normalized.placement = cell.placement;
      }

      if (cell.colspan !== undefined && cell.colspan > 1) {
        normalized.colspan = cell.colspan;
      }

      if (cell.rowspan !== undefined && cell.rowspan > 1) {
        normalized.rowspan = cell.rowspan;
      }

      if (cell.mergedInto !== undefined) {
        normalized.mergedInto = [...cell.mergedInto];
      }

      return normalized;
    }

    return { blocks: [] };
  }

  /** Must be called after any structural operation that shifts row or column indices. */
  private rebuildBlockCellMap(): void {
    this.blockCells = this.own === null ? this.readBlockCells() : null;
  }

  private isInBounds(row: number, col: number): boolean {
    return row >= 0 && row < this.contentGrid.length &&
      col >= 0 && (this.contentGrid.length === 0 || col < this.contentGrid[row].length);
  }

  private isRowInBounds(index: number): boolean {
    return index >= 0 && index < this.contentGrid.length;
  }

  private isColInBounds(index: number): boolean {
    return index >= 0 && this.contentGrid.length > 0 && index < this.contentGrid[0].length;
  }

  private collectBlocksInRow(rowIndex: number): string[] {
    const blocks: string[] = [];

    for (const cell of this.contentGrid[rowIndex]) {
      blocks.push(...cell.blocks);
    }

    return blocks;
  }

  private collectBlocksInColumn(colIndex: number): string[] {
    const blocks: string[] = [];

    for (const row of this.contentGrid) {
      if (colIndex < row.length) {
        blocks.push(...row[colIndex].blocks);
      }
    }

    return blocks;
  }
}
