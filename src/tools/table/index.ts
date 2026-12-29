import { TABLE_ACTION_HANDLERS } from '../../shared/tool-actions/table';
import { describeTable } from '../../shared/tool-descriptions/table';
import { tableSanitize } from '../../shared/tool-descriptions/sanitize/blocks';
import type {
  API,
  BlockAPI,
  BlockTool,
  BlockToolConstructorOptions,
  HTMLPasteEvent,
  PasteConfig,
  ToolboxConfig,
} from '../../../types';
import type { ToolSanitizerConfig } from '../../../types/configs/sanitizer-config';
import type { MenuConfig } from '../../../types/tools/menu-config';
import { DATA_ATTR } from '../../components/constants';
import {
  IconCollapseFullscreen20,
  IconExpandDiagonal20,
  IconExpandFullscreen20,
  IconHeaderColumn20,
  IconHeaderRow20,
  IconTable20,
  IconTextSizeLarge20,
  IconTextSizeSmall20,
} from '../../components/icons';
import { findOwn } from '../../components/utils/own-element';
import { twMerge } from '../../components/utils/tw';

import { TableCellBlocks, CELL_BLOCKS_ATTR } from './table-cell-blocks';
import type { ConvertedBlock, InitCellContent } from './table-cell-blocks';
import {
  TABLE_COL_WIDTHS_ATTR,
  TABLE_HEADINGS_ATTR,
  TABLE_INITIAL_COL_WIDTH_ATTR,
  pastedGridDirection,
  readCopiedTableLayout,
  readPastedCell,
} from './table-cell-clipboard';
import { TableGrid, ROW_ATTR, CELL_ATTR, CELL_ROW_ATTR, CELL_COL_ATTR, cellInRow, ownCells } from './table-core';
import {
  applyCellColors,
  applyCellPlacements,
  applyFluidWidths,
  applyPixelWidths,
  computeInitialColWidth,
  applyNewLooks,
  findCellsToKeep,
  findNewLooks,
  getBlockIdsInColumn,
  getBlockIdsInRow,
  mountCellBlocksReadOnly,
  normalizeTableData,
  parsePastedTable,
  populateNewCells,
  readPixelWidths,
  showsEveryBlock,
  inOneWrite,
  watchCells,
  SCROLL_OVERFLOW_CLASSES,
  setupKeyboardNavigation,
  updateHeadingColumnStyles,
  updateHeadingStyles,
  updateTextSizeStyles,
} from './table-operations';
import type { CellWatch } from './table-operations';
import { cellKey, dropRacedDeletedColumns, generateTableId, isKeyedGrid, lacksTableIds, mergePaddedCells } from './table-ids';
import { TableModel } from './table-model';
import { remapSelectionRange } from './table-cell-selection';
import { renderTablePreview } from './preview';
import { ownPastedCells, ownPastedRows } from './table-cell-paste';
import { registerAdditionalRestrictedTools } from './table-restrictions';
import { TableFullscreen } from './table-fullscreen';
import { watchTableBleed } from './table-bleed';
import { registerTableProperties } from './table-properties';
import { watchTableTint } from './table-selection-tint';
import { TableSubsystems } from './table-subsystems';
import type { TableHost } from './table-subsystems';
import type { CellContent, LegacyCellContent, TableData, TableConfig, TableTextSize } from './types';
import { isCellWithBlocks } from './types';
import { overrideStatic } from '../../components/utils/override-static';
import { menuWidthPx } from '../../components/utils/popover/menu-width';

const DEFAULT_ROWS = 3;
const DEFAULT_COLS = 3;
/** Frames to wait for a sync replay to close before filling cells it left without a block. */
const SYNC_SETTLE_MAX_FRAMES = 5;

const WRAPPER_CLASSES = [
  'relative',
  'pe-5',
];

const WRAPPER_EDIT_CLASSES = [
  'after:content-[""]',
  'after:absolute',
  'after:-bottom-10',
  'after:left-0',
  'after:right-0',
  'after:h-10',
  'after:pointer-events-none',
];

/**
 * Table block tool for the Blok Editor.
 * Renders a 2D grid of contentEditable cells.
 */
export class Table implements BlockTool {
  public static get 'blok.runtimePartsOwner'(): string {
    return 'table';
  }

  /** Core calls this before the first block exists. */
  public static prepare(): void {
    registerTableProperties();
  }

  public static get describe(): typeof describeTable {
    return describeTable;
  }

  public static set describe(value: typeof describeTable) {
    overrideStatic(this, 'describe', value);
  }

  public static get actionHandlers(): typeof TABLE_ACTION_HANDLERS {
    return TABLE_ACTION_HANDLERS;
  }

  public static set actionHandlers(value: typeof TABLE_ACTION_HANDLERS) {
    overrideStatic(this, 'actionHandlers', value);
  }

  private api: API;
  private readOnly: boolean;
  private config: TableConfig;
  private initialContent: LegacyCellContent[][] | null = null;
  private grid: TableGrid;
  private model: TableModel;
  private subsystems: TableSubsystems;
  private cellBlocks: TableCellBlocks | null = null;
  private element: HTMLDivElement | null = null;
  private gridElement: HTMLElement | null = null;
  private scrollContainer: HTMLDivElement | null = null;
  private gripOverlay: HTMLDivElement | null = null;
  private readonly fullscreen: TableFullscreen;
  private blockId: string | undefined;
  private block: BlockAPI | undefined;
  private isNewTable = false;
  private unregisterRestrictedTools: (() => void) | null = null;
  private keyboardNavCleanup: (() => void) | null = null;
  private bleedCleanup: (() => void) | null = null;
  private tintCleanup: (() => void) | null = null;

  /**
   * Generation counter for setData calls.
   * Incremented at the start of each setData; checked before expensive operations
   * (DOM rebuild, initializeCells) to bail out if a newer call has started.
   * Prevents orphaned blocks when rapid undo/redo triggers overlapping setData calls.
   */
  private setDataGeneration = 0;

  /** Open from an undo that changed only looks until its sync window closes. */
  private cellWatch: CellWatch | null = null;

  /** See `TableCellBlocksOptions.repairIds`. */
  private readonly repairIds = new Set<string>();

  /**
   * A peer's table arrived without some row or column ids, and the model made
   * them up. They go back to the shared doc once, or a peer's write is paired
   * with the wrong row.
   */
  private idsToPersist = false;

  /** See `TableCellBlocksOptions.paddedFillIds`. */
  private readonly paddedFillIds = new Set<string>();

  /**
   * Blocks of cells `dropRacedDeletedColumns` dropped. Kept across setData
   * calls: a later replay in the same sync supersedes the first one's
   * after-sync pass, and its grid no longer shows what was dropped.
   */
  private readonly droppedCellBlocks = new Set<string>();

  /** See `TableCellBlocksOptions.convertedBlocks`. */
  private readonly convertedBlocks = new Map<string, ConvertedBlock>();

  /**
   * Blocks this editor's cells named before a peer's grid write, by
   * `rowId:columnId`. Read by {@link dropBlocksOfRemovedCells}.
   */
  private readonly namedBeforePeerWrite = new Map<string, string>();

  /** Whether the last stored data carried every cell's ids; see `isKeyedGrid`. */
  private storedGridKeyed: boolean;

  /**
   * Depth counter for structural operations (add/delete/move row/col).
   * When > 0, TableCellBlocks defers handleBlockMutation events to prevent
   * event cascade corruption during multi-step structural changes.
   */
  private structuralOpDepth = 0;

  /**
   * Local blocks added while read-only. No cellBlocks is alive then to claim
   * an API insert or split under this table, so leaving read-only claims them.
   * Without it they read as ghosts and move to the root.
   */
  private readonly addedWhileReadOnly = new Set<string>();

  constructor({ data, config, api, readOnly, block }: BlockToolConstructorOptions<TableData, TableConfig>) {
    this.api = api;
    this.readOnly = readOnly;
    this.config = config ?? {};
    const normalized = normalizeTableData(data, this.config);

    this.initialContent = normalized.content;
    this.storedGridKeyed = isKeyedGrid(data?.content);
    this.grid = new TableGrid({ readOnly });
    this.model = new TableModel(normalized, { mintId: generateTableId, seededRepair: true });
    this.idsToPersist = api.blocks.isApplyingRemoteChange && lacksTableIds(normalized.content);
    this.blockId = block?.id;
    this.block = block;
    this.fullscreen = new TableFullscreen({
      getHost: () => this.element?.parentElement ?? null,
      getTitle: () => this.headingAbove(),
      getSize: () => ({ rows: this.model.rows, cols: this.model.cols }),
      getMinSize: () => (this.gridElement === null ? { rows: 1, cols: 1 } : this.subsystems.minSize(this.gridElement)),
      isReadOnly: () => this.readOnly,
      setSize: ({ rows, cols }) => {
        if (!this.readOnly && this.gridElement !== null) {
          this.subsystems.setSize(this.gridElement, rows, cols);
        }
      },
      onRelayout: () => {
        if (!this.readOnly && this.gridElement !== null) {
          this.subsystems.relayout(this.gridElement);
        }
      },
      t: (key) => this.api.i18n.t(key),
    });
    this.subsystems = new TableSubsystems(this.createSubsystemHost());

    if (this.config.restrictedTools !== undefined) {
      this.unregisterRestrictedTools = registerAdditionalRestrictedTools(this.config.restrictedTools);
    }

    if (readOnly) {
      this.api.events.on('block changed', this.recordReadOnlyAdd);
    }
  }

