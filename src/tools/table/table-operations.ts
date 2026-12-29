import type { API } from '../../../types';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import { equals } from '../../components/utils/object';
import { parseUntrustedHtml } from '../../components/utils/inert-html';
import { findOwn } from '../../components/utils/own-element';
import { insertedColumnWidth } from '../../shared/table/column-widths';

import type { TableCellBlocks } from './table-cell-blocks';
import { CELL_BLOCKS_ATTR } from './table-cell-blocks';
import { applyFluidMinWidth, equalWidths, BORDER_WIDTH, ROW_ATTR, CELL_ATTR, CELL_COL_ATTR, CELL_ROW_ATTR, ownRows, rowCells, cellInRow, setIfChanged } from './table-core';
import type { TableGrid } from './table-core';
import type { CellContent, LegacyCellContent, TableData, TableTextSize } from './types';
import { isCellWithBlocks } from './types';
import { alignRowsToColumns } from './table-ids';
import { ownPastedCells } from './table-cell-paste';
import { cellTextColor } from '../../shared/text-on-fill';
import { upgradeLegacyColorVars } from '../../shared/color-presets';

// ─── Pure DOM helpers ───────────────────────────────────────────────

/**
 * One rendered width per LOGICAL column. A merged cell spans several columns,
 * so a row holding one returns too few widths; prefer a row of unmerged cells.
 */
const measureLogicalColumnWidths = (gridEl: HTMLElement, colCount: number): number[] => {
  const rows = Array.from(ownRows(gridEl), row =>
    Array.from(row.querySelectorAll<HTMLTableCellElement>(`:scope > [${CELL_ATTR}]`))
  );
  const widthOf = (cell: HTMLElement): number => cell.getBoundingClientRect().width;
  const plainRow = rows.find(cells => cells.length === colCount && cells.every(cell => cell.colSpan <= 1));

  if (plainRow !== undefined) {
    return plainRow.map(cell => Math.round(widthOf(cell)));
  }

  // Every row holds a merge: split each first-row cell evenly across its columns.
  return (rows[0] ?? []).flatMap(cell => {
    const span = Math.max(cell.colSpan, 1);

    return Array.from({ length: span }, () => Math.round(widthOf(cell) / span));
  });
};

export const readPixelWidths = (gridEl: HTMLElement): number[] => {
  const colgroup = gridEl.querySelector('colgroup');

  if (!colgroup) {
    return [];
  }

  const cols = colgroup.querySelectorAll('col');
  const firstCol = cols[0] as HTMLElement | undefined;

  // Percent widths are not pixels, so measure the rendered cells instead.
  if (firstCol && firstCol.style.width.endsWith('%') && gridEl.querySelector(`[${ROW_ATTR}]`)) {
    return measureLogicalColumnWidths(gridEl, cols.length);
  }

  return Array.from(cols).map(col =>
    parseFloat((col as HTMLElement).style.width) || 0
  );
};

export const applyPixelWidths = (gridEl: HTMLElement, widths: number[]): void => {
  const totalWidth = widths.reduce((sum, w) => sum + w, 0);
  const grid: HTMLElement = gridEl;

  grid.style.width = `${totalWidth + BORDER_WIDTH}px`;
  // Pixel mode carries its own explicit width; the fluid floor would fight it.
  grid.style.minWidth = '';

  const colgroup = gridEl.querySelector('colgroup');

  if (!colgroup) {
    return;
  }

  const cols = Array.from(colgroup.querySelectorAll('col')) as HTMLElement[];

  widths.forEach((w, i) => {
    if (i < cols.length) {
      cols[i].style.width = `${w}px`;
    }
  });
};

/**
 * The row's index among `ownRows(gridEl)`, or -1 when it is not one of them.
 * Counts siblings instead of querying the grid: a query walks every cell
 * block, and a drag asks once for each cell it adds.
 * @param stamped - the row a cell of it says it is in. When that is right, no
 *   row is counted: an undo asks for every cell of the table
 */
const ownRowIndex = (gridEl: HTMLElement, rowEl: HTMLElement, stamped: number): number => {
  const container = rowEl.parentElement;
  const inBody = container?.tagName === 'TBODY' && container.parentElement === gridEl;

  if (container === null || (container !== gridEl && !inBody)) {
    return -1;
  }

  const isRow = (el: Element): boolean => el.hasAttribute(ROW_ATTR);
  const before = (parent: Element, child: Element): Element[] => {
    const children = Array.from(parent.children);

    return children.slice(0, children.indexOf(child));
  };
  const rowsIn = (el: Element): number => {
    if (isRow(el)) {
      return 1;
    }

    return el.tagName === 'TBODY' ? Array.from(el.children).filter(isRow).length : 0;
  };
  const earlierTopLevel = before(gridEl, inBody ? container : rowEl).reduce((count, el) => count + rowsIn(el), 0);

  if (inBody && Number.isInteger(stamped) && container instanceof HTMLTableSectionElement && container.rows.item(stamped) === rowEl) {
    return earlierTopLevel + stamped;
  }

  return inBody ? earlierTopLevel + before(container, rowEl).filter(isRow).length : earlierTopLevel;
};

