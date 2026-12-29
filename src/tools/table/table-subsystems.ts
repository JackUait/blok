import type { API, BlockAPI, SanitizerConfig } from '../../../types';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import { getElementDirection } from '../../components/utils/direction';
import type { TextDirection } from '../../components/utils/direction';
import { parseUntrustedDocument, parseUntrustedHtml } from '../../components/utils/inert-html';

import { TableAddControls } from './table-add-controls';
import type { TableCellBlocks } from './table-cell-blocks';
import { CELL_BLOCKS_ATTR, toClipboardBlock } from './table-cell-blocks';
import {
  serializeCellsToClipboard,
  buildClipboardHtml,
  buildClipboardPlainText,
  isTextSerializable,
  parseClipboardHtml,
  parseGenericHtmlTable,
  parsePlainTextGrid,
  pastedContentOutsideTable,
  TABLE_HEADINGS_ATTR,
  withPlainPageReferences,
} from './table-cell-clipboard';
import type { CellColorMode } from './table-cell-color-picker';
import { TableEmojiLines } from './table-emoji-lines';
import { TableRowSnap } from './table-row-snap';
import { TableCellSelection } from './table-cell-selection';
import type { CellMark, FillDirection, SelectionRange } from './table-cell-selection';
import type { TableGrid } from './table-core';
import { ROW_ATTR, CELL_ATTR, CELL_ROW_ATTR, CELL_COL_ATTR } from './table-core';
import { TableCornerDrag } from './table-corner-drag';
import type { TableModel } from './table-model';
import {
  applyPixelWidths,
  computeHalfAvgWidth,
  computeAvgWidth,
  enableScrollOverflow,
  getCellPosition,
  isColumnEmpty,
  isRowEmpty,
  populateNewCells,
  readPixelWidths,
  updateHeadingColumnStyles,
  updateHeadingStyles,
} from './table-operations';
import { TableResize } from './table-resize';
import { executeRowColAction } from './table-row-col-action-handler';
import type { PendingHighlight } from './table-row-col-action-handler';
import { TableRowColControls } from './table-row-col-controls';
import type { RowColAction } from './table-row-col-controls';
import { TableScrollHaze } from './table-scroll-haze';
import { TableScrollThumb } from './table-scroll-thumb';
import { scrollToInlineEnd } from './table-direction';
import type { CellPlacement, ClipboardBlockData, TableCellsClipboard } from './types';
import { BLOK_MIME_TYPE } from '../../components/modules/paste/constants';
import { placeIn, selectPlace } from '../../components/modules/paste/paste-place';
import { preprocessPastedHtml } from '../../components/modules/paste/preprocess-pasted-html';
import { findOwn } from '../../components/utils/own-element';
import { LATE_PASTE_EVENT, markPasteContinuation, pasteContinuationSettled, preparePaste, type PastePreparation } from '../../components/utils/paste-continuation';
import { logLabeled } from '../../components/utils/logger';
import { cellBlockWithoutUnconfirmedPages, confirmPageIds, pageReferenceIds, pastedPageIds, withChildren } from '../../components/modules/paste/pasted-page-gate';
import type { PageConfig } from '../page/types';
import { sanitizeBlocks } from '../../components/utils/sanitizer';
import { cellTextColor } from '../../shared/text-on-fill';

/** Core's stub tool name (`Tools.stubTool`); a tool has no module access to read it. */
const STUB_TOOL = 'stub';

/**
 * Tags each bulk-formattable mark produces. The first entry is what we WRITE;
 * the rest are equivalents we still RECOGNISE (pasted `<b>`/`<em>` content).
 * Kept in sync with each inline tool's `static get sanitize()`.
 */
const MARK_TAGS: Record<CellMark, string[]> = {
  bold: ['strong', 'b'],
  italic: ['i', 'em'],
  underline: ['u'],
  strikethrough: ['s'],
  code: ['code'],
};

/** How long the paste after a pasted table may hold its undo step open. */
const PASTE_CONTINUATION_TIMEOUT_MS = 5000;

/** A closed toggle hides its children with the `hidden` class. Engines without checkVisibility() rely on that alone. */
const isHiddenInCell = (holder: HTMLElement, cell: HTMLElement): boolean => {
  if (typeof holder.checkVisibility === 'function' && !holder.checkVisibility()) {
    return true;
  }

  const hider = holder.closest<HTMLElement>('[hidden], .hidden');

  return hider !== null && cell.contains(hider);
};

/**
 * Child nodes that carry meaning (whitespace-only text nodes don't).
 */
const meaningfulNodes = (input: HTMLElement): ChildNode[] =>
  Array.from(input.childNodes).filter(
    node => !(node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() === '')
  );

/**
 * True when the input's whole content already sits inside the mark's tag(s).
 */
const isFullyMarked = (input: HTMLElement, tags: string[]): boolean => {
  const nodes = meaningfulNodes(input);

  return nodes.length > 0 && nodes.every(
    node => node instanceof HTMLElement && tags.includes(node.tagName.toLowerCase())
  );
};

const wrapMark = (input: HTMLElement, tags: string[]): string => {
  if (isFullyMarked(input, tags)) {
    return input.innerHTML;
  }

  return `<${tags[0]}>${input.innerHTML}</${tags[0]}>`;
};

const unwrapMark = (input: HTMLElement, tags: string[]): string =>
  Array.from(input.childNodes)
    .map(node => {
      if (node instanceof HTMLElement) {
        return tags.includes(node.tagName.toLowerCase()) ? node.innerHTML : node.outerHTML;
      }

      return node.textContent ?? '';
    })
    .join('');

/**
 * Shared table state and operations that the visual subsystems depend on but
 * that remain owned by the {@link Table} block tool. Provided to
 * {@link TableSubsystems} as a dependency-injected adapter so the manager never
 * reaches into Table's private fields directly.
 */
export interface TableHost {
  readonly api: API;
  readonly readOnly: boolean;
  readonly blockId: string | undefined;
  readonly model: TableModel;
  readonly grid: TableGrid;
  readonly cellBlocks: TableCellBlocks | null;
  readonly element: HTMLDivElement | null;
  readonly gridElement: HTMLElement | null;
  readonly scrollContainer: HTMLDivElement | null;
  readonly gripOverlay: HTMLDivElement | null;
  readonly setDataGeneration: number;
  runStructuralOp<T>(fn: () => T, discard?: boolean): T;
  runTransactedStructuralOp<T>(fn: () => T, discard?: boolean): T;
  ensureScrollContainer(): HTMLDivElement;
  rebuildTableBody(): void;
  /** Reset column widths to evenly distributed, page-fitted (Notion "Fit to page width"). */
  fitToPageWidth(): void;
  /** Select the table as a block, the ladder's last rung (RULES C6). */
  selectBlock?(): void;
}

/**
 * Owns the table's interactive visual subsystems (resize, add-controls,
 * corner-drag, row/col controls, cell-selection, scroll-haze) and the callback
 * wiring + action handlers that connect user gestures to model/grid mutations.
 *
 * Extracted from the {@link Table} god-object so the orchestration lives in one
 * cohesive, separately testable unit. All shared state is read through the
 * injected {@link TableHost}.
 */
export class TableSubsystems {
  private readonly host: TableHost;

  private resize: TableResize | null = null;
  private addControls: TableAddControls | null = null;
  private rowColControls: TableRowColControls | null = null;
  private cellSelection: TableCellSelection | null = null;
  private cornerDrag: TableCornerDrag | null = null;
  private scrollHaze: TableScrollHaze | null = null;
  private scrollThumb: TableScrollThumb | null = null;
  private gridPasteCleanup: (() => void) | null = null;
  private directionObserver: MutationObserver | null = null;
  private emojiLines: TableEmojiLines | null = null;
  private rowSnap: TableRowSnap | null = null;
  private pendingHighlight: PendingHighlight | null = null;
  /** Whether a drag's undo transaction is open (see {@link closeDragTransaction}). */
  private dragTransactionOpen = false;

  constructor(host: TableHost) {
    this.host = host;
  }

  /** The cell-selection subsystem, exposed for selection save/restore in Table. */
  public get cellSelectionSubsystem(): TableCellSelection | null {
    return this.cellSelection;
  }

  /** The row/col controls subsystem, exposed for grip save/restore in Table. */
  public get rowColControlsSubsystem(): TableRowColControls | null {
    return this.rowColControls;
  }

  /**
   * Forward a freshly created scroll container to the add-controls subsystem so
   * add-button positions stay in sync with horizontal scrolling. Called by the
   * host's ensureScrollContainer() — addControls may not exist yet, in which
   * case initAddControls() attaches the container itself once created.
   */
  public attachScrollContainer(scrollContainer: HTMLDivElement): void {
    this.addControls?.attachScrollContainer(scrollContainer);
  }

  /**
   * Initialize all visual subsystems on a grid element.
   * Shared by Table's rendered(), setData(), and onPaste() to ensure consistent
   * subsystem initialization order.
   */
  public initAll(gridEl: HTMLElement): void {
    // The controls below are rebuilt, and a drag in the old ones never ends.
    this.closeDragTransaction();
    this.initResize(gridEl);
    this.initAddControls(gridEl);
    this.initCornerDrag(gridEl);
    this.initRowColControls(gridEl);
    this.initCellSelection(gridEl);
    this.initGridPasteListener(gridEl);
    this.initScrollHaze();
    this.observeDirection(gridEl);
    this.watchEmojiLines(gridEl);
  }

  /**
   * Initialize only the scroll-haze subsystem. Used by Table for the read-only
   * render path where the interactive subsystems are not created.
   */
  public initScrollHazeOnly(gridEl: HTMLElement): void {
    this.initScrollHaze();
    this.observeDirection(gridEl);
    this.watchEmojiLines(gridEl);
  }

  private watchEmojiLines(gridEl: HTMLElement): void {
    this.emojiLines?.destroy();
    this.emojiLines = new TableEmojiLines(gridEl);
    this.rowSnap?.destroy();
    this.rowSnap = new TableRowSnap(gridEl);
  }

  /**
   * Tear down all visual subsystems (resize, add-controls, corner-drag,
   * row/col-controls, cell-selection, scroll-haze) and the grid paste listener.
   * Called before DOM rebuild in setData/onPaste, when entering read-only, and
   * during destroy(). Does NOT tear down cellBlocks — Table owns that.
   */
  public teardown(): void {
    this.closeDragTransaction();
    this.resize?.destroy();
    this.resize = null;
    this.addControls?.destroy();
    this.addControls = null;
    this.cornerDrag?.destroy();
    this.cornerDrag = null;
    this.rowColControls?.destroy();
    this.rowColControls = null;
    this.cellSelection?.destroy();
    this.cellSelection = null;
    this.scrollHaze?.destroy();
    this.scrollHaze = null;
    this.scrollThumb?.destroy();
    this.scrollThumb = null;
    this.gridPasteCleanup?.();
    this.gridPasteCleanup = null;
    this.directionObserver?.disconnect();
    this.directionObserver = null;
    this.emojiLines?.destroy();
    this.emojiLines = null;
    this.rowSnap?.destroy();
    this.rowSnap = null;
  }

  /**
   * Every control is placed in physical pixels for the direction it was laid
   * out in, so a live direction flip (i18n.update, a block's own dir) must
   * place them again.
   */
  private observeDirection(gridEl: HTMLElement): void {
    this.directionObserver?.disconnect();
    this.directionObserver = null;

    const root = gridEl.closest(`[${DATA_ATTR.editor}]`);

    if (root === null) {
      return;
    }

    const state: { direction: TextDirection } = { direction: getElementDirection(gridEl) };

    this.directionObserver = new MutationObserver(() => {
      const direction = getElementDirection(gridEl);

      if (direction === state.direction) {
        return;
      }

      state.direction = direction;
      this.resize?.reposition();
      this.rowColControls?.positionGrips();
      this.addControls?.syncRowButtonWidth();
      this.cornerDrag?.syncPosition();
      this.syncScrollHints();
      this.cellSelection?.reposition();
    });
    this.directionObserver.observe(root, { attributes: true, attributeFilter: ['dir'], subtree: true });
  }