  private readonly recordReadOnlyAdd = (data: unknown): void => {
    const event = typeof data === 'object' && data !== null && 'event' in data ? data.event : null;

    // A peer's or replayed add gets its cell from the table data that comes with it.
    if (!this.readOnly || !(event instanceof CustomEvent) || event.type !== 'block-added' || this.api.blocks.isApplyingRemoteChange) {
      return;
    }

    const detail: unknown = event.detail;
    const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

    if (!isObject(detail) || detail.replaySource !== undefined || !isObject(detail.target)) {
      return;
    }

    const { id } = detail.target;

    if (typeof id === 'string') {
      this.addedWhileReadOnly.add(id);
    }
  };

  /**
   * Build the {@link TableHost} adapter handed to {@link TableSubsystems}.
   * Uses live getters so the manager always reads current DOM refs / state
   * without reaching into Table's private fields directly.
   */
  private createSubsystemHost(): TableHost {
    const self = this;

    return {
      get api() { return self.api; },
      get readOnly() { return self.readOnly; },
      get blockId() { return self.blockId; },
      get model() { return self.model; },
      get grid() { return self.grid; },
      get cellBlocks() { return self.cellBlocks; },
      get element() { return self.element; },
      get gridElement() { return self.gridElement; },
      get scrollContainer() { return self.scrollContainer; },
      get gripOverlay() { return self.gripOverlay; },
      get setDataGeneration() { return self.setDataGeneration; },
      runStructuralOp: <T>(fn: () => T, discard?: boolean): T => self.runStructuralOp(fn, discard),
      runTransactedStructuralOp: <T>(fn: () => T, discard?: boolean): T => self.runTransactedStructuralOp(fn, discard),
      ensureScrollContainer: (): HTMLDivElement => self.ensureScrollContainer(),
      rebuildTableBody: (): void => self.rebuildTableBody(),
      fitToPageWidth: (): void => self.fitToPageWidth(),
      selectBlock: (): void => self.block?.select?.(),
    };
  }

  /**
   * Execute a function within a structural operation lock.
   * While active, block-changed events are deferred in TableCellBlocks.
   *
   * @param fn - The structural operation to execute
   * @param discard - If true, discard deferred events (for full rebuilds like setData/onPaste).
   *                  If false (default), replay deferred events after the operation.
   */
  private runStructuralOp<T>(fn: () => T, discard = false): T {
    this.structuralOpDepth++;

    try {
      return fn();
    } finally {
      this.structuralOpDepth--;

      const shouldFlush = this.structuralOpDepth === 0;

      if (shouldFlush && discard) {
        this.cellBlocks?.discardDeferredEvents();
      }
      if (shouldFlush && !discard) {
        this.cellBlocks?.flushDeferredEvents();
      }
    }
  }

  /**
   * Fills the cells of a table this editor adds. One write for all new blocks:
   * after each write the undo history sorts all the step's changes again.
   */
  private fillCellsInOneWrite(content: InitCellContent[][]): CellContent[][] | undefined {
    const filled: { content?: CellContent[][] } = {};
    const fill = (): void => {
      filled.content = this.cellBlocks?.initializeCells(content);
    };

    if (this.api.blocks.isSyncingFromYjs) {
      fill();
    } else {
      inOneWrite(this.api, fill);
    }

    return filled.content;
  }

  /**
   * Execute a structural operation within a Yjs transaction.
   * Combines the structural op lock (event deferral) with Yjs undo grouping.
   * Used for interactive operations that should be a single undo entry.
   *
   * @param fn - The structural operation to execute
   * @param discard - If true, discard deferred events (forwarded to runStructuralOp)
   */
  private runTransactedStructuralOp<T>(fn: () => T, discard = false): T {
    if (!this.api.blocks.transact) {
      return this.runStructuralOp(fn, discard);
    }

    const ref = { current: undefined as T | undefined };

    this.api.blocks.transact(() => {
      ref.current = this.runStructuralOp(fn, discard);
    });

    return ref.current as T;
  }

  /**
   * Tear down all visual subsystems (resize, add-controls, row/col-controls,
   * cell-selection). Called before DOM rebuild in setData/onPaste and during
   * destroy(). Does NOT tear down cellBlocks — that has special Yjs handling.
   */
  private teardownSubsystems(): void {
    this.subsystems.teardown();
    this.keyboardNavCleanup?.();
    this.keyboardNavCleanup = null;
  }

  /**
   * Rebuild the <tbody> from the current model state.
   * Generates a new table via createGridFromModel (with correct colspan/rowspan),
   * transplants existing block holders into the new cells, and swaps the tbody.
   */
  private rebuildTableBody(): void {
    const gridEl = this.gridElement;

    if (!gridEl) {
      return;
    }

    const oldTbody = gridEl.querySelector('tbody');

    if (!oldTbody) {
      return;
    }

    // Collect all existing block holders by ID before replacing tbody
    const blockHolders = new Map<string, HTMLElement>();

    oldTbody.querySelectorAll('[data-blok-id]').forEach(el => {
      const id = el.getAttribute('data-blok-id');

      if (id) {
        blockHolders.set(id, el as HTMLElement);
      }
    });

    // Build new table from model (has correct colspan/rowspan structure)
    const newTable = this.grid.createGridFromModel(this.model);
    const newTbody = newTable.querySelector('tbody');

    if (!newTbody) {
      return;
    }

    // Move block holders from old cells to new cells
    const content = this.model.snapshot().content;

    this.mountBlockHoldersInNewTbody(content, newTbody, blockHolders);

    // createGridFromModel emits structure only. Paint heading, color and
    // placement from the model on the DETACHED table, so the live DOM sees a
    // single tbody swap and no extra attribute mutations.
    updateHeadingStyles(newTable, this.model.withHeadings);
    updateHeadingColumnStyles(newTable, this.model.withHeadingColumn);
    applyCellColors(newTable, content);
    applyCellPlacements(newTable, content);

    // Reconcile the <colgroup> when the column COUNT changed (delete-col /
    // insert-col on a merged grid route through here). Only swapping <tbody>
    // would leave a stale <col> count, so the rendered grid width and
    // getColumnCount() would disagree with the model. Scoped to count changes
    // so same-width rebuilds (merge/split) keep their existing <col> widths
    // untouched (avoids resetting custom percent/pixel widths).
    const oldColgroup = gridEl.querySelector('colgroup');
    const newColgroup = newTable.querySelector('colgroup');

    if (
      oldColgroup
      && newColgroup
      && oldColgroup.querySelectorAll('col').length !== newColgroup.querySelectorAll('col').length
    ) {
      oldColgroup.replaceWith(newColgroup);
    }

    // Replace old tbody with new
    oldTbody.replaceWith(newTbody);

    // In an open sync window core saves the merge itself without an undo step, so
    // the order gets none either: an undo would take back only the order. Once
    // core gives that merge a step, the order must join it.
    if (this.api.blocks.isSyncingFromYjs) {
      this.api.blocks.transactWithoutCapture?.(() => this.reorderChildrenToGrid(content));
    } else {
      this.reorderChildrenToGrid(content);
    }

    // Editability backstop. splitCell empties the revealed cells (blocks: []),
    // and mountBlockHoldersInNewTbody only re-mounts EXISTING holders — so a
    // revealed (or merged-into-empty origin) cell would have no paragraph and
    // be impossible to click into or type in. The initializeCells completeness
    // sweep cannot cover this: it is skipped for merge tables and the split
    // path never runs it. Mirror the read-only→edit fix by guaranteeing every
    // rendered cell holds at least one editable block. Skipped in read-only
    // (no editing surface) — merge/split are edit-only anyway. Wrapped in a
    // structural op so the synthesized block-added events are deferred instead
    // of being double-claimed by the cell mutation handler. Tracked: the fill
    // belongs to the merge/split undo step, or undo leaves it as a ghost.
    if (!this.readOnly) {
      this.runTransactedStructuralOp(() => {
        newTbody.querySelectorAll<HTMLElement>(`:scope > [${ROW_ATTR}] > [${CELL_ATTR}]`).forEach(cell => {
          this.cellBlocks?.ensureCellHasBlock(cell, { track: true });
        });
      }, true);
    }
  }

  /**
   * Core asks this after an undo or redo rebuilt the cells: the doc does not
   * order a table's children (the grid places them), so core sorts them by it.
   * @param params - `receive` gets the cell block ids, row by row
   */
  public childOrder(params: { receive?: (ids: string[]) => void }): void {
    const ids = this.model.snapshot().content.flat()
      .flatMap(cell => (isCellWithBlocks(cell) && cell.mergedInto === undefined ? cell.blocks : []));

    params.receive?.(ids);
  }

  /**
   * Move cell blocks so the table's children run in grid order: row-major,
   * each cell's blocks in order. Keyboard moves, moveTo, drag and reload all
   * read that flat order. moveTo only reorders inside one cell (hence after
   * the tbody swap), so each cell's first block must already be in grid
   * order; ensureCellHasBlock inserts fills at their grid slot for that.
   */
  private reorderChildrenToGrid(content: TableData['content']): void {
    const tableId = this.blockId;

    if (tableId === undefined) {
      return;
    }

    const order = this.api.blocks.getChildren(tableId).map(child => child.id);
    const known = new Set(order);

    content.flat().forEach(cell => {
      if (!isCellWithBlocks(cell) || cell.mergedInto !== undefined) {
        return;
      }

      cell.blocks.forEach((id, i) => {
        const prev = cell.blocks[i - 1];

        if (i === 0 || !known.has(id) || !known.has(prev)) {
          return;
        }

        const at = order.indexOf(id);

        if (order[at - 1] === prev) {
          return;
        }

        // moveTo throws across cells, e.g. for a holder the rebuild could not mount.
        const container = this.api.blocks.getById(id)?.holder.parentElement;

        if (container == null || container !== this.api.blocks.getById(prev)?.holder.parentElement) {
          return;
        }

        this.api.blocks.moveTo(id, { parentId: tableId, position: { after: prev } });
        order.splice(at, 1);
        order.splice(order.indexOf(prev) + 1, 0, id);
      });
    });
  }