export const getCellPosition = (gridEl: HTMLElement, cell: HTMLElement): { row: number; col: number } | null => {
  const rowEl = cell.closest<HTMLElement>(`[${ROW_ATTR}]`);

  if (!rowEl || !gridEl.contains(rowEl)) {
    return null;
  }

  // Rows always render (rowspan never removes a <tr>), so the physical row
  // index equals the logical row. Columns DIVERGE: merged cells are not
  // rendered as <td>, so a physical NodeList index would be wrong in any
  // merge-touched row. Read the LOGICAL column the cell carries instead.
  const row = ownRowIndex(gridEl, rowEl, Number(cell.getAttribute(CELL_ROW_ATTR) ?? -1));
  const colAttr = cell.getAttribute(CELL_COL_ATTR);

  if (row < 0 || colAttr === null) {
    return null;
  }

  const col = parseInt(colAttr, 10);

  if (Number.isNaN(col)) {
    return null;
  }

  return { row, col };
};

// ─── Cell emptiness ─────────────────────────────────────────────────

export const isCellEmpty = (cell: HTMLElement): boolean => {
  const container = cell.querySelector(`[${CELL_BLOCKS_ATTR}]`);

  if (!container) {
    return true;
  }

  if ((container.textContent ?? '').trim().length > 0) {
    return false;
  }

  // A block with no text (a divider, an image) is still content. Cells are
  // seeded with 'paragraph' by name, so only a blank paragraph is filler.
  return container.querySelector(`[${DATA_ATTR.component}]:not([${DATA_ATTR.component}="paragraph"])`) === null;
};

export const isRowEmpty = (gridEl: HTMLElement, rowIndex: number): boolean => {
  const row = ownRows(gridEl)[rowIndex];

  if (!row) {
    return true;
  }

  const cells = row.querySelectorAll(`:scope > [${CELL_ATTR}]`);

  return Array.from(cells).every(cell => isCellEmpty(cell as HTMLElement));
};

export const isColumnEmpty = (gridEl: HTMLElement, colIndex: number): boolean => {
  return Array.from(ownRows(gridEl)).every(row => {
    const cell = cellInRow(row, colIndex);

    return !cell || isCellEmpty(cell);
  });
};

// ─── Percent-mode width redistribution ──────────────────────────────

/**
 * Return the grid to FLUID mode: percent columns summing to 100, `width: 100%`,
 * no pinned pixel width, and the per-column floor that lets a wide table scroll.
 *
 * This is the only way back from pixel mode — the first resize drag pins the
 * whole table to pixels forever otherwise (see Table.fitToPageWidth).
 */
export const applyFluidWidths = (gridEl: HTMLElement): void => {
  const colgroup = gridEl.querySelector('colgroup');

  if (!colgroup) {
    return;
  }

  const cols = Array.from(colgroup.querySelectorAll('col')) as HTMLElement[];
  const widths = equalWidths(cols.length);
  const grid: HTMLElement = gridEl;

  grid.style.width = '100%';
  applyFluidMinWidth(grid, cols.length);

  cols.forEach((col, i) => {
    const el: HTMLElement = col;

    el.style.width = `${widths[i]}%`;
  });
};

export const redistributePercentWidths = (gridEl: HTMLElement): void => {
  const colgroup = gridEl.querySelector('colgroup');

  if (!colgroup) {
    return;
  }

  const cols = colgroup.querySelectorAll('col');

  // The column COUNT changed (add/delete column in percent mode), so the fluid
  // floor has to grow/shrink with it.
  applyFluidMinWidth(gridEl, cols.length);

  const currentTotal = Array.from(cols).reduce(
    (sum, col) => sum + (parseFloat((col as HTMLElement).style.width) || 0),
    0,
  );

  if (currentTotal <= 0) {
    return;
  }

  const scale = 100 / currentTotal;

  cols.forEach(col => {
    const el = col as HTMLElement;
    const oldWidth = parseFloat(el.style.width) || 0;

    el.style.width = `${Math.round(oldWidth * scale * 100) / 100}%`;
  });
};

// ─── Column width bookkeeping ───────────────────────────────────────

export const syncColWidthsAfterMove = (colWidths: number[] | undefined, fromIndex: number, toIndex: number): number[] | undefined => {
  if (!colWidths) {
    return colWidths;
  }

  const widths = [...colWidths];
  const [moved] = widths.splice(fromIndex, 1);

  widths.splice(toIndex, 0, moved);

  return widths;
};

export const syncColWidthsAfterDeleteColumn = (colWidths: number[] | undefined, index: number): number[] | undefined => {
  if (!colWidths) {
    return colWidths;
  }

  const widths = [...colWidths];

  widths.splice(index, 1);

  return widths.length > 0 ? widths : undefined;
};

/**
 * Column widths around an insert, WITHOUT touching the DOM.
 *
 * `existing` are the widths of the columns that are already there, `inserted`
 * is the width for the new column, and `next` is the resulting width list.
 * Split out of computeInsertColumnWidths so a merged grid — which re-renders
 * its <tbody> from the model instead of splicing a <td> per row — can reuse
 * the exact same width arithmetic without the physical-index DOM insert.
 */
export interface InsertColumnWidthPlan {
  existing: number[];
  inserted: number;
  next: number[];
}

export const planInsertColumnWidths = (
  gridEl: HTMLElement,
  index: number,
  colWidths: number[] | undefined,
  initialColWidth: number | undefined,
): InsertColumnWidthPlan => {
  const existing = colWidths ?? readPixelWidths(gridEl);

  const inserted = insertedColumnWidth(existing, initialColWidth);

  const next = [...existing];

  next.splice(index, 0, inserted);

  return { existing, inserted, next };
};