  /**
   * Open the undo transaction of a pointer drag, so the drag is one undo step.
   */
  private openDragTransaction(): void {
    if (this.dragTransactionOpen) {
      return;
    }
    this.dragTransactionOpen = true;
    this.host.api.blocks.beginTransaction?.();
  }

  /**
   * Close the drag's undo transaction. It holds the editor's undo capture
   * open, so a drag cut short (the table is torn down or rebuilt mid-drag,
   * with no pointerup to come) must close it too.
   */
  private closeDragTransaction(): void {
    if (!this.dragTransactionOpen) {
      return;
    }
    this.dragTransactionOpen = false;
    this.host.api.blocks.endTransaction?.();
  }

  /**
   * DOM half of a structural op. TableGrid's mutators work on physical indices
   * and ignore spans, so on a merged grid rebuild the body from the model
   * instead. Run the model op first, and read `hadMerges` BEFORE it: removing
   * the last row/column can remove the only merge.
   * Enforced by test/unit/architecture/table-merge-structural-op-law.test.ts.
   */
  private applyStructuralDom(hadMerges: boolean, physicalOp: () => void): void {
    if (hadMerges) {
      this.host.rebuildTableBody();

      return;
    }

    physicalOp();
  }

  private addRowAtEnd(gridEl: HTMLElement): void {
    this.addRowsAtEnd(gridEl, 1, true);
  }

  /**
   * @param populate - give the new cells their blocks now; false leaves that to the caller
   */
  private addRowsAtEnd(gridEl: HTMLElement, count: number, populate: boolean): void {
    this.host.runTransactedStructuralOp(() => {
      const hadMerges = this.host.model.hasMerges();

      Array.from({ length: count }).forEach(() => this.host.model.addRow());
      this.applyStructuralDom(hadMerges, () => this.host.grid.appendRows(gridEl, count));
      if (populate) {
        populateNewCells(gridEl, this.host.cellBlocks);
      }
      updateHeadingStyles(this.host.gridElement, this.host.model.withHeadings);
      updateHeadingColumnStyles(this.host.gridElement, this.host.model.withHeadingColumn);
    });
  }

  /** Removes the last row only when no cell in it has content. */
  private removeLastRowIfEmpty(gridEl: HTMLElement): boolean {
    return this.host.runTransactedStructuralOp(() => {
      const rowCount = this.host.grid.getRowCount(gridEl);

      if (rowCount <= 1 || !isRowEmpty(gridEl, rowCount - 1)) {
        return false;
      }

      const hadMerges = this.host.model.hasMerges();
      const { blocksToDelete } = this.host.model.deleteRow(rowCount - 1);

      this.host.cellBlocks?.deleteBlocks(blocksToDelete, false);
      this.applyStructuralDom(hadMerges, () => this.host.grid.deleteRow(gridEl, rowCount - 1));

      return true;
    });
  }

  /**
   * {@link addColumnAtEnd} `count` times in one pass, when nothing is merged
   * and the grid is in px mode; otherwise column by column.
   * @param populate - give the new cells their blocks now; false leaves that to the caller
   */
  private addColumnsAtEnd(gridEl: HTMLElement, count: number, populate: boolean): void {
    const colWidths = this.host.model.colWidths ?? readPixelWidths(gridEl);

    if (this.host.model.hasMerges() || !this.host.grid.canAppendColumnsPx(gridEl, colWidths)) {
      Array.from({ length: count }).forEach(() => this.addColumnAtEnd(gridEl, populate));

      return;
    }

    this.host.runTransactedStructuralOp(() => {
      const widths = [...colWidths];
      const added = Array.from({ length: count }, () => {
        const width = this.newColumnWidth(widths);

        this.host.model.addColumn(undefined, width);
        widths.push(width);

        return width;
      });

      this.host.model.setColWidths(widths);
      this.host.grid.appendColumns(gridEl, colWidths, added);
      applyPixelWidths(gridEl, widths);
      if (populate) {
        populateNewCells(gridEl, this.host.cellBlocks);
      }
      updateHeadingColumnStyles(this.host.gridElement, this.host.model.withHeadingColumn);
    });
  }

  /** Notion adds an ordinary column at the end, as wide as the table's columns. */
  private newColumnWidth(colWidths: number[]): number {
    return this.host.model.initialColWidth ?? computeAvgWidth(colWidths);
  }

  private addColumnAtEnd(gridEl: HTMLElement, populate = true): void {
    this.host.runTransactedStructuralOp(() => {
      const colWidths = this.host.model.colWidths ?? readPixelWidths(gridEl);
      const width = this.newColumnWidth(colWidths);

      const newWidths = [...colWidths, width];

      const hadMergesForCol = this.host.model.hasMerges();

      this.host.model.addColumn(undefined, width);
      this.host.model.setColWidths(newWidths);
      this.applyStructuralDom(hadMergesForCol, () => this.host.grid.addColumn(gridEl, undefined, colWidths, width));
      applyPixelWidths(gridEl, newWidths);
      if (populate) {
        populateNewCells(gridEl, this.host.cellBlocks);
      }
      updateHeadingColumnStyles(this.host.gridElement, this.host.model.withHeadingColumn);
    });
  }

  /** Removes the last column only when no cell in it has content. */
  private removeLastColumnIfEmpty(gridEl: HTMLElement): boolean {
    return this.host.runTransactedStructuralOp(() => {
      const colCount = this.host.grid.getColumnCount(gridEl);

      if (colCount <= 1 || !isColumnEmpty(gridEl, colCount - 1)) {
        return false;
      }

      // model.deleteColumn() already removes the width internally,
      // so no additional syncColWidthsAfterDeleteColumn is needed.
      const hadMerges = this.host.model.hasMerges();
      const { blocksToDelete } = this.host.model.deleteColumn(colCount - 1);

      this.host.cellBlocks?.deleteBlocks(blocksToDelete, false);
      this.applyStructuralDom(hadMerges, () => this.host.grid.deleteColumn(gridEl, colCount - 1));

      const updatedWidths = this.host.model.colWidths;

      if (updatedWidths) {
        applyPixelWidths(gridEl, updatedWidths);
      }


      return true;
    });
  }

  /**
   * The smallest size that keeps every filled cell: empty rows and columns at
   * the end can go, the rest cannot. Never below one row and one column.
   */
  public minSize(gridEl: HTMLElement): { rows: number; cols: number } {
    const { rows, cols } = this.host.model;
    const emptyRows = Array.from({ length: rows - 1 }, (_, i) => rows - 1 - i).findIndex(r => !isRowEmpty(gridEl, r));
    const emptyCols = Array.from({ length: cols - 1 }, (_, i) => cols - 1 - i).findIndex(c => !isColumnEmpty(gridEl, c));

    return {
      rows: emptyRows === -1 ? 1 : rows - emptyRows,
      cols: emptyCols === -1 ? 1 : cols - emptyCols,
    };
  }

  /**
   * Grows or shrinks the table at its end to `rows` x `cols`, as one undo step.
   * Shrinking stops at the first row or column that has content.
   */
  public setSize(gridEl: HTMLElement, rows: number, cols: number): void {
    const startCols = this.host.model.cols;

    this.openDragTransaction();
    this.resize?.destroy();
    this.resize = null;
    this.rowColControls?.hideAllGrips();

    const step = (more: () => boolean, fewer: () => boolean, current: () => number, target: number): void => {
      Array.from({ length: Math.abs(target - current()) }).every(() => (current() < target ? more() : fewer()));
    };

    const startRows = this.host.model.rows;

    // Growth is one pass: one reindex, and new cells filled together at the end.
    if (rows > startRows) {
      this.addRowsAtEnd(gridEl, rows - startRows, false);
    }
    step(() => false, () => this.removeLastRowIfEmpty(gridEl), () => this.host.model.rows, rows);
    if (cols > startCols) {
      this.addColumnsAtEnd(gridEl, cols - startCols, false);
    }
    step(() => false, () => this.removeLastColumnIfEmpty(gridEl), () => this.host.model.cols, cols);
    if (rows > startRows || cols > startCols) {
      this.host.runTransactedStructuralOp(() => populateNewCells(gridEl, this.host.cellBlocks));
    }

    // Once, not per column: each scroll lays out the whole table.
    if (this.host.model.cols > startCols && this.host.scrollContainer) {
      scrollToInlineEnd(this.host.scrollContainer);
    }

    this.initResize(gridEl);
    this.rowColControls?.refresh();
    this.addControls?.syncRowButtonWidth();
    this.closeDragTransaction();
  }

  private initAddControls(gridEl: HTMLElement): void {
    this.addControls?.destroy();

    if (!this.host.element) {
      return;
    }

    const dragState = { addedCols: 0 };

    this.addControls = new TableAddControls({
      wrapper: this.host.element,
      grid: gridEl,
      i18n: this.host.api.i18n,
      getTableSize: () => ({
        rows: this.host.model.rows,
        cols: this.host.model.cols,
      }),
      getNewColumnWidth: () => this.newColumnWidth(this.host.model.colWidths ?? readPixelWidths(gridEl)),
      onAddRow: () => {
        this.host.runTransactedStructuralOp(() => {
          const hadMerges = this.host.model.hasMerges();

          this.host.model.addRow();
          this.applyStructuralDom(hadMerges, () => this.host.grid.addRow(gridEl));
          populateNewCells(gridEl, this.host.cellBlocks);
          updateHeadingStyles(this.host.gridElement, this.host.model.withHeadings);
          updateHeadingColumnStyles(this.host.gridElement, this.host.model.withHeadingColumn);
          this.initResize(gridEl);
          this.addControls?.syncRowButtonWidth();
          this.rowColControls?.refresh();
        });
      },
      onAddColumn: () => {
        this.host.runTransactedStructuralOp(() => {
          const colWidths = this.host.model.colWidths ?? readPixelWidths(gridEl);
          const width = this.newColumnWidth(colWidths);

          const hadMerges = this.host.model.hasMerges();

          // Widths go into the model first: a rebuild reads <col>s from it.
          this.host.model.addColumn(undefined, width);
          this.host.model.setColWidths([...colWidths, width]);
          this.applyStructuralDom(hadMerges, () => this.host.grid.addColumn(gridEl, undefined, colWidths, width));
          populateNewCells(gridEl, this.host.cellBlocks);
          updateHeadingColumnStyles(this.host.gridElement, this.host.model.withHeadingColumn);
          this.initResize(gridEl);
          this.rowColControls?.refresh();

          if (this.host.scrollContainer) {
            scrollToInlineEnd(this.host.scrollContainer);
          }

          this.addControls?.syncRowButtonWidth();
        });
      },
      onDragStart: () => {
        // Same reason as the corner drag: without an open group each added row
        // or column becomes its own undo entry.
        this.openDragTransaction();

        // Torn down, as in the corner drag: a removed column's handle would hold
        // the scroll width, and rebuilding every handle per column made each
        // step cost more the wider the table. onDragEnd rebuilds them.
        this.resize?.destroy();
        this.resize = null;
        this.rowColControls?.hideAllGrips();
        this.rowColControls?.setGripsDisplay(false);
      },
      onDragAddRow: () => {
        this.addRowAtEnd(gridEl);

        return true;
      },
      onDragRemoveRow: () => this.removeLastRowIfEmpty(gridEl),
      onDragAddCol: () => {
        this.addColumnAtEnd(gridEl);

        if (this.host.scrollContainer) {
          scrollToInlineEnd(this.host.scrollContainer);
        }
        dragState.addedCols++;

        return true;
      },
      onDragRemoveCol: () => {
        const removed = this.removeLastColumnIfEmpty(gridEl);

        if (removed) {
          dragState.addedCols--;
        }

        return removed;
      },
      onDragEnd: () => {
        this.initResize(gridEl);
        this.rowColControls?.refresh();

        if (this.host.scrollContainer) {
          if (dragState.addedCols > 0) {
            scrollToInlineEnd(this.host.scrollContainer);
          } else {
            this.host.scrollContainer.scrollLeft = 0;
          }
        }

        this.addControls?.syncRowButtonWidth();
        dragState.addedCols = 0;
        this.closeDragTransaction();
      },
    });

    // If the scroll container already exists (pixel-mode table loaded from data),
    // attach the scroll listener now. For percent-mode tables the listener is
    // attached later inside ensureScrollContainer() when the first column is added.
    if (this.host.scrollContainer) {
      this.addControls.attachScrollContainer(this.host.scrollContainer);
    }
  }