  /**
   * Pending content as the model repaired it: blocks left in a merge-covered
   * cell are already moved into the origin, so initializeCells mounts them
   * instead of dropping them. Legacy string cells, pasted `text` and
   * `blockData` never reach the model, so they are taken from the raw content
   * by position (such cells carry no ids, so the model does not reorder them).
   *
   * Legacy text follows the view (`src/view/table-grid.ts`): ids beat a cell's
   * `text`, a cell that says `mergedInto` has stale text, and the text of any
   * other cell a span claims shows in the origin after the origin's content.
   */
  private withModelBlocks(raw: LegacyCellContent[][]): InitCellContent[][] {
    return this.model.snapshot().content.map((row, r) => row.map((cell, c): InitCellContent => {
      const source = raw[r]?.[c];

      if (!isCellWithBlocks(cell)) {
        return source ?? cell;
      }

      const ownIds = isCellWithBlocks(source) ? source.blocks : [];
      // Dedup gave this cell's ids to an earlier cell; its text is a stale copy.
      // Ids that are only missing keep the text as a fallback, as in the view.
      const deduped = ownIds.length > 0 && cell.blocks.length === 0;
      const ownText = typeof source === 'string' || deduped ? undefined : source?.text;
      const text = typeof source === 'string' ? source : ownText;

      if (cell.mergedInto !== undefined) {
        const declared = isCellWithBlocks(source) && source.mergedInto !== undefined;

        return !declared && ownIds.length === 0 && text !== undefined && text !== '' ? { ...cell, text } : cell;
      }

      if (typeof source === 'string') {
        return source;
      }

      // Blocks the repair moved into a text-only origin: its text goes first.
      const isOrigin = cell.colspan !== undefined || cell.rowspan !== undefined;
      const textField = isOrigin && ownIds.length === 0 && cell.blocks.length > 0 ? 'leadingText' : 'text';

      return {
        ...cell,
        ...(text !== undefined ? { [textField]: text } : {}),
        ...(source?.blockData !== undefined ? { blockData: source.blockData } : {}),
      };
    }));
  }

  /**
   * Mount block holders into the new tbody cells based on model content.
   * Extracted to keep rebuildTableBody under nesting depth limit.
   */
  private mountBlockHoldersInNewTbody(
    content: TableData['content'],
    newTbody: Element,
    blockHolders: Map<string, HTMLElement>
  ): void {
    const mounted = new Set<string>();
    const rows = Array.from(newTbody.children);
    const topLevel = new Set(content.flat().flatMap(cell => (isCellWithBlocks(cell) ? cell.blocks : [])));
    // A nested list item is mounted as a flat sibling right after its parent,
    // and only top-level ids are in the model. Read these trailers before any
    // move, or they stay in the old tbody and leave the screen.
    const trailers = new Map<string, HTMLElement[]>();

    topLevel.forEach(id => {
      const holder = blockHolders.get(id);
      const siblings = Array.from(holder?.parentElement?.children ?? []);
      const after = holder === undefined ? [] : siblings.slice(siblings.indexOf(holder) + 1);
      const end = after.findIndex(el => {
        const nextId = el.getAttribute('data-blok-id');

        return nextId === null || topLevel.has(nextId);
      });

      trailers.set(id, (end === -1 ? after : after.slice(0, end)).filter((el): el is HTMLElement => el instanceof HTMLElement));
    });

    content.forEach((rowData, r) => {
      rowData.forEach((cellContent, c) => {
        if (typeof cellContent === 'string') {
          return;
        }

        if (cellContent.mergedInto) {
          return;
        }

        const newCell = rows[r] === undefined ? null : cellInRow(rows[r], c);

        if (!newCell) {
          return;
        }

        const container = newCell.querySelector(`:scope > [${CELL_BLOCKS_ATTR}]`);

        if (!container) {
          return;
        }

        cellContent.blocks.forEach(blockId => {
          const holder = blockHolders.get(blockId);

          if (holder && !mounted.has(blockId)) {
            container.appendChild(holder);
            trailers.get(blockId)?.forEach(trailer => container.appendChild(trailer));
            mounted.add(blockId);
          }
        });
      });
    });
  }

  /**
   * Check if the model's content contains any merged cells.
   */
  private modelHasMerges(): boolean {
    const snapshot = this.model.snapshot();

    return snapshot.content.some(row =>
      row.some(cell =>
        typeof cell !== 'string' && ((cell.colspan ?? 1) > 1 || (cell.rowspan ?? 1) > 1)
      )
    );
  }

  /**
   * Create a flat grid (no merge handling) using createGrid.
   * Extracted from render() to keep it readable.
   */
  private createFlatGrid(): HTMLTableElement {
    const rows = this.initialContent?.length || this.config.rows || DEFAULT_ROWS;
    const cols = this.initialContent?.reduce((max, row) => Math.max(max, row?.length ?? 0), 0) || this.config.cols || DEFAULT_COLS;

    return this.grid.createGrid(rows, cols, this.model.colWidths);
  }

  /** The menu's first group, in Notion's order; Blok's other rows go under More options (RULES M7). */
  public static get blockMenu(): { rows: string[] } {
    return { rows: ['table-fit-to-page-width', 'table-heading-row', 'table-heading-column'] };
  }

  public static get toolbox(): ToolboxConfig {
    return {
      icon: IconTable20,
      titleKey: 'tools.table.title',
      searchTerms: ['table', 'grid', 'spreadsheet'],
      searchTermKeys: ['table', 'grid', 'spreadsheet'],
      section: 'basic',
      preview: { render: renderTablePreview, descriptionKey: 'toolbox.preview.table' },
    };
  }

  public static get isReadOnlySupported(): boolean {
    return true;
  }

  /** Notion (RULES E11): a click never selects a table; the room around the grid does nothing. */
  public static get clickSelects(): boolean {
    return false;
  }

  /** The tint fits the grid (table-selection-tint.ts), so it takes the grid's corners. */
  public static get frameRadius(): string {
    return 'var(--blok-radius-table)';
  }

  /**
   * A table's child blocks ARE its cell contents — it places every one of them
   * into a cell. Core must never let a user gesture nest an outside block into
   * it: an adopted block becomes a rogue cell block and surfaces inside the
   * first cell.
   */
  public static get ownsChildren(): boolean {
    return true;
  }

  /**
   * The copy's `content` still names these cell blocks, and mounting them
   * duplicates each one with its children (`mountBlocksInCell`).
   */
  public static get copiesOwnChildren(): boolean {
    return true;
  }

  public static get enableLineBreaks(): boolean {
    return true;
  }

  public static get pasteConfig(): PasteConfig {
    return {
      // Every cell attribute onPaste reads (colspan/rowspan, the legacy
      // align/valign/bgcolor) must be whitelisted here or the paste sanitizer
      // strips it before onPaste runs.
      // The columns-candidate stamp (set by the Google Docs preprocessor on
      // single-row tables) must survive the whole-document sanitize pass so
      // the HTML handler can expand the table into column blocks.
      tags: [
        // dir tells which side a pasted text-align: left/right means.
        // The layout marks a whole-table copy writes (see tableClipboardHtml).
        { TABLE: {
          'data-blok-columns-candidate': true,
          dir: true,
          [TABLE_HEADINGS_ATTR]: true,
          [TABLE_COL_WIDTHS_ATTR]: true,
          [TABLE_INITIAL_COL_WIDTH_ATTR]: true,
        } },
        'TR',
        { TH: { style: true, colspan: true, rowspan: true, align: true, valign: true, bgcolor: true } },
        { TD: { style: true, colspan: true, rowspan: true, align: true, valign: true, bgcolor: true } },
      ],
    };
  }

  /** None: `content` is a 2D array of cells, and `[]` would read as empty rich text. */
  public static get richTextFields(): string[] {
    return [];
  }

  public static get sanitize(): ToolSanitizerConfig {
    return tableSanitize();
  }

  /**
   * Ensure a scroll container exists between the wrapper and the grid.
   * Creates one on demand (e.g. when the first resize converts percent → pixel mode).
   */
  private ensureScrollContainer(): HTMLDivElement {
    if (this.scrollContainer) {
      return this.scrollContainer;
    }

    const sc = document.createElement('div');

    sc.setAttribute('data-blok-table-scroll', '');
    // The + and drag handles ride this scroll (main.css).
    sc.setAttribute(DATA_ATTR.toolbarScroller, '');
    // The thumb under the table is the scrollbar (table-scroll-thumb.ts). Set here:
    // a write on the scroller after the block is watched counts as an edit.
    sc.setAttribute(DATA_ATTR.thumbScroller, '');
    sc.tabIndex = 0;

    const grid = this.gridElement;

    if (grid && this.element) {
      this.element.insertBefore(sc, grid);
      sc.appendChild(grid);
    }

    this.scrollContainer = sc;

    // Keep add-button positions in sync when the user scrolls horizontally.
    // addControls may be null when the scroll container is first created during
    // initAll() (initResize runs before initAddControls). In that case,
    // initAddControls() will call attachScrollContainer() once addControls exists.
    this.subsystems.attachScrollContainer(sc);

    return sc;
  }