export const computeInsertColumnWidths = (
  gridEl: HTMLElement,
  index: number,
  colWidths: number[] | undefined,
  initialColWidth: number | undefined,
  grid: TableGrid,
): number[] => {
  const plan = planInsertColumnWidths(gridEl, index, colWidths, initialColWidth);

  grid.addColumn(gridEl, index, plan.existing, plan.inserted);

  return plan.next;
};

export const computeHalfAvgWidth = (colWidths: number[]): number =>
  insertedColumnWidth(colWidths, undefined);

/**
 * Mean column width. Used where a new column should look like the ones already
 * there — the corner drag — rather than the half width the insert paths use.
 */
export const computeAvgWidth = (colWidths: number[]): number =>
  colWidths.length === 0
    ? 0
    : Math.round((colWidths.reduce((sum, w) => sum + w, 0) / colWidths.length) * 100) / 100;

export const computeInitialColWidth = (colWidths: number[]): number => {
  if (colWidths.length === 0) {
    return 0;
  }

  return Math.round((colWidths.reduce((sum, w) => sum + w, 0) / colWidths.length) * 100) / 100;
};

// ─── Block IDs from cells ───────────────────────────────────────────

export const getBlockIdsInRow = (element: HTMLElement | null, cellBlocks: TableCellBlocks | null, rowIndex: number): string[] => {
  if (!element) {
    return [];
  }

  const rows = element.querySelectorAll(`[${ROW_ATTR}]`);
  const row = rows[rowIndex];

  if (!row) {
    return [];
  }

  return cellBlocks?.getBlockIdsFromCells(row.querySelectorAll(`[${CELL_ATTR}]`)) ?? [];
};

export const getBlockIdsInColumn = (element: HTMLElement | null, cellBlocks: TableCellBlocks | null, colIndex: number): string[] => {
  if (!element) {
    return [];
  }

  const rows = element.querySelectorAll(`[${ROW_ATTR}]`);
  const cellsInColumn: Element[] = [];

  rows.forEach(row => {
    const cell = row.querySelector(`[${CELL_COL_ATTR}="${colIndex}"]`);

    if (cell) {
      cellsInColumn.push(cell);
    }
  });

  return cellBlocks?.getBlockIdsFromCells(cellsInColumn) ?? [];
};

// ─── Populate new cells ─────────────────────────────────────────────

export const populateNewCells = (gridEl: HTMLElement, cellBlocks: TableCellBlocks | null): void => {
  cellBlocks?.fillEmptyCells(ownRows(gridEl).flatMap(rowCells), { track: true });
};

// ─── Cells a new grid can keep ──────────────────────────────────────

/**
 * Whether the cell shows exactly these lines, all of them live children of
 * the table. A line's own children may follow it, as a nested list item does.
 */
const showsLines = (cell: HTMLTableCellElement, ids: readonly string[], api: API, tableId: string): boolean => {
  const container = Array.from(cell.children).find(child => child.hasAttribute(CELL_BLOCKS_ATTR));
  const lines: string[] = [];
  const isLive = Array.from(container?.children ?? []).every(child => {
    const id = child.getAttribute('data-blok-id');
    // getById warns about an id with no block, so ask only for one that has it.
    const block = id === null || api.blocks.getBlockIndex(id) === undefined ? null : api.blocks.getById?.(id);

    if (block == null || block.holder !== child) {
      return false;
    }
    if (block.parentId === tableId) {
      lines.push(block.id);

      return true;
    }

    return hasAncestorUnder(block.parentId, tableId, api);
  });

  return isLive && lines.length === ids.length && lines.every((id, i) => id === ids[i]);
};

/**
 * The drawn cells that already show what the new content puts in one of its
 * cells, by that cell's `row:col`.
 */
export const findCellsToKeep = (
  gridEl: HTMLElement,
  content: ReadonlyArray<ReadonlyArray<LegacyCellContent>>,
  api: API,
  tableId: string,
): Map<string, HTMLTableCellElement> => {
  const drawn = new Map(ownRows(gridEl).flatMap(rowCells).map(cell => {
    const container = Array.from(cell.children).find(child => child.hasAttribute(CELL_BLOCKS_ATTR));

    return [container?.firstElementChild?.getAttribute('data-blok-id') ?? null, cell] as const;
  }));
  const kept = new Map<string, HTMLTableCellElement>();

  content.forEach((row, r) => row.forEach((content, c) => {
    if (!isCellWithBlocks(content) || content.mergedInto !== undefined || content.blocks.length === 0 || 'leadingText' in content) {
      return;
    }

    const cell = drawn.get(content.blocks[0]);

    if (
      cell !== undefined
      && cell.colSpan === (content.colspan ?? 1)
      && cell.rowSpan === (content.rowspan ?? 1)
      && showsLines(cell, content.blocks, api, tableId)
    ) {
      kept.set(`${r}:${c}`, cell);
    }
  }));

  return kept;
};

// ─── Readonly block mounting ────────────────────────────────────────

/**
 * Whether this parent id, or one of its ancestors, is a direct child of the table.
 */
const hasAncestorUnder = (parentId: string | null | undefined, tableId: string, api: API, seen = new Set<string>()): boolean => {
  if (parentId === null || parentId === undefined || parentId === '' || parentId === tableId || seen.has(parentId)) {
    return false;
  }

  const parent = api.blocks.getById(parentId);

  if (parent === null || parent === undefined) {
    return false;
  }

  seen.add(parentId);

  return parent.parentId === tableId || hasAncestorUnder(parent.parentId, tableId, api, seen);
};

