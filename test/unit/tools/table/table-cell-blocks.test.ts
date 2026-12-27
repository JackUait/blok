import type { API } from '../../../../types';
import type { TableModel } from '../../../../src/tools/table/table-model';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { insertManyViaInsert } from '../../helpers/insert-many-via-insert';

const createMockModel = (): TableModel => ({
  findCellForBlock: vi.fn(() => null),
  removeBlockFromCell: vi.fn(),
  addBlockToCell: vi.fn(),
  addRow: vi.fn(),
  deleteRow: vi.fn(),
  addColumn: vi.fn(),
  deleteColumn: vi.fn(),
  moveRow: vi.fn(),
  moveColumn: vi.fn(),
  replaceAll: vi.fn(),
  snapshot: vi.fn(),
  setCellBlocks: vi.fn(),
  getCellBlocks: vi.fn(() => []),
  setWithHeadings: vi.fn(),
  setWithHeadingColumn: vi.fn(),
  setStretched: vi.fn(),
  setColWidths: vi.fn(),
  setInitialColWidth: vi.fn(),
  isSpannedCell: vi.fn(() => false),
  hasMerges: vi.fn(() => false),
  rows: 0,
  cols: 0,
} as unknown as TableModel);

describe('TableCellBlocks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('CellContent type', () => {
    it('isCellWithBlocks always returns true for CellContent', async () => {
      const { isCellWithBlocks } = await import('../../../../src/tools/table/types');

      const cell = { blocks: ['block-1'] };

      expect(isCellWithBlocks(cell)).toBe(true);
    });
  });

  describe('getCellFromElement', () => {
    it('should return the cell element containing the given element', async () => {
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');

      const nested = document.createElement('span');
      cell.appendChild(nested);

      const { getCellFromElement } = await import('../../../../src/tools/table/table-cell-blocks');

      expect(getCellFromElement(nested)).toBe(cell);
    });

    it('should return null when element is not inside a cell', async () => {
      const div = document.createElement('div');

      const { getCellFromElement } = await import('../../../../src/tools/table/table-cell-blocks');

      expect(getCellFromElement(div)).toBeNull();
    });
  });

  describe('TableCellBlocks class', () => {
    let mockApi: {
      blocks: {
        insertMany: typeof insertManyViaInsert;
        insert: ReturnType<typeof vi.fn>;
        delete: ReturnType<typeof vi.fn>;
        getBlockByIndex: ReturnType<typeof vi.fn>;
        getBlockIndex: ReturnType<typeof vi.fn>;
        getCurrentBlockIndex: ReturnType<typeof vi.fn>;
        getBlocksCount: ReturnType<typeof vi.fn>;
        setBlockParent: ReturnType<typeof vi.fn>;
      };
      events: {
        on: ReturnType<typeof vi.fn>;
        off: ReturnType<typeof vi.fn>;
      };
      caret: {
        setToBlock: ReturnType<typeof vi.fn>;
      };
    };
    let gridEl: HTMLElement;

    beforeEach(() => {
      vi.clearAllMocks();

      mockApi = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: vi.fn().mockReturnValue({ id: 'new-block-id' }),
          delete: vi.fn(),
          getBlockByIndex: vi.fn(),
          getBlockIndex: vi.fn(),
          getCurrentBlockIndex: vi.fn().mockReturnValue(0),
          getBlocksCount: vi.fn().mockReturnValue(1),
          setBlockParent: vi.fn(),
        },
        events: {
          on: vi.fn(),
          off: vi.fn(),
        },
        caret: {
          setToBlock: vi.fn().mockReturnValue(true),
        },
      };

      gridEl = document.createElement('div');
    });

    it('should instantiate with API and grid element', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

      const cellBlocks = new TableCellBlocks({
        api: mockApi as never,
        gridElement: gridEl,
        tableBlockId: 'table-1',
        model: createMockModel(),
      });

      expect(cellBlocks).toBeInstanceOf(TableCellBlocks);
    });

    it('passes a clipboard block\'s tunes to insert as the 8th argument', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');
      const cellBlocks = new TableCellBlocks({
        api: mockApi as never,
        gridElement: gridEl,
        tableBlockId: 'table-1',
        model: createMockModel(),
      });

      cellBlocks.insertClipboardBlock({ tool: 'paragraph', data: { text: 'a' }, tunes: { align: 'center' } }, 3);

      expect(mockApi.blocks.insert).toHaveBeenCalledWith(
        'paragraph', { text: 'a' }, {}, 3, false, false, undefined, { align: 'center' }
      );
    });

    it('copies an owning cell block into the configured default tool', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');
      const api = {
        ...mockApi,
        tools: {
          getBlockTools: () => [
            { name: 'owner', isDefault: false, copyAsLink: () => ({ url: 'https://x.test/p1', text: 'Page' }) },
            { name: 'custom', isDefault: true, conversionConfig: { import: (html: string) => ({ body: html }) }, settings: {} },
          ],
        },
      } as unknown as API;
      const cellBlocks = new TableCellBlocks({
        api,
        gridElement: gridEl,
        tableBlockId: 'table-1',
        model: createMockModel(),
      });

      cellBlocks.insertClipboardBlock({ tool: 'owner', data: { pageId: 'p1' } }, 3);

      expect(mockApi.blocks.insert).toHaveBeenCalledWith(
        'custom', { body: '<a href="https://x.test/p1">Page</a>' }, {}, 3, false, false, undefined, undefined
      );
    });

    it('pastes an unregistered clipboard tool as a paragraph holding its text', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');
      const cellBlocks = new TableCellBlocks({
        api: mockApi as never,
        gridElement: gridEl,
        tableBlockId: 'table-1',
        model: createMockModel(),
      });

      mockApi.blocks.insert.mockImplementationOnce(() => {
        throw new Error('unknown tool');
      });
      cellBlocks.insertClipboardBlock({ tool: 'missing', data: { code: 'a<b' } }, 2);

      expect(mockApi.blocks.insert).toHaveBeenLastCalledWith('paragraph', { text: 'a&lt;b' }, {}, 2, false);
    });

    it('should track active cell with blocks', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

      const cellBlocks = new TableCellBlocks({
        api: mockApi as never,
        gridElement: gridEl,
        tableBlockId: 'table-1',
        model: createMockModel(),
      });

      expect(cellBlocks.activeCellWithBlocks).toBeNull();

      cellBlocks.setActiveCellWithBlocks({ row: 0, col: 1 });
      expect(cellBlocks.activeCellWithBlocks).toEqual({ row: 0, col: 1 });

      cellBlocks.clearActiveCellWithBlocks();
      expect(cellBlocks.activeCellWithBlocks).toBeNull();
    });

    describe('click on blank cell space', () => {
      /**
       * Build a grid with one row and one cell containing a block holder
       */
      const buildGridWithBlock = (
        gridElement: HTMLElement,
        blockId: string
      ): { cell: HTMLElement; container: HTMLElement; blockHolder: HTMLElement } => {
        const row = document.createElement('div');
        row.setAttribute('data-blok-table-row', '');
        gridElement.appendChild(row);

        const cell = document.createElement('div');
        cell.setAttribute('data-blok-table-cell', '');
        cell.setAttribute('data-blok-table-cell-col', '0');
        row.appendChild(cell);

        const container = document.createElement('div');
        container.setAttribute('data-blok-table-cell-blocks', '');
        cell.appendChild(container);

        const blockHolder = document.createElement('div');
        blockHolder.setAttribute('data-blok-id', blockId);
        container.appendChild(blockHolder);

        const editable = document.createElement('div');
        editable.setAttribute('contenteditable', 'true');
        editable.textContent = 'hello';
        blockHolder.appendChild(editable);

        return { cell, container, blockHolder };
      };

      it('should set caret to end of last block when clicking blank cell space', async () => {
        const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

        const cellBlocks = new TableCellBlocks({
          api: mockApi as never,
          gridElement: gridEl,
          tableBlockId: 'table-1',
          model: createMockModel(),
        });

        const { cell } = buildGridWithBlock(gridEl, 'block-1');

         
        cell.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        expect(mockApi.caret.setToBlock).toHaveBeenCalledWith('block-1', 'end');

        cellBlocks.destroy();
      });

      it('should set caret to end of last block when clicking blocks container', async () => {
        const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

        const cellBlocks = new TableCellBlocks({
          api: mockApi as never,
          gridElement: gridEl,
          tableBlockId: 'table-1',
          model: createMockModel(),
        });

        const { container } = buildGridWithBlock(gridEl, 'block-2');

         
        container.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        expect(mockApi.caret.setToBlock).toHaveBeenCalledWith('block-2', 'end');

        cellBlocks.destroy();
      });

      it('should NOT set caret when clicking on block content', async () => {
        const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

        const cellBlocks = new TableCellBlocks({
          api: mockApi as never,
          gridElement: gridEl,
          tableBlockId: 'table-1',
          model: createMockModel(),
        });

        const { blockHolder } = buildGridWithBlock(gridEl, 'block-3');

         
        blockHolder.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        expect(mockApi.caret.setToBlock).not.toHaveBeenCalled();

        cellBlocks.destroy();
      });

      it('should use the LAST block ID when cell has multiple blocks', async () => {
        const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

        const cellBlocks = new TableCellBlocks({
          api: mockApi as never,
          gridElement: gridEl,
          tableBlockId: 'table-1',
          model: createMockModel(),
        });

        const row = document.createElement('div');
        row.setAttribute('data-blok-table-row', '');
        gridEl.appendChild(row);

        const cell = document.createElement('div');
        cell.setAttribute('data-blok-table-cell', '');
        cell.setAttribute('data-blok-table-cell-col', '0');
        row.appendChild(cell);

        const container = document.createElement('div');
        container.setAttribute('data-blok-table-cell-blocks', '');
        cell.appendChild(container);

        const block1 = document.createElement('div');
        block1.setAttribute('data-blok-id', 'first-block');
        container.appendChild(block1);

        const block2 = document.createElement('div');
        block2.setAttribute('data-blok-id', 'second-block');
        container.appendChild(block2);

         
        cell.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        expect(mockApi.caret.setToBlock).toHaveBeenCalledWith('second-block', 'end');

        cellBlocks.destroy();
      });

      it('should remove click listener on destroy', async () => {
        const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

        const cellBlocks = new TableCellBlocks({
          api: mockApi as never,
          gridElement: gridEl,
          tableBlockId: 'table-1',
          model: createMockModel(),
        });

        const { cell } = buildGridWithBlock(gridEl, 'block-4');

        cellBlocks.destroy();

         
        cell.dispatchEvent(new MouseEvent('click', { bubbles: true }));

        expect(mockApi.caret.setToBlock).not.toHaveBeenCalled();
      });
    });

    describe('block-moved handling', () => {
      it('should remove block from model when block-moved event fires and block left this table', async () => {
        const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

        const model = createMockModel();

        // The model still tracks the moved block at cell (0, 0)
        (model.findCellForBlock as ReturnType<typeof vi.fn>).mockImplementation((id: string) => {
          if (id === 'moved-block') return { row: 0, col: 0 };

          return null;
        });

        // Capture the handler registered via api.events.on('block changed', handler)
        let blockChangedHandler: ((data: unknown) => void) | undefined;

        const api = {
          blocks: {},
          events: {
            on: vi.fn((eventName: string, cb: (data: unknown) => void) => {
              if (eventName === 'block changed') {
                blockChangedHandler = cb;
              }
            }),
            off: vi.fn(),
          },
        } as unknown as API;

        new TableCellBlocks({
          api: api,
          gridElement: gridEl,
          tableBlockId: 'table-1',
          model,
        });

        expect(blockChangedHandler).toBeDefined();

        // Create a holder that is NOT inside this table's grid (simulating the
        // block was moved out of the table to somewhere else in the editor)
        const movedBlockHolder = document.createElement('div');

        movedBlockHolder.setAttribute('data-blok-id', 'moved-block');
        document.body.appendChild(movedBlockHolder);

        // Fire the block-moved event
        blockChangedHandler!({
          event: {
            type: 'block-moved',
            detail: {
              target: { id: 'moved-block', holder: movedBlockHolder },
              fromIndex: 1,
              toIndex: 5,
            },
          },
        });

        // The source table should remove the stale block reference from its model
        expect(model.removeBlockFromCell).toHaveBeenCalledWith(0, 0, 'moved-block');

        movedBlockHolder.remove();
      });
    });
  });

  describe('handleKeyDown in cell blocks', () => {
    /**
     * Helper to build a cell element with a blocks container and a contenteditable inside it
     */
    const buildCellWithEditable = (cellBlocksAttr: string): { cell: HTMLElement; editable: HTMLElement } => {
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');

      const container = document.createElement('div');

      container.setAttribute(cellBlocksAttr, '');

      const block = document.createElement('div');

      block.setAttribute('data-blok-id', `blk-${Math.random()}`);

      const editable = document.createElement('div');

      editable.setAttribute('contenteditable', 'true');
      block.appendChild(editable);
      container.appendChild(block);
      cell.appendChild(container);

      return { cell, editable };
    };

    let mockApi: { blocks: { delete: ReturnType<typeof vi.fn>; setBlockParent: ReturnType<typeof vi.fn> }; events: { on: ReturnType<typeof vi.fn>; off: ReturnType<typeof vi.fn> } };
    let gridEl: HTMLElement;
    let onNavigateToCell: (position: { row: number; col: number }) => void;
    let cellBlocksAttr: string;

    beforeEach(async () => {
      vi.clearAllMocks();
      mockApi = { blocks: { delete: vi.fn(), setBlockParent: vi.fn() }, events: { on: vi.fn(), off: vi.fn() } };

      const { CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      cellBlocksAttr = CELL_BLOCKS_ATTR;

      // Create grid with rows — each cell has a blocks container + contenteditable
      gridEl = document.createElement('div');

      const row1 = document.createElement('div');

      row1.setAttribute('data-blok-table-row', '');

      const { cell: c1 } = buildCellWithEditable(cellBlocksAttr);
      const { cell: c2 } = buildCellWithEditable(cellBlocksAttr);

      c1.setAttribute('data-blok-table-cell-col', '0');
      c2.setAttribute('data-blok-table-cell-col', '1');
      row1.appendChild(c1);
      row1.appendChild(c2);
      gridEl.appendChild(row1);

      const row2 = document.createElement('div');

      row2.setAttribute('data-blok-table-row', '');

      const { cell: c3 } = buildCellWithEditable(cellBlocksAttr);

      c3.setAttribute('data-blok-table-cell-col', '0');
      row2.appendChild(c3);
      gridEl.appendChild(row2);

      onNavigateToCell = vi.fn();
    });

    it('should navigate to next cell on Tab', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

      const cellBlocks = new TableCellBlocks({
        api: mockApi as never,
        gridElement: gridEl,
        tableBlockId: 'table-1',
        model: createMockModel(),
        onNavigateToCell,
      });

      const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true });
      const preventDefault = vi.spyOn(event, 'preventDefault');

      cellBlocks.handleKeyDown(event, { row: 0, col: 0 });

      expect(preventDefault).toHaveBeenCalled();
      expect(onNavigateToCell).toHaveBeenCalledWith({ row: 0, col: 1 });
    });

    it('should navigate to previous cell on Shift+Tab', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

      const cellBlocks = new TableCellBlocks({
        api: mockApi as never,
        gridElement: gridEl,
        tableBlockId: 'table-1',
        model: createMockModel(),
        onNavigateToCell,
      });

      const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true });

      cellBlocks.handleKeyDown(event, { row: 0, col: 1 });

      expect(onNavigateToCell).toHaveBeenCalledWith({ row: 0, col: 0 });
    });

    it('should wrap to next row when Tab at end of row', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

      const cellBlocks = new TableCellBlocks({
        api: mockApi as never,
        gridElement: gridEl,
        tableBlockId: 'table-1',
        model: createMockModel(),
        onNavigateToCell,
      });

      const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true });

      cellBlocks.handleKeyDown(event, { row: 0, col: 1 });

      expect(onNavigateToCell).toHaveBeenCalledWith({ row: 1, col: 0 });
    });

    it('should wrap to previous row when Shift+Tab at start of row', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

      const cellBlocks = new TableCellBlocks({
        api: mockApi as never,
        gridElement: gridEl,
        tableBlockId: 'table-1',
        model: createMockModel(),
        onNavigateToCell,
      });

      const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true });

      cellBlocks.handleKeyDown(event, { row: 1, col: 0 });

      expect(onNavigateToCell).toHaveBeenCalledWith({ row: 0, col: 1 });
    });

    it('should ignore non-Tab keys', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

      const cellBlocks = new TableCellBlocks({
        api: mockApi as never,
        gridElement: gridEl,
        tableBlockId: 'table-1',
        model: createMockModel(),
        onNavigateToCell,
      });

      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
      const preventDefault = vi.spyOn(event, 'preventDefault');

      cellBlocks.handleKeyDown(event, { row: 0, col: 0 });

      expect(preventDefault).not.toHaveBeenCalled();
      expect(onNavigateToCell).not.toHaveBeenCalled();
    });
  });

  describe('Tab navigation between cells (always-blocks)', () => {
    it('should focus first contenteditable in next cell on Tab', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');

      // Cell 0
      const cell0 = document.createElement('div');
      cell0.setAttribute('data-blok-table-cell', '');
      cell0.setAttribute('data-blok-table-cell-col', '0');
      const container0 = document.createElement('div');
      container0.setAttribute(CELL_BLOCKS_ATTR, '');
      const block0 = document.createElement('div');
      block0.setAttribute('data-blok-id', 'b0');
      const editable0 = document.createElement('div');
      editable0.setAttribute('contenteditable', 'true');
      block0.appendChild(editable0);
      container0.appendChild(block0);
      cell0.appendChild(container0);

      // Cell 1
      const cell1 = document.createElement('div');
      cell1.setAttribute('data-blok-table-cell', '');
      cell1.setAttribute('data-blok-table-cell-col', '1');
      const container1 = document.createElement('div');
      container1.setAttribute(CELL_BLOCKS_ATTR, '');
      const block1 = document.createElement('div');
      block1.setAttribute('data-blok-id', 'b1');
      const editable1 = document.createElement('div');
      editable1.setAttribute('contenteditable', 'true');
      block1.appendChild(editable1);
      container1.appendChild(block1);
      cell1.appendChild(container1);

      row.appendChild(cell0);
      row.appendChild(cell1);
      gridElement.appendChild(row);

      const focusSpy = vi.spyOn(editable1, 'focus');

      const api = { blocks: {}, events: { on: vi.fn(), off: vi.fn() } } as unknown as API;
      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      const preventSpy = vi.spyOn(event, 'preventDefault');

      cellBlocks.handleKeyDown(event, { row: 0, col: 0 });

      expect(preventSpy).toHaveBeenCalled();
      expect(focusSpy).toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(true);
    });

    it('should focus last contenteditable in previous cell on Shift+Tab', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');

      // Cell 0 with two blocks
      const cell0 = document.createElement('div');
      cell0.setAttribute('data-blok-table-cell', '');
      cell0.setAttribute('data-blok-table-cell-col', '0');
      const container0 = document.createElement('div');
      container0.setAttribute(CELL_BLOCKS_ATTR, '');
      const block0a = document.createElement('div');
      block0a.setAttribute('data-blok-id', 'b0a');
      const editable0a = document.createElement('div');
      editable0a.setAttribute('contenteditable', 'true');
      block0a.appendChild(editable0a);
      const block0b = document.createElement('div');
      block0b.setAttribute('data-blok-id', 'b0b');
      const editable0b = document.createElement('div');
      editable0b.setAttribute('contenteditable', 'true');
      block0b.appendChild(editable0b);
      container0.appendChild(block0a);
      container0.appendChild(block0b);
      cell0.appendChild(container0);

      // Cell 1
      const cell1 = document.createElement('div');
      cell1.setAttribute('data-blok-table-cell', '');
      cell1.setAttribute('data-blok-table-cell-col', '1');
      const container1 = document.createElement('div');
      container1.setAttribute(CELL_BLOCKS_ATTR, '');
      const block1 = document.createElement('div');
      block1.setAttribute('data-blok-id', 'b1');
      const editable1 = document.createElement('div');
      editable1.setAttribute('contenteditable', 'true');
      block1.appendChild(editable1);
      container1.appendChild(block1);
      cell1.appendChild(container1);

      row.appendChild(cell0);
      row.appendChild(cell1);
      gridElement.appendChild(row);

      const focusSpy = vi.spyOn(editable0b, 'focus');

      const api = { blocks: {}, events: { on: vi.fn(), off: vi.fn() } } as unknown as API;
      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
      const preventSpy = vi.spyOn(event, 'preventDefault');

      cellBlocks.handleKeyDown(event, { row: 0, col: 1 });

      expect(preventSpy).toHaveBeenCalled();
      expect(focusSpy).toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(true);
    });

    it('should wrap to next row on Tab at end of row', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const gridElement = document.createElement('div');

      // Row 0 with 1 cell
      const row0 = document.createElement('div');
      row0.setAttribute('data-blok-table-row', '');
      const cell00 = document.createElement('div');
      cell00.setAttribute('data-blok-table-cell', '');
      cell00.setAttribute('data-blok-table-cell-col', '0');
      const cont00 = document.createElement('div');
      cont00.setAttribute(CELL_BLOCKS_ATTR, '');
      const blk00 = document.createElement('div');
      blk00.setAttribute('data-blok-id', 'b00');
      const ed00 = document.createElement('div');
      ed00.setAttribute('contenteditable', 'true');
      blk00.appendChild(ed00);
      cont00.appendChild(blk00);
      cell00.appendChild(cont00);
      row0.appendChild(cell00);

      // Row 1 with 1 cell
      const row1 = document.createElement('div');
      row1.setAttribute('data-blok-table-row', '');
      const cell10 = document.createElement('div');
      cell10.setAttribute('data-blok-table-cell', '');
      cell10.setAttribute('data-blok-table-cell-col', '0');
      const cont10 = document.createElement('div');
      cont10.setAttribute(CELL_BLOCKS_ATTR, '');
      const blk10 = document.createElement('div');
      blk10.setAttribute('data-blok-id', 'b10');
      const ed10 = document.createElement('div');
      ed10.setAttribute('contenteditable', 'true');
      blk10.appendChild(ed10);
      cont10.appendChild(blk10);
      cell10.appendChild(cont10);
      row1.appendChild(cell10);

      gridElement.appendChild(row0);
      gridElement.appendChild(row1);

      const focusSpy = vi.spyOn(ed10, 'focus');

      const api = { blocks: {}, events: { on: vi.fn(), off: vi.fn() } } as unknown as API;
      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });

      cellBlocks.handleKeyDown(event, { row: 0, col: 0 });

      expect(focusSpy).toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(true);
    });
  });

  describe('block lifecycle in cells', () => {
    it('should re-mount a newly added block into the correct cell', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');

      container.setAttribute(CELL_BLOCKS_ATTR, '');

      // Existing block already in cell
      const existingBlock = document.createElement('div');

      existingBlock.setAttribute('data-blok-id', 'existing-1');
      container.appendChild(existingBlock);
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      // New block holder (not yet in cell — simulating it landing in main editor)
      const newBlockHolder = document.createElement('div');

      newBlockHolder.setAttribute('data-blok-id', 'new-1');

      const api = {
        blocks: {
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'existing-1') return 0;
            if (id === 'new-1') return 1;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'existing-1', holder: existingBlock };
            if (index === 1) return { id: 'new-1', holder: newBlockHolder };

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(2),
          setBlockParent: vi.fn(),
        },
        events: {
          on: vi.fn(),
          off: vi.fn(),
        },
      } as unknown as API;

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      // Directly test the claim method
      cellBlocks.claimBlockForCell(cell, 'new-1');

      expect(container.contains(newBlockHolder)).toBe(true);
    });

    it('should detect that a new block belongs to a cell based on adjacent block', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');

      container.setAttribute(CELL_BLOCKS_ATTR, '');

      const existingBlock = document.createElement('div');

      existingBlock.setAttribute('data-blok-id', 'existing-1');
      container.appendChild(existingBlock);
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const newBlockHolder = document.createElement('div');

      newBlockHolder.setAttribute('data-blok-id', 'new-1');

      const api = {
        blocks: {
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'existing-1') return 0;
            if (id === 'new-1') return 1;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'existing-1', holder: existingBlock };
            if (index === 1) return { id: 'new-1', holder: newBlockHolder };

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(2),
        },
        events: {
          on: vi.fn(),
          off: vi.fn(),
        },
      } as unknown as API;

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      // Find cell for a block at index 1, whose previous sibling (index 0) is in a cell
      const foundCell = cellBlocks.findCellForNewBlock(1);

      expect(foundCell).toBe(cell);
    });

    it('should subscribe to block changed events on construction', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

      const api = {
        blocks: {},
        events: {
          on: vi.fn(),
          off: vi.fn(),
        },
      } as unknown as API;

      const gridElement = document.createElement('div');

      new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      expect(api.events.on).toHaveBeenCalledWith('block changed', expect.any(Function));
    });

    it('should unsubscribe from block changed events on destroy', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

      const api = {
        blocks: {},
        events: {
          on: vi.fn(),
          off: vi.fn(),
        },
      } as unknown as API;

      const gridElement = document.createElement('div');

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      cellBlocks.destroy();

      expect(api.events.off).toHaveBeenCalledWith('block changed', expect.any(Function));
    });

    it('should auto-claim block when block-added event fires for an adjacent cell block', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');

      container.setAttribute(CELL_BLOCKS_ATTR, '');

      const existingBlock = document.createElement('div');

      existingBlock.setAttribute('data-blok-id', 'existing-1');
      container.appendChild(existingBlock);
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const newBlockHolder = document.createElement('div');

      newBlockHolder.setAttribute('data-blok-id', 'new-1');

      // In real code, insertToDOM places the holder inside the grid (as a sibling
      // of the previous block) before the block-added event fires.
      gridElement.appendChild(newBlockHolder);

      const api = {
        blocks: {
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'existing-1') return 0;
            if (id === 'new-1') return 1;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'existing-1', holder: existingBlock };
            if (index === 1) return { id: 'new-1', holder: newBlockHolder };

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(2),
          setBlockParent: vi.fn(),
        },
        events: {
          on: vi.fn(),
          off: vi.fn(),
        },
      } as unknown as API;

      new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      // Capture the event handler that was registered
      const onCall = (api.events.on as ReturnType<typeof vi.fn>).mock.calls.find(
        (call: unknown[]) => call[0] === 'block changed'
      );

      expect(onCall).toBeDefined();

      const handler = onCall?.[1] as (data: unknown) => void;

      // Simulate a block-added event
      handler({
        event: {
          type: 'block-added',
          detail: {
            target: { id: 'new-1', holder: newBlockHolder },
            index: 1,
          },
        },
      });

      expect(container.contains(newBlockHolder)).toBe(true);
    });

    it('should not claim block when its holder is outside the grid and current block is not in this table', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');

      container.setAttribute(CELL_BLOCKS_ATTR, '');

      const existingBlock = document.createElement('div');

      existingBlock.setAttribute('data-blok-id', 'existing-1');
      container.appendChild(existingBlock);
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      // New block holder is outside the grid (e.g., placed by replaceWith outside the table)
      const newBlockHolder = document.createElement('div');

      newBlockHolder.setAttribute('data-blok-id', 'new-1');
      document.body.appendChild(newBlockHolder);

      const model = createMockModel();

      // existing-1 is NOT tracked by the model — simulating that the current block
      // is not owned by this table (e.g., undo/restore of a top-level block)
      (model.findCellForBlock as ReturnType<typeof vi.fn>).mockReturnValue(null);

      const api = {
        blocks: {
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'existing-1') return 0;
            if (id === 'new-1') return 1;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'existing-1', holder: existingBlock };
            if (index === 1) return { id: 'new-1', holder: newBlockHolder };

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(2),
          setBlockParent: vi.fn(),
          getCurrentBlockIndex: vi.fn().mockReturnValue(-1),
        },
        events: {
          on: vi.fn(),
          off: vi.fn(),
        },
      } as unknown as API;

      new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model });

      const onCall = (api.events.on as ReturnType<typeof vi.fn>).mock.calls.find(
        (call: unknown[]) => call[0] === 'block changed'
      );
      const handler = onCall?.[1] as (data: unknown) => void;

      handler({
        event: {
          type: 'block-added',
          detail: {
            target: { id: 'new-1', holder: newBlockHolder },
            index: 1,
          },
        },
      });

      // Block should NOT have been claimed into the cell since it's outside the grid
      // and the current block is not owned by this table
      expect(container.contains(newBlockHolder)).toBe(false);

      newBlockHolder.remove();
    });

    it('should claim block outside the grid when current block is owned by this table', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');

      container.setAttribute(CELL_BLOCKS_ATTR, '');

      const existingBlock = document.createElement('div');

      existingBlock.setAttribute('data-blok-id', 'existing-1');
      container.appendChild(existingBlock);
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      // New block holder is outside the grid (placed by insertToDOM after the table)
      const newBlockHolder = document.createElement('div');

      newBlockHolder.setAttribute('data-blok-id', 'new-1');
      document.body.appendChild(newBlockHolder);

      const model = createMockModel();

      // existing-1 IS tracked by the model in cell (0,0) — simulating that the
      // current block is a cell paragraph owned by this table
      (model.findCellForBlock as ReturnType<typeof vi.fn>).mockImplementation((id: string) => {
        if (id === 'existing-1') return { row: 0, col: 0 };

        return null;
      });

      const api = {
        blocks: {
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'existing-1') return 0;
            if (id === 'new-1') return 1;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'existing-1', holder: existingBlock };
            if (index === 1) return { id: 'new-1', holder: newBlockHolder };

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(2),
          setBlockParent: vi.fn(),
          getCurrentBlockIndex: vi.fn().mockReturnValue(0),
        },
        events: {
          on: vi.fn(),
          off: vi.fn(),
        },
      } as unknown as API;

      new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model });

      const onCall = (api.events.on as ReturnType<typeof vi.fn>).mock.calls.find(
        (call: unknown[]) => call[0] === 'block changed'
      );
      const handler = onCall?.[1] as (data: unknown) => void;

      handler({
        event: {
          type: 'block-added',
          detail: {
            target: { id: 'new-1', holder: newBlockHolder },
            index: 1,
          },
        },
      });

      // Block SHOULD have been claimed into the cell because the current block
      // (existing-1 at index 0) is owned by this table
      expect(container.contains(newBlockHolder)).toBe(true);

      newBlockHolder.remove();
    });

    it('should not claim block if it is already inside a cell', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');

      container.setAttribute(CELL_BLOCKS_ATTR, '');

      const existingBlock = document.createElement('div');

      existingBlock.setAttribute('data-blok-id', 'existing-1');
      container.appendChild(existingBlock);

      // New block already in the container (already claimed)
      const newBlockHolder = document.createElement('div');

      newBlockHolder.setAttribute('data-blok-id', 'new-1');
      container.appendChild(newBlockHolder);

      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const appendChildSpy = vi.spyOn(container, 'appendChild');

      const api = {
        blocks: {
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'existing-1') return 0;
            if (id === 'new-1') return 1;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'existing-1', holder: existingBlock };
            if (index === 1) return { id: 'new-1', holder: newBlockHolder };

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(2),
          setBlockParent: vi.fn(),
        },
        events: {
          on: vi.fn(),
          off: vi.fn(),
        },
      } as unknown as API;

      new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      const onCall = (api.events.on as ReturnType<typeof vi.fn>).mock.calls.find(
        (call: unknown[]) => call[0] === 'block changed'
      );
      const handler = onCall?.[1] as (data: unknown) => void;

      // Simulate a block-added event for a block that's already in cell
      handler({
        event: {
          type: 'block-added',
          detail: {
            target: { id: 'new-1', holder: newBlockHolder },
            index: 1,
          },
        },
      });

      // appendChild should NOT have been called by the handler since the block is already in cell
      expect(appendChildSpy).not.toHaveBeenCalled();
    });

    it('should find cell from next block when previous block is not in a cell', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');

      container.setAttribute(CELL_BLOCKS_ATTR, '');

      const existingBlock = document.createElement('div');

      existingBlock.setAttribute('data-blok-id', 'existing-1');
      container.appendChild(existingBlock);
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      // A block not in any cell (previous to index 0)
      const outsideBlock = document.createElement('div');

      outsideBlock.setAttribute('data-blok-id', 'outside-1');

      const api = {
        blocks: {
          getBlockIndex: vi.fn(),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'new-1', holder: document.createElement('div') };
            if (index === 1) return { id: 'existing-1', holder: existingBlock };

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(2),
        },
        events: {
          on: vi.fn(),
          off: vi.fn(),
        },
      } as unknown as API;

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      // Block at index 0 — no previous block, but next block (index 1) is in a cell
      const foundCell = cellBlocks.findCellForNewBlock(0);

      expect(foundCell).toBe(cell);
    });

    it('should return null when no adjacent block is in a cell', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

      const gridElement = document.createElement('div');

      const outsideBlock1 = document.createElement('div');

      outsideBlock1.setAttribute('data-blok-id', 'out-1');

      const outsideBlock2 = document.createElement('div');

      outsideBlock2.setAttribute('data-blok-id', 'out-2');

      const api = {
        blocks: {
          getBlockIndex: vi.fn(),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'out-1', holder: outsideBlock1 };
            if (index === 1) return { id: 'new-1', holder: document.createElement('div') };
            if (index === 2) return { id: 'out-2', holder: outsideBlock2 };

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(3),
        },
        events: {
          on: vi.fn(),
          off: vi.fn(),
        },
      } as unknown as API;

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      const foundCell = cellBlocks.findCellForNewBlock(1);

      expect(foundCell).toBeNull();
    });

    it('should insert a new block at the correct DOM position instead of always appending', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');

      container.setAttribute(CELL_BLOCKS_ATTR, '');

      // Two existing blocks already in the cell container: blockA (index 0) and blockB (index 2)
      const blockAHolder = document.createElement('div');

      blockAHolder.setAttribute('data-blok-id', 'block-a');
      container.appendChild(blockAHolder);

      const blockBHolder = document.createElement('div');

      blockBHolder.setAttribute('data-blok-id', 'block-b');
      container.appendChild(blockBHolder);

      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      // New block that should go BETWEEN blockA and blockB based on flat array order
      const blockNewHolder = document.createElement('div');

      blockNewHolder.setAttribute('data-blok-id', 'block-new');

      // Flat array order: blockA (index 0), blockNew (index 1), blockB (index 2)
      const api = {
        blocks: {
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'block-a') return 0;
            if (id === 'block-new') return 1;
            if (id === 'block-b') return 2;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'block-a', holder: blockAHolder };
            if (index === 1) return { id: 'block-new', holder: blockNewHolder };
            if (index === 2) return { id: 'block-b', holder: blockBHolder };

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(3),
          setBlockParent: vi.fn(),
        },
        events: {
          on: vi.fn(),
          off: vi.fn(),
        },
      } as unknown as API;

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      cellBlocks.claimBlockForCell(cell, 'block-new');

      // The DOM order should be [blockA, blockNew, blockB], NOT [blockA, blockB, blockNew]
      const children = Array.from(container.children);

      expect(children).toEqual([blockAHolder, blockNewHolder, blockBHolder]);
    });
  });

  describe('empty cell guarantee', () => {
    it('should insert a paragraph block when cell has no blocks', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const mockBlockHolder = document.createElement('div');
      const mockInsert = vi.fn().mockReturnValue({
        id: 'replacement-p',
        holder: mockBlockHolder,
      });

      const api = {
        blocks: { insertMany: insertManyViaInsert, insert: mockInsert, getBlockIndex: vi.fn(), getBlocksCount: vi.fn().mockReturnValue(1), setBlockParent: vi.fn(), transactWithoutCapture: vi.fn((fn: () => void) => fn()) },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');
      container.setAttribute(CELL_BLOCKS_ATTR, '');
      // Container is empty — no block holders
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      cellBlocks.ensureCellHasBlock(cell);

      expect(mockInsert).toHaveBeenCalledWith(
        'paragraph',
        { text: '' },
        expect.anything(),
        1,
        true,
        false,
        undefined,
        undefined,
        undefined,
        't1'
      );
      expect(container.contains(mockBlockHolder)).toBe(true);
    });

    it('creates the fill block under the table in one write, with no move after', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const mockInsert = vi.fn().mockReturnValue({ id: 'fill-p', holder: document.createElement('div') });
      const setBlockParent = vi.fn();
      const api = {
        blocks: { insertMany: insertManyViaInsert, insert: mockInsert, getBlockIndex: vi.fn(), getBlocksCount: vi.fn().mockReturnValue(1), setBlockParent, transactWithoutCapture: vi.fn((fn: () => void) => fn()) },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');
      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      cellBlocks.ensureCellHasBlock(cell);

      // A root insert and a move after it would leave a tombstone in the root order.
      expect(mockInsert.mock.calls[0]?.[9]).toBe('t1');
      expect(setBlockParent).not.toHaveBeenCalled();
    });

    it('inserts a tracked block, outside transactWithoutCapture, when the fill is part of a gesture', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const mockBlockHolder = document.createElement('div');
      const mockInsert = vi.fn().mockReturnValue({ id: 'gesture-p', holder: mockBlockHolder });
      const transactWithoutCapture = vi.fn((fn: () => void) => fn());

      const api = {
        blocks: { insertMany: insertManyViaInsert, insert: mockInsert, getBlocksCount: vi.fn().mockReturnValue(1), getBlockIndex: vi.fn(() => undefined), setBlockParent: vi.fn(), transactWithoutCapture },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');
      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      cellBlocks.ensureCellHasBlock(cell, { track: true });

      expect(transactWithoutCapture).not.toHaveBeenCalled();
      expect(mockInsert).toHaveBeenCalledOnce();
      expect(container.contains(mockBlockHolder)).toBe(true);
    });

    it('places a new cell\'s block after the previous cell without listing the rest of the document', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');
      const flat = [
        { id: 't1', parentId: null },
        { id: 'c1', parentId: 't1' },
        ...Array.from({ length: 2000 }, (_, i) => ({ id: `p${i}`, parentId: null })),
      ];
      const mockInsert = vi.fn().mockReturnValue({ id: 'new-p', holder: document.createElement('div') });
      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: mockInsert,
          getBlocksCount: vi.fn(() => flat.length),
          getBlockIndex: vi.fn((id: string) => {
            const index = flat.findIndex(block => block.id === id);

            return index === -1 ? undefined : index;
          }),
          getBlockByIndex: vi.fn((index: number) => flat[index]),
          setBlockParent: vi.fn(),
          transactWithoutCapture: vi.fn((fn: () => void) => fn()),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;
      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cells = ['0', '1'].map(col => {
        const cell = document.createElement('div');
        const container = document.createElement('div');

        cell.setAttribute('data-blok-table-cell', '');
        cell.setAttribute('data-blok-table-cell-col', col);
        container.setAttribute(CELL_BLOCKS_ATTR, '');
        cell.appendChild(container);
        row.appendChild(cell);

        return { cell, container };
      });
      const filled = document.createElement('div');

      filled.setAttribute('data-blok-id', 'c1');
      cells[0].container.appendChild(filled);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });
      const lists = vi.spyOn(Array, 'from');

      cellBlocks.ensureCellHasBlock(cells[1].cell);

      expect(mockInsert.mock.calls[0]?.[3]).toBe(2);
      expect(lists.mock.calls.filter(([source]) => (source as ArrayLike<unknown>).length > 100)).toHaveLength(0);
      lists.mockRestore();
    });

    it('inserts the first cell\'s block right after the table, before later cells\' blocks and not at the end of the document', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      // Flat order: t1, its cell block c1, a nested child n1 of c1, then p-after.
      const flat = [
        { id: 't1', parentId: null },
        { id: 'c1', parentId: 't1' },
        { id: 'n1', parentId: 'c1' },
        { id: 'p-after', parentId: null },
      ];
      const mockInsert = vi.fn().mockReturnValue({ id: 'new-p', holder: document.createElement('div') });

      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: mockInsert,
          getBlocksCount: vi.fn(() => flat.length),
          getBlockIndex: vi.fn((id: string) => {
            const index = flat.findIndex(block => block.id === id);

            return index === -1 ? undefined : index;
          }),
          getBlockByIndex: vi.fn((index: number) => flat[index]),
          getById: vi.fn((id: string) => flat.find(block => block.id === id) ?? null),
          setBlockParent: vi.fn(),
          transactWithoutCapture: vi.fn((fn: () => void) => fn()),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');
      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      cellBlocks.ensureCellHasBlock(cell);

      expect(mockInsert).toHaveBeenCalledWith('paragraph', { text: '' }, expect.anything(), 1, true, false, undefined, undefined, undefined, 't1');
    });

    it('does not guess a cell for a peer\'s block whose cell the table data has not named yet', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      let blockChangedCallback: ((data: unknown) => void) | undefined;
      const setBlockParent = vi.fn();
      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: vi.fn(),
          getBlocksCount: vi.fn(() => 3),
          getBlockIndex: vi.fn(() => 0),
          getBlockByIndex: vi.fn(),
          getById: vi.fn(() => ({ id: 'remote-1', parentId: 't1' })),
          getCurrentBlockIndex: vi.fn(() => -1),
          setBlockParent,
          isSyncingFromYjs: true,
        },
        events: {
          on: vi.fn((eventName: string, cb: (data: unknown) => void) => {
            if (eventName === 'block changed') {
              blockChangedCallback = cb;
            }
          }),
          off: vi.fn(),
        },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');
      container.setAttribute(CELL_BLOCKS_ATTR, '');
      const neighbour = document.createElement('div');
      neighbour.setAttribute('data-blok-id', 'local-1');
      // The peer's block lands next to its flat neighbour, inside that cell.
      const remoteHolder = document.createElement('div');
      remoteHolder.setAttribute('data-blok-id', 'remote-1');
      container.append(neighbour, remoteHolder);
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const model = createMockModel();

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model });

      blockChangedCallback?.({
        event: { type: 'block-added', detail: { target: { id: 'remote-1', holder: remoteHolder }, index: 2, replaySource: 'remote' } },
      });

      expect(model.addBlockToCell).not.toHaveBeenCalled();
      expect(setBlockParent).not.toHaveBeenCalled();
      expect(cellBlocks.isAwaitingCell('remote-1')).toBe(true);
    });

    it('gives each cell a block when synced content names one block in two cells', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const shared = document.createElement('div');
      shared.setAttribute('data-blok-id', 'x');
      const copy = document.createElement('div');
      copy.setAttribute('data-blok-id', 'x-copy');
      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: vi.fn(() => ({ id: 'x-copy', holder: copy })),
          getBlocksCount: vi.fn(() => 2),
          getBlockIndex: vi.fn((id: string) => (id === 'x' ? 1 : undefined)),
          getBlockByIndex: vi.fn(() => ({ id: 'x', name: 'paragraph', holder: shared, parentId: 't1', preservedData: { text: 'x' } })),
          getById: vi.fn(() => null),
          setBlockParent: vi.fn(),
          getChildren: vi.fn(() => []),
          isSyncingFromYjs: true,
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const containers = [0, 1].map((col) => {
        const cell = document.createElement('div');
        cell.setAttribute('data-blok-table-cell', '');
        cell.setAttribute('data-blok-table-cell-col', String(col));
        const container = document.createElement('div');
        container.setAttribute(CELL_BLOCKS_ATTR, '');
        container.setAttribute('data-blok-nested-blocks', '');
        cell.appendChild(container);
        row.appendChild(cell);

        return container;
      });
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      const result = cellBlocks.initializeCells([[{ blocks: ['x'] }, { blocks: ['x'] }]]);

      expect(containers.map((c) => c.querySelectorAll('[data-blok-id]').length)).toEqual([1, 1]);
      expect(result[0].map((cell) => cell.blocks)).toEqual([['x'], ['x-copy']]);
    });

    it('keeps a synced cell\'s references instead of fabricating blocks that have not arrived yet', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const mockInsert = vi.fn();
      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: mockInsert,
          getBlocksCount: vi.fn(() => 1),
          getBlockIndex: vi.fn(() => undefined),
          getBlockByIndex: vi.fn(() => undefined),
          getById: vi.fn(() => null),
          setBlockParent: vi.fn(),
          isSyncingFromYjs: true,
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');
      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      const result = cellBlocks.initializeCells([[{ blocks: ['not-here-yet'] }]]);

      expect(mockInsert).not.toHaveBeenCalled();
      expect(result[0][0].blocks).toEqual(['not-here-yet']);
    });

    it('keeps a cell\'s blocks in the order its data names them when the flat array lists them the other way', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const container = document.createElement('div');
      const holders = new Map(['a', 'late'].map((id) => {
        const holder = document.createElement('div');

        holder.setAttribute('data-blok-id', id);

        return [id, holder];
      }));
      // The flat array lists `late` first.
      const flat = ['late', 'a'];
      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: vi.fn(),
          getBlocksCount: vi.fn(() => flat.length),
          getBlockIndex: vi.fn((id: string) => {
            const index = flat.indexOf(id);

            return index === -1 ? undefined : index;
          }),
          getBlockByIndex: vi.fn((index: number) => ({ id: flat[index], name: 'paragraph', holder: holders.get(flat[index]), parentId: 't1' })),
          getById: vi.fn(() => null),
          // Core re-sorts a holder already in the cell by flat order.
          setBlockParent: vi.fn((id: string) => {
            const holder = holders.get(id);

            if (holder !== undefined && flat.indexOf(id) === 0) {
              container.prepend(holder);
            }
          }),
          isSyncingFromYjs: true,
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      cellBlocks.initializeCells([[{ blocks: ['a', 'late'] }]]);

      expect(Array.from(container.children).map((child) => child.getAttribute('data-blok-id'))).toEqual(['a', 'late']);
    });

    it('should NOT insert a block when cell already has blocks', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const mockInsert = vi.fn();

      const api = {
        blocks: { insertMany: insertManyViaInsert, insert: mockInsert, getBlockIndex: vi.fn(), getBlocksCount: vi.fn().mockReturnValue(1) },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');
      container.setAttribute(CELL_BLOCKS_ATTR, '');
      const existingBlock = document.createElement('div');
      existingBlock.setAttribute('data-blok-id', 'existing-1');
      container.appendChild(existingBlock);
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      cellBlocks.ensureCellHasBlock(cell);

      expect(mockInsert).not.toHaveBeenCalled();
    });

    it('should auto-fill cell when block-removed event leaves cell empty (after microtask)', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const mockBlockHolder = document.createElement('div');
      const mockInsert = vi.fn().mockReturnValue({
        id: 'auto-p',
        holder: mockBlockHolder,
      });

      let blockChangedCallback: ((data: unknown) => void) | undefined;

      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: mockInsert,
          getBlockIndex: vi.fn(),
          getBlockByIndex: vi.fn(),
          getBlocksCount: vi.fn().mockReturnValue(0),
          setBlockParent: vi.fn(),
          transactWithoutCapture: vi.fn((fn: () => void) => fn()),
        },
        events: {
          on: vi.fn((eventName: string, cb: (data: unknown) => void) => {
            if (eventName === 'block changed') {
              blockChangedCallback = cb;
            }
          }),
          off: vi.fn(),
        },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');
      container.setAttribute(CELL_BLOCKS_ATTR, '');

      // Block that will be "removed"
      const removedBlock = document.createElement('div');
      removedBlock.setAttribute('data-blok-id', 'removed-1');
      container.appendChild(removedBlock);
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      // Configure mock model to know about the block in cell (0,0)
      const model = createMockModel();

      vi.mocked(model.findCellForBlock).mockReturnValue({ row: 0, col: 0 });

      // Constructor subscribes to block events (side effect only)
      new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model });

      // Simulate block removal — remove from DOM, then fire event
      removedBlock.remove();

      blockChangedCallback?.({
        event: {
          type: 'block-removed',
          detail: {
            target: { id: 'removed-1', holder: removedBlock },
            index: 0,
          },
        },
      });

      // ensureCellHasBlock is now deferred — should NOT have been called yet
      expect(mockInsert).not.toHaveBeenCalled();

      // Flush the microtask queue
      await Promise.resolve();

      expect(mockInsert).toHaveBeenCalledWith(
        'paragraph',
        { text: '' },
        expect.anything(),
        0,
        true,
        false,
        undefined,
        undefined,
        undefined,
        't1'
      );
    });

    it('should NOT create a spurious paragraph when block-removed is immediately followed by block-added (replace scenario)', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const mockBlockHolder = document.createElement('div');
      const mockInsert = vi.fn().mockReturnValue({
        id: 'spurious-p',
        holder: mockBlockHolder,
      });

      let blockChangedCallback: ((data: unknown) => void) | undefined;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');

      // Cell with two blocks: the first will be replaced, the second provides adjacency
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');
      container.setAttribute(CELL_BLOCKS_ATTR, '');

      // Block being replaced (paragraph -> list)
      const originalBlock = document.createElement('div');
      originalBlock.setAttribute('data-blok-id', 'para-1');
      container.appendChild(originalBlock);

      // Second block in same cell (provides adjacency for findCellForNewBlock)
      const siblingBlock = document.createElement('div');
      siblingBlock.setAttribute('data-blok-id', 'sibling-1');
      container.appendChild(siblingBlock);

      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      // The replacement block (e.g. a list) that will be added at index 0.
      // In real code, replaceWith() places it where the original was (inside the
      // cell container), so it is already inside the grid when block-added fires.
      const replacementHolder = document.createElement('div');
      replacementHolder.setAttribute('data-blok-id', 'list-1');
      container.appendChild(replacementHolder);

      // After replace: flat list is [list-1 (index 0), sibling-1 (index 1)]
      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: mockInsert,
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'list-1') return 0;
            if (id === 'sibling-1') return 1;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'list-1', holder: replacementHolder };
            if (index === 1) return { id: 'sibling-1', holder: siblingBlock };

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(2),
          setBlockParent: vi.fn(),
        },
        events: {
          on: vi.fn((eventName: string, cb: (data: unknown) => void) => {
            if (eventName === 'block changed') {
              blockChangedCallback = cb;
            }
          }),
          off: vi.fn(),
        },
      } as unknown as API;

      new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      // Step 1: block-removed fires (paragraph is being replaced)
      // Remove the old block from DOM as the editor would
      originalBlock.remove();

      blockChangedCallback?.({
        event: {
          type: 'block-removed',
          detail: {
            target: { id: 'para-1', holder: originalBlock },
            index: 0,
          },
        },
      });

      // Step 2: block-added fires immediately (replacement list block)
      // replacementHolder is NOT yet in a cell, so findCellForNewBlock will find
      // the sibling at index 1 in the same cell and claim it there
      blockChangedCallback?.({
        event: {
          type: 'block-added',
          detail: {
            target: { id: 'list-1', holder: replacementHolder },
            index: 0,
          },
        },
      });

      // Flush microtask queue
      await Promise.resolve();

      // The deferred ensureCellHasBlock should have been cancelled for the cell,
      // so no spurious paragraph was inserted
      expect(mockInsert).not.toHaveBeenCalled();

      // The replacement block should have been claimed into the cell
      expect(container.contains(replacementHolder)).toBe(true);
    });

    it('should claim replacement block into the correct cell when cell has a single block', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const spuriousBlockHolder = document.createElement('div');
      const mockInsert = vi.fn().mockReturnValue({
        id: 'spurious-p',
        holder: spuriousBlockHolder,
      });

      let blockChangedCallback: ((data: unknown) => void) | undefined;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');

      // Cell (0,0) with a single block — the one being replaced
      const cell00 = document.createElement('div');
      cell00.setAttribute('data-blok-table-cell', '');
      cell00.setAttribute('data-blok-table-cell-col', '0');
      const container00 = document.createElement('div');
      container00.setAttribute(CELL_BLOCKS_ATTR, '');
      const paraBlock = document.createElement('div');
      paraBlock.setAttribute('data-blok-id', 'para-1');
      container00.appendChild(paraBlock);
      cell00.appendChild(container00);

      // Cell (0,1) with a single block — NOT the target cell
      const cell01 = document.createElement('div');
      cell01.setAttribute('data-blok-table-cell', '');
      cell01.setAttribute('data-blok-table-cell-col', '1');
      const container01 = document.createElement('div');
      container01.setAttribute(CELL_BLOCKS_ATTR, '');
      const otherBlock = document.createElement('div');
      otherBlock.setAttribute('data-blok-id', 'other-1');
      container01.appendChild(otherBlock);
      cell01.appendChild(container01);

      row.appendChild(cell00);
      row.appendChild(cell01);
      gridElement.appendChild(row);

      // The replacement block (e.g. a list) — not yet in any cell
      const replacementHolder = document.createElement('div');
      replacementHolder.setAttribute('data-blok-id', 'list-1');

      // The table block itself sits at index 0 in the flat list
      const tableBlockHolder = document.createElement('div');
      tableBlockHolder.setAttribute('data-blok-id', 'table-1');

      // After replace: flat list is [table(0), list-1(1), other-1(2)]
      // Before replace: flat list was [table(0), para-1(1), other-1(2)]
      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: mockInsert,
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'list-1') return 1;
            if (id === 'other-1') return 2;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'table-1', holder: tableBlockHolder };
            if (index === 1) return { id: 'list-1', holder: replacementHolder };
            if (index === 2) return { id: 'other-1', holder: otherBlock };

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(3),
          setBlockParent: vi.fn(),
        },
        events: {
          on: vi.fn((eventName: string, cb: (data: unknown) => void) => {
            if (eventName === 'block changed') {
              blockChangedCallback = cb;
            }
          }),
          off: vi.fn(),
        },
      } as unknown as API;

      const model = createMockModel();
      vi.mocked(model.findCellForBlock).mockImplementation((blockId: string) => {
        if (blockId === 'para-1') return { row: 0, col: 0 };
        if (blockId === 'other-1') return { row: 0, col: 1 };

        return null;
      });

      new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model });

      // Step 1: block-removed fires BEFORE holder.remove()
      // At this point paraBlock.holder is still inside container00 in cell00
      blockChangedCallback?.({
        event: {
          type: 'block-removed',
          detail: {
            target: { id: 'para-1', holder: paraBlock },
            index: 1,
          },
        },
      });

      // Step 2: Editor removes old holder from DOM (blocks.ts:173)
      paraBlock.remove();

      // Step 3: Editor inserts new holder into main editor area (not in any cell)
      // (In reality this happens via insertAdjacentElement on the table block)

      // Step 4: block-added fires with new holder NOT in any cell
      // Without the fix, findCellForNewBlock(1) checks:
      //   index 0 → tableBlockHolder (not in any cell) → null
      //   index 2 → otherBlock in cell01 → returns cell01 (WRONG!)
      blockChangedCallback?.({
        event: {
          type: 'block-added',
          detail: {
            target: { id: 'list-1', holder: replacementHolder },
            index: 1,
          },
        },
      });

      // Flush microtask queue
      await Promise.resolve();

      // The replacement block should be in cell (0,0), NOT cell (0,1)
      expect(container00.contains(replacementHolder)).toBe(true);
      expect(container01.contains(replacementHolder)).toBe(false);

      // No spurious paragraph should have been inserted
      expect(mockInsert).not.toHaveBeenCalled();
    });
  });

  describe('initializeCells', () => {
    it('should create a paragraph block for each empty cell', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');
      const { CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const mockBlockHolder = document.createElement('div');
      const mockInsert = vi.fn().mockReturnValue({
        id: 'block-1',
        holder: mockBlockHolder,
      });

      const api = {
        blocks: { insertMany: insertManyViaInsert, insert: mockInsert, getBlockIndex: vi.fn(), getBlocksCount: vi.fn().mockReturnValue(1), setBlockParent: vi.fn() },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');

      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({
        api,
        gridElement,
        tableBlockId: 'table-1',
        model: createMockModel(),
      });

      const result = cellBlocks.initializeCells([['']]);

      expect(mockInsert.mock.calls.map((call: unknown[]) => call.slice(0, 2))).toEqual([['paragraph', { text: '' }]]);
      // Result should be normalized to block references
      expect(result[0][0]).toEqual({ blocks: ['block-1'] });
      // Block holder should be mounted in the container
      expect(container.contains(mockBlockHolder)).toBe(true);
    });

    it('should migrate legacy string content to paragraph blocks', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const mockBlockHolder = document.createElement('div');
      const mockInsert = vi.fn().mockReturnValue({
        id: 'migrated-1',
        holder: mockBlockHolder,
      });

      const api = {
        blocks: { insertMany: insertManyViaInsert, insert: mockInsert, getBlockIndex: vi.fn(), getBlocksCount: vi.fn().mockReturnValue(1), setBlockParent: vi.fn() },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');

      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({
        api,
        gridElement,
        tableBlockId: 'table-1',
        model: createMockModel(),
      });

      const result = cellBlocks.initializeCells([['Hello world']]);

      expect(mockInsert.mock.calls.map((call: unknown[]) => call.slice(0, 2))).toEqual([['paragraph', { text: 'Hello world' }]]);
      expect(result[0][0]).toEqual({ blocks: ['migrated-1'] });
    });

    it('should split string cells with <br> into multiple paragraph blocks', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      let callCount = 0;
      const mockInsert = vi.fn().mockImplementation(() => {
        callCount++;

        return {
          id: `block-${callCount}`,
          holder: document.createElement('div'),
        };
      });

      const api = {
        blocks: { insertMany: insertManyViaInsert, insert: mockInsert, getBlockIndex: vi.fn(), getBlocksCount: vi.fn().mockReturnValue(1), setBlockParent: vi.fn() },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');

      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({
        api,
        gridElement,
        tableBlockId: 'table-1',
        model: createMockModel(),
      });

      const result = cellBlocks.initializeCells([['line one<br>line two<br>line three']]);

      expect(mockInsert).toHaveBeenCalledTimes(3);
      expect(mockInsert.mock.calls.map((call: unknown[]) => call.slice(0, 2))).toContainEqual(['paragraph', { text: 'line one' }]);
      expect(mockInsert.mock.calls.map((call: unknown[]) => call.slice(0, 2))).toContainEqual(['paragraph', { text: 'line two' }]);
      expect(mockInsert.mock.calls.map((call: unknown[]) => call.slice(0, 2))).toContainEqual(['paragraph', { text: 'line three' }]);
      expect(result[0][0]).toEqual({ blocks: ['block-1', 'block-2', 'block-3'] });
    });

    it('should keep single-line string cells as one paragraph block', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const mockBlockHolder = document.createElement('div');
      const mockInsert = vi.fn().mockReturnValue({
        id: 'single-1',
        holder: mockBlockHolder,
      });

      const api = {
        blocks: { insertMany: insertManyViaInsert, insert: mockInsert, getBlockIndex: vi.fn(), getBlocksCount: vi.fn().mockReturnValue(1), setBlockParent: vi.fn() },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');

      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({
        api,
        gridElement,
        tableBlockId: 'table-1',
        model: createMockModel(),
      });

      const result = cellBlocks.initializeCells([['no line breaks']]);

      expect(mockInsert).toHaveBeenCalledTimes(1);
      expect(mockInsert.mock.calls.map((call: unknown[]) => call.slice(0, 2))).toContainEqual(['paragraph', { text: 'no line breaks' }]);
      expect(result[0][0]).toEqual({ blocks: ['single-1'] });
    });

    it('should mount existing block references', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const existingBlockHolder = document.createElement('div');
      const mockGetBlockIndex = vi.fn().mockReturnValue(0);
      const mockGetBlockByIndex = vi.fn().mockReturnValue({
        holder: existingBlockHolder,
        id: 'existing-1',
      });

      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: vi.fn(),
          getBlockIndex: mockGetBlockIndex,
          getBlockByIndex: mockGetBlockByIndex,
          setBlockParent: vi.fn(),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');

      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({
        api,
        gridElement,
        tableBlockId: 'table-1',
        model: createMockModel(),
      });

      const result = cellBlocks.initializeCells([[{ blocks: ['existing-1'] }]]);

      expect(api.blocks.insert).not.toHaveBeenCalled();
      expect(mockGetBlockIndex).toHaveBeenCalledWith('existing-1');
      expect(container.contains(existingBlockHolder)).toBe(true);
      expect(result[0][0]).toEqual({ blocks: ['existing-1'] });
    });

    it('should set parentId on mounted existing blocks', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const imageHolder = document.createElement('div');
      imageHolder.setAttribute('data-blok-id', 'image-1');
      const paragraphHolder = document.createElement('div');
      paragraphHolder.setAttribute('data-blok-id', 'cell-1');

      const blockMap: Record<string, { id: string; holder: HTMLElement }> = {
        'image-1': { id: 'image-1', holder: imageHolder },
        'cell-1': { id: 'cell-1', holder: paragraphHolder },
      };
      const indexMap: Record<string, number> = { 'image-1': 1, 'cell-1': 2 };

      const setBlockParentMock = vi.fn();
      const api = {
        blocks: {
          getBlockIndex: vi.fn((id: string) => indexMap[id]),
          getBlockByIndex: vi.fn((index: number) => {
            const entry = Object.entries(indexMap).find(([, i]) => i === index);

            return entry ? blockMap[entry[0]] : undefined;
          }),
          setBlockParent: setBlockParentMock,
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');

      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({
        api,
        gridElement,
        tableBlockId: 'table-1',
        model: createMockModel(),
      });

      cellBlocks.initializeCells([[{ blocks: ['image-1', 'cell-1'] }]]);

      // Both blocks should have their parent set to the table block
      expect(setBlockParentMock).toHaveBeenCalledWith('image-1', 'table-1');
      expect(setBlockParentMock).toHaveBeenCalledWith('cell-1', 'table-1');
    });

    it('should set parentId on newly created fallback blocks', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const mockBlockHolder = document.createElement('div');
      const setBlockParentMock = vi.fn();
      const mockInsert = vi.fn().mockReturnValue({
        id: 'new-para-1',
        holder: mockBlockHolder,
      });

      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: mockInsert,
          getBlockIndex: vi.fn(),
          getBlocksCount: vi.fn().mockReturnValue(1),
          setBlockParent: setBlockParentMock,
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');

      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({
        api,
        gridElement,
        tableBlockId: 'table-1',
        model: createMockModel(),
      });

      cellBlocks.initializeCells([['']]);

      // Newly created fallback paragraph should also have parent set
      expect(setBlockParentMock).toHaveBeenCalledWith('new-para-1', 'table-1');
    });

    it('does not steal block from original table when called with existing block ID', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      // Original cell DOM: a container that already holds an existing block holder
      const existingBlockHolder = document.createElement('div');
      const originalCellContainer = document.createElement('div');
      originalCellContainer.setAttribute(CELL_BLOCKS_ATTR, '');
      originalCellContainer.setAttribute('data-blok-nested-blocks', '');
      originalCellContainer.appendChild(existingBlockHolder);

      // Pasted table grid: a 1x1 table (row > cell > container)
      const pastedGridElement = document.createElement('div');
      const pastedRow = document.createElement('div');
      pastedRow.setAttribute('data-blok-table-row', '');
      const pastedCell = document.createElement('div');
      pastedCell.setAttribute('data-blok-table-cell', '');
      pastedCell.setAttribute('data-blok-table-cell-col', '0');
      const pastedCellContainer = document.createElement('div');
      pastedCellContainer.setAttribute(CELL_BLOCKS_ATTR, '');
      pastedCell.appendChild(pastedCellContainer);
      pastedRow.appendChild(pastedCell);
      pastedGridElement.appendChild(pastedRow);

      const fallbackHolder = document.createElement('div');

      fallbackHolder.setAttribute('data-blok-id', 'fallback-para');

      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: vi.fn().mockReturnValue({ id: 'fallback-para', holder: fallbackHolder }),
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'original-para-id') return 0;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'original-para-id', holder: existingBlockHolder };

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(1),
          setBlockParent: vi.fn(),
          getChildren: vi.fn(() => []),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const cellBlocks = new TableCellBlocks({
        api,
        gridElement: pastedGridElement,
        tableBlockId: 'pasted-table',
        model: createMockModel(),
      });

      // Call with the OLD ID — the one that already belongs to the original table
      cellBlocks.initializeCells([[{ blocks: ['original-para-id'] }]]);

      // The block should NOT be stolen — it must stay in the original container
      expect(originalCellContainer.contains(existingBlockHolder)).toBe(true);
      // The pasted table should NOT contain the original block
      expect(pastedCellContainer.contains(existingBlockHolder)).toBe(false);
    });

    it('does not disturb original table blocks when called with new remapped IDs (fix verification)', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      // Original cell DOM: container holding the original block
      const existingBlockHolder = document.createElement('div');
      const originalCellContainer = document.createElement('div');
      originalCellContainer.setAttribute(CELL_BLOCKS_ATTR, '');
      originalCellContainer.appendChild(existingBlockHolder);

      // Pasted table grid: 1x1
      const pastedGridElement = document.createElement('div');
      const pastedRow = document.createElement('div');
      pastedRow.setAttribute('data-blok-table-row', '');
      const pastedCell = document.createElement('div');
      pastedCell.setAttribute('data-blok-table-cell', '');
      pastedCell.setAttribute('data-blok-table-cell-col', '0');
      const pastedCellContainer = document.createElement('div');
      pastedCellContainer.setAttribute(CELL_BLOCKS_ATTR, '');
      pastedCell.appendChild(pastedCellContainer);
      pastedRow.appendChild(pastedCell);
      pastedGridElement.appendChild(pastedRow);

      // A new block holder simulating the block inserted in Pass 1 of the fix
      const newBlockHolder = document.createElement('div');

      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: vi.fn(),
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'original-para-id') return 0;
            if (id === 'new-para-id') return 1;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'original-para-id', holder: existingBlockHolder };
            if (index === 1) return { id: 'new-para-id', holder: newBlockHolder };

            return undefined;
          }),
          setBlockParent: vi.fn(),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const cellBlocks = new TableCellBlocks({
        api,
        gridElement: pastedGridElement,
        tableBlockId: 'pasted-table',
        model: createMockModel(),
      });

      // Call with the REMAPPED (new) ID — the fix ensures this is what gets passed
      cellBlocks.initializeCells([[{ blocks: ['new-para-id'] }]]);

      // Original block is untouched — still in the original container
      expect(originalCellContainer.contains(existingBlockHolder)).toBe(true);
      // New block is correctly mounted in the pasted cell
      expect(pastedCellContainer.contains(newBlockHolder)).toBe(true);
    });
  });

  describe('stripPlaceholders safety for non-paragraph blocks', () => {
    it('should be a no-op when cell contains a non-paragraph block without placeholder attributes', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const headerHolder = document.createElement('div');
      headerHolder.setAttribute('data-blok-id', 'header-1');

      const headerContent = document.createElement('h2');
      headerContent.setAttribute('contenteditable', 'true');
      headerContent.textContent = 'My Header';
      headerHolder.appendChild(headerContent);

      const mockGetBlockIndex = vi.fn().mockReturnValue(0);
      const mockGetBlockByIndex = vi.fn().mockReturnValue({
        id: 'header-1',
        holder: headerHolder,
      });

      const api = {
        blocks: {
          getBlockIndex: mockGetBlockIndex,
          getBlockByIndex: mockGetBlockByIndex,
          getBlocksCount: vi.fn().mockReturnValue(1),
          setBlockParent: vi.fn(),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');
      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      // claimBlockForCell calls stripPlaceholders internally
      cellBlocks.claimBlockForCell(cell, 'header-1');

      // Block should be mounted in the container
      expect(container.contains(headerHolder)).toBe(true);
      // Header content should be completely unchanged
      expect(headerContent).toHaveTextContent('My Header');
      expect(headerContent.tagName).toBe('H2');
      expect(headerContent).toHaveAttribute('contenteditable', 'true');
      // Should have no placeholder attributes (and none should have been added)
      expect(headerContent).not.toHaveAttribute('data-blok-placeholder-active');
      expect(headerContent).not.toHaveAttribute('data-placeholder');
    });

    it('should strip placeholder attrs from paragraph but leave header block untouched in mixed cell', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      // Paragraph block WITH placeholder attributes
      const paragraphHolder = document.createElement('div');
      paragraphHolder.setAttribute('data-blok-id', 'para-1');

      const paragraphContent = document.createElement('div');
      paragraphContent.setAttribute('contenteditable', 'true');
      paragraphContent.setAttribute('data-blok-placeholder-active', 'true');
      paragraphContent.setAttribute('data-placeholder', 'Type something...');
      paragraphContent.textContent = '';
      paragraphHolder.appendChild(paragraphContent);

      // Header block WITHOUT placeholder attributes
      const headerHolder = document.createElement('div');
      headerHolder.setAttribute('data-blok-id', 'header-1');

      const headerContent = document.createElement('h2');
      headerContent.setAttribute('contenteditable', 'true');
      headerContent.textContent = 'My Header';
      headerHolder.appendChild(headerContent);

      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: vi.fn(),
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'para-1') return 0;
            if (id === 'header-1') return 1;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'para-1', holder: paragraphHolder };
            if (index === 1) return { id: 'header-1', holder: headerHolder };

            return undefined;
          }),
          setBlockParent: vi.fn(),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');
      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      // initializeCells calls stripPlaceholders after mounting blocks
      cellBlocks.initializeCells([[{ blocks: ['para-1', 'header-1'] }]]);

      // Paragraph's placeholder attributes should be stripped
      expect(paragraphContent).not.toHaveAttribute('data-blok-placeholder-active');
      expect(paragraphContent).not.toHaveAttribute('data-placeholder');

      // Header block should be completely untouched
      expect(headerContent).toHaveTextContent('My Header');
      expect(headerContent.tagName).toBe('H2');
      expect(headerContent).toHaveAttribute('contenteditable', 'true');
      expect(headerContent).not.toHaveAttribute('data-blok-placeholder-active');
      expect(headerContent).not.toHaveAttribute('data-placeholder');
    });

    it('should not error when ensureCellHasBlock triggers stripPlaceholders on a cell with code block content', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const codeBlockHolder = document.createElement('div');
      codeBlockHolder.setAttribute('data-blok-id', 'code-1');

      const codeContent = document.createElement('pre');
      const codeElement = document.createElement('code');
      codeElement.textContent = 'const x = 42;';
      codeContent.appendChild(codeElement);
      codeBlockHolder.appendChild(codeContent);

      const mockInsert = vi.fn().mockReturnValue({
        id: 'code-1',
        holder: codeBlockHolder,
      });

      const api = {
        blocks: { insertMany: insertManyViaInsert, insert: mockInsert, getBlockIndex: vi.fn(), getBlocksCount: vi.fn().mockReturnValue(1), setBlockParent: vi.fn() },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');
      container.setAttribute(CELL_BLOCKS_ATTR, '');
      // Container is empty — ensureCellHasBlock will insert and call stripPlaceholders
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      // Should not throw — stripPlaceholders should be safe even for code blocks
      expect(() => cellBlocks.ensureCellHasBlock(cell)).not.toThrow();

      // Code content should be unchanged
      expect(codeElement).toHaveTextContent('const x = 42;');
      expect(codeContent.tagName).toBe('PRE');
    });
  });

  describe('getBlockIdsFromCells', () => {
    it('should collect block IDs from cells with blocks', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');

      // Cell with two blocks
      const cell0 = document.createElement('div');
      cell0.setAttribute('data-blok-table-cell', '');
      cell0.setAttribute('data-blok-table-cell-col', '0');
      const container0 = document.createElement('div');
      container0.setAttribute(CELL_BLOCKS_ATTR, '');
      const block0a = document.createElement('div');
      block0a.setAttribute('data-blok-id', 'block-a');
      const block0b = document.createElement('div');
      block0b.setAttribute('data-blok-id', 'block-b');
      container0.appendChild(block0a);
      container0.appendChild(block0b);
      cell0.appendChild(container0);

      // Cell with one block
      const cell1 = document.createElement('div');
      cell1.setAttribute('data-blok-table-cell', '');
      cell1.setAttribute('data-blok-table-cell-col', '1');
      const container1 = document.createElement('div');
      container1.setAttribute(CELL_BLOCKS_ATTR, '');
      const block1 = document.createElement('div');
      block1.setAttribute('data-blok-id', 'block-c');
      container1.appendChild(block1);
      cell1.appendChild(container1);

      row.appendChild(cell0);
      row.appendChild(cell1);
      gridElement.appendChild(row);

      const api = { blocks: {}, events: { on: vi.fn(), off: vi.fn() } } as unknown as API;
      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      const ids = cellBlocks.getBlockIdsFromCells([cell0, cell1]);

      expect(ids).toEqual(['block-a', 'block-b', 'block-c']);
    });

    it('should return empty array for cells without a blocks container', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

      const gridElement = document.createElement('div');

      // Cell without a blocks container
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');

      const api = { blocks: {}, events: { on: vi.fn(), off: vi.fn() } } as unknown as API;
      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      const ids = cellBlocks.getBlockIdsFromCells([cell]);

      expect(ids).toEqual([]);
    });

    it('should return empty array for cells with empty blocks container', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const gridElement = document.createElement('div');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');
      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);

      const api = { blocks: {}, events: { on: vi.fn(), off: vi.fn() } } as unknown as API;
      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      const ids = cellBlocks.getBlockIdsFromCells([cell]);

      expect(ids).toEqual([]);
    });
  });

  describe('deleteBlocks', () => {
    it('should delete blocks in reverse index order to avoid shifting', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

      const mockDelete = vi.fn();
      const api = {
        blocks: {
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'b1') return 0;
            if (id === 'b2') return 1;
            if (id === 'b3') return 2;

            return undefined;
          }),
          delete: mockDelete,
          getChildren: vi.fn(() => []),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      cellBlocks.deleteBlocks(['b1', 'b2', 'b3']);

      // Should delete in reverse order: 2, 1, 0
      expect(mockDelete).toHaveBeenCalledTimes(3);
      expect(mockDelete.mock.calls[0][0]).toBe(2);
      expect(mockDelete.mock.calls[1][0]).toBe(1);
      expect(mockDelete.mock.calls[2][0]).toBe(0);
    });

    it('deletes each listed block\'s children too, each index once', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

      const mockDelete = vi.fn();
      const indexOf: Record<string, number> = { l1: 0, l2: 1, l3: 2 };
      const childrenOf: Record<string, string[]> = { l1: ['l2'], l2: ['l3'] };
      const api = {
        blocks: {
          getBlockIndex: vi.fn((id: string) => indexOf[id]),
          getChildren: vi.fn((id: string) => (childrenOf[id] ?? []).map(child => ({ id: child }))),
          delete: mockDelete,
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const cellBlocks = new TableCellBlocks({ api, gridElement: document.createElement('div'), tableBlockId: 't1', model: createMockModel() });

      cellBlocks.deleteBlocks(['l1', 'l2']);

      expect(mockDelete.mock.calls.map((call): unknown => call[0])).toEqual([2, 1, 0]);
      // The first call names them all, so the shared document is written once.
      expect(mockDelete.mock.calls.map((call): unknown => call[2])).toEqual([{ together: ['l1', 'l2', 'l3'] }, undefined, undefined]);
    });

    it('should skip block IDs that have no index', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

      const mockDelete = vi.fn();
      const api = {
        blocks: {
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'b1') return 0;

            return undefined;
          }),
          delete: mockDelete,
          getChildren: vi.fn(() => []),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      cellBlocks.deleteBlocks(['b1', 'nonexistent', 'also-missing']);

      expect(mockDelete).toHaveBeenCalledTimes(1);
      expect(mockDelete).toHaveBeenCalledWith(0, true);
    });

    it('leaves the caret where it is when asked to', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

      const mockDelete = vi.fn();
      const api = {
        blocks: {
          getBlockIndex: vi.fn((id: string) => (id === 'b1' ? 0 : undefined)),
          delete: mockDelete,
          getChildren: vi.fn(() => []),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      cellBlocks.deleteBlocks(['b1'], false);

      expect(mockDelete).toHaveBeenCalledWith(0, false);
    });

    it('should preserve scroll position when deleting blocks causes a scroll jump', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

      let currentScrollY = 500;
      const originalDescriptor = Object.getOwnPropertyDescriptor(window, 'scrollY');

      Object.defineProperty(window, 'scrollY', {
        get: () => currentScrollY,
        configurable: true,
      });

      const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation((() => {}));

      /**
       * Mock delete as async (matching the real api.blocks.delete signature).
       * The scroll jump from Caret.setToBlock() happens after the await inside
       * delete(), so we simulate it in the resolved promise.
       */
      const mockDelete = vi.fn(async () => {
        currentScrollY = 0;
      });

      const api = {
        blocks: {
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'b1') return 0;
            if (id === 'b2') return 1;

            return undefined;
          }),
          delete: mockDelete,
          getChildren: vi.fn(() => []),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      cellBlocks.deleteBlocks(['b1', 'b2']);

      // Flush the Promise.all().then() microtask chain
      await new Promise(resolve => { setTimeout(resolve, 0); });

      expect(scrollToSpy).toHaveBeenCalledWith(0, 500);

      scrollToSpy.mockRestore();
      if (originalDescriptor) {
        Object.defineProperty(window, 'scrollY', originalDescriptor);
      }
    });

    it('should not call scrollTo when scroll position is unchanged after deletion', async () => {
      const { TableCellBlocks } = await import('../../../../src/tools/table/table-cell-blocks');

      const originalDescriptor = Object.getOwnPropertyDescriptor(window, 'scrollY');

      Object.defineProperty(window, 'scrollY', {
        get: () => 300,
        configurable: true,
      });

      const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation((() => {}));

      const mockDelete = vi.fn(async () => {});

      const api = {
        blocks: {
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'b1') return 0;

            return undefined;
          }),
          delete: mockDelete,
          getChildren: vi.fn(() => []),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      cellBlocks.deleteBlocks(['b1']);

      // Flush the Promise.all().then() microtask chain
      await new Promise(resolve => { setTimeout(resolve, 0); });

      expect(scrollToSpy).not.toHaveBeenCalled();

      scrollToSpy.mockRestore();
      if (originalDescriptor) {
        Object.defineProperty(window, 'scrollY', originalDescriptor);
      }
    });
  });

  describe('initializeCells recovery for missing blocks', () => {
    it('should preserve missing block IDs while rendering a fallback paragraph when all referenced blocks are missing', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const fallbackHolder = document.createElement('div');
      fallbackHolder.setAttribute('data-blok-id', 'fallback-p');
      const mockInsert = vi.fn().mockReturnValue({
        id: 'fallback-p',
        holder: fallbackHolder,
      });

      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: mockInsert,
          getBlockIndex: vi.fn().mockReturnValue(undefined),
          getBlockByIndex: vi.fn().mockReturnValue(undefined),
          getBlocksCount: vi.fn().mockReturnValue(0),
          setBlockParent: vi.fn(),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');
      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      const result = cellBlocks.initializeCells([[{ blocks: ['nonexistent-block-id'] }]]);

      // A fallback paragraph should have been inserted
      expect(mockInsert).toHaveBeenCalledWith(
        'paragraph',
        { text: '' },
        expect.anything(),
        0,
        false
      );
      // The container should contain the fallback block
      expect(container.contains(fallbackHolder)).toBe(true);
      // The normalized result should preserve original IDs and append fallback ID(s)
      expect(result[0][0].blocks[0]).toBe('nonexistent-block-id');
      expect(result[0][0].blocks[1]).toBe('fallback-p');
    });

    it('should preserve missing IDs when a cell mixes existing and missing block references', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const existingHolder = document.createElement('div');
      existingHolder.setAttribute('data-blok-id', 'existing-1');

      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: vi.fn(),
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'existing-1') return 0;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'existing-1', holder: existingHolder };

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(1),
          setBlockParent: vi.fn(),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');
      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      const result = cellBlocks.initializeCells([[{ blocks: ['existing-1', 'missing-1'] }]]);

      // The existing block should be mounted
      expect(container.contains(existingHolder)).toBe(true);
      // No fallback needed — cell has at least one block
      expect(api.blocks.insert).not.toHaveBeenCalled();
      // Normalized content should preserve both existing and missing IDs
      expect(result[0][0]).toEqual({ blocks: ['existing-1', 'missing-1'] });
    });

    it('should preserve missing IDs for body cells while rendering fallbacks in a mixed 3x3 table', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      // Header row blocks exist, body row blocks are missing (the real-world bug scenario)
      const headerHolders = ['h1', 'h2', 'h3'].map(id => {
        const holder = document.createElement('div');
        holder.setAttribute('data-blok-id', id);

        return holder;
      });

      let insertCallCount = 0;
      const mockInsert = vi.fn().mockImplementation(() => {
        const holder = document.createElement('div');
        const id = `fallback-${insertCallCount++}`;
        holder.setAttribute('data-blok-id', id);

        return { id, holder };
      });

      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: mockInsert,
          getBlockIndex: vi.fn((id: string) => {
            const headerIndex = ['h1', 'h2', 'h3'].indexOf(id);
            if (headerIndex !== -1) return headerIndex;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index < 3) return { id: ['h1', 'h2', 'h3'][index], holder: headerHolders[index] };

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(3),
          setBlockParent: vi.fn(),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      // Build 3x3 grid
      const gridElement = document.createElement('div');

      for (let r = 0; r < 3; r++) {
        const row = document.createElement('div');
        row.setAttribute('data-blok-table-row', '');

        for (let c = 0; c < 3; c++) {
          const cell = document.createElement('div');
          cell.setAttribute('data-blok-table-cell', '');
          cell.setAttribute('data-blok-table-cell-col', String(c));
          const container = document.createElement('div');
          container.setAttribute(CELL_BLOCKS_ATTR, '');
          cell.appendChild(container);
          row.appendChild(cell);
        }
        gridElement.appendChild(row);
      }

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      const content = [
        [{ blocks: ['h1'] }, { blocks: ['h2'] }, { blocks: ['h3'] }],
        [{ blocks: ['missing-1'] }, { blocks: ['missing-2'] }, { blocks: ['missing-3'] }],
        [{ blocks: ['missing-4'] }, { blocks: ['missing-5'] }, { blocks: ['missing-6'] }],
      ];

      const result = cellBlocks.initializeCells(content);

      // Header row: blocks exist, should be mounted, no insert calls
      expect(result[0][0]).toEqual({ blocks: ['h1'] });
      expect(result[0][1]).toEqual({ blocks: ['h2'] });
      expect(result[0][2]).toEqual({ blocks: ['h3'] });

      // Body rows: blocks are missing, fallback paragraphs should be created
      expect(mockInsert).toHaveBeenCalledTimes(6);

      // Body rows should keep original missing IDs and append fallback IDs in normalized output
      for (let r = 1; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          expect(result[r][c].blocks[0]).toBe(content[r][c].blocks[0]);
          expect(result[r][c].blocks[1]).toMatch(/^fallback-/);

          const bodyCell = gridElement
            .querySelectorAll('[data-blok-table-row]')
            [r]
            ?.querySelectorAll('[data-blok-table-cell]')[c] as HTMLElement | undefined;
          const bodyContainer = bodyCell?.querySelector(`[${CELL_BLOCKS_ATTR}]`);
          const renderedFallback = bodyContainer?.querySelector('[data-blok-id]');

          expect(renderedFallback).not.toBeNull();
          expect(renderedFallback?.getAttribute('data-blok-id')).toMatch(/^fallback-/);
        }
      }
    });
  });

  describe('initializeCells with multiple blocks per cell', () => {
    it('should mount all block references when cell has multiple blocks', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const holderA = document.createElement('div');
      const holderB = document.createElement('div');

      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: vi.fn(),
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'block-a') return 0;
            if (id === 'block-b') return 1;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'block-a', holder: holderA };
            if (index === 1) return { id: 'block-b', holder: holderB };

            return undefined;
          }),
          setBlockParent: vi.fn(),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');
      container.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      const result = cellBlocks.initializeCells([[{ blocks: ['block-a', 'block-b'] }]]);

      expect(container.contains(holderA)).toBe(true);
      expect(container.contains(holderB)).toBe(true);
      // Should preserve the original block references
      expect(result[0][0]).toEqual({ blocks: ['block-a', 'block-b'] });
      // Should not have called insert (blocks already exist)
      expect(api.blocks.insert).not.toHaveBeenCalled();
    });
  });

  describe('Enter key in cell', () => {
    it('should not be prevented by table keyboard handler', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const container = document.createElement('div');

      container.setAttribute(CELL_BLOCKS_ATTR, '');
      const block = document.createElement('div');

      block.setAttribute('data-blok-id', 'b1');
      const editable = document.createElement('div');

      editable.setAttribute('contenteditable', 'true');
      block.appendChild(editable);
      container.appendChild(block);
      cell.appendChild(container);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const api = { blocks: {}, events: { on: vi.fn(), off: vi.fn() } } as unknown as API;
      const cellBlocks = new TableCellBlocks({ api, gridElement, tableBlockId: 't1', model: createMockModel() });

      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
      const preventSpy = vi.spyOn(event, 'preventDefault');

      cellBlocks.handleKeyDown(event, { row: 0, col: 0 });

      // Enter should NOT be prevented — let the editor handle it
      expect(preventSpy).not.toHaveBeenCalled();
    });
  });

  describe('cross-table block stealing prevention', () => {
    it('mountBlocksInCell should not steal a block already mounted in another cell container', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      // Original table's cell container — the block already lives here
      const originalContainer = document.createElement('div');
      originalContainer.setAttribute(CELL_BLOCKS_ATTR, '');
      originalContainer.setAttribute('data-blok-nested-blocks', '');

      const blockHolder = document.createElement('div');
      blockHolder.setAttribute('data-blok-id', 'stolen-block');
      originalContainer.appendChild(blockHolder);

      // New (pasted) table grid: 1x1 with its own cell container
      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const newContainer = document.createElement('div');
      newContainer.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(newContainer);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const fallbackHolder = document.createElement('div');

      fallbackHolder.setAttribute('data-blok-id', 'fallback-paragraph');

      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: vi.fn().mockReturnValue({ id: 'fallback-paragraph', holder: fallbackHolder }),
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'stolen-block') return 0;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'stolen-block', holder: blockHolder };

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(1),
          setBlockParent: vi.fn(),
          getChildren: vi.fn(() => []),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const cellBlocks = new TableCellBlocks({
        api,
        gridElement,
        tableBlockId: 'pasted-table',
        model: createMockModel(),
      });

      // initializeCells calls mountBlocksInCell internally
      cellBlocks.initializeCells([[{ blocks: ['stolen-block'] }]]);

      // The block should NOT have been moved — it must stay in the original container
      expect(originalContainer.contains(blockHolder)).toBe(true);
      expect(newContainer.contains(blockHolder)).toBe(false);
    });

    it('mountBlocksInCell should clone instead of steal when block.parentId points to a different table (race window)', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      // Race window scenario: block exists with parentId pointing to another
      // table, but its holder is NOT yet inside any nested container (Table 1
      // has not finished rendering yet). The DOM-ancestor guard misses this
      // case — the parentId guard must catch it.
      const blockHolder = document.createElement('div');

      blockHolder.setAttribute('data-blok-id', 'shared-block');
      blockHolder.innerHTML = '<div>Зеленая зона</div>';
      // NOTE: holder is intentionally detached — not inside any container with
      // data-blok-nested-blocks. The DOM-ancestor guard must not trigger.

      // New (second) table grid
      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const newContainer = document.createElement('div');

      newContainer.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(newContainer);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const duplicateHolder = document.createElement('div');

      duplicateHolder.setAttribute('data-blok-id', 'cloned-block');

      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: vi.fn().mockReturnValue({ id: 'cloned-block', holder: duplicateHolder }),
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'shared-block') return 0;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) {
              return {
                id: 'shared-block',
                holder: blockHolder,
                name: 'paragraph',
                preservedData: { text: 'Зеленая зона' },
                // parentId points to a DIFFERENT table than tableBlockId below
                parentId: 'table-1-owner',
              };
            }

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(1),
          setBlockParent: vi.fn(),
          getChildren: vi.fn(() => []),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const cellBlocks = new TableCellBlocks({
        api,
        gridElement,
        tableBlockId: 'table-2-new',
        model: createMockModel(),
      });

      const result = cellBlocks.initializeCells([[{ blocks: ['shared-block'] }]]);

      // The original block's holder must NOT have been moved into the new container
      expect(newContainer.contains(blockHolder)).toBe(false);

      // A clone must have been created from the block's tool name + data
      expect(api.blocks.insert).toHaveBeenCalledWith(
        'paragraph',
        { text: 'Зеленая зона' },
        {},
        expect.any(Number),
        false,
        false,
        undefined,
        undefined
      );

      // The cloned holder must be in the new container, and the normalized
      // content must reference the clone — NOT the shared-block id
      expect(newContainer.contains(duplicateHolder)).toBe(true);
      expect(result[0][0].blocks).toContain('cloned-block');
      expect(result[0][0].blocks).not.toContain('shared-block');

      // Critical: setBlockParent must NOT have been called with (shared-block, table-2-new).
      // Stealing would have reparented the block; cloning must not touch the source.
      const reparentCalls = (api.blocks.setBlockParent as ReturnType<typeof vi.fn>).mock.calls
        .filter(c => c[0] === 'shared-block');

      expect(reparentCalls).toHaveLength(0);
    });

    it('should duplicate a stolen block with the same tool name and data instead of creating an empty paragraph', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      // Original table's cell container — the block already lives here
      const originalContainer = document.createElement('div');
      originalContainer.setAttribute(CELL_BLOCKS_ATTR, '');
      originalContainer.setAttribute('data-blok-nested-blocks', '');

      const blockHolder = document.createElement('div');
      blockHolder.setAttribute('data-blok-id', 'stolen-block');
      blockHolder.innerHTML = '<div>Original paragraph</div>';
      originalContainer.appendChild(blockHolder);

      // New table grid: 1x1 with its own cell container
      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const newContainer = document.createElement('div');
      newContainer.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(newContainer);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const duplicateHolder = document.createElement('div');

      duplicateHolder.setAttribute('data-blok-id', 'duplicate-block');

      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: vi.fn().mockReturnValue({ id: 'duplicate-block', holder: duplicateHolder }),
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'stolen-block') return 0;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) {
              return {
                id: 'stolen-block',
                holder: blockHolder,
                name: 'paragraph',
                preservedData: { text: 'Original paragraph' },
              };
            }

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(1),
          setBlockParent: vi.fn(),
          getChildren: vi.fn(() => []),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const cellBlocks = new TableCellBlocks({
        api,
        gridElement,
        tableBlockId: 'new-table',
        model: createMockModel(),
      });

      const result = cellBlocks.initializeCells([[{ blocks: ['stolen-block'] }]]);

      // The original block must stay in its original container
      expect(originalContainer.contains(blockHolder)).toBe(true);

      // A duplicate block must be created with the stolen block's tool name and data
      expect(api.blocks.insert).toHaveBeenCalledWith(
        'paragraph',
        { text: 'Original paragraph' },
        {},
        expect.any(Number),
        false,
        false,
        undefined,
        undefined
      );

      // The duplicate's holder must be mounted in the new container
      expect(newContainer.contains(duplicateHolder)).toBe(true);

      // The normalized content must reference the duplicate's ID, not the stolen block's
      expect(result[0][0].blocks).toContain('duplicate-block');
      expect(result[0][0].blocks).not.toContain('stolen-block');
    });

    it('mountBlocksInCell should not steal a block from a toggle child container', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');
      const { TOGGLE_ATTR } = await import('../../../../src/tools/toggle/constants');

      // Toggle's child container — the block already lives here
      const toggleChildrenContainer = document.createElement('div');
      toggleChildrenContainer.setAttribute(TOGGLE_ATTR.toggleChildren, '');
      toggleChildrenContainer.setAttribute('data-blok-nested-blocks', '');

      const blockHolder = document.createElement('div');
      blockHolder.setAttribute('data-blok-id', 'toggle-child-block');
      blockHolder.innerHTML = '<div>Child paragraph</div>';
      toggleChildrenContainer.appendChild(blockHolder);

      // Table grid: 1x1 with its own cell container
      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const cellContainer = document.createElement('div');
      cellContainer.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(cellContainer);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const duplicateHolder = document.createElement('div');
      duplicateHolder.setAttribute('data-blok-id', 'duplicate-block');

      const api = {
        blocks: {
          insertMany: insertManyViaInsert,
          insert: vi.fn().mockReturnValue({ id: 'duplicate-block', holder: duplicateHolder }),
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'toggle-child-block') return 0;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) {
              return {
                id: 'toggle-child-block',
                holder: blockHolder,
                name: 'paragraph',
                preservedData: { text: 'Child paragraph' },
              };
            }

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(1),
          setBlockParent: vi.fn(),
          getChildren: vi.fn(() => []),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const cellBlocks = new TableCellBlocks({
        api,
        gridElement,
        tableBlockId: 'table-1',
        model: createMockModel(),
      });

      cellBlocks.initializeCells([[{ blocks: ['toggle-child-block'] }]]);

      // The block must NOT have been stolen from the toggle container
      expect(toggleChildrenContainer.contains(blockHolder)).toBe(true);
      expect(cellContainer.contains(blockHolder)).toBe(false);
    });

    it('claimBlockForCell should not steal a block already mounted in another cell container', async () => {
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      // Original table's cell container — the block already lives here
      const originalContainer = document.createElement('div');
      originalContainer.setAttribute(CELL_BLOCKS_ATTR, '');
      originalContainer.setAttribute('data-blok-nested-blocks', '');

      const blockHolder = document.createElement('div');
      blockHolder.setAttribute('data-blok-id', 'stolen-block');
      originalContainer.appendChild(blockHolder);

      // New table grid: 1x1 with its own cell container
      const gridElement = document.createElement('div');
      const row = document.createElement('div');
      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');
      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const newContainer = document.createElement('div');
      newContainer.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(newContainer);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const api = {
        blocks: {
          getBlockIndex: vi.fn((id: string) => {
            if (id === 'stolen-block') return 0;

            return undefined;
          }),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) return { id: 'stolen-block', holder: blockHolder };

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(1),
          setBlockParent: vi.fn(),
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const cellBlocks = new TableCellBlocks({
        api,
        gridElement,
        tableBlockId: 'new-table',
        model: createMockModel(),
      });

      cellBlocks.claimBlockForCell(cell, 'stolen-block');

      // The block should NOT have been moved — it must stay in the original container
      expect(originalContainer.contains(blockHolder)).toBe(true);
      expect(newContainer.contains(blockHolder)).toBe(false);
    });

    it('claimBlockForCell should not steal a block whose parentId points to another table (race window)', async () => {
      // Regression: claimBlockForCell's only defense was a DOM check
      // (`closest([nestedBlocks])`). If another table had claimed the block via
      // `setBlockParent` but its cell container had not yet been appended to the
      // document, the holder had no `nestedBlocks` ancestor, the DOM check
      // returned null, and claimBlockForCell happily reparented the block —
      // stealing it from the rightful owner. This test forces that race window by
      // leaving the block's holder detached while `parentId` points to another table.
      const { TableCellBlocks, CELL_BLOCKS_ATTR } = await import('../../../../src/tools/table/table-cell-blocks');

      const blockHolder = document.createElement('div');

      blockHolder.setAttribute('data-blok-id', 'shared-block');
      // Deliberately NOT attached to any nested-blocks container.

      const gridElement = document.createElement('div');
      const row = document.createElement('div');

      row.setAttribute('data-blok-table-row', '');
      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell', '');
      cell.setAttribute('data-blok-table-cell-col', '0');
      const newContainer = document.createElement('div');

      newContainer.setAttribute(CELL_BLOCKS_ATTR, '');
      cell.appendChild(newContainer);
      row.appendChild(cell);
      gridElement.appendChild(row);

      const setBlockParent = vi.fn();
      const insertedHolders: HTMLElement[] = [];
      const api = {
        blocks: {
          getBlockIndex: vi.fn((id: string) => (id === 'shared-block' ? 0 : undefined)),
          getBlockByIndex: vi.fn((index: number) => {
            if (index === 0) {
              return {
                id: 'shared-block',
                holder: blockHolder,
                parentId: 'table-original-owner',
                name: 'paragraph',
                preservedData: { text: 'hi' },
              };
            }

            return undefined;
          }),
          getBlocksCount: vi.fn().mockReturnValue(1),
          insertMany: insertManyViaInsert,
          insert: vi.fn((name: string) => {
            const holder = document.createElement('div');

            holder.setAttribute('data-blok-id', `clone-${insertedHolders.length}`);
            insertedHolders.push(holder);

            return { id: `clone-${insertedHolders.length - 1}`, holder, name };
          }),
          setBlockParent,
        },
        events: { on: vi.fn(), off: vi.fn() },
      } as unknown as API;

      const cellBlocks = new TableCellBlocks({
        api,
        gridElement,
        tableBlockId: 'table-new-claimant',
        model: createMockModel(),
      });

      cellBlocks.claimBlockForCell(cell, 'shared-block');

      // The original holder must NOT be stolen into the new container
      expect(newContainer.contains(blockHolder)).toBe(false);

      // setBlockParent must NOT be called for the original shared-block id
      const callsForShared = setBlockParent.mock.calls.filter(args => args[0] === 'shared-block');

      expect(callsForShared).toHaveLength(0);
    });
  });
});