  public render(): HTMLDivElement {
    const wrapper = document.createElement('div');

    wrapper.className = twMerge(WRAPPER_CLASSES, !this.readOnly && WRAPPER_EDIT_CLASSES);
    wrapper.setAttribute(DATA_ATTR.tool, 'table');
    // Full-screen CSS targets the root by this, see tables.css.
    wrapper.setAttribute('data-blok-table-root', '');

    if (this.readOnly) {
      wrapper.setAttribute('data-blok-table-readonly', '');
    }

    this.isNewTable = (this.initialContent?.length ?? 0) === 0;

    const hasContent = (this.initialContent?.length ?? 0) > 0;
    const hasMerges = hasContent && this.modelHasMerges();

    const gridEl = hasMerges
      ? this.grid.createGridFromModel(this.model)
      : this.createFlatGrid();

    if (hasContent && !hasMerges) {
      this.grid.fillGrid(gridEl, this.initialContent ?? []);
    }

    if (this.model.colWidths) {
      applyPixelWidths(gridEl, this.model.colWidths);
    }

    this.gridElement = gridEl;

    // Every table gets a scroll container, in BOTH width modes and in read-only.
    // Percent (fluid) tables can overflow too — they carry a per-column
    // min-width floor (see MIN_COL_WIDTH), so a 20-column table scrolls instead
    // of squeezing its columns into unreadable slivers. Gating the overflow on
    // colWidths is what left pasted/read-only wide tables with no scroll
    // container at all. `overflow-x-auto` shows no scrollbar when the table fits.
    const sc = document.createElement('div');

    sc.setAttribute('data-blok-table-scroll', '');
    sc.setAttribute(DATA_ATTR.toolbarScroller, '');
    // The thumb under the table is the scrollbar (table-scroll-thumb.ts). Set here:
    // a write on the scroller after the block is watched counts as an edit.
    sc.setAttribute(DATA_ATTR.thumbScroller, '');
    sc.tabIndex = 0;
    sc.classList.add(...SCROLL_OVERFLOW_CLASSES);
    sc.appendChild(gridEl);
    wrapper.appendChild(sc);
    this.scrollContainer = sc;
    this.bleedCleanup?.();
    this.bleedCleanup = watchTableBleed(wrapper);
    this.tintCleanup?.();
    this.tintCleanup = watchTableTint(wrapper, sc);

    if (!this.readOnly) {
      const overlay = document.createElement('div');

      overlay.setAttribute('data-blok-table-grip-overlay', '');
      overlay.style.position = 'absolute';
      overlay.style.inset = '0';
      overlay.style.pointerEvents = 'none';
      wrapper.appendChild(overlay);
      this.gripOverlay = overlay;
    }

    wrapper.appendChild(this.fullscreen.button);
    wrapper.appendChild(this.fullscreen.header);
    this.fullscreen.watchCorner(wrapper);
    this.element = wrapper;

    if (this.model.withHeadings) {
      updateHeadingStyles(this.gridElement, this.model.withHeadings);
    }

    if (this.model.withHeadingColumn) {
      updateHeadingColumnStyles(this.gridElement, this.model.withHeadingColumn);
    }

    updateTextSizeStyles(this.gridElement, this.model.textSize);

    if (!this.readOnly) {
      this.initCellBlocks(gridEl);
      this.keyboardNavCleanup = setupKeyboardNavigation(gridEl, this.cellBlocks);
    }

    return wrapper;
  }

  /**
   * The text of the heading right before this table among its siblings.
   * Walks the flat list back: other blocks' children sit between siblings.
   */
  private headingAbove(): string | null {
    const block = this.block;
    const index = block === undefined ? undefined : this.api.blocks.getBlockIndex(block.id);

    if (block === undefined || index === undefined) {
      return null;
    }

    for (const i of Array.from({ length: index }, (_, k) => index - 1 - k)) {
      const prev = this.api.blocks.getBlockByIndex(i);

      if (prev === undefined) {
        return null;
      }
      if (prev.parentId !== block.parentId) {
        continue;
      }
      const text = findOwn(prev.holder, 'h1, h2, h3, h4, h5, h6')?.textContent?.trim();

      return text !== undefined && text !== '' ? text : null;
    }

    return null;
  }

  /**
   * Block ☰ menu. Without this the table had NO tool-level settings at all:
   * the header toggles were reachable only from the row-0 / col-0 grip, the
   * `stretched` flag had no UI (its model setter had zero call sites), and a
   * resized table could never get back to fluid width.
   */
  public renderSettings(): MenuConfig {
    const i18n = this.api.i18n;

    return [
      {
        icon: IconHeaderRow20,
        title: i18n.t('tools.table.headerRow'),
        name: 'table-heading-row',
        // A switch: it toggles in place and the menu stays open (Notion U161).
        isActive: (): boolean => this.model.withHeadings,
        onActivate: (): void => this.toggleHeadingRow(),
      },
      {
        icon: IconHeaderColumn20,
        title: i18n.t('tools.table.headerColumn'),
        name: 'table-heading-column',
        // A switch: it toggles in place and the menu stays open (Notion U161).
        isActive: (): boolean => this.model.withHeadingColumn,
        onActivate: (): void => this.toggleHeadingColumn(),
      },
      {
        icon: IconCollapseFullscreen20,
        title: i18n.t('tools.table.fitToPageWidth'),
        name: 'table-fit-to-page-width',
        closeOnActivate: true,
        onActivate: (): void => this.fitToPageWidth(),
      },
      {
        icon: IconExpandFullscreen20,
        title: i18n.t('tools.table.fullWidth'),
        name: 'table-full-width',
        isActive: this.model.stretched,
        closeOnActivate: true,
        onActivate: (): void => this.toggleFullWidth(),
      },
      {
        icon: IconExpandDiagonal20,
        title: i18n.t('tools.table.openFullScreen'),
        name: 'table-open-fullscreen',
        closeOnActivate: true,
        onActivate: (): void => this.fullscreen.open(),
      },
      {
        icon: IconTextSizeLarge20,
        title: i18n.t('tools.table.textSize'),
        name: 'table-text-size',
        children: {
          width: menuWidthPx('table-text-size', i18n.getLocale?.()),
          items: [
            {
              icon: IconTextSizeSmall20,
              title: i18n.t('tools.table.compactText'),
              name: 'table-text-compact',
              isActive: this.model.textSize === 'compact',
              closeOnActivate: true,
              onActivate: (): void => this.setTextSize('compact'),
            },
            {
              icon: IconTextSizeLarge20,
              title: i18n.t('tools.table.comfortableText'),
              name: 'table-text-comfortable',
              isActive: this.model.textSize === 'comfortable',
              closeOnActivate: true,
              onActivate: (): void => this.setTextSize('comfortable'),
            },
          ],
        },
      },
    ];
  }

  private toggleHeadingRow(): void {
    const next = !this.model.withHeadings;

    this.model.setWithHeadings(next);
    updateHeadingStyles(this.gridElement, next);
    this.block?.dispatchChange();
  }

  private toggleHeadingColumn(): void {
    const next = !this.model.withHeadingColumn;

    this.model.setWithHeadingColumn(next);
    updateHeadingColumnStyles(this.gridElement, next);
    this.block?.dispatchChange();
  }

  private setTextSize(size: TableTextSize): void {
    if (this.model.textSize === size) {
      return;
    }

    this.model.setTextSize(size);
    updateTextSizeStyles(this.gridElement, size);
    this.block?.dispatchChange();
  }

  private toggleFullWidth(): void {
    const next = !this.model.stretched;

    this.model.setStretched(next);

    // Only the core style manager renders full-width; the model just round-trips it.
    if (this.block) {
      this.block.stretched = next;
    }

    this.block?.dispatchChange();
  }

  /**
   * Notion's "Fit to page width": drop the custom column widths and snap the
   * table back to the page/column width.
   *
   * This is the ONLY way back to fluid mode. The first pointerdown on a resize
   * handle pins the whole table to pixels (TableResize.applyWidths) and every
   * later render keeps those pixels, so without this action a single resize was
   * a permanent, irreversible conversion.
   */
  public fitToPageWidth(): void {
    const gridEl = this.gridElement;

    if (!gridEl) {
      return;
    }

    this.model.setColWidths(undefined);
    applyFluidWidths(gridEl);
    this.subsystems.refreshResize(gridEl);
    this.block?.dispatchChange();
  }