/**
 * A cell lists only the table's direct children. A child without a slot of
 * its own (a list item) keeps its children flat after it in the same cell,
 * so they come along, depth first, in tree order.
 */
const appendSlotlessDescendants = (container: HTMLElement, parentId: string, parentHolder: HTMLElement, api: API): void => {
  // A parent with a slot (a nested table, a toggle) mounts its own children,
  // maybe later than us; carrying them here would draw them in our cell.
  if (findOwn(parentHolder, `[${DATA_ATTR.nestedBlocks}]`) !== null) {
    return;
  }

  for (const child of api.blocks.getChildren(parentId)) {
    // A parent cycle in the data can list a block that holds the container.
    if (parentHolder.contains(child.holder) || child.holder.contains(container)) {
      continue;
    }

    container.appendChild(child.holder);
    appendSlotlessDescendants(container, child.id, child.holder, api);
  }
};

export const mountCellBlocksReadOnly = (
  gridEl: HTMLElement,
  content: LegacyCellContent[][],
  api: API,
  _tableBlockId: string,
): void => {
  // Own rows/cells only: a nested table's rows and cells sit inside ours.
  const rowElements = ownRows(gridEl);

  content.forEach((rowData, rowIndex) => {
    const row = rowElements[rowIndex];

    if (!row) {
      return;
    }

    rowData.forEach((cellContent, colIndex) => {
      const cell = cellInRow(row, colIndex);

      if (!cell) {
        return;
      }

      const container = cell.querySelector<HTMLElement>(`:scope > [${CELL_BLOCKS_ATTR}]`);

      if (!container) {
        return;
      }

      // Skip legacy cells that already have blocks (idempotency guard)
      const hasExistingBlocks = container.querySelectorAll('[data-blok-id]').length > 0;

      if (!isCellWithBlocks(cellContent) && hasExistingBlocks) {
        return;
      }

      // Inert markup, no blocks: read-only must not mutate block state. The
      // wrapper matches edit mode's paragraph line-height; the cell is leading-none.
      const paintText = (html: string): void => {
        const wrapper = parseUntrustedHtml(html);

        wrapper.className = 'leading-[1.5]';
        container.replaceChildren(wrapper);
      };

      if (!isCellWithBlocks(cellContent)) {
        paintText(cellContent);

        return;
      }

      // Clear the container before (re-)mounting block holders.
      // This covers two cases:
      //   1. Legacy text was previously rendered and needs to be replaced with blocks.
      //   2. Block holders are already mounted (e.g. from edit mode before a
      //      setReadOnly toggle) — without clearing, the clone-guard below would
      //      duplicate every holder because it detects them inside a
      //      [data-blok-nested-blocks] container and appends a cloneNode(true).
      if (hasExistingBlocks || (container.textContent ?? '').length > 0) {
        container.replaceChildren();
      }

      for (const blockId of cellContent.blocks) {
        const index = api.blocks.getBlockIndex(blockId);

        if (index === undefined) {
          continue;
        }

        const block = api.blocks.getBlockByIndex(index);

        if (!block) {
          continue;
        }

        // A block another container owns (corrupted or merged data) is drawn
        // as a copy, never moved: moving would steal it from its owner. Edit
        // mode shows a copy too (mountBlocksInCell), so both modes match.
        // A null parentId is ours: flat data may list children without `parent`.
        const ownedElsewhere = block.parentId !== null && block.parentId !== undefined && block.parentId !== _tableBlockId;

        // The table itself or a block around it: appending it here would put
        // a node inside its own child. A block nested under another block of
        // this table is drawn by that ancestor; edit mode drops it the same way.
        if (block.holder.contains(container) || hasAncestorUnder(block.parentId, _tableBlockId, api)) {
          continue;
        }

        // Read-only content is inert, so a deep clone is safe.
        if (ownedElsewhere || block.holder.closest(`[${DATA_ATTR.nestedBlocks}]`)) {
          container.appendChild(block.holder.cloneNode(true));
          continue;
        }

        container.appendChild(block.holder);
        appendSlotlessDescendants(container, block.id, block.holder, api);
      }

      // No id resolved: show the saved text, as the editor and the view do.
      if (container.childElementCount === 0 && cellContent.text !== undefined && cellContent.text !== '') {
        paintText(cellContent.text);
      }

      // Strip placeholder attributes so paragraphs inside table cells
      // don't show standalone-paragraph placeholders in readonly mode.
      container.querySelectorAll<HTMLElement>('[data-blok-placeholder-active]').forEach(el => {
        el.removeAttribute('data-blok-placeholder-active');
      });
      container.querySelectorAll<HTMLElement>('[data-placeholder]').forEach(el => {
        el.removeAttribute('data-placeholder');
      });
    });
  });
};

// ─── Data normalization ─────────────────────────────────────────────