  private initCornerDrag(gridEl: HTMLElement): void {
    this.cornerDrag?.destroy();

    if (!this.host.element) {
      return;
    }

    this.cornerDrag = new TableCornerDrag({
      wrapper: this.host.element,
      gridEl,
      i18n: this.host.api.i18n,
      onAddRow: () => {
        this.host.runStructuralOp(() => {
          const hadMerges = this.host.model.hasMerges();

          this.host.model.addRow();
          this.applyStructuralDom(hadMerges, () => this.host.grid.addRow(gridEl));
          populateNewCells(gridEl, this.host.cellBlocks);
          updateHeadingStyles(this.host.gridElement, this.host.model.withHeadings);
          updateHeadingColumnStyles(this.host.gridElement, this.host.model.withHeadingColumn);
        });
      },
      onAddColumn: () => {
        this.host.runStructuralOp(() => {
          const colWidths = this.host.model.colWidths ?? readPixelWidths(gridEl);
          /*
           * Notion's corner drag lays down ordinary columns, so this gesture uses
           * the table's own column width rather than the `initialColWidth / 2`
           * the insert-column paths use — at half width the table needed two
           * columns' worth of travel to advance one column.
           */
          const width = this.host.model.initialColWidth ?? computeAvgWidth(colWidths);
          const newWidths = [...colWidths, width];

          const hadMerges = this.host.model.hasMerges();

          this.host.model.addColumn(undefined, width);
          this.host.model.setColWidths(newWidths);
          this.applyStructuralDom(hadMerges, () => this.host.grid.addColumn(gridEl, undefined, colWidths, width));
          applyPixelWidths(gridEl, newWidths);
          enableScrollOverflow(this.host.ensureScrollContainer());
          populateNewCells(gridEl, this.host.cellBlocks);
          updateHeadingColumnStyles(this.host.gridElement, this.host.model.withHeadingColumn);
          // Refresh the overflow haze so the right-edge scroll affordance
          // appears immediately when the new column overflows the container.
          this.syncScrollHints();
        });
      },
      onRemoveLastRow: () => {
        this.host.runStructuralOp(() => {
          const rowCount = this.host.grid.getRowCount(gridEl);

          if (rowCount <= 1) {
            return;
          }

          const hadMerges = this.host.model.hasMerges();
          const { blocksToDelete } = this.host.model.deleteRow(rowCount - 1);

          this.host.cellBlocks?.deleteBlocks(blocksToDelete, false);
          this.applyStructuralDom(hadMerges, () => this.host.grid.deleteRow(gridEl, rowCount - 1));
        });
      },
      onRemoveLastColumn: () => {
        this.host.runStructuralOp(() => {
          const colCount = this.host.grid.getColumnCount(gridEl);

          if (colCount <= 1) {
            return;
          }

          const hadMerges = this.host.model.hasMerges();
          const { blocksToDelete } = this.host.model.deleteColumn(colCount - 1);

          this.host.cellBlocks?.deleteBlocks(blocksToDelete, false);
          this.applyStructuralDom(hadMerges, () => this.host.grid.deleteColumn(gridEl, colCount - 1));

          const updatedWidths = this.host.model.colWidths;

          if (updatedWidths) {
            applyPixelWidths(gridEl, updatedWidths);
          }
        });
      },
      onDragStart: () => {
        // One gesture, one undo entry. Without this each added row is its own
        // stack item: block operations call stopCapturing() per operation and
        // the Yjs captureTimeout does not merge them.
        this.openDragTransaction();

        /*
         * Take the column-resize handles out of layout, not just disable them:
         * they are absolutely positioned per column, so the handles of columns
         * the drag removes would hold the scroll area at the old width.
         * onDragEnd rebuilds them for the final columns.
         */
        this.resize?.destroy();
        this.resize = null;
        this.rowColControls?.hideAllGrips();
        this.rowColControls?.setGripsDisplay(false);
        // The add bars stay: as in Notion, the one the pointer is on shows mid-drag.
        this.addControls?.setCornerDragging(true);
      },
      onDragEnd: () => {
        this.addControls?.setCornerDragging(false);
        this.initResize(gridEl);
        this.rowColControls?.refresh();
        this.addControls?.syncRowButtonWidth();
        this.cornerDrag?.syncPosition();
        this.closeDragTransaction();
      },
      getTableSize: () => {
        return { rows: this.host.model.rows, cols: this.host.model.cols };
      },
      /*
       * The drag shrinks the grid but never carries away typed content: the
       * inward walk stops at the first trailing row or column that holds any.
       * The gesture overshoots on its own — held at the container edge the
       * auto-scroll keeps growing the table with no pointer travel — so pulling
       * back is routine and must not cost cells. Emptying the trailing row or
       * column re-arms the walk. Same gate as the +/- bar drag. Floor is 1x1.
       */
      canRemoveLastRow: () => {
        return this.host.model.rows > 1 && isRowEmpty(gridEl, this.host.model.rows - 1);
      },
      canRemoveLastColumn: () => {
        return this.host.model.cols > 1 && isColumnEmpty(gridEl, this.host.model.cols - 1);
      },
      onClickAdd: () => {
        this.host.runTransactedStructuralOp(() => {
          // Add row
          const hadMerges = this.host.model.hasMerges();

          this.host.model.addRow();
          this.applyStructuralDom(hadMerges, () => this.host.grid.addRow(gridEl));
          populateNewCells(gridEl, this.host.cellBlocks);
          updateHeadingStyles(this.host.gridElement, this.host.model.withHeadings);
          updateHeadingColumnStyles(this.host.gridElement, this.host.model.withHeadingColumn);

          // Add column
          const colWidths = this.host.model.colWidths ?? readPixelWidths(gridEl);
          const width = this.newColumnWidth(colWidths);
          const newWidths = [...colWidths, width];

          const hadMergesForCol = this.host.model.hasMerges();

          this.host.model.addColumn(undefined, width);
          this.host.model.setColWidths(newWidths);
          this.applyStructuralDom(hadMergesForCol, () => this.host.grid.addColumn(gridEl, undefined, colWidths, width));
          applyPixelWidths(gridEl, newWidths);
          populateNewCells(gridEl, this.host.cellBlocks);
          updateHeadingColumnStyles(this.host.gridElement, this.host.model.withHeadingColumn);

          // Refresh subsystems
          this.initResize(gridEl);
          this.rowColControls?.refresh();
          this.addControls?.syncRowButtonWidth();
        });
      },
    });

    if (this.host.scrollContainer) {
      this.cornerDrag.attachScrollContainer(this.host.scrollContainer);
    }

  }

  /** Notion's row or column selected by a drop shows no cell menu pill: its grip is the menu. */
  private selectCarried(type: 'row' | 'col', index: number): void {
    if (type === 'row') {
      this.cellSelection?.selectRow(index, { pill: false });
    } else {
      this.cellSelection?.selectColumn(index, { pill: false });
    }
  }

  private initRowColControls(gridEl: HTMLElement): void {
    this.rowColControls?.destroy();

    if (!this.host.element) {
      return;
    }

    const drag: { carried: { type: 'row' | 'col'; index: number } | null } = { carried: null };

    this.rowColControls = new TableRowColControls({
      grid: gridEl,
      overlay: this.host.gripOverlay ?? undefined,
      scrollContainer: this.host.scrollContainer ?? undefined,
      getColumnCount: () => this.host.grid.getColumnCount(gridEl),
      getRowCount: () => this.host.grid.getRowCount(gridEl),
      isHeadingRow: () => this.host.model.withHeadings,
      isHeadingColumn: () => this.host.model.withHeadingColumn,
      i18n: this.host.api.i18n,
      // Per-index merge guards, not a table-wide bail: a row/column clear of
      // every merge stays draggable on a merged table, and one that a merge
      // locks gets a disabled affordance instead of a silent snap-back.
      canDrag: (type, index) => (
        type === 'row'
          ? this.host.model.isRowMovable(index)
          : this.host.model.isColumnMovable(index)
      ),
      canDrop: (type, fromIndex, toIndex) => (
        type === 'row'
          ? this.host.model.canMoveRow(fromIndex, toIndex)
          : this.host.model.canMoveColumn(fromIndex, toIndex)
      ),
      onAction: (action: RowColAction) => this.handleRowColAction(gridEl, action, drag.carried !== null),
      onClearContents: (type, index, count) => this.clearRangeContents(type, index, count),
      onColorChange: (type, index, color, mode, count) => this.colorRange(type, index, color, mode, count),
      onDragStateChange: (isDragging: boolean, dragType: 'row' | 'col' | null, dragIndex: number) => {
        if (this.resize) {
          this.resize.enabled = !isDragging;
        }

        this.addControls?.setDisplay(!isDragging);
        this.cornerDrag?.setDisplay(!isDragging);

        if (!isDragging) {
          // A drop that moved nothing leaves the carried row selected, like a moved one.
          if (drag.carried !== null && !this.cellSelection?.getSelectedRange()) {
            this.selectCarried(drag.carried.type, drag.carried.index);
          }
          drag.carried = null;

          return;
        }

        // The source row is hidden while carried and the ghost wears the blue
        // frame, so a selection box there would frame an empty gap.
        this.cellSelection?.clearActiveSelection();
        drag.carried = dragType === null ? null : { type: dragType, index: dragIndex };
      },
      onGripClick: (type, index) => {
        if (type === 'row') {
          this.cellSelection?.selectRow(index);
        } else {
          this.cellSelection?.selectColumn(index);
        }
      },
      onGripPopoverClose: () => this.handleGripPopoverClose(),
    });
  }

  /**
   * The grip popover closed. Re-highlight the row/column an action just
   * created/moved, if there is one.
   *
   * It must NOT clear the cell selection. The grip popover closes for reasons
   * that are not "the user dismissed the row": the PopoverRegistry's mutual
   * exclusion hides it whenever ANY other root popover opens — including the
   * selection pill's own menu, the only surface that used to carry row/column
   * Color. Clearing here destroyed the pill (and its popover) mid-show, which is
   * why Color was unreachable from a grip at all. Dropping the selection on a
   * real outside click is already owned by TableCellSelection's own
   * document-pointerdown handler, which correctly ignores clicks on the pill and
   * inside open popovers.
   */
  private handleGripPopoverClose(): void {
    if (!this.pendingHighlight) {
      return;
    }

    const { type, index } = this.pendingHighlight;

    this.pendingHighlight = null;

    // Lock the grip synchronously so the unlock listener is registered
    // before any external click can race with a deferred RAF
    this.rowColControls?.setActiveGrip(type, index);

    // Wait for layout so newly inserted cells have dimensions
    requestAnimationFrame(() => {
      if (type === 'row') {
        this.cellSelection?.selectRow(index);
      } else {
        this.cellSelection?.selectColumn(index);
      }
    });
  }

  /**
   * Every real <td> of `count` rows/columns from `index`, in order. Merge-covered
   * coordinates have no <td> at all, so they simply do not appear (and a merge
   * origin appears once).
   */
  private rangeCells(gridEl: HTMLElement, type: 'row' | 'col', index: number, count = 1): HTMLElement[] {
    const length = type === 'row'
      ? this.host.grid.getColumnCount(gridEl)
      : this.host.grid.getRowCount(gridEl);

    return Array.from({ length: count }, (_, offset) => index + offset).flatMap(line => (
      Array.from({ length }, (_, i) => (
        type === 'row' ? this.cellAt(gridEl, line, i) : this.cellAt(gridEl, i, line)
      )).filter((cell): cell is HTMLElement => cell !== null)
    ));
  }

  /**
   * The <td> at a LOGICAL coordinate, or null when the coordinate is covered by
   * a merge. Deliberately not TableGrid.getCell: that falls back to a physical
   * index lookup, which resolves a covered coordinate to the wrong cell.
   */
  private cellAt(gridEl: HTMLElement, row: number, col: number): HTMLElement | null {
    const cells = gridEl.querySelectorAll<HTMLElement>(`[${CELL_ROW_ATTR}="${row}"][${CELL_COL_ATTR}="${col}"]`);

    return Array.from(cells).find(cell => cell.closest('table') === gridEl) ?? null;
  }