  public rendered(): void {
    if (!this.element || this.initialContent === null) {
      return;
    }

    // Apply full-width via the core Block.stretched setter. The model
    // round-trips the flag but only the core style manager renders it.
    if (this.block) {
      this.block.stretched = this.model.stretched;
    }

    const gridEl = this.gridElement;

    if (!gridEl) {
      return;
    }

    const content = this.initialContent;

    if (this.readOnly) {
      // Keep the pending content instead of dropping it. The read-only mount
      // creates NO blocks — it paints legacy cell strings as inert markup — and
      // the model normalizes those strings to `{ blocks: [] }`, so this field is
      // the last place the text exists. setReadOnly(false) consumes it.
      // (regression: a collaboration session boots read-only until sync
      // completes, and every legacy cell lost its text when the veto lifted.)
      mountCellBlocksReadOnly(gridEl, this.withModelBlocks(content), this.api, this.blockId ?? '');
      const snap = this.model.snapshot();

      applyCellColors(gridEl, snap.content);
      applyCellPlacements(gridEl, snap.content);
      this.subsystems.initScrollHazeOnly(gridEl);

      return;
    }

    this.initialContent = null;

    const ghostIds = this.runTransactedStructuralOp(() => {
      const initializedContent = this.fillCellsInOneWrite(this.withModelBlocks(content)) ?? content;

      // When a new table is created with empty content, the DOM grid already has
      // the correct dimensions but the model has zero rows. Pre-populate the
      // model with an empty grid so populateNewCells can sync blocks via
      // addBlockToCell (which requires valid row/col bounds).
      const contentForModel = this.isNewTable && initializedContent.length === 0
        ? Array.from(gridEl.querySelectorAll(`[${ROW_ATTR}]`), (row) => {
          const cellCount = row.querySelectorAll(`[${CELL_ATTR}]`).length;

          return Array.from({ length: cellCount }, () => ({ blocks: [] as string[] }));
        })
        : initializedContent;

      this.model.replaceAll({
        ...this.model.snapshot(),
        content: contentForModel,
      });

      // A peer's new table: that peer makes the cells' blocks and sends them.
      // Making them here too would give each cell two.
      if (this.isNewTable && !this.api.blocks.isApplyingRemoteChange) {
        populateNewCells(gridEl, this.cellBlocks);
      }

      return this.removeEmptyGhostChildren();
    }, true);

    this.promoteGhostChildren(ghostIds);
    this.persistRepairedIds(SYNC_SETTLE_MAX_FRAMES);

    // A document render runs inside the sync window too, so a dangling
    // reference is kept like a replay's and must be filled the same way.
    if (this.api.blocks.isSyncingFromYjs) {
      // Cells still empty then have no author left (a stored table without
      // rows): stand-ins, of which peers keep one.
      const unfilled = this.isNewTable && this.api.blocks.isApplyingRemoteChange
        ? this.model.snapshot().content.flat().filter(isCellWithBlocks).map(cell => cellKey(cell.rowId ?? '', cell.id ?? ''))
        : [];

      this.fillUnresolvedCellsAfterSync(this.setDataGeneration, SYNC_SETTLE_MAX_FRAMES, undefined, new Set(unfilled));
    }

    // A table rendered hidden (inside a collapsed toggle) measures 0px columns.
    // That is no width: a new column built from it gets 0px, which normalize
    // rejects, dropping every width. Leave it unset and measure again next time.
    // A stored value is the document's and is kept as it is. Only a load and a
    // new empty table measure one. A paste, an insert with content, an undo or
    // a redo draws the data it got: a width added here would make the copy
    // differ from its source. A load runs inside the sync window too.
    const measures = this.api.blocks.isRenderingDocument || (this.isNewTable && !this.api.blocks.isSyncingFromYjs);

    if (this.model.initialColWidth === undefined && measures) {
      const widths = this.model.colWidths ?? readPixelWidths(gridEl);
      const measured = widths.length > 0 ? computeInitialColWidth(widths) : 0;

      this.model.setInitialColWidth(measured > 0 ? measured : undefined);
    }

    this.subsystems.initAll(gridEl);
    const snapInit = this.model.snapshot();
    applyCellColors(gridEl, snapInit.content);
    applyCellPlacements(gridEl, snapInit.content);

    if (this.isNewTable) {
      this.subsystems.cellSelectionSubsystem?.selectRange({ minRow: 0, maxRow: 0, minCol: 0, maxCol: 0 });
    }
  }

  /**
   * Toggle read-only mode in place without re-rendering.
   * Entering readonly tears down all interactive subsystems and cell blocks;
   * exiting readonly recreates them.
   */
  public setReadOnly(state: boolean): void {
    const wrapper = this.element;
    const gridEl = this.gridElement;

    if (!wrapper || !gridEl) {
      return;
    }

    this.readOnly = state;

    if (state) {
      // The dispatcher keeps duplicates, so a second on() would leak a listener.
      this.api.events.off('block changed', this.recordReadOnlyAdd);
      this.api.events.on('block changed', this.recordReadOnlyAdd);
      // Entering readonly: tear down interactive subsystems
      this.teardownSubsystems();
      this.cellBlocks?.destroy();
      this.cellBlocks = null;

      // Remove grip overlay
      if (this.gripOverlay) {
        this.gripOverlay.remove();
        this.gripOverlay = null;
      }

      // Update wrapper classes and attributes
      WRAPPER_EDIT_CLASSES.forEach(cls => wrapper.classList.remove(cls));
      wrapper.setAttribute('data-blok-table-readonly', '');

      // Mount cell content as non-interactive
      const snap = this.model.snapshot();

      mountCellBlocksReadOnly(gridEl, snap.content, this.api, this.blockId ?? '');
    } else {
      // Exiting readonly: restore interactive subsystems
      wrapper.removeAttribute('data-blok-table-readonly');
      WRAPPER_EDIT_CLASSES.forEach(cls => wrapper.classList.add(cls));

      // Create grip overlay
      const overlay = document.createElement('div');

      overlay.setAttribute('data-blok-table-grip-overlay', '');
      overlay.style.position = 'absolute';
      overlay.style.inset = '0';
      overlay.style.pointerEvents = 'none';
      wrapper.appendChild(overlay);
      this.gripOverlay = overlay;

      // Initialize cell blocks and subsystems
      this.initCellBlocks(gridEl);

      // The read-only mount path creates no blocks at all: legacy cell strings
      // are painted as inert markup and empty cells ({ blocks: [] }, produced by
      // migrating empty source cells) get nothing. Both leave the cell without a
      // contenteditable target, and the legacy text exists nowhere but the
      // pending content. Run the fresh-render edit path (initializeCells) over
      // that pending content here — the read-only render must stay
      // non-mutating, so this transition is the first legal place to convert.
      // Wrapped in a structural op so the freshly constructed cellBlocks
      // mutation handler defers the synthesized block-added events instead of
      // double-claiming them.
      // (regressions: legacy cell text erased on the collaborative read-only
      // boot; published-article tables with empty cells became un-editable on
      // the read-only→edit toggle.)
      const pendingContent = this.initialContent;

      this.initialContent = null;

      const ghostIds = this.runTransactedStructuralOp(() => {
        if (pendingContent !== null) {
          // Detach the read-only markup before converting. Whatever is left in a
          // container is either an inert text div that would keep rendering the
          // old text beside the new block, or a mounted holder that
          // mountBlocksInCell reads as already-owned by another container and
          // DUPLICATES — which is how repeated toggles grew a cell's children.
          gridEl.querySelectorAll<HTMLElement>(ownCells(` > [${CELL_BLOCKS_ATTR}]`))
            .forEach(container => container.replaceChildren());

          const initializedContent = this.cellBlocks?.initializeCells(this.withModelBlocks(pendingContent)) ?? pendingContent;

          this.model.replaceAll({
            ...this.model.snapshot(),
            content: initializedContent,
          });
        }

        this.claimBlocksAddedWhileReadOnly();

        gridEl.querySelectorAll<HTMLElement>(ownCells()).forEach(cell => {
          this.cellBlocks?.ensureCellHasBlock(cell);
        });

        return this.removeEmptyGhostChildren();
      }, true);

      this.promoteGhostChildren(ghostIds);
      this.persistRepairedIds(SYNC_SETTLE_MAX_FRAMES);

      this.keyboardNavCleanup = setupKeyboardNavigation(gridEl, this.cellBlocks);
      this.subsystems.initAll(gridEl);
    }

    if (this.fullscreen.isOpen) {
      this.fullscreen.syncReadOnly();
    }
  }

  /**
   * Puts each block added under this table while read-only into the cell of
   * its flat neighbour, as the edit-mode claim does. Flat order, so a block
   * next to an earlier one finds that one already in its cell.
   */
  private claimBlocksAddedWhileReadOnly(): void {
    this.api.events.off('block changed', this.recordReadOnlyAdd);

    const tableId = this.blockId;
    const ids = [...this.addedWhileReadOnly];

    this.addedWhileReadOnly.clear();

    if (tableId === undefined) {
      return;
    }

    ids
      .filter(id => this.api.blocks.getById(id)?.parentId === tableId && this.model.findCellForBlock(id) === null)
      .map(id => ({ id, index: this.api.blocks.getBlockIndex(id) }))
      .filter((entry): entry is { id: string; index: number } => entry.index !== undefined)
      .sort((a, b) => a.index - b.index)
      .forEach(({ id, index }) => this.cellBlocks?.claimIntoNeighbourCell(id, index));
  }

  /**
   * Blocks that claim this table as parent but no cell lists ("ghost
   * children", e.g. left by stale saved data). An empty ghost is deleted, so a
   * damaged doc with many empty copies does not flood the page. A ghost with
   * content is returned for {@link promoteGhostChildren}: deleting it would
   * lose text that read-only boot and the Saver keep.
   *
   * Must be called after initializeCells() and model.replaceAll() so the model's
   * blockCellMap is fully populated.
   */
  private removeEmptyGhostChildren(): string[] {
    const tableId = this.blockId;

    if (tableId === undefined) {
      return [];
    }

    const ghosts = this.api.blocks.getChildren(tableId)
      .filter(child => this.model.findCellForBlock(child.id) === null);

    // Reverse index order so removals don't shift indices
    ghosts
      .filter(child => child.isEmpty)
      .map(child => this.api.blocks.getBlockIndex(child.id))
      .filter((index): index is number => index !== undefined)
      .sort((a, b) => b - a)
      .forEach(index => {
        void this.api.blocks.delete(index);
      });

    return ghosts.filter(child => !child.isEmpty).map(child => child.id);
  }

  /**
   * Moves ghost children out of the table to right after it, under the
   * table's own parent (the root only when the table is at the root), so a
   * table in a toggle keeps them in the toggle. A repair written to the doc,
   * not an undo step of its own.
   */
  private promoteGhostChildren(ids: string[]): void {
    if (ids.length === 0) {
      return;
    }

    const tableParentId = this.blockId === undefined ? null : this.api.blocks.getById(this.blockId)?.parentId ?? null;

    // Last first: each one lands right after the table, so order is kept.
    const promote = (): void => [...ids].reverse().forEach(id => this.api.blocks.setBlockParent(id, tableParentId));

    if (this.api.blocks.transactWithoutCapture) {
      this.api.blocks.transactWithoutCapture(promote);
    } else {
      promote();
    }
  }