/**
 * Pad ragged rows out to the widest row's column count with empty
 * `{ blocks: [] }` cells, producing a rectangular grid.
 *
 * Older published articles (and HTML-pasted tables with rowspan/colspan) can
 * store rows SHORTER than the widest row — e.g. a 3-column table whose later
 * rows only carry 1–2 cells. The grid is rendered to the widest row's column
 * count, so createGrid pads every short row out to full width in the DOM, but
 * initializeCells() iterates the STORED row, never visiting the padded trailing
 * cells. Those gap cells get no paragraph block → zero contenteditable target →
 * the cell is impossible to click into or type in (observed live: KB table
 * block DQfJHidzTi). Rectangularizing up front makes the whole edit pipeline
 * (grid, model, initializeCells, save) see one rectangular grid so every cell
 * is editable.
 *
 * Rows already at or above the max width (including merge tables, whose rows
 * carry full-width mergedInto placeholders) are returned untouched.
 */
export const rectangularizeContent = (
  content: LegacyCellContent[][],
): LegacyCellContent[][] => {
  const maxCols = content.reduce((max, row) => Math.max(max, row?.length ?? 0), 0);

  // A null/undefined row would crash initializeCells' `rowData.forEach`, so it
  // counts as needing work even when it is not strictly shorter than maxCols
  // (e.g. an all-null grid where maxCols === 0). Bailing only on length checks
  // would let those rows slip through untouched.
  if (!content.some(row => row == null || row.length < maxCols)) {
    return content;
  }

  return content.map(row => {
    const cells = row ?? [];

    if (cells.length >= maxCols) {
      return cells;
    }

    const padded = [...cells];

    while (padded.length < maxCols) {
      padded.push({ blocks: [] });
    }

    return padded;
  });
};

/** HTML spec limits for span attributes (browsers clamp to the same values). */
const MAX_COLSPAN = 1000;
const MAX_ROWSPAN = 65534;

const parseSpan = (cell: Element, attr: 'colspan' | 'rowspan', max: number): number => {
  const raw = Number.parseInt(cell.getAttribute(attr) ?? '', 10);

  if (!Number.isFinite(raw) || raw < 1) {
    return 1;
  }

  return Math.min(raw, max);
};

/**
 * Per-position factories used by {@link mapPastedTableCells} to build cells
 * for the logical grid.
 */
export interface PastedCellFactories<T> {
  /** Build a cell for a physical `<td>`/`<th>` (span already clamped). */
  cell: (cellEl: Element, span: { colspan: number; rowspan: number }) => T;
  /** Build a placeholder for a slot covered by a span originating at [row, col]. */
  covered: (origin: [number, number]) => T;
  /** Build a filler for slots left empty by ragged rows. */
  filler: () => T;
}

/**
 * Walk pasted `<tr>` elements into a rectangular logical grid, honouring
 * colspan/rowspan the way the HTML table processing model does: each cell is
 * placed at the first free logical slot of its row, and the slots it spans
 * are claimed as covered.
 *
 * This is what keeps merged tables from Google Docs / Word / buildin.ai
 * intact — reading cells by their physical DOM index both drops the merge
 * AND shifts every cell after a rowspan into the wrong column.
 *
 * @param rowElements - the pasted `<tr>` elements, in document order
 * @param factories - builders for physical, covered and filler positions
 */
export const mapPastedTableCells = <T>(
  rowElements: ArrayLike<Element>,
  factories: PastedCellFactories<T>,
): T[][] => {
  const rows = Array.from(rowElements);
  const occupied: boolean[][] = rows.map(() => []);
  const placements: { r: number; c: number; cellEl: Element; colspan: number; rowspan: number }[] = [];

  const nextFreeSlot = (row: boolean[], start: number): number =>
    row[start] ? nextFreeSlot(row, start + 1) : start;

  const isRectFree = (r: number, c: number, rowspan: number, colspan: number): boolean =>
    Array.from({ length: rowspan }).every((_, dr) =>
      Array.from({ length: colspan }).every((__, dc) => !occupied[r + dr][c + dc]));

  // Malformed HTML can declare overlapping spans. The first cell keeps a
  // claimed slot, so a later span shrinks to the free rectangle; otherwise
  // its span covers a slot owned by another origin.
  const freeColspan = (r: number, c: number, declared: number): number =>
    isRectFree(r, c, 1, declared) ? declared : freeColspan(r, c, declared - 1);

  const freeRowspan = (r: number, c: number, colspan: number, declared: number): number =>
    isRectFree(r, c, declared, colspan) ? declared : freeRowspan(r, c, colspan, declared - 1);

  rows.forEach((rowEl, r) => {
    ownPastedCells(rowEl).reduce((cursor, cellEl) => {
      // Skip slots already covered by spans from earlier rows/cells
      const c = nextFreeSlot(occupied[r], cursor);

      const colspan = freeColspan(r, c, parseSpan(cellEl, 'colspan', MAX_COLSPAN));
      // A rowspan can never extend past the last pasted row
      const rowspan = freeRowspan(r, c, colspan, Math.min(parseSpan(cellEl, 'rowspan', MAX_ROWSPAN), rows.length - r));

      placements.push({ r, c, cellEl, colspan, rowspan });
      Array.from({ length: rowspan }).forEach((_, dr) => {
        Array.from({ length: colspan }).forEach((__, dc) => {
          occupied[r + dr][c + dc] = true;
        });
      });

      return c + colspan;
    }, 0);
  });

  // Columns no cell starts in hold no cell of their own. Cut spans there,
  // or a colspan="100" title row makes 98 empty columns.
  // No cell starts after a cut slot, so placements above stay valid.
  const spanWidth = placements.reduce((max, { c }) => Math.max(max, c + 1), 0);
  const grid: (T | undefined)[][] = rows.map(() => []);
  const state = { hasMerges: false };

  placements.forEach(({ r, c, cellEl, colspan: rawColspan, rowspan }) => {
    const colspan = Math.min(rawColspan, spanWidth - c);

    grid[r][c] = factories.cell(cellEl, { colspan, rowspan });

    if (colspan === 1 && rowspan === 1) {
      return;
    }
    state.hasMerges = true;
    Array.from({ length: rowspan }).forEach((_, dr) => {
      Array.from({ length: colspan }).forEach((__, dc) => {
        if (dr === 0 && dc === 0) {
          return;
        }

        grid[r + dr][c + dc] = factories.covered([r, c]);
      });
    });
  });

  // A `<tr>` with no cells and no coverage contributes nothing. Only safe to
  // drop when the table has no merges — removing a row would otherwise shift
  // the [row, col] coordinates that covered origins reference.
  const kept = state.hasMerges ? grid : grid.filter(row => row.length > 0);

  const width = kept.reduce((max, row) => Math.max(max, row.length), 0);

  return kept.map(row =>
    Array.from({ length: width }, (_, i) => row[i] ?? factories.filler())
  );
};