  /**
   * The caret goes to the end of the cell's last shown line. A closed toggle's
   * children are in the DOM but hidden: a caret there types into nothing.
   */
  private caretToCellEnd(cell: HTMLElement): void {
    const holders = Array.from(cell.querySelectorAll<HTMLElement>(`[${CELL_BLOCKS_ATTR}] [data-blok-id]`));
    const shown = holders.filter(holder => !isHiddenInCell(holder, cell));
    const id = shown[shown.length - 1]?.getAttribute('data-blok-id');

    if (id) {
      this.host.api.caret.setToBlock(id, 'end');
    }
  }

  /**
   * Merge and split rebuild the tbody, and the menu that held focus is gone
   * too, so the caret must be put back by hand.
   */
  private focusCellAfterMenuAction(row: number, col: number): void {
    const gridEl = this.host.gridElement;
    const cell = gridEl === null ? null : this.cellAt(gridEl, row, col);

    if (cell !== null) {
      this.host.cellBlocks?.focusClearedCell(cell);
    }
  }

  /**
   * Copy a row/column's content and formatting into the freshly inserted empty
   * row/column beside it.
   *
   * The blocks are DEEP-copied — each cell's payload is re-inserted through the
   * blocks API, so the copy owns brand-new block ids and its own data objects.
   * Aliasing the source block ids would put one block in two cells, and editing
   * either would silently rewrite the other.
   *
   * Merges are NOT copied: a coordinate covered by a merge has no cell on either
   * side and is skipped, leaving the duplicate flat rather than inventing spans
   * the model never sanctioned.
   */
  private duplicateRangeContent(
    gridEl: HTMLElement,
    type: 'row' | 'col',
    sourceIndex: number,
    targetIndex: number,
  ): void {
    const count = type === 'row'
      ? this.host.grid.getColumnCount(gridEl)
      : this.host.grid.getRowCount(gridEl);

    Array.from({ length: count }, (_, i) => i).forEach((i) => {
      const source = type === 'row' ? { row: sourceIndex, col: i } : { row: i, col: sourceIndex };
      const target = type === 'row' ? { row: targetIndex, col: i } : { row: i, col: targetIndex };

      const sourceCell = this.cellAt(gridEl, source.row, source.col);
      const targetCell = this.cellAt(gridEl, target.row, target.col);

      if (!sourceCell || !targetCell || sourceCell === targetCell) {
        return;
      }

      this.pasteCellPayload(targetCell, { blocks: this.readCellBlocks(sourceCell) });
      this.host.model.setCellBlocks(
        target.row,
        target.col,
        this.host.cellBlocks?.getBlockIdsFromCells([targetCell]) ?? [],
      );

      const color = this.host.model.getCellColor(source.row, source.col);
      const textColor = this.host.model.getCellTextColor(source.row, source.col);
      const placement = this.host.model.getCellPlacement(source.row, source.col);

      this.host.model.setCellColor(target.row, target.col, color);
      this.host.model.setCellTextColor(target.row, target.col, textColor);
      targetCell.style.backgroundColor = color ?? '';
      targetCell.style.color = cellTextColor(textColor, color);

      this.host.model.setCellPlacement(target.row, target.col, placement);

      const blocksContainer = targetCell.querySelector<HTMLElement>(`[${CELL_BLOCKS_ATTR}]`);

      if (blocksContainer) {
        if (placement === undefined) {
          blocksContainer.removeAttribute('data-blok-cell-placement');
        } else {
          blocksContainer.setAttribute('data-blok-cell-placement', placement);
        }
      }
    });
  }

  /**
   * Clear the contents of a whole row/column from the grip menu.
   */
  private clearRangeContents(type: 'row' | 'col', index: number, count: number): void {
    const gridEl = this.host.gridElement;

    if (!gridEl || this.host.readOnly) {
      return;
    }

    this.clearCellsContent(this.rangeCells(gridEl, type, index, count));
  }

  /**
   * Paint a whole row/column from the grip menu's color submenu.
   */
  private colorRange(type: 'row' | 'col', index: number, color: string | null, mode: CellColorMode, count: number): void {
    const gridEl = this.host.gridElement;

    if (!gridEl || this.host.readOnly) {
      return;
    }

    this.handleCellColorChange(this.rangeCells(gridEl, type, index, count), color, mode);
  }

  /**
   * Wipe the CONTENT of the given cells — and only the content.
   *
   * Colors and placement are formatting, not content: Notion's "Clear contents"
   * leaves them in place, and so does this. (There is no "clear formatting"
   * action; if one is ever added it must be its own explicitly-named operation.)
   * @param cells - the cells to empty
   * @param focus - put the caret in the first cell; a cell-range Delete keeps the range instead (Notion U162)
   */
  private clearCellsContent(cells: HTMLElement[], focus = true): void {
    const cellBlocks = this.host.cellBlocks;

    if (!cellBlocks || cells.length === 0) {
      return;
    }

    // The range stays selected after a Delete, so a second Delete would swap empty
    // paragraphs for new ones: a step that changes nothing, and a dead undo press.
    if (!focus && this.cellsAlreadyEmpty(cellBlocks.getBlockIdsFromCells(cells), cells.length)) {
      return;
    }

    // Keep the caret inside the table after clearing. cells[0] is the
    // top-left cell of the selection (collected row-major).
    const anchorCell = cells[0];

    // ONLY the blocks are deleted. The cell-blocks mutation handler re-syncs the
    // model and re-seeds every emptied cell with a fresh empty block; emptying
    // the model's cell entries here would leave that handler with nothing to
    // repair and the non-anchor cells with no editable at all.
    this.host.runTransactedStructuralOp(() => {
      cellBlocks.deleteBlocks(cellBlocks.getBlockIdsFromCells(cells), focus);
    });

    if (focus) {
      cellBlocks.focusClearedCell(anchorCell);

      return;
    }

    const grid = this.host.gridElement;
    const active = document.activeElement;
    const selection = window.getSelection();
    const anchor = selection?.anchorNode ?? null;

    if (active instanceof HTMLElement && grid?.contains(active) === true) {
      active.blur();
    }
    // The deleted cell block may have held the caret, so a detached anchor counts as ours.
    if (anchor !== null && (grid?.contains(anchor) === true || !anchor.isConnected)) {
      selection?.removeAllRanges();
    }
  }

  /**
   * Each cell holds just the empty paragraph a clear leaves behind.
   * @param ids - the cells' block ids
   * @param cellCount - how many cells there are
   */
  private cellsAlreadyEmpty(ids: string[], cellCount: number): boolean {
    return ids.length === cellCount && ids.every((id) => {
      const block = this.host.api.blocks.getById(id);

      return block?.name === 'paragraph' && block.isEmpty;
    });
  }

  /**
   * @param fromDrop - the action is a row or column drag's drop
   */
  private handleRowColAction(gridEl: HTMLElement, action: RowColAction, fromDrop = false): void {
    const generationAtStart = this.host.setDataGeneration;

    this.host.runTransactedStructuralOp(() => {
      if (generationAtStart !== this.host.setDataGeneration || this.host.gridElement !== gridEl) {
        return;
      }

      // Capture colWidths BEFORE the model mutation so the action handler
      // receives pre-mutation widths. Model methods (addColumn, deleteColumn,
      // moveColumn) update colWidths internally, and the handler functions
      // (syncColWidthsAfterMove, syncColWidthsAfterDeleteColumn, computeInsertColumnWidths)
      // also transform widths — passing post-mutation widths would double-apply
      // the transformation.
      const colWidthsBeforeMutation = this.host.model.colWidths;
      // Capture BEFORE the model mutation: deleting a merge-origin row/column
      // can remove the last merge, so a post-mutation read would miss that the
      // delete straddled a merge and the DOM needs a full rebuild.
      const hasMergesBeforeMutation = this.host.model.hasMerges();
      // Same reason: the model's own move guard is consulted pre-mutation so
      // the DOM half and the model half can never disagree about whether the
      // move happened.
      const moveAllowedBeforeMutation = this.isMoveAllowed(action);

      // Sync model structural operation before DOM changes
      const { blocksToDelete } = this.syncModelForAction(action);

      const result = executeRowColAction(
        gridEl,
        action,
        {
          grid: this.host.grid,
          data: {
            colWidths: colWidthsBeforeMutation,
            withHeadings: this.host.model.withHeadings,
            withHeadingColumn: this.host.model.withHeadingColumn,
            initialColWidth: this.host.model.initialColWidth,
            hasMerges: hasMergesBeforeMutation,
            moveAllowed: moveAllowedBeforeMutation,
          },
          cellBlocks: this.host.cellBlocks,
          blocksToDelete,
          rebuildTableBody: () => this.host.rebuildTableBody(),
        },
      );

      if (generationAtStart !== this.host.setDataGeneration || this.host.gridElement !== gridEl) {
        return;
      }

      this.host.model.setColWidths(result.colWidths);
      this.host.model.setWithHeadings(result.withHeadings);
      this.host.model.setWithHeadingColumn(result.withHeadingColumn);
      this.pendingHighlight = result.pendingHighlight;

      updateHeadingStyles(this.host.gridElement, this.host.model.withHeadings);
      updateHeadingColumnStyles(this.host.gridElement, this.host.model.withHeadingColumn);
      this.initResize(gridEl);
      this.addControls?.syncRowButtonWidth();

      // Heading toggles don't change grid structure (no rows/columns
      // added/removed/moved), so grips don't need to be recreated.
      // Skipping refresh() keeps the popover's trigger element intact.
      const isHeadingToggle = action.type === 'toggle-heading' || action.type === 'toggle-heading-column';

      if (!isHeadingToggle) {
        this.rowColControls?.refresh();
      }

      if (action.type === 'duplicate-row' || action.type === 'duplicate-col') {
        const count = action.count ?? 1;

        Array.from({ length: count }).forEach((_, i) => {
          this.duplicateRangeContent(gridEl, action.type === 'duplicate-row' ? 'row' : 'col', action.index + i, action.index + count + i);
        });
      }

      if (!result.moveSelection) {
        return;
      }

      // After move operations, select the moved row/column to show where it landed
      const { type: moveType, index: moveIndex } = result.moveSelection;

      if (fromDrop) {
        this.selectCarried(moveType, moveIndex);
      } else if (moveType === 'row') {
        this.cellSelection?.selectRow(moveIndex);
      } else {
        this.cellSelection?.selectColumn(moveIndex);
      }

      this.rowColControls?.setActiveGrip(moveType, moveIndex);
    });
  }

  /**
   * Does the model accept this move? Non-move actions are always "allowed".
   * Read from the PRE-mutation model and handed to the action handler so the
   * DOM half never moves a row/column the model refused (and vice versa).
   */
  private isMoveAllowed(action: RowColAction): boolean {
    if (action.type === 'move-row') {
      return this.host.model.canMoveRow(action.fromIndex, action.toIndex);
    }

    if (action.type === 'move-col') {
      return this.host.model.canMoveColumn(action.fromIndex, action.toIndex);
    }

    return true;
  }

  private syncModelForAction(action: RowColAction): { blocksToDelete?: string[] } {
    switch (action.type) {
      case 'insert-row-above':
        this.host.model.addRow(action.index);
        break;
      case 'insert-row-below':
        this.host.model.addRow(action.index + 1);
        break;
      case 'insert-col-left':
        this.host.model.addColumn(action.index);
        break;
      case 'insert-col-right':
        this.host.model.addColumn(action.index + 1);
        break;
      case 'duplicate-row':
        // The copies start life as empty rows; their content is deep-copied in
        // duplicateRangeContent() once the DOM half has rendered the new cells.
        Array.from({ length: action.count ?? 1 }).forEach(() => {
          this.host.model.addRow(action.index + (action.count ?? 1));
        });
        break;
      case 'duplicate-col':
        Array.from({ length: action.count ?? 1 }).forEach(() => {
          this.host.model.addColumn(action.index + (action.count ?? 1));
        });
        break;
      case 'move-row':
        // The model refuses only the moves that would tear a merge, and the
        // DOM half is gated on the same answer (ActionData.moveAllowed), so a
        // row clear of every merge reorders normally even on a merged grid.
        this.host.model.moveRow(action.fromIndex, action.toIndex);
        break;
      case 'move-col':
        this.host.model.moveColumn(action.fromIndex, action.toIndex);
        break;
      case 'delete-row':
      case 'delete-col':
        return {
          blocksToDelete: Array.from({ length: action.count ?? 1 }).flatMap(() => (
            action.type === 'delete-row'
              ? this.host.model.deleteRow(action.index).blocksToDelete
              : this.host.model.deleteColumn(action.index).blocksToDelete
          )),
        };
      case 'toggle-heading':
      case 'toggle-heading-column':
        // Metadata only — handled after executeRowColAction
        break;
    }

    return {};
  }

