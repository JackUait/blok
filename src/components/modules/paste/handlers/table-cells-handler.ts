import type { BlokModules } from '../../../../types-internal/blok-modules';
import type { SanitizerConfig } from '../../../../../types/configs/sanitizer-config';
import type { BlockToolData } from '../../../../../types/tools/block-tool-data';
import type { Block } from '../../../block';
import { isTextSerializable, parseClipboardHtml } from '../../../../tools/table/table-cell-clipboard';
import { serializeCellBlocksToHtml } from '../../../../tools/table/table-cell-paste';
import type { CellContent, LegacyCellContent, TableCellsClipboard, TableClipboardCell } from '../../../../tools/table/types';
import { rightAfter } from '../../blockManager/new-block-placement';
import type { SanitizerConfigBuilder } from '../sanitizer-config';
import type { ToolRegistry } from '../tool-registry';
import type { HandlerContext } from '../types';

import type { PasteHandler } from './base';
import { BasePasteHandler } from './base';
import { cellBlockWithoutUnconfirmedPages, confirmPastedPageIds, pastedPageIds, withChildren } from '../pasted-page-gate';

/**
 * Clamp a payload cell's spans to the payload bounds (malformed payloads must
 * not produce merges reaching outside the created table).
 */
const clampSpans = (
  cell: TableClipboardCell,
  row: number,
  col: number,
  payload: TableCellsClipboard,
): { colspan: number; rowspan: number } => ({
  colspan: Math.min(cell.colspan ?? 1, payload.cols - col),
  rowspan: Math.min(cell.rowspan ?? 1, payload.rows - row),
});

/**
 * Map every position covered by a payload merge footprint (excluding origins)
 * to its origin coordinate. Legacy payloads without spans yield an empty map.
 */
const collectCoveredSlots = (payload: TableCellsClipboard): Map<string, [number, number]> => {
  const covered = new Map<string, [number, number]>();

  const markFootprint = (row: number, col: number, rowspan: number, colspan: number): void => {
    Array.from({ length: rowspan }).forEach((_, dr) => {
      Array.from({ length: colspan }).forEach((__, dc) => {
        if (dr === 0 && dc === 0) {
          return;
        }

        covered.set(`${row + dr}:${col + dc}`, [row, col]);
      });
    });
  };

  payload.cells.forEach((rowCells, r) => {
    rowCells.forEach((cell, c) => {
      const { colspan, rowspan } = clampSpans(cell, r, c, payload);

      if (colspan > 1 || rowspan > 1) {
        markFootprint(r, c, rowspan, colspan);
      }
    });
  });

  return covered;
};

/**
 * Convert one clipboard cell to TableData content: mergedInto for covered
 * merge slots, CellContent for origins with spans/colors/placement/structured
 * blocks, plain text strings otherwise.
 */
const buildCellContent = (
  cell: TableClipboardCell,
  row: number,
  col: number,
  payload: TableCellsClipboard,
  coveredSlots: Map<string, [number, number]>,
): LegacyCellContent => {
  const origin = coveredSlots.get(`${row}:${col}`);

  if (origin !== undefined) {
    return { blocks: [], mergedInto: origin };
  }

  // Serialize blocks structurally (lists → <ul>/<ol> markup) so the Table
  // tool's cell parser reconstructs them as list blocks instead of the
  // text join flattening them to a single line.
  const text = serializeCellBlocksToHtml(cell.blocks);

  const { colspan, rowspan } = clampSpans(cell, row, col, payload);
  const hasColor = cell.color !== undefined;
  const hasTextColor = cell.textColor !== undefined;
  const hasPlacement = cell.placement !== undefined;
  // Blocks the text channel cannot carry (image/code/embed, tunes, extra
  // data keys, nested children) must be seeded structurally.
  const needsStructuredBlocks = cell.blocks.some(block => !isTextSerializable(block));

  if (!hasColor && !hasTextColor && !hasPlacement && !needsStructuredBlocks && colspan <= 1 && rowspan <= 1) {
    return text;
  }

  const cellContent: CellContent = { blocks: [], text };

  if (needsStructuredBlocks) {
    cellContent.blockData = cell.blocks;
  }

  if (hasColor) {
    cellContent.color = cell.color;
  }

  if (hasTextColor) {
    cellContent.textColor = cell.textColor;
  }

  if (hasPlacement) {
    cellContent.placement = cell.placement;
  }

  if (colspan > 1) {
    cellContent.colspan = colspan;
  }

  if (rowspan > 1) {
    cellContent.rowspan = rowspan;
  }

  return cellContent;
};

/**
 * Table tool data for a clipboard payload.
 */