  public save(_blockContent: HTMLElement): TableData {
    const data = this.model.snapshot();

    // Filter out block IDs that don't belong to this table.
    // Corrupted data may contain cross-table references or phantom IDs
    // (blocks deleted but matrix not updated); persisting them causes DOM
    // node stealing and data loss on subsequent renders.
    const tableId = this.blockId ?? '';
    const gridEl = this.gridElement;
    // One pass over the grid instead of a search per cell: a drag saves the
    // table on every step. The first cell at a coordinate wins, as querySelector did.
    const cellsByCoordinate = new Map<string, HTMLElement>();

    gridEl?.querySelectorAll<HTMLElement>(`:scope > tbody > [${ROW_ATTR}] > [${CELL_ATTR}]`).forEach((cellEl) => {
      const key = `${cellEl.getAttribute(CELL_ROW_ATTR)}:${cellEl.getAttribute(CELL_COL_ATTR)}`;

      if (!cellsByCoordinate.has(key)) {
        cellsByCoordinate.set(key, cellEl);
      }
    });

    data.content = data.content.map((row, rowIndex) =>
      row.map((cell, colIndex) => {
        if (!isCellWithBlocks(cell)) {
          return cell;
        }

        const cellEl = cellsByCoordinate.get(`${rowIndex}:${colIndex}`);
        const container = cellEl?.querySelector<HTMLElement>(`[${CELL_BLOCKS_ATTR}]`) ?? null;

        const filtered = cell.blocks.filter(blockId => {
          const block = this.api.blocks.getById?.(blockId);

          if (block == null) {
            return false;
          }

          const parentId = block.parentId ?? '';

          if (parentId === tableId) {
            return true;
          }

          // Ownership repair: the model references the block AND its holder
          // is visibly mounted in this very cell, but the parent link was
          // never (or no longer) set. Dropping the reference here silently
          // unparents visible cell content into a top-level orphan that
          // reloads at the bottom of / below the table (images-drift
          // regression). Re-adopt it — unless another table owns it.
          const mountedHere = container?.querySelector(
            `[data-blok-id="${CSS.escape(blockId)}"]`
          ) != null;

          if (parentId === '' && mountedHere) {
            this.api.blocks.setBlockParent(blockId, tableId);

            return true;
          }

          return false;
        });

        // Recover from a stale model snapshot: if the model says this cell is
        // empty but the live DOM still has child blocks parented to the table
        // here, harvest their ids from the DOM. Without this guard, a
        // mid-render snapshot can persist empty cells to Yjs and become an
        // attractor state that later undo presses revert to — see
        // table-undo-redo-orphans regression.
        if (filtered.length === 0 && gridEl) {
          const harvested = container
            ? Array.from(container.querySelectorAll<HTMLElement>('[data-blok-id]'))
              .map(el => el.getAttribute('data-blok-id') ?? '')
              .filter(id => {
                if (!id || this.cellBlocks?.isAwaitingCell(id) === true) {
                  return false;
                }
                const block = this.api.blocks.getById?.(id);

                return block != null && (block.parentId ?? '') === tableId;
              })
            : [];

          if (harvested.length > 0) {
            return { ...cell, blocks: harvested };
          }
        }

        // WYSIWYG completeness: a block parented to this table and visibly
        // mounted in this cell's container MUST be saved as part of the cell,
        // even if the model never recorded it (a DOM move performed by core
        // code without a block event). Dropping it lets the saver's
        // view-reference guard unparent visible content into a top-level
        // orphan. Skip ids tracked by the model in some cell — those are
        // either already in `filtered` or deliberately elsewhere.
        const mountedUntracked = container
          ? Array.from(container.querySelectorAll<HTMLElement>('[data-blok-id]'))
            .map(el => el.getAttribute('data-blok-id') ?? '')
            .filter(id => {
              if (!id || filtered.includes(id) || this.model.findCellForBlock(id) !== null
                || this.cellBlocks?.isAwaitingCell(id) === true) {
                return false;
              }

              const block = this.api.blocks.getById?.(id);

              return block != null && (block.parentId ?? '') === tableId;
            })
          : [];

        const merged = [...filtered, ...mountedUntracked];

        return { ...cell, blocks: this.reorderToDomOrder(merged, rowIndex, colIndex) };
      })
    );

    return data;
  }

  /**
   * WYSIWYG backstop: reorder a cell's block ids to match the visible DOM
   * order of their holders. The model is kept in sync on every insert/move,
   * but if any path ever reorders the DOM without syncing the model, the
   * DOM — what the user sees — must win at save time (images-drift-to-cell-
   * bottom regression). Only applies when EVERY id resolves to a holder
   * inside the cell's container; a partially-mounted cell (mid-rebuild
   * transitional state) keeps the model order rather than guessing.
   */
  private reorderToDomOrder(blockIds: string[], rowIndex: number, colIndex: number): string[] {
    if (blockIds.length < 2) {
      return blockIds;
    }

    const cellEl = this.gridElement?.querySelector<HTMLElement>(
      `:scope > tbody > [${ROW_ATTR}] > [${CELL_ATTR}][${CELL_ROW_ATTR}="${rowIndex}"][${CELL_COL_ATTR}="${colIndex}"]`
    );
    const container = cellEl?.querySelector<HTMLElement>(`[${CELL_BLOCKS_ATTR}]`);

    if (!container) {
      return blockIds;
    }

    const positions = new Map<string, number>();

    Array.from(container.querySelectorAll<HTMLElement>('[data-blok-id]')).forEach((holder, index) => {
      const id = holder.getAttribute('data-blok-id');

      if (id !== null && !positions.has(id)) {
        positions.set(id, index);
      }
    });

    if (!blockIds.every(id => positions.has(id))) {
      return blockIds;
    }

    return [...blockIds].sort((a, b) => (positions.get(a) ?? 0) - (positions.get(b) ?? 0));
  }

  public validate(savedData: TableData): boolean {
    // Require at least one row AND every row to have columns. A zero-column
    // row (e.g. [[]]) passes a naive length check but then desyncs the
    // DEFAULT_COLS DOM fallback against a 0-column model.
    return (
      savedData.content.length > 0 &&
      savedData.content.every(row => Array.isArray(row) && row.length > 0)
    );
  }