  /**
   * Re-create the resize handles after the width MODE changed underneath them
   * (fit-to-page-width drops colWidths, so the resizer must go back to percent
   * mode and stop pinning pixel widths on the next pointerdown).
   */
  /**
   * Re-place every overlay after the table changed width, without a rebuild:
   * moving DOM in the block counts as an edit. Same set as a direction flip.
   */
  public relayout(gridEl: HTMLElement): void {
    if (this.host.model.colWidths === undefined) {
      this.resize?.repositionFor(readPixelWidths(gridEl));
    }
    this.rowColControls?.positionGrips();
    this.addControls?.syncRowButtonWidth();
    this.cornerDrag?.syncPosition();
    this.syncScrollHints();
    this.cellSelection?.reposition();
  }

  public refreshResize(gridEl: HTMLElement): void {
    this.initResize(gridEl);
    this.rowColControls?.positionGrips();
    this.addControls?.syncRowButtonWidth();
  }

  private initResize(gridEl: HTMLElement): void {
    this.resize?.destroy();

    const isPercentMode = this.host.model.colWidths === undefined;
    const widths = this.host.model.colWidths ?? readPixelWidths(gridEl);

    if (!isPercentMode) {
      enableScrollOverflow(this.host.ensureScrollContainer());
    }

    this.resize = new TableResize(
      gridEl,
      widths,
      (newWidths: number[]) => {
        this.host.model.setColWidths(newWidths);
        enableScrollOverflow(this.host.ensureScrollContainer());
        this.rowColControls?.positionGrips();
        this.addControls?.syncRowButtonWidth();
        this.syncScrollHints();
      },
      // Notion keeps the grips during a column resize. The rows' ResizeObserver re-places them.
      undefined,
      () => {
        this.addControls?.syncRowButtonWidth();
        this.syncScrollHints();
      },
      isPercentMode,
      () => {
        this.host.fitToPageWidth();
      },
    );

    // Every structural grow path (grip insert-col, +button drag, corner drag,
    // paste-grow) funnels through initResize. Refresh the overflow haze here so
    // the right-edge scroll affordance is always correct after the table grows,
    // instead of spot-patching each call site (and missing some).
    this.syncScrollHints();
  }

  /**
   * Clipboard payload for the selected cells, or null when nothing is copied.
   * Heading flags travel only when the range holds the heading row/column.
   */
  private buildCellClipboardPayload(cells: HTMLElement[]): TableCellsClipboard | null {
    // Copy reads preservedData before save; leave that live object untouched.
    const entries = this.collectCellBlockData(cells).map(entry => ({
      ...entry,
      blocks: entry.blocks.map(withPlainPageReferences),
    }));

    if (entries.length === 0) {
      return null;
    }

    const payload = serializeCellsToClipboard(entries);
    const hasRowZero = entries.some(entry => entry.row === 0);
    const hasColZero = entries.some(entry => entry.col === 0);

    if (this.host.model.withHeadings && hasRowZero) {
      payload.withHeadings = true;
    }

    if (this.host.model.withHeadingColumn && hasColZero) {
      payload.withHeadingColumn = true;
    }

    const minCol = Math.min(...entries.map(entry => entry.col));
    const colWidths = this.host.model.colWidths?.slice(minCol, minCol + payload.cols);

    if (colWidths?.length === payload.cols) {
      payload.colWidths = colWidths;
    }

    return payload;
  }

  private handleCellCopy(cells: HTMLElement[], clipboardData: DataTransfer): void {
    const payload = this.buildCellClipboardPayload(cells);

    if (payload === null) {
      return;
    }

    clipboardData.setData('text/html', buildClipboardHtml(payload, getElementDirection(this.host.gridElement)));
    clipboardData.setData('text/plain', buildClipboardPlainText(payload));
  }

  /**
   * Toggle an inline mark across every block of every selected cell.
   *
   * The cross-cell drag deliberately destroys the native Selection (a Range
   * cannot span cells), so the core inline-format path has nothing to act on.
   * We therefore apply the mark block-by-block on the blocks' own editables and
   * let each block's mutation observer persist it — all inside ONE transaction,
   * so a single undo reverts the whole rectangle.
   */
  private handleCellFormat(cells: HTMLElement[], mark: CellMark): void {
    const cellBlocks = this.host.cellBlocks;

    if (!cellBlocks || this.host.readOnly) {
      return;
    }

    const targets = cellBlocks
      .getBlockIdsFromCells(cells)
      .map(id => this.host.api.blocks.getById(id))
      .filter((block): block is BlockAPI => block !== null && block !== undefined)
      .map(block => ({
        block,
        input: block.holder.querySelector<HTMLElement>('[contenteditable="true"]:not([data-blok-mutation-free])'),
      }))
      .filter((target): target is { block: BlockAPI; input: HTMLElement } =>
        target.input !== null && (target.input.textContent ?? '').trim() !== '');

    if (targets.length === 0) {
      return;
    }

    const tags = MARK_TAGS[mark];
    /**
     * Notion-style toggle: only remove the mark when EVERY cell already carries
     * it. A mixed rectangle gets marked, it does not get unmarked.
     */
    const shouldRemove = targets.every(({ input }) => isFullyMarked(input, tags));

    this.host.runTransactedStructuralOp(() => {
      targets.forEach((target) => {
        const editable = target.input;

        editable.innerHTML = shouldRemove ? unwrapMark(editable, tags) : wrapMark(editable, tags);
        target.block.dispatchChange();
      });
    });
  }

  /**
   * Fill the rectangle from its leftmost column (right) or its top row (down),
   * as one undo step. Merge-covered coordinates have no cell and are skipped.
   */
  private handleCellFill(range: SelectionRange, direction: FillDirection): void {
    const gridEl = this.host.gridElement;

    if (!gridEl || this.host.readOnly) {
      return;
    }

    const rows = Array.from({ length: range.maxRow - range.minRow + 1 }, (_, i) => range.minRow + i);
    const cols = Array.from({ length: range.maxCol - range.minCol + 1 }, (_, i) => range.minCol + i);

    this.host.runTransactedStructuralOp(() => {
      rows.forEach(row => {
        cols.forEach(col => {
          const isSourceCell = direction === 'right' ? col === range.minCol : row === range.minRow;

          if (isSourceCell) {
            return;
          }

          const [sourceRow, sourceCol] = direction === 'right' ? [row, range.minCol] : [range.minRow, col];
          // A covered source copies the merged cell shown there. A covered
          // target has no <td> (getCell returns null) and is skipped.
          const [originRow, originCol] = this.host.model.getMergeOrigin(sourceRow, sourceCol) ?? [sourceRow, sourceCol];
          const sourceCell = this.host.grid.getCell(gridEl, originRow, originCol);
          const targetCell = this.host.grid.getCell(gridEl, row, col);

          if (!sourceCell || !targetCell || sourceCell === targetCell) {
            return;
          }

          this.pasteCellPayload(targetCell, { blocks: this.readCellBlocks(sourceCell) });

          this.host.model.setCellBlocks(
            row,
            col,
            this.host.cellBlocks?.getBlockIdsFromCells([targetCell]) ?? [],
          );
        });
      });
    });
  }

  /**
   * Snapshot a cell's blocks as insertable payload data, children nested
   * under their parent. Deep-cloned: preservedData is the live saved object.
   */
  private readCellBlocks(cell: HTMLElement): ClipboardBlockData[] {
    const container = cell.querySelector(`[${CELL_BLOCKS_ATTR}]`);

    return Array.from(container?.children ?? [])
      .map(blockEl => this.host.api.blocks.getById(blockEl.getAttribute('data-blok-id') ?? ''))
      .filter((block): block is BlockAPI => block !== null && block !== undefined)
      // A list item's children sit beside it in the container and travel inside it.
      .filter(block => !this.isNestedUnderCellBlock(block))
      .map(block => structuredClone(toClipboardBlock(this.host.api, block)));
  }

  private handleCellColorChange(cells: HTMLElement[], color: string | null, mode: CellColorMode): void {
    const gridEl = this.host.gridElement;

    if (!gridEl) {
      return;
    }

    this.host.runTransactedStructuralOp(() => {
      for (const cell of cells) {
        const coord = getCellPosition(gridEl, cell);

        if (!coord) {
          continue;
        }

        if (mode === 'backgroundColor') {
          this.host.model.setCellColor(coord.row, coord.col, color ?? undefined);
          cell.style.backgroundColor = color ?? '';
        } else {
          this.host.model.setCellTextColor(coord.row, coord.col, color ?? undefined);
        }

        cell.style.color = cellTextColor(
          this.host.model.getCellTextColor(coord.row, coord.col),
          this.host.model.getCellColor(coord.row, coord.col),
        );
      }
    });
  }

  private handleCellPlacementChange(cells: HTMLElement[], placement: CellPlacement): void {
    const gridEl = this.host.gridElement;

    if (!gridEl) {
      return;
    }

    this.host.runTransactedStructuralOp(() => {
      for (const cell of cells) {
        const coord = getCellPosition(gridEl, cell);

        if (!coord) {
          continue;
        }

        // Top left is the default, saved as no placement at all.
        this.applyCellPlacement(cell, coord.row, coord.col, placement === 'top-left' ? undefined : placement);
      }
    });

    // The placement attribute sits on a mutation-free container, so no DOM
    // record reports this change; dispatchChange is exempt from that scoring.
    this.dispatchTableChange();
  }

  private dispatchTableChange(): void {
    const blockId = this.host.blockId;

    if (blockId !== undefined) {
      this.host.api.blocks.getById(blockId)?.dispatchChange();
    }
  }

  /**
   * Write a cell's 9-way placement to the model and to the rendered container.
   * `undefined` (or the default top-left) clears it.
   */
  private applyCellPlacement(
    cell: HTMLElement,
    row: number,
    col: number,
    placement: CellPlacement | undefined,
  ): void {
    this.host.model.setCellPlacement(row, col, placement);

    const blocksContainer = cell.querySelector<HTMLElement>(`[${CELL_BLOCKS_ATTR}]`);

    if (!blocksContainer) {
      return;
    }

    if (placement === undefined) {
      blocksContainer.removeAttribute('data-blok-cell-placement');
    } else {
      blocksContainer.setAttribute('data-blok-cell-placement', placement);
    }
  }

  /** A child of another cell block: it travels inside that block. */
  private isNestedUnderCellBlock(block: BlockAPI): boolean {
    const tableId = this.host.blockId;

    // Without the table's id every parented block would look nested and be dropped.
    return tableId !== undefined && typeof block.parentId === 'string' && block.parentId !== tableId;
  }