export const tableDataFromClipboard = (payload: TableCellsClipboard): {
  withHeadings: boolean;
  withHeadingColumn: boolean;
  content: LegacyCellContent[][];
  colWidths?: number[];
} => {
  // Build table content from the clipboard payload.
  // Merge origins become CellContent with colspan/rowspan and their covered
  // footprint gets mergedInto, so a copied merged region survives the paste.
  // When a cell has color or textColor, use a CellContent object to preserve
  // the colors — the Table tool will create paragraph blocks during its
  // rendered() lifecycle. For plain cells, store text strings which the
  // Table tool migrates to blocks normally. Legacy payloads without spans
  // (covered flags only) fall back to a flat grid.
  const coveredSlots = collectCoveredSlots(payload);

  const content: LegacyCellContent[][] = payload.cells.map((row, r) =>
    row.map((cell, c) => buildCellContent(cell, r, c, payload, coveredSlots)),
  );

  return {
    withHeadings: payload.withHeadings === true,
    withHeadingColumn: payload.withHeadingColumn === true,
    content,
    ...(payload.colWidths === undefined ? {} : { colWidths: payload.colWidths }),
  };
};

/**
 * Whether the paste is aimed at a table cell, whose own paste listener handles it.
 */
export const isTableCellPaste = (context: HandlerContext): boolean => {
  const activeElement = document.activeElement as HTMLElement | null;

  return Boolean(
    activeElement?.closest('[data-blok-table-cell]') ||
    context.currentBlock?.holder?.closest('[data-blok-table-cell-blocks]') ||
    context.pasteTarget?.closest('[data-blok-table-cell]')
  );
};

/**
 * Puts a pasted table in place of the current block, or right after it.
 * @param BlockManager - the block manager
 * @param data - the table's data
 * @param replace - whether the current block goes
 */
export const insertPastedTable = (BlockManager: BlokModules['BlockManager'], data: BlockToolData, replace: boolean): Block => {
  const { currentBlock } = BlockManager;

  return BlockManager.insert({
    tool: 'table',
    data,
    replace,
    origin: 'paste',
    ...(replace || currentBlock === undefined ? {} : rightAfter(currentBlock, BlockManager)),
  });
};

/**
 * Handles pasting table cell clipboard data outside of a table.
 * Creates a new Table block with the pasted cell content.
 * Priority 90: higher than HTML (40) but lower than BlokData (100).
 */
export class TableCellsHandler extends BasePasteHandler implements PasteHandler {
  /** Set when the editor goes; a paste still waiting on the host then drops. */
  private destroyed = false;

  destroy(): void {
    this.destroyed = true;
  }

  constructor(
    Blok: BlokModules,
    toolRegistry: ToolRegistry,
    sanitizerBuilder: SanitizerConfigBuilder,
  ) {
    super(Blok, toolRegistry, sanitizerBuilder);
  }

  canHandle(data: unknown): number {
    if (typeof data !== 'string') {
      return 0;
    }

    return parseClipboardHtml(data) !== null ? 90 : 0;
  }

  claims(_data: unknown, context: HandlerContext): boolean {
    return !isTableCellPaste(context);
  }

  /** The pages the host must confirm before `data` can be pasted. */
  pagesToConfirm(data: string): Set<string> {
    const payload = parseClipboardHtml(data, this.rulesFor);

    return payload === null ? new Set() : this.pagesIn(payload);
  }

  private readonly rulesFor = (tool: string): SanitizerConfig | undefined => this.Blok.Tools.blockTools.get(tool)?.sanitizeConfig;

  private pagesIn(payload: TableCellsClipboard): Set<string> {
    return pastedPageIds(payload.cells.flat().flatMap(cell => withChildren(cell.blocks)), this.Blok.Tools.stubTool, this.rulesFor);
  }

  async handle(data: unknown, context: HandlerContext): Promise<boolean> {
    if (typeof data !== 'string') {
      return false;
    }

    const payload = parseClipboardHtml(data, this.rulesFor);

    if (!payload) {
      return false;
    }

    // If cursor is inside a table cell, let the grid paste listener handle it.
    // Also bail when focus was lost (e.g. due to a React re-render) but the
    // current block's holder is still inside a table-cell-blocks container —
    // the paste was intended for the table, not for creating a new one.
    // Additionally, bail when the paste event's original target was inside a
    // table cell, even if document.activeElement is now body (covers the case
    // where the event fired on the cell-blocks container itself).
    if (isTableCellPaste(context)) {
      return false;
    }

    const { rulesFor } = this;
    const pageIds = this.pagesIn(payload);

    if (pageIds.size > 0 && context.trustPageIds !== true) {
      const confirmed = await confirmPastedPageIds(this.Blok, pageIds, context.answers);

      // The host's resolve may be slow: the editor can be gone by now.
      if (this.destroyed) {
        return true;
      }
      payload.cells.flat().forEach((cell) => {
        // eslint-disable-next-line no-param-reassign -- the payload was parsed for this paste
        cell.blocks = cell.blocks.map(block => cellBlockWithoutUnconfirmedPages(block, confirmed, this.Blok.Tools.stubTool, rulesFor));
      });
    }

    const { BlockManager, Caret } = this.Blok;

    const tableData = tableDataFromClipboard(payload);

    const canReplace = context.canReplaceCurrentBlock;
    const block = insertPastedTable(BlockManager, tableData, canReplace);

    Caret.setToBlock(block, Caret.positions.END);

    return true;
  }
}