/**
 * Parse pasted `<tr>` elements into a rectangular logical {@link CellContent}
 * grid: spans are recorded on origin cells, covered slots carry `mergedInto`
 * pointing at the origin.
 *
 * @param rowElements - the pasted `<tr>` elements, in document order
 * @param extractCellProps - per-cell extractor for extra props (e.g. colors)
 */
export const parsePastedTable = (
  rowElements: ArrayLike<Element>,
  extractCellProps: (cell: Element) => Partial<CellContent> = () => ({}),
): CellContent[][] =>
  mapPastedTableCells<CellContent>(rowElements, {
    cell: (cellEl, { colspan, rowspan }) => ({
      blocks: [],
      text: cellEl.innerHTML,
      ...extractCellProps(cellEl),
      ...(colspan > 1 ? { colspan } : {}),
      ...(rowspan > 1 ? { rowspan } : {}),
    }),
    covered: (origin) => ({ blocks: [], mergedInto: origin }),
    filler: () => ({ blocks: [] }),
  });

/**
 * Put a short row's cells under their own column ids before padding. The
 * padding carries no id, and after it the model can no longer align the row.
 */
const alignIdCarryingRows = (content: LegacyCellContent[][]): LegacyCellContent[][] => {
  const isCellRow = (row: LegacyCellContent[]): row is CellContent[] => Array.isArray(row) && row.every(isCellWithBlocks);
  const aligned = alignRowsToColumns(content.filter(isCellRow)).values();

  // Legacy string cells and null rows carry no ids; they stay positional.
  return content.map(row => (isCellRow(row) ? aligned.next().value ?? row : row));
};

/**
 * Rows with no cells left get one empty cell back: two peers can each delete
 * a different last column, and a table with no columns is drawn wrong and
 * dropped on save. The ids are fixed, not minted, so every peer writes the
 * same column and the merge keeps one.
 */
const keepOneColumn = (content: LegacyCellContent[][]): LegacyCellContent[][] =>
  content.length > 0 && content.every(row => row.length === 0)
    ? content.map((_, index) => [{ blocks: [], id: 'kept-col', rowId: `kept-row-${index}` }])
    : content;

/** A cell saved before the color token rename holds `var(--blok-color-<name>-…)`; it loads under today's name. */
const upgradeCellColors = (cell: LegacyCellContent): LegacyCellContent => {
  if (typeof cell !== 'object' || cell === null) {
    return cell;
  }

  const { color, textColor } = cell as { color?: unknown; textColor?: unknown };

  return {
    ...cell,
    ...(typeof color === 'string' ? { color: upgradeLegacyColorVars(color) } : {}),
    ...(typeof textColor === 'string' ? { textColor: upgradeLegacyColorVars(textColor) } : {}),
  };
};

export const normalizeTableData = (
  data: TableData | Record<string, never>,
  config: { withHeadings?: boolean; withHeadingColumn?: boolean; stretched?: boolean },
): TableData => {
  const isTableData = typeof data === 'object' && data !== null && 'content' in data;

  if (!isTableData) {
    return {
      withHeadings: config.withHeadings ?? false,
      withHeadingColumn: config.withHeadingColumn ?? false,
      stretched: config.stretched ?? false,
      content: [],
    };
  }

  const tableData = data as TableData;
  // A non-array row would be read as cells by its length (a string) or crash
  // the model; it carries no cells, so it loads as an empty row.
  const rows = Array.isArray(tableData.content)
    ? tableData.content.map(row => (Array.isArray(row) ? row : []))
    : [];
  const content = keepOneColumn(rectangularizeContent(alignIdCarryingRows(rows))).map(row => row.map(upgradeCellColors));
  const cols = content[0]?.length;
  const colWidths = tableData.colWidths;
  const validWidths = colWidths
    && cols
    && colWidths.length === cols
    && colWidths.every(w => Number.isFinite(w) && w > 0)
    ? colWidths
    : undefined;

  return {
    withHeadings: tableData.withHeadings ?? config.withHeadings ?? false,
    withHeadingColumn: tableData.withHeadingColumn ?? config.withHeadingColumn ?? false,
    stretched: tableData.stretched ?? config.stretched ?? false,
    content,
    colWidths: validWidths,
    initialColWidth: tableData.initialColWidth,
    textSize: tableData.textSize,
  };
};