  private collectCellBlockData(
    cells: HTMLElement[],
  ): Array<{
    row: number;
    col: number;
    blocks: ClipboardBlockData[];
    color?: string;
    textColor?: string;
    placement?: CellPlacement;
    colspan?: number;
    rowspan?: number;
  }> {
    const gridEl = this.host.gridElement;

    if (!gridEl) {
      return [];
    }

    return cells.map(cell => {
      const rowIndex = parseInt(cell.getAttribute(CELL_ROW_ATTR) ?? '0', 10);
      const colIndex = parseInt(cell.getAttribute(CELL_COL_ATTR) ?? '0', 10);

      const container = cell.querySelector(`[${CELL_BLOCKS_ATTR}]`);
      const blocks: ClipboardBlockData[] = [];

      if (!container) {
        return { row: rowIndex, col: colIndex, blocks };
      }

      // Nested children travel inside their parent. A list item's sit beside it, so skip by parent.
      Array.from(container.children).forEach(blockEl => {
        const blockId = blockEl.getAttribute('data-blok-id');
        const block = blockId === null ? undefined : this.host.api.blocks.getById(blockId);

        if (block && !this.isNestedUnderCellBlock(block)) {
          blocks.push(toClipboardBlock(this.host.api, block));
        }
      });

      // Read-only legacy cells can render plain text without mounted block holders.
      const text = blocks.length === 0 ? (container.innerHTML ?? '').trim() : '';

      if (blocks.length === 0 && text.length > 0) {
        blocks.push({
          tool: 'paragraph',
          data: { text },
        });
      }

      const color = this.host.model.getCellColor(rowIndex, colIndex);
      const textColor = this.host.model.getCellTextColor(rowIndex, colIndex);
      // The 9-way content placement is part of the cell, not of its blocks:
      // omitting it here made the clipboard's `placement` field dead on arrival.
      const placement = this.host.model.getCellPlacement(rowIndex, colIndex);
      // Record merge spans so paste can reconstruct the merge instead of
      // flattening it into a grid of real empty cells.
      const span = this.host.model.getCellSpan(rowIndex, colIndex);

      return {
        row: rowIndex,
        col: colIndex,
        blocks,
        ...(color !== undefined ? { color } : {}),
        ...(textColor !== undefined ? { textColor } : {}),
        ...(placement !== undefined ? { placement } : {}),
        ...(span.colspan > 1 ? { colspan: span.colspan } : {}),
        ...(span.rowspan > 1 ? { rowspan: span.rowspan } : {}),
      };
    });
  }

  private initCellSelection(gridEl: HTMLElement): void {
    this.cellSelection?.destroy();

    // Get RectangleSelection from API
    const rectangleSelection = this.host.api.rectangleSelection;

    this.cellSelection = new TableCellSelection({
      grid: gridEl,
      rectangleSelection, // Pass reference
      i18n: this.host.api.i18n,
      isPopoverOpen: () => this.rowColControls?.isPopoverOpen ?? false,
      onPointerDragActiveChange: (active) => {
        this.host.api.blocks.setPointerDragActive?.(active);
      },
      onSelectionActiveChange: (hasSelection, isMultiCell) => {
        // A single-cell caret box is not a range: it exists whenever the caret
        // is anywhere in the table, so gating these on it left column resize,
        // the corner drag and the "+" buttons dead after one click. Only a
        // real multi-cell range can conflict with those pointer gestures.
        if (this.resize) {
          this.resize.enabled = !isMultiCell;
        }
        this.addControls?.setInteractive(!isMultiCell);
        this.cornerDrag?.setInteractive(!isMultiCell);
        // Notion keeps the grips through a range drag: the start cell's pair is pinned,
        // and the hovered cell's pair follows the pointer.
        this.rowColControls?.setGripsDisplay(!hasSelection || isMultiCell);

        // A merged cell pins one grip pair standing for all the rows/cols it covers.
        const caretRange = hasSelection && !isMultiCell ? this.cellSelection?.getSelectedRange() : null;
        const rangeStart = hasSelection && isMultiCell ? this.cellSelection?.getRangeStart() : null;

        if (caretRange) {
          this.rowColControls?.pinCell({
            row: caretRange.minRow,
            col: caretRange.minCol,
            rowSpan: caretRange.maxRow - caretRange.minRow + 1,
            colSpan: caretRange.maxCol - caretRange.minCol + 1,
          });
        } else {
          this.rowColControls?.pinCell(rangeStart ?? null);
        }
      },
      onSelectionRangeChange: () => {
        // Selection finalized — restore grips so hover works normally
        this.rowColControls?.setGripsDisplay(true);
      },
      onClearContent: (cells, options) => {
        this.clearCellsContent(cells, options?.keepRange !== true);
      },
      onCopy: (cells, clipboardData) => {
        this.handleCellCopy(cells, clipboardData);
      },
      onCut: (cells, clipboardData) => {
        this.handleCellCopy(cells, clipboardData);
      },
      onColorChange: (cells, color, mode) => {
        this.handleCellColorChange(cells, color, mode);
      },
      onPlacementChange: (cells, placement) => {
        this.handleCellPlacementChange(cells, placement);
      },
      getCellPlacement: (row, col) => {
        return this.host.model.getCellPlacement(row, col);
      },
      getCellColor: (row, col) => {
        return this.host.model.getCellColor(row, col);
      },
      getCellTextColor: (row, col) => {
        return this.host.model.getCellTextColor(row, col);
      },
      canMergeCells: (range) => {
        return this.host.model.canMergeCells(range);
      },
      onMergeCells: (range) => {
        this.host.runTransactedStructuralOp(() => {
          this.host.model.mergeCells(range);
          this.host.rebuildTableBody();
          // Merging locks the affected rows/columns in place, so the grips must
          // be recreated to pick up their disabled drag affordance.
          this.rowColControls?.refresh();
        });
        this.focusCellAfterMenuAction(range.minRow, range.minCol);
      },
      isMergedCell: (row, col) => {
        return this.host.model.isMergedCell(row, col);
      },
      onSplitCell: (range) => {
        // One transaction, so unmerging several merges is one undo step.
        this.host.runTransactedStructuralOp(() => {
          this.splitMergesInRegion(range.minRow, range.minCol, range.maxRow - range.minRow + 1, range.maxCol - range.minCol + 1);
          // Splitting frees the rows/columns again — refresh so their grips
          // become draggable.
          this.rowColControls?.refresh();
        });
        this.focusCellAfterMenuAction(range.minRow, range.minCol);
      },
      getCellSpan: (row, col) => {
        return this.host.model.getCellSpan(row, col);
      },
      getMergeOrigin: (row, col) => {
        return this.host.model.getMergeOrigin(row, col);
      },
      onFormatCells: (cells, mark) => {
        this.handleCellFormat(cells, mark);
      },
      onSelectTable: () => {
        this.host.selectBlock?.();
      },
      onDeleteRows: (minRow, maxRow) => {
        this.handleRowColAction(gridEl, { type: 'delete-row', index: minRow, count: maxRow - minRow + 1 });
        this.pendingHighlight = null;
        // Notion: the row above is selected next, with no caret. After a frame: the delete puts
        // the caret in a neighbour cell, and a merge rebuild makes a new selection, so read it again.
        requestAnimationFrame(() => this.cellSelection?.selectLadderRows(Math.max(minRow - 1, 0)));
      },
      onCaretToCellEnd: (cell) => {
        this.caretToCellEnd(cell);
      },
      onFillCells: (cells, range, direction) => {
        this.handleCellFill(range, direction);
      },
    });
  }

  private initScrollHaze(): void {
    this.scrollHaze?.destroy();
    this.scrollThumb?.destroy();
    this.scrollThumb = null;

    if (!this.host.element || !this.host.scrollContainer) {
      return;
    }

    // The thumb first: its rail makes the wrapper taller, and the hazes end with the scroller.
    this.scrollThumb = new TableScrollThumb();
    this.scrollThumb.init(this.host.element, this.host.scrollContainer, () => {
      this.addControls?.syncRowButtonWidth();
      this.scrollHaze?.update();
    }, { underAddRow: !this.host.readOnly });
    this.scrollHaze = new TableScrollHaze();
    this.scrollHaze.init(this.host.element, this.host.scrollContainer);
  }

  /** The haze and the thumb both follow how far the table overflows. */
  private syncScrollHints(): void {
    this.scrollThumb?.update();
    this.scrollHaze?.update();
  }

  private initGridPasteListener(gridEl: HTMLElement): void {
    const handler = (e: ClipboardEvent): void => {
      this.handleGridPaste(e, gridEl);
    };

    gridEl.addEventListener('paste', handler);
    this.gridPasteCleanup = () => {
      gridEl.removeEventListener('paste', handler);
    };
  }

  private toolSanitizeConfig(toolName: string): SanitizerConfig | undefined {
    return this.host.api.tools?.getBlockTools().find(tool => tool.name === toolName)?.sanitizeConfig;
  }

  private handleGridPaste(e: ClipboardEvent, gridEl: HTMLElement): void {
    if (this.host.readOnly || !e.clipboardData || e.defaultPrevented) {
      return;
    }

    const html = e.clipboardData.getData('text/html');
    const blokPayload = parseClipboardHtml(html, tool => this.toolSanitizeConfig(tool));

    // A block copy holds whole blocks (a table in a toggle, a table block).
    // Its HTML table is only their rendering, so the editor paste places them.
    if (blokPayload === null && e.clipboardData.getData(BLOK_MIME_TYPE) !== '') {
      return;
    }

    // The html alone of a whole table copy. Its mark is forgeable, but it only
    // picks this placement: the editor paste still cleans the table.
    if (blokPayload === null && html !== '' && parseUntrustedDocument(html).querySelector(`table[${TABLE_HEADINGS_ATTR}]`) !== null) {
      return;
    }

    // Raw clipboard HTML skips the paste module's pre-passes.
    const preprocessed = blokPayload === null && html !== '' ? preprocessPastedHtml(html, { keepTables: true }) : '';
    const externalPayload = blokPayload === null ? parseGenericHtmlTable(preprocessed) : null;
    const plainTextPayload = html === '' ? parsePlainTextGrid(e.clipboardData.getData('text/plain')) : null;
    const payload = blokPayload ?? externalPayload ?? plainTextPayload;

    if (!payload) {
      return;
    }

    /**
     * If the pasted HTML contains multiple tables (e.g. from Google Docs),
     * don't intercept — let the Paste module handle it as a document-level paste
     * so each table becomes a separate block without overwriting existing cells.
     * A table nested in a cell is that cell's content, not a separate table.
     */
    if (
      externalPayload !== null &&
      Array.from(parseUntrustedDocument(preprocessed).querySelectorAll('table'))
        .filter(table => (table.parentElement?.closest('table') ?? null) === null).length > 1
    ) {
      return;
    }

    const activeElement = document.activeElement as HTMLElement | null;

    if (!activeElement) {
      return;
    }

    const focusedCell = activeElement.closest<HTMLElement>(`[${CELL_ATTR}]`);

    if (!focusedCell || !gridEl.contains(focusedCell)) {
      return;
    }

    // Focus stays on the cell a box was started from, which is not its
    // top-left when the box grew up or left. The paste fills the box.
    const box = this.cellSelection?.getSelectedRange() ?? null;
    const isBox = box !== null && (box.minRow !== box.maxRow || box.minCol !== box.maxCol);
    const targetCell = (isBox ? this.host.grid.getCell(gridEl, box.minRow, box.minCol) : null) ?? focusedCell;

    if (!targetCell.closest(`[${ROW_ATTR}]`)) {
      return;
    }

    /**
     * Single-cell (1×1) payloads should insert content inline at the caret
     * position rather than replacing the entire target cell. This matches user
     * expectations: copying one cell and pasting into another cell (or the same
     * cell) appends/inserts the text instead of overwriting.
     */
    e.preventDefault();
    e.stopPropagation();

    // Read true model coordinates from stamped data attributes
    const targetRowIndex = parseInt(targetCell.getAttribute(CELL_ROW_ATTR) ?? '0', 10);
    const targetColIndex = parseInt(targetCell.getAttribute(CELL_COL_ATTR) ?? '0', 10);

    // Decided on the pre-passed HTML, where app chrome (copy buttons) is gone;
    // taken from the raw HTML so the paste module runs its pre-passes once.
    const contentOutsideTable = externalPayload !== null && pastedContentOutsideTable(preprocessed) !== null
      ? pastedContentOutsideTable(html)
      : null;

    // Inline caret-insert keeps only text. A list item, a block colour or any
    // other block data would be lost, so those blocks are recreated instead.
    const isTextOnlySingleCell = payload.rows === 1 && payload.cols === 1 && payload.cells[0][0].blocks.every(
      block => block.tool === 'paragraph' && isTextSerializable(block)
    );

    // A 1x1 block paste at a caret in a filled cell adds its blocks there,
    // like a block paste outside a table; it never clears the cell.
    const caretBlockId = payload.rows === 1 && payload.cols === 1 && !isTextOnlySingleCell
      ? this.caretBlockToPasteAfter(targetCell, activeElement)
      : null;

    const pageIds = pastedPageIds(payload.cells.flat().flatMap(cell => withChildren(cell.blocks)), STUB_TOOL, tool => this.toolSanitizeConfig(tool));

    // Its waiting comes first too: the paste after the table is in the table's undo step.
    const after = contentOutsideTable === null
      ? null
      : preparePaste(gridEl, { 'text/html': contentOutsideTable.html, 'text/plain': contentOutsideTable.text });
    const target = { targetCell, targetRowIndex, targetColIndex, isTextOnlySingleCell, caretBlockId, after };

    if (pageIds.size === 0 && after?.waiting === undefined) {
      this.landGridPaste(payload, target, gridEl);

      return;
    }

    const caretBlock = this.blockOf(activeElement);
    const selection = window.getSelection();
    const place = placeIn(caretBlock ?? undefined, selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0) : null);