  /**
   * Update table with new data in-place (undo/redo, blocks.update).
   * Re-renders the grid and re-mounts the cell blocks the new data names.
   */
  public setData(newData: Partial<TableData>): void {
    this.setDataGeneration++;
    this.stopCellWatch();
    const currentGeneration = this.setDataGeneration;

    // The new data is the whole record (an undo replay hands over the full
    // doc record). Merging the old snapshot in would keep a key the replay
    // removed, e.g. the colWidths of a first resize.
    const raced = this.api.blocks.isApplyingRemoteChange && newData.content !== undefined
      ? dropRacedDeletedColumns(this.model.snapshot().content, newData.content, id => this.api.blocks.getById?.(id)?.isEmpty === true)
      : null;
    const incoming = raced === null ? newData : { ...newData, content: raced.content };

    raced?.droppedBlocks.forEach(id => this.droppedCellBlocks.add(id));

    const normalized = normalizeTableData(incoming as TableData, this.config);
    const restoredIds = new Set<string>();
    const before = this.model.snapshot();
    const contentBefore = before.content;

    if (this.api.blocks.isApplyingRemoteChange && this.storedGridKeyed) {
      this.rememberNamedCells();
    }
    this.storedGridKeyed = isKeyedGrid(newData.content);

    if (this.api.blocks.isSyncingFromYjs && !this.api.blocks.isApplyingRemoteChange) {
      // Capture local-undo additions before replacing the old cell snapshot.
      normalized.content.forEach((row, rowIndex) => {
        row.forEach((cell, colIndex) => {
          if (!isCellWithBlocks(cell)) {
            return;
          }
          const previousCell = contentBefore[rowIndex]?.[colIndex];
          const previousIds = previousCell !== undefined && isCellWithBlocks(previousCell) ? previousCell.blocks : [];

          cell.blocks.forEach(id => {
            if (!previousIds.includes(id)) {
              restoredIds.add(id);
            }
          });
        });
      });
    }

    // Pending content means the grid on screen was never filled.
    const isGridFilled = !this.readOnly && this.initialContent === null;

    this.initialContent = normalized.content;
    this.model.replaceAll(normalized);

    // Only the core block holder draws full width (see rendered()).
    if (this.block) {
      this.block.stretched = this.model.stretched;
    }
    this.idsToPersist = this.api.blocks.isApplyingRemoteChange && lacksTableIds(normalized.content);

    const paddedCells = this.api.blocks.isSyncingFromYjs
      ? mergePaddedCells(incoming.content, this.model.snapshot().content)
      : new Set<string>();

    if (isGridFilled && this.drawNewLooks(before, normalized.content, currentGeneration)) {
      return;
    }

    // Only delete cell blocks during normal updates, not Yjs undo/redo.
    // During Yjs sync, the child cell blocks are managed by Yjs and will be
    // reattached via mountBlocksInCell(). Deleting them here would destroy
    // the block data that Yjs is restoring, causing empty cells after undo.
    // Blocks the new content still names must survive: initializeCells below
    // re-mounts them, and core merges a partial update with the old data.
    if (!this.api.blocks.isSyncingFromYjs) {
      const keptIds = new Set(this.withModelBlocks(normalized.content).flat().flatMap(cell =>
        isCellWithBlocks(cell) && cell.mergedInto === undefined ? cell.blocks : []
      ));

      this.runStructuralOp(() => {
        this.cellBlocks?.deleteBlocksExcept(keptIds);
      }, true);
    }

    this.cellBlocks?.destroy();

    const oldElement = this.element;

    if (!oldElement?.parentNode) {
      return;
    }

    // If a newer setData call has started, bail out. The newer call will
    // handle the full DOM rebuild and block initialization, so continuing
    // here would create blocks that the newer call immediately orphans.
    if (currentGeneration !== this.setDataGeneration) {
      return;
    }

    const savedSelectionRange = this.subsystems.cellSelectionSubsystem?.getSelectedRange() ?? null;
    const savedGripIndices = this.subsystems.rowColControlsSubsystem?.getVisibleGripIndices() ?? null;

    this.teardownSubsystems();

    const oldGrid = this.gridElement;
    const kept = isGridFilled && oldGrid !== null
      ? findCellsToKeep(oldGrid, this.withModelBlocks(normalized.content), this.api, this.blockId ?? '')
      : new Map<string, HTMLTableCellElement>();

    if (kept.size > 0 && oldGrid !== null) {
      this.patchGrid(oldGrid, kept);
    } else {
      oldElement.parentNode.replaceChild(this.render(), oldElement);
    }

    const gridEl = this.gridElement;

    if (!gridEl) {
      return;
    }

    if (this.readOnly) {
      // The read-only mount clones a holder still inside a cell container, so
      // free the holders from the old grid first.
      oldGrid?.querySelectorAll(ownCells(` > [${CELL_BLOCKS_ATTR}]`)).forEach(container => container.replaceChildren());
      // Same mount as rendered(): initialContent stays pending for setReadOnly(false).
      mountCellBlocksReadOnly(gridEl, this.withModelBlocks(this.initialContent ?? []), this.api, this.blockId ?? '');
      const snapRO = this.model.snapshot();
      applyCellColors(gridEl, snapRO.content);
      applyCellPlacements(gridEl, snapRO.content);

      return;
    }

    // Check generation before initializeCells — if a re-entrant setData
    // was triggered during render() or replaceChild(), bail out.
    if (currentGeneration !== this.setDataGeneration) {
      return;
    }

    const isSyncReplay = this.api.blocks.isSyncingFromYjs;

    this.runStructuralOp(() => {
      const setDataContent = this.cellBlocks?.initializeCells(
        this.withModelBlocks(this.initialContent ?? []),
        new Set(kept.keys())
      ) ?? this.initialContent ?? [];

      // Check generation after initializeCells — if a re-entrant setData
      // was triggered during block insertion inside initializeCells, bail
      // out to avoid overwriting the newer call's model and controls.
      if (currentGeneration !== this.setDataGeneration) {
        return;
      }

      // When an undo replay reverts content to empty, the DOM grid has its
      // default dimensions but the model has zero rows. Reflect the grid
      // shape in the model with empty cells so subsequent operations have
      // valid bounds. Do NOT call populateNewCells here — fabricating new
      // paragraph blocks during a Yjs replay creates orphans that survive
      // the next undo cycle (regression: table-undo-redo-orphans).
      // If Yjs actually contains child blocks for those cells they will
      // arrive via separate block-add events.
      if (this.api.blocks.isSyncingFromYjs && setDataContent.length === 0 && gridEl) {
        const emptyGridContent = Array.from(gridEl.querySelectorAll(`[${ROW_ATTR}]`), (row) => {
          const cellCount = row.querySelectorAll(`[${CELL_ATTR}]`).length;

          return Array.from({ length: cellCount }, () => ({ blocks: [] as string[] }));
        });

        this.model.replaceAll({
          ...this.model.snapshot(),
          content: emptyGridContent,
        });

        // A peer cleared the table: no block will come for these cells, so
        // the fill after the sync window must give each one a stand-in.
        if (this.api.blocks.isApplyingRemoteChange) {
          this.model.snapshot().content.flat().filter(isCellWithBlocks).forEach(cell => {
            paddedCells.add(cellKey(cell.rowId ?? '', cell.id ?? ''));
          });
        }
      } else {
        this.model.replaceAll({
          ...this.model.snapshot(),
          content: setDataContent,
        });
      }

      this.initialContent = null;
    }, true);

    if (currentGeneration !== this.setDataGeneration) {
      return;
    }

    // blocks.update can reorder a cell's lines in data only. A replay mounts
    // and re-sorts holders by flat order, so the flat order must follow. A
    // replay brings its own order: moving here would write to the shared doc.
    if (!this.api.blocks.isSyncingFromYjs) {
      this.reorderChildrenToGrid(this.model.snapshot().content);
    }

    this.subsystems.initAll(gridEl);

    const cellSelection = this.subsystems.cellSelectionSubsystem;

    const restoredRange = savedSelectionRange === null
      ? null
      : remapSelectionRange(savedSelectionRange, contentBefore, this.model.snapshot().content);

    if (restoredRange !== null && cellSelection !== null) {
      cellSelection.selectRange(restoredRange);
    }

    const rowColControls = this.subsystems.rowColControlsSubsystem;

    if (savedGripIndices !== null && rowColControls !== null) {
      rowColControls.restoreVisibleGrips(savedGripIndices.col, savedGripIndices.row);
    }

    const snapSet = this.model.snapshot();
    applyCellColors(gridEl, snapSet.content);
    applyCellPlacements(gridEl, snapSet.content);
    this.persistRepairedIds(SYNC_SETTLE_MAX_FRAMES);

    if (isSyncReplay) {
      // Catch blocks already restored by sibling Yjs ops in this same replay
      // batch — they may be sitting at the top level waiting to be reattached
      // to their original cell. Without this, multi-cell undo restoration
      // leaves cell content as orphan top-level blocks.
      this.cellBlocks?.reclaimReferencedBlocks();
      this.reclaimAfterSync(currentGeneration, restoredIds, paddedCells);
    }
  }

  /**
   * New data with only other colors and placements draws just those cells. False when it changed more, or when a cell does not show its blocks.
   */
  private drawNewLooks(before: TableData, raw: LegacyCellContent[][], generation: number): boolean {
    const gridEl = this.gridElement;

    if (
      this.api.blocks.isApplyingRemoteChange
      || gridEl === null || !this.element?.parentNode || this.subsystems.isInUse
    ) {
      return false;
    }

    const after = this.model.snapshot();
    const looks = findNewLooks(before, after);

    if (looks === null || !showsEveryBlock(gridEl, raw, after.content)) {
      return false;
    }

    this.initialContent = null;
    applyNewLooks(gridEl, looks);

    // A range drawn again is a new range: its drag start and its keyboard steps are gone.
    const range = this.subsystems.cellSelectionSubsystem?.getSelectedRange() ?? null;

    if (range !== null) {
      this.subsystems.cellSelectionSubsystem?.selectRange(range);
    }
    // Blocks come late only in a replay.
    if (!this.api.blocks.isSyncingFromYjs) {
      return true;
    }
    // Every cell shows its blocks here, so the two passes below run only if one moves.
    this.cellWatch = watchCells(gridEl);
    this.reclaimAfterSync(generation, new Set(), new Set());

    return true;
  }

  private stopCellWatch(): void {
    this.cellWatch?.stop();
    this.cellWatch = null;
  }

  /**
   * Yjs sometimes restores sibling blocks after the sync transaction commits,
   * so look for blocks that arrived late on the next microtask.
   */
  private reclaimAfterSync(generation: number, restoredIds: Set<string>, paddedCells: Set<string>): void {
    void Promise.resolve().then(() => {
      if (generation !== this.setDataGeneration) {
        return;
      }
      if (this.cellWatch?.isUntouched() !== true) {
        this.cellBlocks?.reclaimReferencedBlocks();
      }
      this.fillUnresolvedCellsAfterSync(generation, SYNC_SETTLE_MAX_FRAMES, restoredIds, paddedCells);
    });
  }

  /**
   * Draw the model on the grid already on screen. Same result as render(),
   * but the kept cells, their lines and the wrapper stay as they are.
   */
  private patchGrid(gridEl: HTMLElement, kept: ReadonlyMap<string, HTMLTableCellElement>): void {
    this.isNewTable = false;
    this.grid.patchFromModel(gridEl, this.model, kept);

    if (this.model.colWidths) {
      applyPixelWidths(gridEl, this.model.colWidths);
    } else {
      applyFluidWidths(gridEl);
    }
    updateHeadingStyles(gridEl, this.model.withHeadings);
    updateHeadingColumnStyles(gridEl, this.model.withHeadingColumn);
    updateTextSizeStyles(gridEl, this.model.textSize);
    this.initCellBlocks(gridEl);
    this.keyboardNavCleanup = setupKeyboardNavigation(gridEl, this.cellBlocks);
  }

  /**
   * Write made-up ids to the shared doc once the sync window closes. Untracked:
   * the user did nothing. Every peer makes up the same ids, so peers writing
   * them at once agree.
   */
  private persistRepairedIds(framesLeft: number): void {
    if (!this.idsToPersist || this.readOnly) {
      return;
    }

    requestAnimationFrame(() => {
      if (!this.idsToPersist || this.readOnly) {
        return;
      }

      if (this.api.blocks.isSyncingFromYjs) {
        if (framesLeft > 1) {
          this.persistRepairedIds(framesLeft - 1);
        }

        return;
      }

      this.idsToPersist = false;
      this.block?.dispatchChange({ derived: true });
    });
  }