// ─── Keyboard navigation ────────────────────────────────────────────

export const setupKeyboardNavigation = (
  gridEl: HTMLElement,
  cellBlocks: TableCellBlocks | null,
): (() => void) => {
  const resolvePosition = (event: KeyboardEvent): { row: number; col: number } | null => {
    const target = event.target as HTMLElement;
    const cell = target.closest<HTMLElement>(`[${CELL_ATTR}]`);

    if (!cell) {
      return null;
    }

    return getCellPosition(gridEl, cell);
  };

  const handler = (event: KeyboardEvent): void => {
    const position = resolvePosition(event);

    if (position) {
      cellBlocks?.handleKeyDown(event, position);
    }
  };

  /**
   * Arrow navigation runs in the CAPTURE phase so it acts before core's
   * block-level keydown (bound on each block holder in bubble phase), which
   * otherwise exits the whole table at a cell boundary. See handleArrowNavigation.
   */
  const arrowHandler = (event: KeyboardEvent): void => {
    const position = resolvePosition(event);

    if (position) {
      cellBlocks?.handleArrowNavigation(event, position);
    }
  };

  gridEl.addEventListener('keydown', handler);
  gridEl.addEventListener('keydown', arrowHandler, true);

  return () => {
    gridEl.removeEventListener('keydown', handler);
    gridEl.removeEventListener('keydown', arrowHandler, true);
  };
};

export const SCROLL_OVERFLOW_CLASSES = ['overflow-x-auto', 'overflow-y-hidden'];

export const enableScrollOverflow = (element: HTMLDivElement | null): void => {
  element?.classList.add(...SCROLL_OVERFLOW_CLASSES);
};

// ─── Heading styles ─────────────────────────────────────────────────

const HEADING_ROW_ATTR = 'data-blok-table-heading';
const HEADING_COL_ATTR = 'data-blok-table-heading-col';

const setOrRemove = (element: Element, name: string, value: string | null): void => {
  if (value !== null) {
    setIfChanged(element, name, value);
  } else if (element.hasAttribute(name)) {
    element.removeAttribute(name);
  }
};

const headerCellRole = (cell: Element, isInHeadingRow: boolean): string | null => {
  // The corner cell of a table that has BOTH headers reads as a column header,
  // the same choice `<th scope="col">` encodes: it heads the column of row
  // headers below it.
  if (isInHeadingRow) {
    return 'columnheader';
  }

  return cell.hasAttribute(HEADING_COL_ATTR) ? 'rowheader' : null;
};

/**
 * Expose heading cells to assistive tech, derived from the two marker
 * attributes so it stays correct no matter which updater ran last.
 *
 * The roles are stamped on the existing `<td>`s rather than rendered as real
 * `<th>`s: both heading toggles flip at runtime WITHOUT rebuilding the grid
 * (see executeRowColAction's toggle-heading cases), and a tag swap would mean
 * replacing cell elements that already host mounted child blocks and are held
 * by reference in selection, merge and resize state.
 */
const applyHeaderCellRoles = (gridEl: HTMLElement): void => {
  ownRows(gridEl).forEach(row => {
    const isInHeadingRow = row.hasAttribute(HEADING_ROW_ATTR);

    rowCells(row).forEach(cell => {
      const role = headerCellRole(cell, isInHeadingRow);

      setOrRemove(cell, 'role', role);
    });
  });
};

export const updateHeadingStyles = (gridEl: HTMLElement | null, withHeadings: boolean): void => {
  if (!gridEl) {
    return;
  }

  ownRows(gridEl).forEach((row, index) => setOrRemove(row, HEADING_ROW_ATTR, withHeadings && index === 0 ? '' : null));

  applyHeaderCellRoles(gridEl);
};

/**
 * Marker attribute for the comfortable (regular-size) text density.
 * Absent in compact mode — the cells' own text-sm is the compact scale.
 */
export const TEXT_SIZE_ATTR = 'data-blok-table-text-size';

export const updateTextSizeStyles = (gridEl: HTMLElement | null, textSize: TableTextSize): void => {
  if (!gridEl) {
    return;
  }

  setOrRemove(gridEl, TEXT_SIZE_ATTR, textSize === 'comfortable' ? 'comfortable' : null);
};

const paintCell = (el: HTMLElement, content: LegacyCellContent): void => {
  const cell: HTMLElement = el;
  const isFilled = isCellWithBlocks(content);

  cell.style.backgroundColor = isFilled && content.color ? content.color : '';
  cell.style.color = isFilled ? cellTextColor(content.textColor, content.color) : '';
};

const placeCell = (el: HTMLElement, content: LegacyCellContent): void => {
  const blocksContainer = el.querySelector<HTMLElement>(`:scope > [${CELL_BLOCKS_ATTR}]`);

  if (!blocksContainer) {
    return;
  }

  const placement = isCellWithBlocks(content) ? content.placement : undefined;

  setOrRemove(blocksContainer, 'data-blok-cell-placement', placement && placement !== 'top-left' ? placement : null);
};

const forEachDrawnCell = (
  gridEl: HTMLElement,
  content: LegacyCellContent[][],
  visit: (el: HTMLElement, content: LegacyCellContent) => void,
): void => {
  const rows = ownRows(gridEl);

  content.slice(0, rows.length).forEach((rowContent, r) => rowContent.forEach((cellContent, c) => {
    const el = cellInRow(rows[r], c);

    if (el) {
      visit(el, cellContent);
    }
  }));
};