    void Promise.all([this.confirmPastedPages(gridEl, payload, pageIds), after?.waiting]).then(() => {
      // The table can be gone, or closed for editing, while the host resolves.
      if (gridEl.isConnected && targetCell.isConnected && !this.host.readOnly) {
        // A one-cell paste goes in at the caret, which may have moved.
        if (caretBlock !== null && caretBlock.holder.isConnected) {
          selectPlace(caretBlock, place);
        }
        gridEl.dispatchEvent(new Event(LATE_PASTE_EVENT, { bubbles: true }));
        this.landGridPaste(payload, target, gridEl);
      }
    }).catch((error: unknown) => {
      logLabeled('Table: could not paste the cells', 'warn', error);
    });
  }

  private blockOf(element: HTMLElement): BlockAPI | null {
    const id = element.closest('[data-blok-id]')?.getAttribute('data-blok-id') ?? null;

    return id === null ? null : this.host.api.blocks.getById(id);
  }

  /**
   * Turns every page in the payload the host did not confirm into text. A
   * pasted page id is a claim: it stays only when the page is already in this
   * editor, or the page tool's `resolve` finds it and grants access. When
   * the check itself fails, every page becomes text.
   */
  private async confirmPastedPages(gridEl: HTMLElement, payload: TableCellsClipboard, pageIds: ReadonlySet<string>): Promise<void> {
    const confirmed = await this.pastedPagesHere(gridEl, pageIds).catch((error: unknown) => {
      logLabeled('Table: could not check the pasted page links', 'warn', error);

      return new Set<string>();
    });

    payload.cells.flat().forEach((cell) => {
      // eslint-disable-next-line no-param-reassign -- the payload was parsed for this paste
      cell.blocks = cell.blocks.map(block => cellBlockWithoutUnconfirmedPages(block, confirmed, STUB_TOOL, tool => this.toolSanitizeConfig(tool)));
    });
  }

  /** The pasted page ids already in this editor or granted by the page tool's `resolve`. */
  private async pastedPagesHere(gridEl: HTMLElement, pageIds: ReadonlySet<string>): Promise<Set<string>> {
    const page = this.host.api.tools?.getBlockTools().find(tool => tool.name === 'page')?.settings as PageConfig | undefined;
    const editor = gridEl.closest(`[${DATA_ATTR.editor}]`) ?? gridEl;
    const live = pageReferenceIds(editor);
    const { blocks } = this.host.api;

    Array.from({ length: blocks.getBlocksCount() }, (_, index) => blocks.getBlockByIndex(index)).forEach((block) => {
      const pageId: unknown = block !== undefined && (block.name === 'page' || block.name === 'page-link') ? block.preservedData.pageId : undefined;

      if (typeof pageId === 'string') {
        live.add(pageId);
      }
    });

    return confirmPageIds(page, live, pageIds);
  }

  private landGridPaste(
    payload: TableCellsClipboard,
    target: {
      targetCell: HTMLElement;
      targetRowIndex: number;
      targetColIndex: number;
      isTextOnlySingleCell: boolean;
      caretBlockId: string | null;
      after: PastePreparation | null;
    },
    gridEl: HTMLElement
  ): void {
    const { targetCell, targetRowIndex, targetColIndex, isTextOnlySingleCell, caretBlockId, after } = target;
    const pasteCells = (): void => {
      if (isTextOnlySingleCell) {
        this.insertSingleCellPayloadInline(payload.cells[0][0]);
      } else if (caretBlockId !== null) {
        const rest = this.splitCaretParagraph(caretBlockId, payload.cells[0][0]) ?? payload.cells[0][0];

        this.insertCellPayloadAfter(targetCell, targetRowIndex, targetColIndex, caretBlockId, rest);
      } else {
        this.pastePayloadIntoCells(gridEl, payload, targetRowIndex, targetColIndex);
      }
    };

    if (after === null) {
      pasteCells();

      return;
    }

    // The cells, the block after the table and the paste into it are one
    // undo step. The paste lands async, so the step stays open until it does.
    this.host.api.blocks.beginTransaction?.();

    // Called from several exits (timeout, settle, failure); the pair must stay balanced.
    const transaction = { open: true };
    const endTransaction = (): void => {
      if (transaction.open) {
        transaction.open = false;
        this.host.api.blocks.endTransaction?.();
      }
    };

    try {
      pasteCells();
    } catch (error) {
      endTransaction();
      throw error;
    }

    void this.pasteAfterTable(after, endTransaction);
  }

  /**
   * Paste the content that came around a pasted table as blocks after this
   * table, at its level, in their original order. It goes through the editor's
   * paste handling, the only way a tool can turn HTML into blocks; the empty
   * default block it lands on is replaced by the pasted blocks.
   * Never rejects: the caller does not await it.
   */
  private async pasteAfterTable({ content, clipboard }: PastePreparation, endTransaction: () => void): Promise<void> {
    const tableId = this.host.blockId;
    const placeholder: { block: BlockAPI | null } = { block: null };

    try {
      if (tableId === undefined) {
        return;
      }

      const block = this.host.api.blocks.insertAt(undefined, {}, { position: { after: tableId } });
      const target = findOwn(block.holder, '[contenteditable="true"]') ?? block.holder;

      placeholder.block = block;
      // Moves the selection out of the cell: a paste merges into the caret's block.
      this.host.api.caret.setToBlock(block, 'start');

      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', {
        value: clipboard ?? { types: Object.keys(content), getData: (type: string): string => content[type] ?? '' },
      });
      // Unmarked, it would start a gesture and close the undo step mid-paste.
      markPasteContinuation(event);
      target.dispatchEvent(event);

      // A stalled paste (a lazy chunk that never loads) must not hold the undo
      // step open, or the user's next edits join the paste's step.
      const timer = setTimeout(endTransaction, PASTE_CONTINUATION_TIMEOUT_MS);

      await pasteContinuationSettled(event).finally(() => clearTimeout(timer));
    } catch (error) {
      logLabeled('Table: could not paste the content around the pasted table', 'warn', error);
    }

    try {
      if (placeholder.block !== null) {
        await this.removeEmptyPlaceholder(placeholder.block);
      }
    } catch (error) {
      logLabeled('Table: could not remove the empty block after the table', 'warn', error);
    } finally {
      endTransaction();
    }
  }

  /** Nothing was pasted into it: the empty block must not stay behind. */
  private async removeEmptyPlaceholder(block: BlockAPI): Promise<void> {
    // Editor teardown detaches every holder; its blocks API is gone with it.
    if (!block.holder.isConnected) {
      return;
    }

    const index = this.host.api.blocks.getBlockIndex(block.id);

    if (index !== undefined && this.host.api.blocks.getById(block.id)?.isEmpty === true) {
      await this.host.api.blocks.delete(index);
    }
  }

  /**
   * Insert the content of a single clipboard cell at the current caret position.
   * Extracts text from each block and joins with line breaks.
   */
  private insertSingleCellPayloadInline(cell: { blocks: ClipboardBlockData[] }): void {
    const html = cell.blocks
      .map((block) => {
        if (typeof block.data.text === 'string') {
          return block.data.text;
        }

        return '';
      })
      .filter(Boolean)
      .join('<br>');

    if (!html) {
      return;
    }

    const selection = window.getSelection();

    if (!selection || selection.rangeCount === 0) {
      return;
    }

    const range = selection.getRangeAt(0);

    if (!range.collapsed) {
      range.deleteContents();
    }

    const fragment = document.createDocumentFragment();
    const wrapper = parseUntrustedHtml(html);

    Array.from(wrapper.childNodes).forEach((child) => fragment.appendChild(child));

    if (fragment.childNodes.length === 0) {
      fragment.appendChild(new Text());
    }

    const lastChild = fragment.lastChild as ChildNode;

    range.insertNode(fragment);

    const newRange = document.createRange();
    const nodeToSetCaret = lastChild.nodeType === Node.TEXT_NODE ? lastChild : lastChild.firstChild;

    if (nodeToSetCaret !== null && nodeToSetCaret.textContent !== null) {
      newRange.setStart(nodeToSetCaret, nodeToSetCaret.textContent.length);
    }

    selection.removeAllRanges();
    selection.addRange(newRange);
  }

  /**
   * The cell's top-level block holding a collapsed caret, or null when the
   * paste should replace the cell: a box over several cells, a selected text
   * range, or a cell that holds only one empty paragraph.
   */
  private caretBlockToPasteAfter(cell: HTMLElement, activeElement: HTMLElement): string | null {
    const selection = window.getSelection();
    const range = this.cellSelection?.getSelectedRange() ?? null;
    // A caret boxes its own cell, so only a box over several cells is a range.
    const isCellRange = range !== null && (range.minRow !== range.maxRow || range.minCol !== range.maxCol);

    if (isCellRange || selection === null || selection.rangeCount === 0 || !selection.getRangeAt(0).collapsed) {
      return null;
    }

    const holder = Array.from(cell.querySelector(`[${CELL_BLOCKS_ATTR}]`)?.children ?? [])
      .find(child => child.contains(activeElement));
    const id = holder?.getAttribute('data-blok-id') ?? null;
    const ids = this.host.cellBlocks?.getBlockIdsFromCells([cell]) ?? [];
    const only = ids.length === 1 ? this.host.api.blocks.getById(ids[0]) : null;

    if (only?.name === 'paragraph' && only.isEmpty) {
      return null;
    }

    return id;
  }

  /**
   * Split the caret paragraph for a run of blocks that starts and ends with
   * plain paragraphs, as a block paste outside a table does: the first block's
   * text goes in at the caret and the text after the caret rides on the last.
   * Returns the blocks still to insert after the paragraph, or null when the
   * run does not split.
   */
  private splitCaretParagraph(caretBlockId: string, payloadCell: { blocks: ClipboardBlockData[] }): { blocks: ClipboardBlockData[] } | null {
    const { blocks } = payloadCell;
    const first = blocks[0];
    const last = blocks[blocks.length - 1];
    const isPlainParagraph = (block: ClipboardBlockData | undefined): block is ClipboardBlockData =>
      block?.tool === 'paragraph' && isTextSerializable(block);
    const caretBlock = this.host.api.blocks.getById(caretBlockId);
    const selection = window.getSelection();
    const range = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    const input = range === null || caretBlock === null ? null : findOwn(caretBlock.holder, '[contenteditable="true"]');

    if (
      blocks.length < 2 || !isPlainParagraph(first) || !isPlainParagraph(last) ||
      caretBlock?.name !== 'paragraph' || caretBlock.isEmpty ||
      range === null || !range.collapsed || input === null || !input.contains(range.startContainer)
    ) {
      return null;
    }

    const tailRange = range.cloneRange();

    tailRange.setEnd(input, input.childNodes.length);
    const tail = document.createElement('div');

    tail.append(tailRange.extractContents());

    // Any page can write this payload, and an external table was cleaned with
    // the generic table rules: clean it with the target paragraph's own rules.
    const [cleaned] = sanitizeBlocks([{ tool: 'paragraph', data: { text: first.data.text } }], this.toolSanitizeConfig('paragraph') ?? {});
    const head = parseUntrustedHtml(String(cleaned.data.text));
    const fragment = document.createDocumentFragment();

    fragment.append(...Array.from(head.childNodes));
    range.insertNode(fragment);

    return {
      blocks: [
        ...blocks.slice(1, -1),
        { ...last, data: { ...last.data, text: `${String(last.data.text)}${tail.innerHTML}` } },
      ],
    };
  }

  /**
   * Insert one clipboard cell's blocks into `cell` right after `afterId`,
   * keeping the blocks already there.
   */
  private insertCellPayloadAfter(
    cell: HTMLElement,
    row: number,
    col: number,
    afterId: string,
    payloadCell: { blocks: ClipboardBlockData[] },
  ): void {
    const cellBlocks = this.host.cellBlocks;
    const container = cell.querySelector<HTMLElement>(`[${CELL_BLOCKS_ATTR}]`);

    if (!cellBlocks || !container || payloadCell.blocks.length === 0) {
      return;
    }

    const lastId = this.host.runTransactedStructuralOp(() => payloadCell.blocks.reduce((previousId, blockData) => {
      const previous = this.host.api.blocks.getById(previousId)?.holder ?? null;
      // After the previous block's subtree, so the table's children stay in
      // cell order (see mountTextBlocks).
      const block = cellBlocks.insertClipboardBlock(blockData, cellBlocks.indexAfterSubtreeOf(previousId));

      container.insertBefore(block.holder, previous?.nextSibling ?? null);
      this.host.api.blocks.setBlockParent(block.id, this.host.blockId ?? '');
      cellBlocks.insertClipboardChildren(block.id, blockData.children);

      return block.id;
    }, afterId));

    this.host.model.setCellBlocks(row, col, cellBlocks.getBlockIdsFromCells([cell]));
    this.host.api.caret?.setToBlock(lastId, 'end');
  }

  /**
   * Split every merge whose origin sits inside, or whose span reaches into, the
   * rectangle [startRow..startRow+rows-1] × [startCol..startCol+cols-1], then
   * rebuild the DOM so the freed cells get real <td>s. Used before a paste so no
   * destination coordinate is merge-covered (which would drop that payload cell).
   */
  private splitMergesInRegion(
    startRow: number,
    startCol: number,
    rows: number,
    cols: number,
  ): void {
    const rowOffsets = Array.from({ length: rows }, (_, i) => startRow + i);
    const colOffsets = Array.from({ length: cols }, (_, i) => startCol + i);
    const originsByKey = new Map<string, [number, number]>();

    rowOffsets.forEach((r) => {
      colOffsets.forEach((c) => {
        const origin = this.host.model.getMergeOrigin(r, c);

        if (origin !== null) {
          originsByKey.set(`${origin[0]}:${origin[1]}`, origin);
        }
      });
    });

    if (originsByKey.size === 0) {
      return;
    }

    originsByKey.forEach(([r, c]) => this.host.model.splitCell(r, c));
    this.host.rebuildTableBody();
  }

  private pastePayloadIntoCells(
    gridEl: HTMLElement,
    payload: TableCellsClipboard,
    startRow: number,
    startCol: number,
  ): void {
    this.host.runTransactedStructuralOp(() => {
      this.expandGridForPaste(gridEl, startRow + payload.rows, startCol + payload.cols);

      // Split any merge overlapping the destination region BEFORE pasting.
      // A merge-covered destination coordinate has no <td> (grid.getCell returns
      // null), so its payload cell would be silently dropped. Splitting first
      // turns every target into a real cell so no pasted data is lost.
      this.splitMergesInRegion(startRow, startCol, payload.rows, payload.cols);

      // Paste block data into target cells. Resolve each target by LOGICAL
      // coordinate (merge-safe getCell) so the DOM cell we write matches the
      // logical model write below — a physical NodeList index would diverge in
      // any merge-touched row and drop or misplace the pasted blocks.
      Array.from({ length: payload.rows }, (_, r) => r).forEach((r) => {
        Array.from({ length: payload.cols }, (_, c) => c).forEach((c) => {
          const cellPayload = payload.cells[r][c];

          // Skip merge-covered source positions: they are not real cells, so
          // pasting them would wipe whatever sits at the destination.
          if (cellPayload.covered) {
            return;
          }

          const cell = this.host.grid.getCell(gridEl, startRow + r, startCol + c);

          if (cell) {
            this.pasteCellPayload(cell, cellPayload);

            // Sync pasted block IDs to model
            const blockIds = this.host.cellBlocks?.getBlockIdsFromCells([cell]) ?? [];

            this.host.model.setCellBlocks(startRow + r, startCol + c, blockIds);

            // Restore cell colors from clipboard
            const destRow = startRow + r;
            const destCol = startCol + c;

            this.host.model.setCellColor(destRow, destCol, cellPayload.color);
            cell.style.backgroundColor = cellPayload.color ?? '';

            this.host.model.setCellTextColor(destRow, destCol, cellPayload.textColor);
            cell.style.color = cellTextColor(cellPayload.textColor, cellPayload.color);

            // Restore the 9-way content placement (model + rendered container),
            // mirroring the color restore above.
            this.applyCellPlacement(cell, destRow, destCol, cellPayload.placement);
          }
        });
      });

      // Reconstruct merges carried by the payload: without this, a copied
      // merged region pastes as a flat grid of real empty cells.
      this.applyPayloadMerges(gridEl, payload, startRow, startCol);

      // Update table state after paste
      this.initResize(gridEl);
      this.addControls?.syncRowButtonWidth();
      this.rowColControls?.refresh();
    });

    // Caret placement outside the lock (no structural mutation). Resolve the
    // last pasted cell by logical coordinate to stay merge-safe.
    const lastRow = startRow + payload.rows - 1;
    const lastCol = startCol + payload.cols - 1;
    // The last slot can be covered by a pasted merge: use the merged cell.
    const [caretRow, caretCol] = this.host.model.getMergeOrigin(lastRow, lastCol) ?? [lastRow, lastCol];
    const lastCell = this.host.grid.getCell(gridEl, caretRow, caretCol);

    if (!lastCell || !this.host.cellBlocks || !this.host.api.caret) {
      return;
    }

    const blockIds = this.host.cellBlocks.getBlockIdsFromCells([lastCell]);
    const lastBlockId = blockIds[blockIds.length - 1];

    if (lastBlockId === undefined) {
      return;
    }

    this.host.api.caret.setToBlock(lastBlockId, 'end');
  }

  /**
   * Merge regions declared by the payload's origin cells (colspan/rowspan > 1),
   * clamped to the payload bounds. Payloads from older Blok versions carry no
   * spans and yield an empty list (flat paste, back-compat).
   */
  private collectPayloadMerges(
    payload: TableCellsClipboard,
  ): Array<{ row: number; col: number; colspan: number; rowspan: number }> {
    return payload.cells.flatMap((rowCells, r) =>
      rowCells.flatMap((cell, c) => {
        const colspan = Math.min(cell.colspan ?? 1, payload.cols - c);
        const rowspan = Math.min(cell.rowspan ?? 1, payload.rows - r);

        return colspan > 1 || rowspan > 1 ? [{ row: r, col: c, colspan, rowspan }] : [];
      })
    );
  }

  /**
   * Re-apply the merges described by a pasted payload at the destination.
   * Covered destination cells are cleared first so the merge doesn't absorb
   * stale content that the (skipped) covered payload slots left behind.
   */
  private applyPayloadMerges(
    gridEl: HTMLElement,
    payload: TableCellsClipboard,
    startRow: number,
    startCol: number,
  ): void {
    const merges = this.collectPayloadMerges(payload);

    if (merges.length === 0) {
      return;
    }

    merges.forEach(({ row, col, colspan, rowspan }) => {
      this.clearCoveredDestinationCells(gridEl, startRow + row, startCol + col, rowspan, colspan);
      this.host.model.mergeCells({
        minRow: startRow + row,
        maxRow: startRow + row + rowspan - 1,
        minCol: startCol + col,
        maxCol: startCol + col + colspan - 1,
      });
    });

    this.host.rebuildTableBody();

    // mergeCells resets the origin's placement (right for a user merge), so
    // the pasted origin's placement is written again after it.
    merges.forEach(({ row, col }) => {
      const originCell = this.host.grid.getCell(gridEl, startRow + row, startCol + col);

      if (originCell) {
        this.applyCellPlacement(originCell, startRow + row, startCol + col, payload.cells[row][col].placement);
      }
    });
  }

  /**
   * Delete the blocks and styling of every cell in a merge footprint except
   * its origin, so a following mergeCells collects only the origin's content.
   */
  private clearCoveredDestinationCells(
    gridEl: HTMLElement,
    originRow: number,
    originCol: number,
    rowspan: number,
    colspan: number,
  ): void {
    Array.from({ length: rowspan }).forEach((_, dr) => {
      Array.from({ length: colspan }).forEach((__, dc) => {
        if (dr === 0 && dc === 0) {
          return;
        }

        const r = originRow + dr;
        const c = originCol + dc;
        const cell = this.host.grid.getCell(gridEl, r, c);

        if (cell && this.host.cellBlocks) {
          this.host.cellBlocks.deleteBlocks(this.host.cellBlocks.getBlockIdsFromCells([cell]));
        }

        this.host.model.setCellBlocks(r, c, []);
        this.host.model.setCellColor(r, c, undefined);
        this.host.model.setCellTextColor(r, c, undefined);
      });
    });
  }

  /**
   * Expand the grid to have at least the required number of rows and columns.
   */
  private expandGridForPaste(gridEl: HTMLElement, neededRows: number, neededCols: number): void {
    const currentRowCount = this.host.grid.getRowCount(gridEl);
    const currentColCount = this.host.grid.getColumnCount(gridEl);

    // Auto-expand rows
    Array.from({ length: Math.max(0, neededRows - currentRowCount) }).forEach(() => {
      const hadMerges = this.host.model.hasMerges();

      this.host.model.addRow();
      this.applyStructuralDom(hadMerges, () => this.host.grid.addRow(gridEl));
      populateNewCells(gridEl, this.host.cellBlocks);
      updateHeadingStyles(this.host.gridElement, this.host.model.withHeadings);
      updateHeadingColumnStyles(this.host.gridElement, this.host.model.withHeadingColumn);
    });

    // Auto-expand columns
    Array.from({ length: Math.max(0, neededCols - currentColCount) }).forEach(() => {
      const colWidths = this.host.model.colWidths ?? readPixelWidths(gridEl);
      const halfWidth = this.host.model.initialColWidth !== undefined
        ? Math.round((this.host.model.initialColWidth / 2) * 100) / 100
        : computeHalfAvgWidth(colWidths);

      const hadMerges = this.host.model.hasMerges();

      this.host.model.addColumn(undefined, halfWidth);
      this.host.model.setColWidths([...colWidths, halfWidth]);
      this.applyStructuralDom(hadMerges, () => this.host.grid.addColumn(gridEl, undefined, colWidths, halfWidth));
      populateNewCells(gridEl, this.host.cellBlocks);
      updateHeadingColumnStyles(this.host.gridElement, this.host.model.withHeadingColumn);
    });
  }

  /**
   * Replace the contents of a single cell with data from the clipboard payload.
   */
  private pasteCellPayload(
    cell: HTMLElement,
    payloadCell: { blocks: ClipboardBlockData[] },
  ): void {
    const cellBlocks = this.host.cellBlocks;
    const container = cell.querySelector<HTMLElement>(`[${CELL_BLOCKS_ATTR}]`);

    if (!cellBlocks || !container) {
      return;
    }

    cellBlocks.deleteBlocks(cellBlocks.getBlockIdsFromCells([cell]));

    if (payloadCell.blocks.length === 0) {
      cellBlocks.ensureCellHasBlock(cell);

      return;
    }

    for (const blockData of payloadCell.blocks) {
      const block = cellBlocks.insertClipboardBlock(blockData);

      container.appendChild(block.holder);
      this.host.api.blocks.setBlockParent(block.id, this.host.blockId ?? '');
      cellBlocks.insertClipboardChildren(block.id, blockData.children);
    }
  }
}