  /**
   * Wait for the sync window to close (it stays open through a frame), then
   * fill cells whose referenced blocks never arrived.
   */
  private fillUnresolvedCellsAfterSync(
    generation: number,
    framesLeft: number,
    restoredIds = new Set<string>(),
    paddedCells = new Set<string>()
  ): void {
    requestAnimationFrame(() => {
      if (generation !== this.setDataGeneration || this.readOnly) {
        return;
      }

      if (this.api.blocks.isSyncingFromYjs) {
        if (framesLeft > 1) {
          this.fillUnresolvedCellsAfterSync(generation, framesLeft - 1, restoredIds, paddedCells);
        } else {
          this.stopCellWatch();
        }

        return;
      }

      if (this.cellWatch?.isUntouched() !== true) {
        this.cellBlocks?.fillCellsWithUnresolvedBlocks(paddedCells);
      }
      this.stopCellWatch();
      this.cellBlocks?.yieldRepairsToPeers(restoredIds);
      this.cellBlocks?.yieldLostConversion();
      this.dropBlocksOfRemovedCells();
      this.cellBlocks?.deleteDroppedCellBlocks(this.droppedCellBlocks);
      this.droppedCellBlocks.clear();
    });
  }

  private rememberNamedCells(): void {
    this.model.snapshot().content.flat().filter(isCellWithBlocks).forEach(cell => {
      const key = cellKey(cell.rowId ?? '', cell.id ?? '');

      cell.blocks.filter(id => !this.namedBeforePeerWrite.has(id)).forEach(id => this.namedBeforePeerWrite.set(id, key));
    });
  }

  /**
   * A peer's row or column delete merged with this editor's block in that row
   * or column (a split, a new column's cell) leaves the block under the table
   * with no cell. Nothing shows it, and save or a reload moves it out of the
   * table. Delete it as the row or column delete would have.
   *
   * Only an editor whose cell named the block does this, so a peer block whose
   * cell reference has not arrived yet is left alone. A block whose cell still
   * exists is not touched. Cells are told apart by their stored ids only.
   */
  private dropBlocksOfRemovedCells(): void {
    const tableId = this.blockId;

    if (!this.storedGridKeyed) {
      this.namedBeforePeerWrite.clear();

      return;
    }

    const snapshot = this.model.snapshot().content.flat().filter(isCellWithBlocks);
    const named = new Set(snapshot.flatMap(cell => cell.blocks));
    const cells = new Set(snapshot.map(cell => cellKey(cell.rowId ?? '', cell.id ?? '')));
    const orphans = [...this.namedBeforePeerWrite]
      .filter(([id, key]) => !named.has(id) && !cells.has(key) && this.api.blocks.getById(id)?.parentId === tableId)
      .map(([id]) => id);

    this.namedBeforePeerWrite.clear();

    if (orphans.length > 0 && tableId !== undefined) {
      this.api.blocks.transactWithoutCapture?.(() => this.cellBlocks?.deleteBlocks(orphans, false));
    }
  }

  public onPaste(event: HTMLPasteEvent): void {
    const content = event.detail.data;
    const rows = ownPastedRows(content);
    // Logical grid: spans are honoured, covered slots carry mergedInto and
    // colors sit at their logical (not physical) coordinates.
    const direction = pastedGridDirection(content);
    const tableContent = parsePastedTable(rows, cell => readPastedCell(cell, direction));

    const isTh = (cell: Element | undefined): boolean => cell?.tagName === 'TH';
    const hasTheadHeadings = rows.some(row => row.parentElement?.tagName === 'THEAD');
    const firstRowCells = rows[0] === undefined ? [] : ownPastedCells(rows[0]);
    // A th opening every row is a heading column. One row is a header row instead.
    const withHeadingColumn = rows.length >= 2 && rows.every(row => isTh(ownPastedCells(row)[0]));
    // Only the markup heads a row, never the row count: a heading column alone
    // puts a th in the first row too, so the whole row must be th.
    const withHeadings = hasTheadHeadings || (firstRowCells.length > 0 && firstRowCells.every(isTh));
    // A table Blok copied says its own layout, so nothing is guessed for it.
    const copied = readCopiedTableLayout(content, tableContent[0]?.length ?? 0);

    this.initialContent = tableContent;
    this.model.setWithHeadings(copied?.withHeadings ?? withHeadings);
    this.model.setWithHeadingColumn(copied?.withHeadingColumn ?? withHeadingColumn);
    this.model.setColWidths(copied?.colWidths);

    if (copied?.initialColWidth !== undefined) {
      this.model.setInitialColWidth(copied.initialColWidth);
    }
    // Push the parsed grid into the model BEFORE render() so the merge-aware
    // path (createGridFromModel) builds the DOM with colspan/rowspan.
    this.model.replaceAll({
      ...this.model.snapshot(),
      content: tableContent,
    });

    this.runStructuralOp(() => {
      this.cellBlocks?.deleteAllBlocks();
    }, true);
    this.cellBlocks?.destroy();
    this.teardownSubsystems();

    const oldElement = this.element;

    if (!oldElement?.parentNode) {
      return;
    }

    const newElement = this.render();

    oldElement.parentNode.replaceChild(newElement, oldElement);

    const gridEl = this.gridElement;

    if (!this.readOnly && gridEl) {
      this.runStructuralOp(() => {
        const pasteContent = this.cellBlocks?.initializeCells(this.initialContent ?? []) ?? this.initialContent ?? [];

        this.model.replaceAll({
          ...this.model.snapshot(),
          content: pasteContent,
        });
        this.initialContent = null;
      }, true);

      this.subsystems.initAll(gridEl);
      const snapPaste = this.model.snapshot();
      applyCellColors(gridEl, snapPaste.content);
      applyCellPlacements(gridEl, snapPaste.content);
    }
  }

  public destroy(): void {
    this.api.events.off('block changed', this.recordReadOnlyAdd);
    this.fullscreen.destroy();
    this.bleedCleanup?.();
    this.bleedCleanup = null;
    this.tintCleanup?.();
    this.tintCleanup = null;
    this.unregisterRestrictedTools?.();
    this.unregisterRestrictedTools = null;

    // Only delete cell blocks during normal removal, not Yjs undo.
    // When the table is removed via Yjs undo, its child cell blocks are managed
    // by Yjs and will be restored during redo. Deleting them here would make
    // redo create empty paragraphs instead of restoring the original content.
    if (!this.api.blocks.isSyncingFromYjs) {
      this.cellBlocks?.deleteAllBlocks();
    }

    this.teardownSubsystems();
    this.cellBlocks?.destroy();
    this.cellBlocks = null;
    this.gridElement = null;
    this.scrollContainer = null;
    this.element = null;
  }

  public deleteRowWithCleanup(rowIndex: number): void {
    const gridEl = this.gridElement;

    if (!gridEl) {
      return;
    }

    this.runTransactedStructuralOp(() => {
      const { blocksToDelete } = this.model.deleteRow(rowIndex);

      this.cellBlocks?.deleteBlocks(blocksToDelete);
      this.grid.deleteRow(gridEl, rowIndex);
    });
  }

  public deleteColumnWithCleanup(colIndex: number): void {
    const gridEl = this.gridElement;

    if (!gridEl) {
      return;
    }

    this.runTransactedStructuralOp(() => {
      // model.deleteColumn() already removes the width at colIndex from
      // colWidthsValue internally, so no additional syncColWidthsAfterDeleteColumn
      // call is needed — that would double-delete.
      const { blocksToDelete } = this.model.deleteColumn(colIndex);

      this.cellBlocks?.deleteBlocks(blocksToDelete);
      this.grid.deleteColumn(gridEl, colIndex);
    });
  }

  /**
   * Undo and redo hand back the cell range this table marked with
   * `data-blok-tool-selection` (Notion U162).
   * @param state - the recorded `{ minRow, maxRow, minCol, maxCol }`
   */
  public restoreHistorySelection(state: Record<string, unknown>): void {
    const { minRow, maxRow, minCol, maxCol } = state;
    const isIndex = (value: unknown, size: number): value is number =>
      typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < size;

    if (!isIndex(minRow, this.model.rows) || !isIndex(maxRow, this.model.rows) || !isIndex(minCol, this.model.cols) || !isIndex(maxCol, this.model.cols)) {
      return;
    }

    this.subsystems.cellSelectionSubsystem?.selectRange({ minRow, maxRow, minCol, maxCol });
  }

  /** Enter on the selected table puts the caret at the end of its first cell (RULES K7). */
  public onNavigationEnter(): boolean {
    const first = this.getBlockIdsInRow(0)[0];

    return first !== undefined && this.api.caret.setToBlock(first, 'end');
  }

  /** Escape from a caret in a cell selects the cell, not the cell's line (RULES C6). */
  public onNavigationEscape(): boolean {
    return this.subsystems.cellSelectionSubsystem?.escapeFromCaret() ?? false;
  }

  /** Cmd+Enter on the selected table does nothing (RULES K9); without this it would get onNavigationEnter. */
  public onNavigationActivate(): boolean {
    return false;
  }

  public getBlockIdsInRow(rowIndex: number): string[] {
    return getBlockIdsInRow(this.element, this.cellBlocks, rowIndex);
  }

  public getBlockIdsInColumn(colIndex: number): string[] {
    return getBlockIdsInColumn(this.element, this.cellBlocks, colIndex);
  }

  private initCellBlocks(gridEl: HTMLElement): void {
    this.cellBlocks = new TableCellBlocks({
      api: this.api,
      gridElement: gridEl,
      tableBlockId: this.blockId ?? '',
      model: this.model,
      isStructuralOpActive: () => this.structuralOpDepth > 0,
      onCellReferenceDropped: () => this.block?.dispatchChange({ textUnchanged: true }),
      repairIds: this.repairIds,
      convertedBlocks: this.convertedBlocks,
      paddedFillIds: this.paddedFillIds,
    });
  }

}