export const applyCellColors = (gridEl: HTMLElement, content: LegacyCellContent[][]): void =>
  forEachDrawnCell(gridEl, content, paintCell);

export const applyCellPlacements = (gridEl: HTMLElement, content: LegacyCellContent[][]): void =>
  forEachDrawnCell(gridEl, content, placeCell);

export interface CellLook {
  row: number;
  col: number;
  content: LegacyCellContent;
}

/**
 * The cells whose colors or placement differ, or null when anything else in
 * the table differs too.
 */
export const findNewLooks = (before: TableData, after: TableData): CellLook[] | null => {
  const { content: oldRows, ...oldTable } = before;
  const { content: newRows, ...newTable } = after;
  const looks: CellLook[] = [];
  const bare = (cell: CellContent): CellContent => ({ ...cell, color: undefined, textColor: undefined, placement: undefined });
  const isSameCell = (old: LegacyCellContent | undefined, content: LegacyCellContent, row: number, col: number): boolean => {
    if (old === undefined || !isCellWithBlocks(old) || !isCellWithBlocks(content) || !equals(bare(old), bare(content))) {
      return false;
    }
    if (old.color !== content.color || old.textColor !== content.textColor || old.placement !== content.placement) {
      looks.push({ row, col, content });
    }

    return true;
  };
  const isSameGrid = equals(oldTable, newTable)
    && oldRows.length === newRows.length
    && newRows.every((cells, row) => cells.length === oldRows[row].length
      && cells.every((cell, col) => isSameCell(oldRows[row][col], cell, row, col)));

  return isSameGrid ? looks : null;
};

/**
 * Whether every cell is drawn and shows the blocks the data names, in order.
 * Reads the page only: asking the API for each block costs more than the rest
 * of an undo. A cell with nested lines or no block answers false.
 */
export const showsEveryBlock = (gridEl: HTMLElement, content: LegacyCellContent[][], shown: LegacyCellContent[][]): boolean => {
  const rows = ownRows(gridEl);
  const showsCell = (row: HTMLElement, col: number, cell: LegacyCellContent, raw: LegacyCellContent | undefined): boolean => {
    if (!isCellWithBlocks(cell) || raw === undefined || !isCellWithBlocks(raw)) {
      return false;
    }
    if (cell.mergedInto !== undefined) {
      return raw.mergedInto !== undefined;
    }

    const children = cellInRow(row, col)?.querySelector(`:scope > [${CELL_BLOCKS_ATTR}]`)?.children;

    return raw.blocks.length > 0
      && children?.length === cell.blocks.length
      && cell.blocks.every((id, i) => children[i].getAttribute(DATA_ATTR.id) === id);
  };

  return rows.length === shown.length
    && shown.every((cells, r) => cells.every((cell, c) => showsCell(rows[r], c, cell, content[r]?.[c])));
};

/** One document write for all of `fn`, inside the open undo step. `sameStep` is internal, so the public type of `transact` lacks it. */
export const inOneWrite = (api: API, fn: () => void): void => {
  const transact: ((fn: () => void, options: { sameStep: true }) => void) | undefined = api.blocks.transact;

  if (transact === undefined) {
    fn();
  } else {
    transact(fn, { sameStep: true });
  }
};

export interface CellWatch {
  /** False once a cell gained or lost a child. Text inside a block does not count. */
  isUntouched(): boolean;
  stop(): void;
}

/** Tells whether any block came to or left a cell, without a read of every cell. */
export const watchCells = (gridEl: HTMLElement): CellWatch => {
  // Not a constant of the module: the two files import each other, so CELL_BLOCKS_ATTR can be undefined while this one loads.
  const cellParts = `tbody, [${ROW_ATTR}], [${CELL_ATTR}], [${CELL_BLOCKS_ATTR}]`;
  const state = { isUntouched: true };
  const note = (records: MutationRecord[]): void => {
    state.isUntouched = state.isUntouched
      && !records.some(({ target }) => target instanceof Element && target.matches(cellParts));
  };
  const observer = new MutationObserver(note);

  observer.observe(gridEl, { childList: true, subtree: true });

  return {
    isUntouched: () => {
      note(observer.takeRecords());

      return state.isUntouched;
    },
    stop: () => observer.disconnect(),
  };
};

export const applyNewLooks = (gridEl: HTMLElement, looks: readonly CellLook[]): void => {
  const rows = ownRows(gridEl);

  looks.forEach(({ row, col, content }) => {
    const el = cellInRow(rows[row], col);

    if (el) {
      paintCell(el, content);
      placeCell(el, content);
    }
  });
};

export const updateHeadingColumnStyles = (gridEl: HTMLElement | null, withHeadingColumn: boolean): void => {
  if (!gridEl) {
    return;
  }

  // By LOGICAL column, never by first PHYSICAL cell: a row whose column-0 slot
  // is covered by a rowspan has no <td> for it, so its first physical cell
  // belongs to a later column. Same rule as applyCellColors.
  ownRows(gridEl).flatMap(rowCells).forEach(cell =>
    setOrRemove(cell, HEADING_COL_ATTR, withHeadingColumn && cell.getAttribute(CELL_COL_ATTR) === '0' ? '' : null));

  applyHeaderCellRoles(gridEl);
};
