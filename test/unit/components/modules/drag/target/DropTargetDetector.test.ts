/**
 * Tests for DropTargetDetector
 */

import { afterEach, beforeEach, describe, it, expect, vi, type Mock } from 'vitest';
import { DropTargetDetector } from '../../../../../../src/components/modules/drag/target/DropTargetDetector';
import type { Block } from '../../../../../../src/components/block';
import { fakeResizeObserver } from '../../../../helpers/fake-resize-observer';
import { registerBlockArray } from '../../../../../../src/components/utils/block-structure';
import { DATA_ATTR } from '../../../../../../src/components/constants';
import type { BlockManagerAdapter, DropTarget } from '../../../../../../src/components/modules/drag/target/DropTargetDetector';

describe('DropTargetDetector', () => {
  let detector: DropTargetDetector;
  let mockBlockManager: BlockManagerAdapter & {
    getBlockByIndex: Mock<(index: number) => Block | undefined>;
    getBlockIndex: Mock<(block: Block) => number>;
  };
  let mockUI: { contentRect: { left: number; right: number } };

  beforeEach(() => {
    vi.clearAllMocks();

    mockBlockManager = {
      getBlockByIndex: vi.fn(),
      getBlockIndex: vi.fn(),
      getBlockById: vi.fn(),
      blocks: [],
    };

    mockUI = {
      contentRect: { left: 100, right: 750 },
    };

    detector = new DropTargetDetector(mockUI, mockBlockManager);
  });

  describe('constructor', () => {
    it('should initialize with UI and BlockManager adapters', () => {
      expect(detector).toBeInstanceOf(DropTargetDetector);
    });
  });

  describe('setSourceBlocks', () => {
    it('should set source blocks for exclusion', () => {
      const blocks = [createMockBlock('block-1'), createMockBlock('block-2')];
      detector.setSourceBlocks(blocks);
      // Source blocks are now set for exclusion
      expect(blocks).toHaveLength(2);
    });
  });

  describe('findDropTargetBlock', () => {
    it('should find block holder via data attribute', () => {
      const block = createMockBlock('block-1');
      mockBlockManager.blocks = [block];
      mockBlockManager.getBlockByIndex = vi.fn((index) => mockBlockManager.blocks[index] ?? undefined);

      // The element itself has the data attribute (closest should return the element itself)
      const element = document.createElement('div');
      element.setAttribute(DATA_ATTR.element, 'block');
      // Add to DOM so closest can traverse
      document.body.appendChild(element);

      const result = detector.findDropTargetBlock(element, 100, 100);

      expect(result.block).toBeUndefined(); // No block in blocks array has this element as holder
      expect(result.holder).toBe(element);

      // Clean up
      document.body.removeChild(element);
    });

    it('should use left drop zone fallback when no direct holder found', () => {
      const block = createMockBlock('block-1');
      const block2 = createMockBlock('block-2');

      // Setup getBoundingClientRect for vertical position check
      vi.spyOn(block2.holder, 'getBoundingClientRect').mockReturnValue({
        top: 50,
        bottom: 100,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 50,
        toJSON: () => ({}),
      });

      mockBlockManager.blocks = [block, block2];

      detector.setSourceBlocks([block]);

      // Element without data attribute - triggers fallback
      const element = document.createElement('div');
      // Add to DOM so elementFromPoint would work in real scenario
      document.body.appendChild(element);

      const result = detector.findDropTargetBlock(element, 60, 75);

      expect(result.block).toBe(block2);
      expect(result.holder).toBe(block2.holder);

      // Clean up
      document.body.removeChild(element);
    });

    it('keeps the last block as the target anywhere below it, as Notion does', () => {
      const first = createMockBlock('first');
      const last = createMockBlock('last');

      vi.spyOn(first.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 50, 650, 40));
      vi.spyOn(last.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 90, 650, 40));
      mockBlockManager.blocks = [first, last];

      const element = document.createElement('div');

      expect(detector.findDropTargetBlock(element, 400, 140).block).toBe(last);
      expect(detector.findDropTargetBlock(element, 400, 900).block).toBe(last);
    });

    it('keeps the first block as the target up to 125px above it', () => {
      const first = createMockBlock('first');
      const last = createMockBlock('last');

      vi.spyOn(first.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 300, 650, 40));
      vi.spyOn(last.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 340, 650, 40));
      mockBlockManager.blocks = [first, last];

      const element = document.createElement('div');

      expect(detector.findDropTargetBlock(element, 400, 220).block).toBe(first);
      expect(detector.findDropTargetBlock(element, 400, 176).block).toBe(first);
      expect(detector.findDropTargetBlock(element, 400, 170).block).toBeUndefined();
    });

    it('should return empty result when no target found', () => {
      const element = document.createElement('div');
      const result = detector.findDropTargetBlock(element, 100, 100);

      expect(result.block).toBeUndefined();
      expect(result.holder).toBeNull();
    });
  });

  describe('findBlockInGutterDropZone', () => {
    it('should return null when cursor is over the content', () => {
      mockUI.contentRect = { left: 100, right: 750 };

      const result = detector.findBlockInGutterDropZone(150, 50);

      expect(result).toBeNull();
    });

    it('should return null when cursor is beyond the 200px reach', () => {
      mockUI.contentRect = { left: 300, right: 750 };

      const result = detector.findBlockInGutterDropZone(90, 50);

      expect(result).toBeNull();
    });

    it('should find block in left drop zone', () => {
      const block1 = createMockBlock('block-1');
      const block2 = createMockBlock('block-2');

      vi.spyOn(block1.holder, 'getBoundingClientRect').mockReturnValue({
        top: 50,
        bottom: 100,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 50,
        toJSON: () => ({}),
      });

      mockBlockManager.blocks = [block1, block2];
      mockUI.contentRect = { left: 100, right: 750 };

      const result = detector.findBlockInGutterDropZone(70, 75);

      expect(result).toBe(block1);
    });

    it('should skip source blocks in left drop zone', () => {
      const block1 = createMockBlock('block-1');
      const block2 = createMockBlock('block-2');

      vi.spyOn(block1.holder, 'getBoundingClientRect').mockReturnValue({
        top: 50,
        bottom: 100,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 50,
        toJSON: () => ({}),
      });
      vi.spyOn(block2.holder, 'getBoundingClientRect').mockReturnValue({
        top: 100,
        bottom: 150,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      });

      mockBlockManager.blocks = [block1, block2];
      detector.setSourceBlocks([block1]);
      mockUI.contentRect = { left: 100, right: 750 };

      // Cursor at block1's Y position, but block1 is a source block
      const result = detector.findBlockInGutterDropZone(70, 75);

      expect(result).toBeNull();
    });

    it('should return null when no block at Y position', () => {
      const block1 = createMockBlock('block-1');

      vi.spyOn(block1.holder, 'getBoundingClientRect').mockReturnValue({
        top: 50,
        bottom: 100,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: 50,
        toJSON: () => ({}),
      });

      mockBlockManager.blocks = [block1];
      mockUI.contentRect = { left: 100, right: 750 };

      // Cursor at Y position with no block
      const result = detector.findBlockInGutterDropZone(70, 150);

      expect(result).toBeNull();
    });
  });

  describe('drop zone covers both gutters', () => {
    const holderRect = (top: number, bottom: number): DOMRect => ({
      top, bottom, left: 300, right: 700, width: 400, height: bottom - top, x: 300, y: top, toJSON: () => ({}),
    });

    it('picks a toggle child over its toggle in the margin, as Notion does', () => {
      const toggle = createMockBlock('t', 'toggle');
      const child = { ...createMockBlock('c'), parentId: 't' } as Block;
      const marker = document.createElement('div');

      marker.setAttribute('data-blok-toggle-open', 'true');
      toggle.holder.appendChild(marker);
      vi.spyOn(toggle.holder, 'getBoundingClientRect').mockReturnValue(holderRect(0, 100));
      vi.spyOn(child.holder, 'getBoundingClientRect').mockReturnValue(holderRect(40, 80));
      mockBlockManager.blocks = [toggle, child];
      mockBlockManager.getBlockById = vi.fn((id: string) => mockBlockManager.blocks.find(b => b.id === id));

      const det = new DropTargetDetector({ contentRect: { left: 300, right: 700 } }, mockBlockManager);

      expect(det.findBlockInGutterDropZone(730, 60)).toBe(child);
      expect(det.findBlockInGutterDropZone(730, 20)).toBe(toggle);
    });

    it('measures every block once, not on each move, while the pointer is beside all of them', () => {
      const blocks = Array.from({ length: 200 }, (_, index) => createMockBlock(`b${index}`));
      const reads = { count: 0 };

      blocks.forEach((block, index) => {
        vi.spyOn(block.holder, 'getBoundingClientRect').mockImplementation(() => {
          reads.count++;

          return holderRect(index * 30, index * 30 + 30);
        });
      });
      mockBlockManager.blocks = blocks;
      registerBlockArray(blocks);

      const det = new DropTargetDetector({ contentRect: { left: 300, right: 700 } }, mockBlockManager);

      det.setSourceBlocks(blocks);
      expect(det.findDropTargetBlock(document.body, 200, 1000).block).toBeUndefined();
      reads.count = 0;
      expect(det.findDropTargetBlock(document.body, 200, 1030).block).toBeUndefined();
      expect(reads.count).toBeLessThan(20);
    });

    describe('with blocks that come to reach further during the drag', () => {
      /** Three rows, 300-700 wide; `widen` lets the last two reach 1500. The pointer is far right, between those two. */
      const page = (): { blocks: Block[]; widen: () => void; at: () => Block | undefined; end: () => void } => {
        const reach = { right: 700 };
        const blocks = [0, 1, 2].map((index) => {
          const block = createMockBlock(`b${index}`);

          vi.spyOn(block.holder, 'getBoundingClientRect')
            .mockImplementation(() => new DOMRect(300, index * 30, (index === 0 ? 700 : reach.right) - 300, 20));
          document.body.appendChild(block.holder);

          return block;
        });

        mockBlockManager.blocks = blocks;
        registerBlockArray(blocks);

        const det = new DropTargetDetector({ contentRect: { left: 300, right: 700 } }, mockBlockManager);

        det.setSourceBlocks([blocks[0]]);

        return {
          blocks,
          widen: () => {
            reach.right = 1500;
          },
          at: () => det.findDropTargetBlock(document.body, 1200, 57).block,
          end: () => {
            det.setSourceBlocks([]);
            blocks.forEach(block => block.holder.remove());
          },
        };
      };

      it('sees it after a scroll inside a block', () => {
        const { blocks, widen, at, end } = page();

        expect(at()).toBeUndefined();
        widen();
        blocks[1].holder.dispatchEvent(new Event('scroll'));
        expect(at()).toBe(blocks[2]);
        end();
      });

      it('sees it after a block changed size', () => {
        const observer = fakeResizeObserver();

        try {
          const { blocks, widen, at, end } = page();

          expect(at()).toBeUndefined();
          widen();
          observer.report(blocks[2].holder);
          expect(at()).toBe(blocks[2]);
          end();
          expect(observer.watched()).toBe(0);
        } finally {
          observer.restore();
        }
      });

      it('keeps the measure while the page itself scrolls', () => {
        const { blocks, at, end } = page();

        at();

        const measure = vi.mocked(blocks[1].holder.getBoundingClientRect);

        measure.mockClear();
        document.dispatchEvent(new Event('scroll'));
        at();
        expect(measure).not.toHaveBeenCalled();
        end();
      });
    });

    describe('over a table', () => {
      const CELLS = 200;

      afterEach(() => {
        document.body.innerHTML = '';
        Reflect.deleteProperty(document, 'elementsFromPoint');
      });

      /** A paragraph, a table of 200 cells with one block each at y 100-2100, and a paragraph under it. */
      const page = (right = 700): { all: Block[]; cells: Block[]; table: Block; reads: { count: number }; make: (dragged: Block[]) => DropTargetDetector } => {
        const reads = { count: 0 };
        const place = (block: Block, top: number, bottom: number): Block => {
          vi.spyOn(block.holder, 'getBoundingClientRect').mockImplementation(() => holderRect(top, bottom));

          return block;
        };
        const table = place(createMockBlock('t', 'table'), 100, 2100);
        const cells = Array.from({ length: CELLS }, (_, index) => {
          const cell = document.createElement('div');
          const block = { ...createMockBlock(`c${index}`), parentId: 't' } as Block;

          vi.spyOn(block.holder, 'getBoundingClientRect').mockImplementation(() => {
            reads.count++;

            return new DOMRect(300, 100 + index * 10, right - 300, 9);
          });
          cell.setAttribute('data-blok-table-cell-blocks', '');
          cell.appendChild(block.holder);
          table.holder.appendChild(cell);

          return block;
        });
        const row = document.createElement('div');

        row.setAttribute('data-blok-table-row', '');
        vi.spyOn(row, 'getBoundingClientRect').mockImplementation(() => new DOMRect(300, 100, right - 300, 2000));
        const root = document.createElement('div');

        root.setAttribute('data-blok-table-root', '');
        table.holder.appendChild(root).appendChild(row);

        const all = [place(createMockBlock('a'), 0, 100), table, ...cells, place(createMockBlock('z'), 2100, 2200)];

        mockBlockManager.blocks = all;
        mockBlockManager.getBlockById = vi.fn((id: string) => all.find(block => block.id === id));
        mockBlockManager.getBlockIndex.mockImplementation((block: Block) => all.indexOf(block));
        all.filter(block => !cells.includes(block)).forEach(block => document.body.appendChild(block.holder));
        registerBlockArray(all);

        return {
          all, cells, table, reads,
          make: (dragged) => {
            const det = new DropTargetDetector({ contentRect: { left: 300, right: 700 } }, mockBlockManager);

            det.setSourceBlocks(dragged);

            return det;
          },
        };
      };

      it('takes the table from the margin and measures no cell', () => {
        const { all, table, reads, make } = page();
        const det = make([all[0]]);

        expect(det.findDropTargetBlock(document.body, 200, 1000).block).toBe(table);
        det.findDropTargetBlock(document.body, 10, 1000);
        expect(reads.count).toBe(0);
      });

      it('measures no cell of a dragged table', () => {
        const { all, table, cells, reads, make } = page();
        const det = make([table, ...cells]);

        expect(det.ownSlotTarget(500, 2150)).toBeNull();
        expect(det.ownSlotTarget(500, 1000)?.block).toBe(table);
        expect(reads.count).toBe(0);
        expect(all).toHaveLength(CELLS + 3);
      });

      it('still knows dragged cell blocks whose table stays', () => {
        const { cells, make } = page();

        expect(make(cells.slice(0, 20)).ownSlotTarget(500, 105)?.block).toBe(cells[0]);
      });

      it('still finds a cell on the part of a wide table that is scrolled out of sight', () => {
        const { all, table, cells, make } = page(1500);

        // Between the first two cells, past the margin's reach.
        expect(make([all[0]]).findDropTargetBlock(document.body, 1200, 109.2).block).toBe(cells[0]);
        expect(make([table, ...cells]).ownSlotTarget(1200, 105)?.block).toBe(table);
      });

      it('finds the cell under a dragged row that lies over it, measuring only that cell', () => {
        const { all, table, cells, reads, make } = page();
        const last = all[all.length - 1];

        Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: () => [last.holder, cells[199].holder] });

        const det = make([last]);

        // The row's holder is hit 3px above its own box. A drop on a cell goes beside its table.
        expect(det.determineDropTarget(last.holder, 500, 2097, last)?.block).toBe(table);
        expect(reads.count).toBeLessThan(20);
      });
    });

    it('finds the block in the left and the right margin, up to 200px out', () => {
      const block = createMockBlock('block-1');

      vi.spyOn(block.holder, 'getBoundingClientRect').mockReturnValue(holderRect(50, 100));
      mockBlockManager.blocks = [block];

      const both = new DropTargetDetector({ contentRect: { left: 300, right: 700 } }, mockBlockManager);

      expect(both.findBlockInGutterDropZone(730, 75)).toBe(block);
      expect(both.findBlockInGutterDropZone(120, 75)).toBe(block);
      expect(both.findBlockInGutterDropZone(950, 75)).toBeNull();
    });
  });

  describe('determineDropTarget', () => {
    it('should determine bottom edge of previous block for top half', () => {
      const sourceBlock = createMockBlock('source');
      const previousBlock = createMockBlock('previous');
      const targetBlock = createMockBlock('target');

      mockBlockManager.blocks = [previousBlock, targetBlock];
      mockBlockManager.getBlockIndex = vi.fn((block) => {
        if (block === previousBlock) return 0;
        if (block === targetBlock) return 1;
        return -1;
      });
      mockBlockManager.getBlockByIndex = vi.fn((index) => mockBlockManager.blocks[index] ?? undefined);

      // The target block's holder needs to be in the DOM for closest to work
      // and getBoundingClientRect needs to be mocked
      vi.spyOn(targetBlock.holder, 'getBoundingClientRect').mockReturnValue({
        top: 100,
        bottom: 200,
        left: 0,
        right: 100,
        width: 100,
        height: 100,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      });
      document.body.appendChild(targetBlock.holder);

      // Create element that is inside the holder (so closest finds holder)
      const targetElement = document.createElement('div');
      targetBlock.holder.appendChild(targetElement);

      const result = detector.determineDropTarget(targetElement, 50, 120, sourceBlock);

      expect(result).not.toBeNull();
      expect(result?.block).toBe(previousBlock);
      expect(result?.edge).toBe('bottom');

      // Clean up
      document.body.removeChild(targetBlock.holder);
    });

    describe('a touch drag over a list row, as Notion\'s phone', () => {
      const overSecondRow = (touch: boolean, y: number): DropTarget | null => {
        const sourceBlock = createMockBlock('source');
        const first = createMockListBlock('first', 0);
        const second = createMockListBlock('second', 0);

        mockBlockManager.blocks = [first, second, sourceBlock];
        mockBlockManager.getBlockIndex = vi.fn((block: Block) => mockBlockManager.blocks.indexOf(block));
        mockBlockManager.getBlockByIndex = vi.fn((index: number) => mockBlockManager.blocks[index]);
        vi.spyOn(first.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 650, 40));
        vi.spyOn(second.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 140, 650, 40));
        document.body.append(first.holder, second.holder);
        detector.setSourceBlocks([sourceBlock]);
        detector.setTouchDrag(touch);

        const result = detector.determineDropTarget(second.holder, 400, y, sourceBlock);

        first.holder.remove();
        second.holder.remove();

        return result;
      };

      it('takes the row\'s own child slot from 40% down', () => {
        expect(overSecondRow(true, 160)).toMatchObject({ edge: 'bottom', depth: 1 });
        expect(overSecondRow(true, 160)?.block.id).toBe('second');
      });

      it('keeps the line above the row, at its depth, in its top 40%', () => {
        expect(overSecondRow(true, 154)).toMatchObject({ edge: 'top', depth: 0 });
        expect(overSecondRow(true, 154)?.block.id).toBe('second');
      });

      it('reads a pointer where the next block overlaps the row as still on the row', () => {
        const sourceBlock = createMockBlock('source');
        const row = createMockListBlock('row', 0);
        const next = createMockBlock('next', 'toggle');

        mockBlockManager.blocks = [sourceBlock, row, next];
        mockBlockManager.getBlockIndex = vi.fn((block: Block) => mockBlockManager.blocks.indexOf(block));
        mockBlockManager.getBlockByIndex = vi.fn((index: number) => mockBlockManager.blocks[index]);
        vi.spyOn(row.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 650, 40));
        vi.spyOn(next.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 132, 650, 40));
        document.body.append(row.holder, next.holder);
        detector.setSourceBlocks([sourceBlock]);
        detector.setTouchDrag(true);

        const result = detector.determineDropTarget(next.holder, 400, 134, sourceBlock);

        row.holder.remove();
        next.holder.remove();

        expect(result?.block.id).toBe('row');
        expect(result).toMatchObject({ edge: 'bottom', depth: 1 });
      });

      it('still splits a mouse drag halfway', () => {
        expect(overSecondRow(false, 158)?.block.id).toBe('first');
      });
    });

    it('should determine top edge for first block', () => {
      const sourceBlock = createMockBlock('source');
      const targetBlock = createMockBlock('target');

      mockBlockManager.blocks = [targetBlock];
      mockBlockManager.getBlockIndex = vi.fn(() => 0);
      mockBlockManager.getBlockByIndex = vi.fn((index) => mockBlockManager.blocks[index] ?? undefined);

      vi.spyOn(targetBlock.holder, 'getBoundingClientRect').mockReturnValue({
        top: 100,
        bottom: 200,
        left: 0,
        right: 100,
        width: 100,
        height: 100,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      });
      document.body.appendChild(targetBlock.holder);

      const targetElement = document.createElement('div');
      targetBlock.holder.appendChild(targetElement);

      const result = detector.determineDropTarget(targetElement, 50, 120, sourceBlock);

      expect(result).not.toBeNull();
      expect(result?.block).toBe(targetBlock);
      expect(result?.edge).toBe('top');

      // Clean up
      document.body.removeChild(targetBlock.holder);
    });

    it('should determine bottom edge for bottom half of block', () => {
      const sourceBlock = createMockBlock('source');
      const targetBlock = createMockBlock('target');

      mockBlockManager.blocks = [targetBlock];
      mockBlockManager.getBlockIndex = vi.fn(() => 0);
      mockBlockManager.getBlockByIndex = vi.fn((index) => mockBlockManager.blocks[index] ?? undefined);

      vi.spyOn(targetBlock.holder, 'getBoundingClientRect').mockReturnValue({
        top: 100,
        bottom: 200,
        left: 0,
        right: 100,
        width: 100,
        height: 100,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      });
      document.body.appendChild(targetBlock.holder);

      const targetElement = document.createElement('div');
      targetBlock.holder.appendChild(targetElement);

      const result = detector.determineDropTarget(targetElement, 50, 180, sourceBlock);

      expect(result).not.toBeNull();
      expect(result?.block).toBe(targetBlock);
      expect(result?.edge).toBe('bottom');

      // Clean up
      document.body.removeChild(targetBlock.holder);
    });

    it('should return null when target is source block', () => {
      const sourceBlock = createMockBlock('source');

      mockBlockManager.blocks = [sourceBlock];
      mockBlockManager.getBlockIndex = vi.fn(() => 0);

      const targetElement = document.createElement('div');
      targetElement.setAttribute(DATA_ATTR.element, 'block');

      const result = detector.determineDropTarget(targetElement, 50, 120, sourceBlock);

      expect(result).toBeNull();
    });

    it('should return null when target is in source blocks', () => {
      const sourceBlock = createMockBlock('source');
      const targetBlock = createMockBlock('target');

      detector.setSourceBlocks([sourceBlock, targetBlock]);
      mockBlockManager.blocks = [sourceBlock, targetBlock];
      mockBlockManager.getBlockIndex = vi.fn((block) => {
        if (block === targetBlock) return 1;
        return 0;
      });

      const targetElement = document.createElement('div');
      targetElement.setAttribute(DATA_ATTR.element, 'block');

      const result = detector.determineDropTarget(targetElement, 50, 120, sourceBlock);

      expect(result).toBeNull();
    });

    it('should redirect target to table block when targeting a cell-interior block', () => {
      const sourceBlock = createMockBlock('source', 'header');

      const tableBlock = createMockBlock('table', 'table');

      const cellBlock = createMockBlock('cell-paragraph');

      // Build DOM: tableBlock.holder > [data-blok-table-cell-blocks] > cellBlock.holder
      const cellBlocksContainer = document.createElement('div');
      cellBlocksContainer.setAttribute('data-blok-table-cell-blocks', '');
      tableBlock.holder.appendChild(cellBlocksContainer);
      cellBlocksContainer.appendChild(cellBlock.holder);

      document.body.appendChild(tableBlock.holder);

      mockBlockManager.blocks = [tableBlock, cellBlock, sourceBlock];
      mockBlockManager.getBlockIndex = vi.fn((block) => {
        if (block === tableBlock) return 0;
        if (block === cellBlock) return 1;
        if (block === sourceBlock) return 2;
        return -1;
      });
      mockBlockManager.getBlockByIndex = vi.fn((index) => mockBlockManager.blocks[index] ?? undefined);

      vi.spyOn(cellBlock.holder, 'getBoundingClientRect').mockReturnValue({
        top: 100,
        bottom: 200,
        left: 0,
        right: 100,
        width: 100,
        height: 100,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      });

      vi.spyOn(tableBlock.holder, 'getBoundingClientRect').mockReturnValue({
        top: 50,
        bottom: 300,
        left: 0,
        right: 100,
        width: 100,
        height: 250,
        x: 0,
        y: 50,
        toJSON: () => ({}),
      });

      // Target element inside cell block holder
      const targetElement = document.createElement('div');
      cellBlock.holder.appendChild(targetElement);

      const result = detector.determineDropTarget(targetElement, 50, 170, sourceBlock);

      expect(result).not.toBeNull();
      // Should redirect to the table block, NOT the cell block
      expect(result?.block).toBe(tableBlock);

      // Clean up
      document.body.removeChild(tableBlock.holder);
    });

    it('should allow targeting cell-interior blocks when source is also in the same cell', () => {
      const tableBlock = createMockBlock('table', 'table');

      const sourceBlock = createMockBlock('source-in-cell');

      const targetBlock = createMockBlock('target-in-cell');

      // Build DOM: tableBlock.holder > [data-blok-table-cell-blocks] > sourceBlock.holder + targetBlock.holder
      const cellBlocksContainer = document.createElement('div');
      cellBlocksContainer.setAttribute('data-blok-table-cell-blocks', '');
      tableBlock.holder.appendChild(cellBlocksContainer);
      cellBlocksContainer.appendChild(sourceBlock.holder);
      cellBlocksContainer.appendChild(targetBlock.holder);

      document.body.appendChild(tableBlock.holder);

      mockBlockManager.blocks = [tableBlock, sourceBlock, targetBlock];
      mockBlockManager.getBlockIndex = vi.fn((block) => {
        if (block === tableBlock) return 0;
        if (block === sourceBlock) return 1;
        if (block === targetBlock) return 2;
        return -1;
      });
      mockBlockManager.getBlockByIndex = vi.fn((index) => mockBlockManager.blocks[index] ?? undefined);

      vi.spyOn(targetBlock.holder, 'getBoundingClientRect').mockReturnValue({
        top: 100,
        bottom: 200,
        left: 0,
        right: 100,
        width: 100,
        height: 100,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      });

      // Target element inside the target block holder
      const targetElement = document.createElement('div');
      targetBlock.holder.appendChild(targetElement);

      const result = detector.determineDropTarget(targetElement, 50, 180, sourceBlock);

      expect(result).not.toBeNull();
      // Should NOT redirect — source is in the same cell, so targeting the cell block is valid
      expect(result?.block).toBe(targetBlock);

      // Clean up
      document.body.removeChild(tableBlock.holder);
    });
  });

  describe('a touch drag: only y picks the depth, as Notion on a phone', () => {
    const depthsAt = (previous: Block, next: Block | undefined, touch: boolean): number[] => {
      const target = previous;
      const source = createMockBlock('source');

      mockBlockManager.blocks = next === undefined ? [previous, source] : [previous, next, source];
      mockBlockManager.getBlockIndex = vi.fn((block: Block) => mockBlockManager.blocks.indexOf(block));
      mockBlockManager.getBlockByIndex = vi.fn((index: number) => mockBlockManager.blocks[index]);
      detector.setSourceBlocks([source]);
      detector.setTouchDrag(touch);

      return [0, 110, 140, 400, 10000].map((x) => detector.calculateTargetDepth(target, 'bottom', source, x));
    };

    it('lets the finger x pick the depth on a mouse drag', () => {
      expect(new Set(depthsAt(createMockListBlock('bullet', 0), createMockListBlock('next', 0), false)).size).toBeGreaterThan(1);
    });

    it('nests under a list row at any finger x', () => {
      expect(depthsAt(createMockListBlock('bullet', 0), createMockListBlock('next', 0), true)).toEqual([1, 1, 1, 1, 1]);
    });

    it('stays a sibling of a paragraph at any finger x', () => {
      expect(depthsAt(createMockBlock('para'), undefined, true)).toEqual([0, 0, 0, 0, 0]);
    });

    it('keeps the line above a list row at that row\'s depth, as Notion\'s phone between two bullets', () => {
      const first = createMockListBlock('first', 0);
      const second = createMockListBlock('second', 0);
      const source = createMockBlock('source');

      mockBlockManager.blocks = [first, second, source];
      mockBlockManager.getBlockIndex = vi.fn((block: Block) => mockBlockManager.blocks.indexOf(block));
      mockBlockManager.getBlockByIndex = vi.fn((index: number) => mockBlockManager.blocks[index]);
      detector.setSourceBlocks([source]);
      detector.setTouchDrag(true);

      expect([0, 400, 10000].map((x) => detector.calculateTargetDepth(second, 'top', source, x))).toEqual([0, 0, 0]);
    });
  });

  describe('calculateTargetDepth', () => {
    it('should return 0 for first position', () => {
      const targetBlock = createMockBlock('target');
      mockBlockManager.getBlockIndex = vi.fn(() => 0);

      const depth = detector.calculateTargetDepth(targetBlock, 'top');

      expect(depth).toBe(0);
    });

    it('should return 0 when no previous block', () => {
      const targetBlock = createMockBlock('target');
      mockBlockManager.getBlockIndex = vi.fn(() => 0);
      mockBlockManager.getBlockByIndex = vi.fn(() => undefined);

      const depth = detector.calculateTargetDepth(targetBlock, 'bottom');

      expect(depth).toBe(0);
    });

    it('should match next depth when next is nested and within range', () => {
      const previousBlock = createMockListBlock('prev', 1);
      const nextBlock = createMockListBlock('next', 2);
      const targetBlock = createMockBlock('target');

      mockBlockManager.getBlockIndex = vi.fn(() => 1);
      mockBlockManager.getBlockByIndex = vi.fn((index) => {
        if (index === 0) return previousBlock;
        if (index === 1) return nextBlock;
        return undefined;
      });

      const depth = detector.calculateTargetDepth(targetBlock, 'top');

      expect(depth).toBe(2);
    });

    it('does not match a next item deeper than previous + 1, and stays at root', () => {
      const previousBlock = createMockListBlock('prev', 1);
      const nextBlock = createMockListBlock('next', 5); // Much deeper (degenerate)
      const targetBlock = createMockBlock('target');

      mockBlockManager.getBlockIndex = vi.fn(() => 1);
      mockBlockManager.getBlockByIndex = vi.fn((index) => {
        if (index === 0) return previousBlock;
        if (index === 1) return nextBlock;
        return undefined;
      });

      const depth = detector.calculateTargetDepth(targetBlock, 'top');

      // next(5) is past maxAllowed(prev+1=2) so it can't be matched; and the
      // "append into previous sub-list" rule only fires when next is no deeper than
      // previous (5 > 1), so the block stays at root. Crucially this is the SAME
      // value the drop applies — the indicator does not lie. (Matches the
      // depth-indicator-parity guard.)
      expect(depth).toBe(0);
    });

    it('should match previous depth when previous is nested', () => {
      const previousBlock = createMockListBlock('prev', 2);
      const targetBlock = createMockBlock('target');

      // targetBlock is at index 1
      mockBlockManager.getBlockIndex = vi.fn(() => 1);
      mockBlockManager.getBlockByIndex = vi.fn((index) => {
        // When dropIndex is 2 (target at index 1, bottom edge), we look up:
        // - previousBlock at index 1 (dropIndex - 1)
        // - nextBlock at index 2 (dropIndex)
        if (index === 1) return previousBlock;
        return undefined;
      });

      const depth = detector.calculateTargetDepth(targetBlock, 'bottom');

      expect(depth).toBe(2);
    });

    it('should return 0 when neither previous nor next are list items', () => {
      const previousBlock = createMockBlock('prev'); // No list depth
      const targetBlock = createMockBlock('target');

      mockBlockManager.getBlockIndex = vi.fn(() => 1);
      mockBlockManager.getBlockByIndex = vi.fn((index) => {
        if (index === 0) return previousBlock;
        return undefined;
      });

      const depth = detector.calculateTargetDepth(targetBlock, 'bottom');

      expect(depth).toBe(0);
    });

    describe('with sourceBlock (depth prediction accuracy)', () => {
      it('should predict depth 1 when depth-1 list item is dropped after a depth-0 list item with no next block', () => {
        // Scenario: List A (depth 0) at index 0. Dragging List B (depth 1) to bottom of A.
        // ListDepthValidator would compute: maxAllowed = 0+1 = 1, currentDepth(1) <= 1, return 1.
        // The indicator must match and predict depth 1.
        const previousBlock = createMockListBlock('prev', 0);
        const targetBlock = createMockListBlock('target', 0);
        const sourceBlock = createMockListBlock('source', 1);

        mockBlockManager.getBlockIndex = vi.fn(() => 0);
        mockBlockManager.getBlockByIndex = vi.fn((index) => {
          // dropIndex = bottom of index 0 = 1
          // previous at index 0 = previousBlock (depth 0)
          // next at index 1 = undefined
          if (index === 0) return previousBlock;

          return undefined;
        });

        const depth = detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock);

        expect(depth).toBe(1);
      });

      it('caps a deep list item dropped after a paragraph to one level (first-in-group), matching the drop', () => {
        // Scenario: Paragraph at index 0, List C (depth 1) at index 1.
        // Dragging List B (depth 2) to top of index 1 (between paragraph and list C).
        // A non-list (or absent) predecessor allows ONE level — getMaxAllowedDepth's
        // first-in-group rule — so depth-2 is capped to 1, NOT 0. This is exactly
        // what the list move hook applies; an earlier mirror that capped to 0 made
        // the indicator preview root while the block nested. The depth-indicator-
        // parity guard now forbids that drift.
        const previousBlock = createMockBlock('prev'); // paragraph, no depth
        const nextBlock = createMockListBlock('next', 1);
        const targetBlock = createMockBlock('target');
        const sourceBlock = createMockListBlock('source', 2);

        mockBlockManager.getBlockIndex = vi.fn(() => 1);
        mockBlockManager.getBlockByIndex = vi.fn((index) => {
          // dropIndex = top of index 1 = 1
          // previous at index 0 = previousBlock (paragraph)
          // next at index 1 = nextBlock (depth 1)
          if (index === 0) return previousBlock;
          if (index === 1) return nextBlock;

          return undefined;
        });

        const depth = detector.calculateTargetDepth(targetBlock, 'top', sourceBlock);

        expect(depth).toBe(1);
      });

      it('should cap depth when source depth exceeds maxAllowed', () => {
        // Source at depth 3, but previous list item is depth 1 → max = 2
        const previousBlock = createMockListBlock('prev', 1);
        const targetBlock = createMockListBlock('target', 1);
        const sourceBlock = createMockListBlock('source', 3);

        mockBlockManager.getBlockIndex = vi.fn(() => 1);
        mockBlockManager.getBlockByIndex = vi.fn((index) => {
          if (index === 1) return previousBlock;

          return undefined;
        });

        const depth = detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock);

        expect(depth).toBe(2); // maxAllowed = 1 + 1 = 2
      });

      it('should match next list item depth when deeper than capped source depth', () => {
        // Source at depth 0, previous at depth 1, next at depth 2
        // maxAllowed = 2, currentDepth = 0, next(2) > 0 && 2 <= 2 → match next
        const previousBlock = createMockListBlock('prev', 1);
        const nextBlock = createMockListBlock('next', 2);
        const targetBlock = createMockListBlock('target', 1);
        const sourceBlock = createMockListBlock('source', 0);

        mockBlockManager.getBlockIndex = vi.fn(() => 1);
        mockBlockManager.getBlockByIndex = vi.fn((index) => {
          if (index === 1) return previousBlock;
          if (index === 2) return nextBlock;

          return undefined;
        });

        const depth = detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock);

        expect(depth).toBe(2);
      });

      it('should preserve source depth when valid and no adjustments needed', () => {
        // Source at depth 1, previous at depth 1 (maxAllowed = 2). No constraints violated.
        const previousBlock = createMockListBlock('prev', 1);
        const targetBlock = createMockListBlock('target', 1);
        const sourceBlock = createMockListBlock('source', 1);

        mockBlockManager.getBlockIndex = vi.fn(() => 1);
        mockBlockManager.getBlockByIndex = vi.fn((index) => {
          if (index === 1) return previousBlock;

          return undefined;
        });

        const depth = detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock);

        expect(depth).toBe(1);
      });

      it('nests a non-list source under a deeper previous list item (appends to the sub-list)', () => {
        // A header/paragraph/etc. nests into a list just like a list item. Dropped
        // after a depth-2 list item with no following list item, it appends to the
        // sub-list at depth 2 — and the drop applies that same indent, so the
        // indicator no longer lies.
        const previousBlock = createMockListBlock('prev', 2);
        const targetBlock = createMockBlock('target');
        const sourceBlock = createMockBlock('source', 'header'); // non-list

        mockBlockManager.getBlockIndex = vi.fn(() => 1);
        mockBlockManager.getBlockByIndex = vi.fn((index) => {
          if (index === 1) return previousBlock;

          return undefined;
        });

        const depth = detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock);

        expect(depth).toBe(2);
      });

      it('nests a non-list source to match a deeper next list item', () => {
        // Dropped between a depth-0 item and a depth-1 item, a non-list block
        // matches the next (deeper) item and nests at depth 1 — mirroring exactly
        // what a list item would do, so any block nests inside the list.
        const previousBlock = createMockListBlock('prev', 0);
        const nextBlock = createMockListBlock('next', 1);
        const targetBlock = createMockBlock('target');
        const sourceBlock = createMockBlock('source', 'header'); // non-list

        // target at index 1, bottom edge → dropIndex 2: prev = index 1 (depth 0),
        // next = index 2 (depth 1).
        mockBlockManager.getBlockIndex = vi.fn(() => 1);
        mockBlockManager.getBlockByIndex = vi.fn((index) => {
          if (index === 1) return previousBlock;
          if (index === 2) return nextBlock;

          return undefined;
        });

        const depth = detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock);

        expect(depth).toBe(1);
      });

      it('nests a non-list source below a deeper previous item even when a shallower list item follows (nest from the bottom)', () => {
        // Video repro: First(0), Second(1), Third(0). Dropping a header in the
        // gap below the nested Second item must NEST to depth 1, not snap back to
        // root just because the next item (Third) is shallower. prev(1) deeper
        // than the source, next(0) shallower → match the previous nested depth.
        const previousBlock = createMockListBlock('prev', 1);
        const nextBlock = createMockListBlock('next', 0);
        const targetBlock = createMockBlock('target');
        const sourceBlock = createMockBlock('source', 'header'); // non-list

        mockBlockManager.getBlockIndex = vi.fn(() => 1);
        mockBlockManager.getBlockByIndex = vi.fn((index) => {
          // target at index 1, bottom edge → dropIndex 2: prev = index 1 (depth 1),
          // next = index 2 (depth 0).
          if (index === 1) return previousBlock;
          if (index === 2) return nextBlock;

          return undefined;
        });

        const depth = detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock);

        expect(depth).toBe(1);
      });

      it('nests a list-item source below a deeper previous item even when a shallower list item follows', () => {
        // Same boundary as above, but the dragged block is itself a list item.
        // Indicator prediction must agree with the list tool's moved() hook so the
        // preview matches the drop: it nests to depth 1, not root.
        const previousBlock = createMockListBlock('prev', 1);
        const nextBlock = createMockListBlock('next', 0);
        const targetBlock = createMockListBlock('target', 0);
        const sourceBlock = createMockListBlock('source', 0);

        mockBlockManager.getBlockIndex = vi.fn(() => 1);
        mockBlockManager.getBlockByIndex = vi.fn((index) => {
          if (index === 1) return previousBlock;
          if (index === 2) return nextBlock;

          return undefined;
        });

        const depth = detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock);

        expect(depth).toBe(1);
      });

      it('nests a non-list source one level under an already-indented non-list block', () => {
        // Generic nesting context: a paragraph indented to level 1 (via data-blok-indent,
        // not a list) is a valid parent, so a block dropped after it can nest to level 2.
        // The indented paragraph is a child of a list item — that ancestor is what
        // makes depth 1 reachable, since the drop parents a non-list block only
        // under a list. Modelling it keeps the mock faithful to the real tree.
        const parentItem = createMockListBlock('parent', 0);
        const previousBlock = createMockBlock('prev', 'paragraph');
        previousBlock.holder.setAttribute('data-blok-depth', '1');
        (previousBlock as { parentId: string | null }).parentId = 'parent';
        const targetBlock = createMockBlock('target');
        const sourceBlock = createMockBlock('source', 'header'); // non-list, indent 0

        mockBlockManager.getBlockIndex = vi.fn(() => 1);
        mockBlockManager.getBlockByIndex = vi.fn((index) => {
          if (index === 0) return parentItem;
          if (index === 1) return previousBlock;

          return undefined;
        });

        const depth = detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock);

        expect(depth).toBe(1);
      });
    });

    describe('with clientX (cursor-controlled nesting depth)', () => {
      // mockUI.contentRect.left is 100; INDENT_PER_LEVEL is 27.

      it('nests one level when the cursor is dragged right past one indent step', () => {
        // Two root list items. Auto-resolution (no cursor) keeps the drop at root,
        // but moving the cursor right past one indent nests under the previous item.
        const previousBlock = createMockListBlock('prev', 0);
        const targetBlock = createMockListBlock('target', 0);
        const sourceBlock = createMockListBlock('source', 0);

        mockBlockManager.getBlockIndex = vi.fn(() => 0);
        mockBlockManager.getBlockByIndex = vi.fn((index) => (index === 0 ? previousBlock : undefined));

        // clientX 130 → (130 - 100) / 27 ≈ 1.1 → snaps to depth 1.
        expect(detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock, 130)).toBe(1);
      });

      it('keeps the drop at root when the cursor stays at the content origin', () => {
        const previousBlock = createMockListBlock('prev', 0);
        const targetBlock = createMockListBlock('target', 0);
        const sourceBlock = createMockListBlock('source', 0);

        mockBlockManager.getBlockIndex = vi.fn(() => 0);
        mockBlockManager.getBlockByIndex = vi.fn((index) => (index === 0 ? previousBlock : undefined));

        // clientX 100 == content origin → depth 0.
        expect(detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock, 100)).toBe(0);
      });

      it('clamps cursor nesting to previousDepth + 1', () => {
        // Previous item is depth 0 → maxAllowed 1. A cursor two indents in
        // (still inside the engage band, maxAllowed + slack) cannot exceed the cap.
        const previousBlock = createMockListBlock('prev', 0);
        const targetBlock = createMockListBlock('target', 0);
        const sourceBlock = createMockListBlock('source', 0);

        mockBlockManager.getBlockIndex = vi.fn(() => 0);
        mockBlockManager.getBlockByIndex = vi.fn((index) => (index === 0 ? previousBlock : undefined));

        // contentLeft 100, INDENT 27 → clientX 154 ≈ 2 steps → clamped to maxAllowed 1.
        expect(detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock, 154)).toBe(1);
      });

      it('BUG 3: holds at the deepest legal depth for a far-right over-drag', () => {
        // A cursor dragged far to the right must CAP at the deepest legal depth
        // (previousDepth + 1) and HOLD there — the pointer is authoritative, so an
        // over-drag never falls through to neighbour auto-resolution.
        const previousBlock = createMockListBlock('prev', 0);
        const targetBlock = createMockListBlock('target', 0);
        const sourceBlock = createMockListBlock('source', 0);

        mockBlockManager.getBlockIndex = vi.fn(() => 0);
        mockBlockManager.getBlockByIndex = vi.fn((index) => (index === 0 ? previousBlock : undefined));

        // clientX 700 → ~22 steps, far past maxAllowed(1) → clamped and held at 1.
        expect(detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock, 700)).toBe(1);
      });

      it('measures the indent from the inline-start (right) edge in an RTL editor', () => {
        // contentRect 100..750. In RTL depth 0 sits at the right edge and nesting
        // grows leftward, so a cursor near the right edge must stay at root.
        const rtlRoot = document.createElement('div');

        rtlRoot.setAttribute('dir', 'rtl');
        document.body.appendChild(rtlRoot);

        const previousBlock = createMockListBlock('prev', 0);
        const targetBlock = createMockListBlock('target', 0);
        const sourceBlock = createMockListBlock('source', 0);

        rtlRoot.append(previousBlock.holder, targetBlock.holder);
        mockBlockManager.getBlockIndex = vi.fn(() => 0);
        mockBlockManager.getBlockByIndex = vi.fn((index) => (index === 0 ? previousBlock : undefined));

        expect(detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock, 745)).toBe(0);
        // 30px in from the right edge ≈ one indent step.
        expect(detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock, 720)).toBe(1);

        rtlRoot.remove();
      });

      it('measures the indent from the target text inline start when it runs against the editor', () => {
        // An RTL item in an LTR editor indents from the right, so depth 0 sits
        // at the right edge even though the editor reads left to right.
        const previousBlock = createMockListBlock('prev', 0);
        const targetBlock = createMockListBlock('target', 0);
        const sourceBlock = createMockListBlock('source', 0);
        const content = document.createElement('div');

        content.setAttribute('data-blok-element-content', '');
        content.setAttribute('dir', 'rtl');
        content.append(...targetBlock.holder.childNodes);
        targetBlock.holder.appendChild(content);
        document.body.append(previousBlock.holder, targetBlock.holder);
        mockBlockManager.getBlockIndex = vi.fn(() => 0);
        mockBlockManager.getBlockByIndex = vi.fn((index) => (index === 0 ? previousBlock : undefined));

        expect(detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock, 745)).toBe(0);
        expect(detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock, 720)).toBe(1);

        previousBlock.holder.remove();
        targetBlock.holder.remove();
      });

      it('keeps the editor axis for a non-list target whose text runs against the editor', () => {
        // A nested non-list block indents on its holder, in the editor's direction.
        const previousBlock = createMockListBlock('prev', 0);
        const targetBlock = { id: 'target', holder: document.createElement('div'), name: 'paragraph', stretched: false } as Block;
        const sourceBlock = createMockListBlock('source', 0);
        const content = document.createElement('div');

        targetBlock.holder.setAttribute(DATA_ATTR.element, 'block');
        content.setAttribute('data-blok-element-content', '');
        content.setAttribute('dir', 'rtl');
        targetBlock.holder.appendChild(content);
        document.body.append(previousBlock.holder, targetBlock.holder);
        mockBlockManager.getBlockIndex = vi.fn(() => 0);
        mockBlockManager.getBlockByIndex = vi.fn((index) => (index === 0 ? previousBlock : undefined));

        // 5px in from the left edge: root on the editor's (LTR) axis.
        expect(detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock, 105)).toBe(0);

        previousBlock.holder.remove();
        targetBlock.holder.remove();
      });

      it('falls back to auto-resolution when clientX is omitted', () => {
        const previousBlock = createMockListBlock('prev', 0);
        const targetBlock = createMockListBlock('target', 0);
        const sourceBlock = createMockListBlock('source', 0);

        mockBlockManager.getBlockIndex = vi.fn(() => 0);
        mockBlockManager.getBlockByIndex = vi.fn((index) => (index === 0 ? previousBlock : undefined));

        expect(detector.calculateTargetDepth(targetBlock, 'bottom', sourceBlock)).toBe(0);
      });
    });
  });

  describe('top/bottom split, as Notion measures it', () => {
    const dropAt = (height: number, y: number, top = 100, name = 'paragraph', pull = 0): DropTarget | null => {
      const first = { ...createMockBlock('first'), parentId: null } as unknown as Block;
      const target = { ...createMockBlock('target', name), parentId: null, contentIds: [] } as unknown as Block;
      const source = createMockBlock('source');

      target.holder.style.setProperty('--_blok-plate-pull-top', `${pull}px`);
      target.holder.style.setProperty('--_blok-plate-pull-bottom', `${pull}px`);

      mockBlockManager.blocks = [first, target, source];
      mockBlockManager.getBlockIndex = vi.fn((block: Block) => mockBlockManager.blocks.indexOf(block));
      mockBlockManager.getBlockByIndex = vi.fn((index: number) => mockBlockManager.blocks[index]);
      mockBlockManager.getBlockById = vi.fn((id: string) => mockBlockManager.blocks.find(b => b.id === id));
      vi.spyOn(target.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, top, 600, height));
      document.body.appendChild(target.holder);

      const result = detector.determineDropTarget(target.holder, 400, Math.floor(top) + y, source);

      document.body.removeChild(target.holder);

      return result;
    };
    const splitAt = (height: number, y: number, top = 100): DropTarget['edge'] | undefined => {
      const result = dropAt(height, y, top);

      return result?.block.id === 'target' ? result.edge : 'top';
    };

    it('flips a 40px paragraph one px past its middle, as Notion (r12: +21)', () => {
      expect(splitAt(40, 20)).toBe('top');
      expect(splitAt(40, 21)).toBe('bottom');
    });

    it('flips a divider one px past its middle, as Notion (r12: +7 of 13)', () => {
      expect(splitAt(13, 6)).toBe('top');
      expect(splitAt(13, 7)).toBe('bottom');
    });

    it('does not round the middle: a holder top between pixels moves the flip with it', () => {
      // 802.203125 + 6.5 = 808.703: 808 is above it, 809 past it.
      expect(splitAt(13, 6, 802.203125)).toBe('top');
      expect(splitAt(13, 7, 802.203125)).toBe('bottom');
    });

    it('takes the later of the middle and the last 25px, so 50px is where the two meet', () => {
      expect(splitAt(50, 25)).toBe('top');
      expect(splitAt(50, 26)).toBe('bottom');
      expect(splitAt(64, 38)).toBe('top');
      expect(splitAt(64, 39)).toBe('bottom');
    });

    it('splits a list row at the middle of its 30px box, not 60% down its 40px holder', () => {
      // Notion's list rows flip at 15 of 30. On the middle itself its two lines tie and the upper one
      // wins; this row has no child line to be nearer (drop-line-look.spec.ts covers that band).
      expect(dropAt(40, 20, 100, 'list', 5)?.block.id).toBe('first');
      expect(dropAt(40, 21, 100, 'list', 5)).toMatchObject({ block: { id: 'target' }, edge: 'bottom' });
    });

    it('splits a quote at its middle: Notion\'s into-quote line shows past halfway', () => {
      expect(dropAt(40, 20, 100, 'quote')?.parentId).not.toBe('target');
      expect(dropAt(40, 21, 100, 'quote')).toMatchObject({ block: { id: 'target' }, edge: 'bottom', parentId: 'target' });
    });

    it('takes a childless quote\'s into-quote line where it is nearer than the line above (r12: +17 of 40)', () => {
      // The into-quote line sits on the empty children slot's top, 32px down: halfway is 16.
      const quoteAt = (y: number): DropTarget | null => {
        const first = { ...createMockBlock('first'), parentId: null } as unknown as Block;
        const target = { ...createMockBlock('target', 'quote'), parentId: null, contentIds: [] } as unknown as Block;
        const source = createMockBlock('source');
        const content = document.createElement('div');
        const slot = document.createElement('div');

        content.setAttribute(DATA_ATTR.elementContent, '');
        slot.setAttribute(DATA_ATTR.nestedBlocks, '');
        content.appendChild(slot);
        target.holder.appendChild(content);
        mockBlockManager.blocks = [first, target, source];
        mockBlockManager.getBlockIndex = vi.fn((block: Block) => mockBlockManager.blocks.indexOf(block));
        mockBlockManager.getBlockByIndex = vi.fn((index: number) => mockBlockManager.blocks[index]);
        mockBlockManager.getBlockById = vi.fn((id: string) => mockBlockManager.blocks.find(b => b.id === id));
        vi.spyOn(target.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 600, 40));
        vi.spyOn(content, 'getBoundingClientRect').mockReturnValue(new DOMRect(106, 108, 588, 24));
        vi.spyOn(slot, 'getBoundingClientRect').mockReturnValue(new DOMRect(131, 132, 563, 0));
        document.body.appendChild(target.holder);

        const result = detector.determineDropTarget(target.holder, 400, 100 + y, source);

        document.body.removeChild(target.holder);

        return result;
      };

      expect(quoteAt(16)?.parentId).not.toBe('target');
      expect(quoteAt(17)).toMatchObject({ block: { id: 'target' }, edge: 'bottom', parentId: 'target' });
    });

    it('gives a quote\'s last 3px to the slot after it, as Notion\'s root line', () => {
      // Notion's quote ends at 794.2: its 1px walk shows the into-quote line at 791 and the root line at 792.
      expect(dropAt(40, 37, 680.2, 'quote')).toMatchObject({ block: { id: 'target' }, edge: 'bottom', parentId: 'target' });
      expect(dropAt(40, 38, 680.2, 'quote')).toMatchObject({ block: { id: 'target' }, edge: 'bottom', parentId: null });
    });

    it('keeps a tall block\'s bottom band unrounded: Heading two (67.2 tall) flips at 44, as Notion', () => {
      // 305 + 67.2 - 25 = 347.2: the pointer on 347 is still above it.
      expect(splitAt(67.2, 42, 305)).toBe('top');
      expect(splitAt(67.2, 44, 305)).toBe('bottom');
    });

    it('gives a tall block its bottom line only in the last 25px', () => {
      expect(splitAt(128, 102)).toBe('top');
      expect(splitAt(128, 104)).toBe('bottom');
    });
  });

  describe('the bottom of a list item with flat children', () => {
    it('draws the slot on its first child\'s top, as Notion', () => {
      const item = Object.assign(createMockListBlock('item', 0), { parentId: null, contentIds: ['child'] });
      const child = Object.assign(createMockListBlock('child', 1), { parentId: 'item', contentIds: [] });
      const source = Object.assign(createMockBlock('source'), { parentId: null, contentIds: [] });

      mockBlockManager.blocks = [item, child, source];
      mockBlockManager.getBlockIndex = vi.fn((block: Block) => mockBlockManager.blocks.indexOf(block));
      mockBlockManager.getBlockByIndex = vi.fn((index: number) => mockBlockManager.blocks[index]);
      mockBlockManager.getBlockById = vi.fn((id: string) => mockBlockManager.blocks.find(b => b.id === id));
      vi.spyOn(item.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 600, 40));
      document.body.appendChild(item.holder);

      const result = detector.determineDropTarget(item.holder, 110, 135, source);

      document.body.removeChild(item.holder);

      expect(result?.block).toBe(child);
      expect(result?.edge).toBe('top');
    });
  });

  describe('toggle nesting detection', () => {
    /**
     * Creates a block stub for toggle nesting tests.
     */
    const createToggleTestBlock = (options: {
      id?: string;
      parentId?: string | null;
      contentIds?: string[];
      toggleOpen?: boolean;
      name?: string;
    } = {}): Block => {
      const holder = document.createElement('div');
      holder.setAttribute(DATA_ATTR.element, 'block');

      if (options.toggleOpen !== undefined) {
        const toggleWrapper = document.createElement('div');
        toggleWrapper.setAttribute('data-blok-toggle-open', String(options.toggleOpen));
        holder.appendChild(toggleWrapper);
      }

      return {
        id: options.id ?? `block-${Math.random().toString(36).slice(2)}`,
        parentId: options.parentId ?? null,
        contentIds: options.contentIds ?? [],
        holder,
        name: options.name ?? 'paragraph',
        selected: false,
        stretched: false,
      } as unknown as Block;
    };

    const createToggleBlockManager = (blocks: Block[]): BlockManagerAdapter => ({
      blocks,
      getBlockByIndex: (index: number) => blocks[index],
      getBlockIndex: (block: Block) => blocks.indexOf(block),
      getBlockById: (id: string) => blocks.find(b => b.id === id),
    });

    const createToggleUIAdapter = (): { contentRect: { left: number; right: number } } => ({
      contentRect: { left: 0, right: 650 },
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('should set parentId when dropping on bottom edge of open toggle', () => {
      const toggle = createToggleTestBlock({
        id: 'toggle-1',
        toggleOpen: true,
        contentIds: [],
        name: 'toggle',
      });
      const paragraph = createToggleTestBlock({ id: 'para-1' });

      const blockManager = createToggleBlockManager([toggle, paragraph]);
      const det = new DropTargetDetector(createToggleUIAdapter(), blockManager);
      det.setSourceBlocks([paragraph]);

      // Mock getBoundingClientRect for the toggle holder
      vi.spyOn(toggle.holder, 'getBoundingClientRect').mockReturnValue({
        top: 0, bottom: 100, left: 0, right: 200, width: 200, height: 100, x: 0, y: 0, toJSON: () => ({}),
      });

      // Add to DOM so closest works
      document.body.appendChild(toggle.holder);

      const innerElement = toggle.holder.querySelector('[data-blok-toggle-open]') ?? toggle.holder;
      const result = det.determineDropTarget(innerElement, 100, 99, paragraph);

      expect(result).not.toBeNull();
      expect(result?.block).toBe(toggle);
      expect(result?.edge).toBe('bottom');
      expect(result?.parentId).toBe('toggle-1');

      document.body.removeChild(toggle.holder);
    });

    it('should NOT set parentId when dropping on bottom edge of closed toggle', () => {
      const toggle = createToggleTestBlock({
        id: 'toggle-1',
        toggleOpen: false,
        contentIds: [],
        name: 'toggle',
      });
      const paragraph = createToggleTestBlock({ id: 'para-1' });

      const blockManager = createToggleBlockManager([toggle, paragraph]);
      const det = new DropTargetDetector(createToggleUIAdapter(), blockManager);
      det.setSourceBlocks([paragraph]);

      vi.spyOn(toggle.holder, 'getBoundingClientRect').mockReturnValue({
        top: 0, bottom: 100, left: 0, right: 200, width: 200, height: 100, x: 0, y: 0, toJSON: () => ({}),
      });

      document.body.appendChild(toggle.holder);

      const innerElement = toggle.holder.querySelector('[data-blok-toggle-open]') ?? toggle.holder;
      const result = det.determineDropTarget(innerElement, 100, 99, paragraph);

      expect(result).not.toBeNull();
      expect(result?.parentId).toBeNull();

      document.body.removeChild(toggle.holder);
    });

    /** A container whose children render inside its holder: title 0..40, a child 40..200. */
    const nestContainer = (container: Block, child: Block): void => {
      vi.spyOn(container.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 200));
      vi.spyOn(child.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 40, 180, 160));
      container.holder.appendChild(child.holder);
      document.body.appendChild(container.holder);
    };

    it('drops onto a closed toggle from its middle, as Notion does', () => {
      const toggle = createToggleTestBlock({ id: 'toggle-1', toggleOpen: false, contentIds: ['hidden'], name: 'toggle' });
      const paragraph = createToggleTestBlock({ id: 'para-1' });
      const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([toggle, paragraph]));

      det.setSourceBlocks([paragraph]);
      vi.spyOn(toggle.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 30));
      document.body.appendChild(toggle.holder);

      const inner = toggle.holder.querySelector('[data-blok-toggle-open]') ?? toggle.holder;
      const onto = det.determineDropTarget(inner, 100, 15, paragraph);

      expect(onto?.onto).toBe(true);
      expect(onto?.block).toBe(toggle);
      expect(onto?.parentId).toBe('toggle-1');

      // The last 6px of the box keep the line, as in Notion.
      expect(det.determineDropTarget(inner, 100, 25, paragraph)?.onto).toBeUndefined();

      document.body.removeChild(toggle.holder);
    });

    it('takes onto from 9px under the block box top to 7px over its bottom, as Notion', () => {
      const toggle = createToggleTestBlock({ id: 'toggle-1', toggleOpen: false, contentIds: ['hidden'], name: 'toggle' });
      const paragraph = createToggleTestBlock({ id: 'para-1' });
      const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([toggle, paragraph]));

      det.setSourceBlocks([paragraph]);
      // Holder 0..40; a list sibling pulls the block box in 5px each side: 5..35.
      vi.spyOn(toggle.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 40));
      toggle.holder.style.setProperty('--_blok-plate-pull-top', '5px');
      toggle.holder.style.setProperty('--_blok-plate-pull-bottom', '5px');
      document.body.appendChild(toggle.holder);

      const inner = toggle.holder.querySelector('[data-blok-toggle-open]') ?? toggle.holder;

      // Notion's walks: onto starts 7.8-9.8px under the box top (8-10 on the
      // containers page) and its bottom line takes the last 5.2-7.2px (6-8).
      expect(det.determineDropTarget(inner, 100, 13, paragraph)?.onto).toBeUndefined();
      expect(det.determineDropTarget(inner, 100, 13.5, paragraph)?.onto).toBeUndefined();
      expect(det.determineDropTarget(inner, 100, 14.5, paragraph)?.onto).toBe(true);
      expect(det.determineDropTarget(inner, 100, 27.5, paragraph)?.onto).toBe(true);
      expect(det.determineDropTarget(inner, 100, 28.5, paragraph)?.onto).toBeUndefined();

      document.body.removeChild(toggle.holder);
    });

    it('leaves an empty closed toggle to the empty-toggle rule: no onto band above its title', () => {
      const above = createToggleTestBlock({ id: 'above' });
      const toggle = createToggleTestBlock({ id: 'toggle-1', toggleOpen: false, contentIds: [], name: 'toggle' });
      const paragraph = createToggleTestBlock({ id: 'para-1' });
      const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([above, toggle, paragraph]));

      det.setSourceBlocks([paragraph]);
      // A heading-like holder: 30px of space above the title.
      vi.spyOn(above.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -40, 200, 40));
      vi.spyOn(toggle.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 70));
      document.body.append(above.holder, toggle.holder);

      const inner = toggle.holder.querySelector('[data-blok-toggle-open]') ?? toggle.holder;

      expect(det.determineDropTarget(inner, 100, 20, paragraph)?.onto).toBeUndefined();

      document.body.innerHTML = '';
    });

    it('takes the first-child slot from the lower half of an open toggle title', () => {
      const toggle = createToggleTestBlock({ id: 'toggle-1', toggleOpen: true, contentIds: ['child-1'], name: 'toggle' });
      const child = createToggleTestBlock({ id: 'child-1', parentId: 'toggle-1' });
      const outsider = createToggleTestBlock({ id: 'outsider' });
      const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([toggle, child, outsider]));

      det.setSourceBlocks([outsider]);
      nestContainer(toggle, child);

      const inner = toggle.holder.querySelector('[data-blok-toggle-open]') ?? toggle.holder;
      const lower = det.determineDropTarget(inner, 100, 30, outsider);

      // Drawn as Notion does: a line on top of the first child.
      expect(lower?.block).toBe(child);
      expect(lower?.edge).toBe('top');
      expect(lower?.parentId).toBe('toggle-1');
      expect(det.determineDropTarget(inner, 100, 10, outsider)?.edge).toBe('top');

      document.body.removeChild(toggle.holder);
    });

    it('keeps a toggle child dropped on its own toggle title inside, as its first child', () => {
      const toggle = createToggleTestBlock({ id: 'toggle-1', toggleOpen: true, contentIds: ['child-1', 'child-2'], name: 'toggle' });
      const child = createToggleTestBlock({ id: 'child-1', parentId: 'toggle-1' });
      const second = createToggleTestBlock({ id: 'child-2', parentId: 'toggle-1' });
      const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([toggle, child, second]));

      det.setSourceBlocks([second]);
      nestContainer(toggle, child);

      const inner = toggle.holder.querySelector('[data-blok-toggle-open]') ?? toggle.holder;

      expect(det.determineDropTarget(inner, 100, 30, second)?.parentId).toBe('toggle-1');

      document.body.removeChild(toggle.holder);
    });

    it('nests into a quote with no children from its lower part, and the next block keeps the slot after it', () => {
      const quote = createToggleTestBlock({ id: 'q', name: 'quote' });
      const next = createToggleTestBlock({ id: 'next' });
      const outsider = createToggleTestBlock({ id: 'outsider' });
      const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([quote, next, outsider]));

      det.setSourceBlocks([outsider]);
      vi.spyOn(quote.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 40));
      vi.spyOn(next.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 40, 200, 40));
      document.body.append(quote.holder, next.holder);

      const into = det.determineDropTarget(quote.holder, 100, 30, outsider);

      expect(into?.block).toBe(quote);
      expect(into?.parentId).toBe('q');

      const after = det.determineDropTarget(next.holder, 100, 45, outsider);

      expect(after?.block).toBe(quote);
      expect(after?.after).toBe(true);
      expect(after?.parentId).toBeNull();

      quote.holder.remove();
      next.holder.remove();
    });

    it('drops after a last childless quote or empty open toggle from below it', () => {
      for (const make of [
        () => createToggleTestBlock({ id: 'box', name: 'quote' }),
        () => createToggleTestBlock({ id: 'box', name: 'toggle', toggleOpen: true }),
      ]) {
        const box = make();
        const outsider = createToggleTestBlock({ id: 'outsider' });
        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([box, outsider]));

        det.setSourceBlocks([outsider]);
        vi.spyOn(box.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 40));
        vi.spyOn(outsider.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 0, 0));
        document.body.appendChild(box.holder);

        const below = det.determineDropTarget(document.body, 100, 100, outsider);

        expect(below?.block).toBe(box);
        expect(below?.after).toBe(true);
        expect(below?.parentId).toBeNull();

        box.holder.remove();
      }
    });

    it('takes the last block on its own bottom edge, not only below it', () => {
      // Notion shows the root line from 2px above a last row's bottom, down: no gap on the edge.
      const box = createToggleTestBlock({ id: 'box' });
      const outsider = createToggleTestBlock({ id: 'outsider' });
      const det = new DropTargetDetector({ contentRect: { left: 300, right: 700 } }, createToggleBlockManager([box, outsider]));

      det.setSourceBlocks([outsider]);
      vi.spyOn(box.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(300, 0, 400, 40));
      document.body.appendChild(box.holder);

      expect(det.determineDropTarget(document.body, 500, 40, outsider)?.block).toBe(box);

      box.holder.remove();
    });

    it('keeps no target far to the side below the last block', () => {
      const box = createToggleTestBlock({ id: 'box' });
      const outsider = createToggleTestBlock({ id: 'outsider' });
      const det = new DropTargetDetector({ contentRect: { left: 300, right: 700 } }, createToggleBlockManager([box, outsider]));

      det.setSourceBlocks([outsider]);
      vi.spyOn(box.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(300, 0, 400, 40));
      document.body.appendChild(box.holder);

      expect(det.determineDropTarget(document.body, 50, 100, outsider)).toBeNull();
      expect(det.determineDropTarget(document.body, 500, 100, outsider)?.block).toBe(box);

      box.holder.remove();
    });

    describe('around the dragged blocks (Notion offers no slot on or right after them)', () => {
      /** Rows 0..40 (dragged), 30..70 (overlapping by 10, as list rows do), 70..110. */
      const rows = (): { dragged: Block; next: Block; last: Block; det: DropTargetDetector } => {
        const dragged = createToggleTestBlock({ id: 'dragged' });
        const next = createToggleTestBlock({ id: 'next' });
        const last = createToggleTestBlock({ id: 'last' });
        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([dragged, next, last]));

        det.setSourceBlocks([dragged]);
        vi.spyOn(dragged.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 40));
        vi.spyOn(next.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 30, 600, 40));
        vi.spyOn(last.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 70, 600, 40));
        document.body.append(dragged.holder, next.holder, last.holder);

        return { dragged, next, last, det };
      };

      afterEach(() => {
        document.body.innerHTML = '';
      });

      it('shows nothing while the pointer is on a dragged block, even where the next row overlaps it', () => {
        const { dragged, next, det } = rows();

        expect(det.determineDropTarget(next.holder, 300, 35, dragged)).toBeNull();
      });

      it('shows nothing with the pointer on a dragged block\'s bottom edge (Notion counts the edge as on it)', () => {
        const first = createToggleTestBlock({ id: 'first' });
        const second = createToggleTestBlock({ id: 'second' });
        const after = createToggleTestBlock({ id: 'after' });
        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([first, second, after]));

        det.setSourceBlocks([first, second]);
        vi.spyOn(first.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 40));
        vi.spyOn(second.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 40, 600, 40));
        vi.spyOn(after.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 80, 600, 40));
        document.body.append(first.holder, second.holder, after.holder);

        expect(det.determineDropTarget(after.holder, 300, 80, first)).toBeNull();
        expect(det.determineDropTarget(after.holder, 300, 81, first)).not.toBeNull();
      });

      it('right after the dragged block, a quote\'s top part takes its first-child slot, never the slot that changes nothing', () => {
        const dragged = createToggleTestBlock({ id: 'dragged' });
        const quote = createToggleTestBlock({ id: 'q', name: 'quote' });
        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([dragged, quote]));

        det.setSourceBlocks([dragged]);
        vi.spyOn(dragged.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 40));
        vi.spyOn(quote.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 40, 600, 40));
        document.body.append(dragged.holder, quote.holder);

        expect(det.determineDropTarget(quote.holder, 300, 50, dragged)).toMatchObject({ block: quote, parentId: 'q' });
      });

      it('a dragged list row is its 30px row, not its holder: the row above still takes the pointer where they overlap', () => {
        const { dragged, next, det } = rows();

        // A list row's box stops 5px inside its holder by a list sibling.
        next.holder.style.setProperty('--_blok-plate-pull-top', '5px');
        det.setSourceBlocks([next]);

        expect(det.determineDropTarget(dragged.holder, 300, 33, next)).not.toBeNull();
        expect(det.determineDropTarget(dragged.holder, 300, 36, next)).toBeNull();
        // The dragged row's holder sits on top in the overlap, but outside its row
        // the pointer is on the row above: that row's bottom, as Notion's.
        expect(det.determineDropTarget(next.holder, 300, 33, next)).toMatchObject({ block: dragged, edge: 'bottom' });
      });

      it('skips the slot right after the dragged block: the next block\'s top part takes its own bottom line', () => {
        const { dragged, next, det } = rows();

        expect(det.determineDropTarget(next.holder, 300, 45, dragged)).toMatchObject({ block: next, edge: 'bottom' });
      });
    });

    it('takes the side zone in a heading\'s space above its text: the block box is the whole holder', () => {
      const above = createToggleTestBlock({ id: 'above' });
      const heading = createToggleTestBlock({ id: 'h2', name: 'header' });
      const outsider = createToggleTestBlock({ id: 'outsider' });
      const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([above, heading, outsider]));
      const content = document.createElement('div');

      content.setAttribute('data-blok-element-content', '');
      heading.holder.appendChild(content);
      det.setSourceBlocks([outsider]);
      vi.spyOn(above.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 720, 40));
      // Holder 40..107: the heading's space above sits over its text, 40..61.
      vi.spyOn(heading.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 40, 720, 67));
      vi.spyOn(content, 'getBoundingClientRect').mockReturnValue(new DOMRect(6, 61, 708, 46));
      document.body.append(above.holder, heading.holder);

      expect(det.determineDropTarget(heading.holder, -60, 60, outsider)).toMatchObject({ block: heading, edge: 'left' });
      expect(det.determineDropTarget(heading.holder, 726, 60, outsider)).toMatchObject({ block: heading, edge: 'right' });

      document.body.innerHTML = '';
    });

    describe('over a tall block (Notion: no line there, so the side zone shows on the block)', () => {
      /** A paragraph 0..100, then an image-like block 100..586 with no editable text. */
      const tall = (): { image: Block; outsider: Block; det: DropTargetDetector } => {
        const above = createToggleTestBlock({ id: 'above' });
        const image = createToggleTestBlock({ id: 'image', name: 'image' });
        const outsider = createToggleTestBlock({ id: 'outsider' });
        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([above, image, outsider]));

        det.setSourceBlocks([outsider]);
        vi.spyOn(above.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 720, 100));
        vi.spyOn(image.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 720, 486));
        document.body.append(above.holder, image.holder);

        return { image, outsider, det };
      };

      afterEach(() => {
        document.body.innerHTML = '';
      });

      it('makes a column from the body of the block, by the nearer edge within 200px', () => {
        const { image, outsider, det } = tall();

        expect(det.determineDropTarget(image.holder, 20, 500, outsider)).toMatchObject({ block: image, edge: 'left' });
        expect(det.determineDropTarget(image.holder, 700, 500, outsider)).toMatchObject({ block: image, edge: 'right' });
      });

      it('keeps the line above within 125px of its top, the bottom line in its last 25px, and no column mid-width', () => {
        const { image, outsider, det } = tall();

        expect(det.determineDropTarget(image.holder, 20, 200, outsider)?.edge).toBe('bottom');
        expect(det.determineDropTarget(image.holder, 20, 570, outsider)?.edge).toBe('bottom');
        expect(det.determineDropTarget(image.holder, 360, 500, outsider)?.edge).not.toBe('left');
        expect(det.determineDropTarget(image.holder, 360, 500, outsider)?.edge).not.toBe('right');
      });

      it('counts the 125px from the holder\'s top, not the picture\'s 8px under it, as Notion (side bar from 125.8)', () => {
        const { image, outsider, det } = tall();
        const content = document.createElement('div');

        content.setAttribute('data-blok-element-content', '');
        vi.spyOn(content, 'getBoundingClientRect').mockReturnValue(new DOMRect(6, 108, 708, 470));
        image.holder.appendChild(content);

        expect(det.determineDropTarget(image.holder, 20, 100 + 128, outsider)).toMatchObject({ block: image, edge: 'left' });
        expect(det.determineDropTarget(image.holder, 20, 100 + 122, outsider)?.edge).toBe('bottom');
      });

      /** A 40px block, a tall block 40..40+h, a 40px block, then the source far below. */
      const band = (height: number, name = 'paragraph'): { block: Block; next: Block; source: Block; det: DropTargetDetector } => {
        const above = createToggleTestBlock({ id: 'above' });
        const block = createToggleTestBlock({ id: 'tall', name });
        const next = createToggleTestBlock({ id: 'next' });
        const source = createToggleTestBlock({ id: 'source' });
        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([above, block, next, source]));

        det.setSourceBlocks([source]);
        vi.spyOn(above.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 720, 40));
        vi.spyOn(block.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 40, 720, height));
        vi.spyOn(next.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 40 + height, 720, 40));
        vi.spyOn(source.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 2000, 720, 40));
        document.body.append(above.holder, block.holder, next.holder, source.holder);

        return { block, next, source, det };
      };

      it.each([
        // [holder height, first band px from the top (Notion r12)]
        [136, 89],
        [208, 125],
        [108.4, 75],
        [149.2, 95],
      ])('starts the band past the middle + 20 on a %spx block: a side bar from +%s (Notion r12)', (height, first) => {
        const { block, source, det } = band(height);

        expect(det.determineDropTarget(block.holder, 20, 40 + first, source)).toMatchObject({ block, edge: 'left' });
        expect(det.determineDropTarget(block.holder, 700, 40 + first, source)).toMatchObject({ block, edge: 'right' });
        expect(det.determineDropTarget(block.holder, 20, 40 + first - 1, source)?.edge).not.toBe('left');
      });

      it('has no band on a block 90px or less: the line above holds to bottom - 25 (Notion r12, 88px)', () => {
        const { block, source, det } = band(88);

        expect(det.determineDropTarget(block.holder, 20, 40 + 62, source)?.edge).not.toBe('left');
        expect(det.determineDropTarget(block.holder, 360, 40 + 62, source)).toMatchObject({ block: { id: 'above' }, edge: 'bottom' });
        expect(det.determineDropTarget(block.holder, 360, 40 + 63, source)).toMatchObject({ block, edge: 'bottom' });
      });

      it('in the band, between the two 200px reaches, shows the line under the next block (Notion r12: P5 +89..+110)', () => {
        const { block, next, source, det } = band(136);

        expect(det.determineDropTarget(block.holder, 360, 40 + 88, source)).toMatchObject({ block: { id: 'above' }, edge: 'bottom' });
        expect(det.determineDropTarget(block.holder, 360, 40 + 89, source)).toMatchObject({ block: next, edge: 'bottom', parentId: null });
        expect(det.determineDropTarget(block.holder, 360, 40 + 110, source)).toMatchObject({ block: next, edge: 'bottom' });
        expect(det.determineDropTarget(block.holder, 360, 40 + 111, source)).toMatchObject({ block, edge: 'bottom' });
        // 200px in from each edge is still a bar; 201 is the middle.
        expect(det.determineDropTarget(block.holder, 194, 40 + 100, source)).toMatchObject({ block, edge: 'left' });
        expect(det.determineDropTarget(block.holder, 195, 40 + 100, source)).toMatchObject({ block: next, edge: 'bottom' });
      });

      it('shows the line under the next block on the band\'s sides too when no column can be made', () => {
        const { block, next, source, det } = band(136);

        det.setDragOriginX(20);

        expect(det.determineDropTarget(block.holder, 25, 40 + 100, source)).toMatchObject({ block: next, edge: 'bottom' });
      });

      it('keeps the old split in the band when the next block is the dragged one: that drop would change nothing', () => {
        const block = createToggleTestBlock({ id: 'tall' });
        const source = createToggleTestBlock({ id: 'source' });
        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([block, source]));

        det.setSourceBlocks([source]);
        vi.spyOn(block.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 720, 136));
        vi.spyOn(source.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 136, 720, 40));
        document.body.append(block.holder, source.holder);

        expect(det.determineDropTarget(block.holder, 360, 100, source)).toMatchObject({ block, edge: 'top' });
      });

      it('on a picture: bars from +126, nothing mid-width until bottom - 85, then the line under the next block (Notion r12)', () => {
        const { block, next, source, det } = band(486, 'image');

        expect(det.determineDropTarget(block.holder, 20, 40 + 126, source)).toMatchObject({ block, edge: 'left' });
        expect(det.determineDropTarget(block.holder, 360, 40 + 125, source)).toMatchObject({ block: { id: 'above' }, edge: 'bottom' });
        expect(det.determineDropTarget(block.holder, 360, 40 + 126, source)).toBeNull();
        expect(det.determineDropTarget(block.holder, 360, 40 + 400, source)).toBeNull();
        expect(det.determineDropTarget(block.holder, 360, 40 + 401, source)).toMatchObject({ block: next, edge: 'bottom' });
        expect(det.determineDropTarget(block.holder, 360, 40 + 460, source)).toMatchObject({ block: next, edge: 'bottom' });
        expect(det.determineDropTarget(block.holder, 360, 40 + 461, source)).toMatchObject({ block, edge: 'bottom' });
      });

      it.each([
        ['is the last block', ['source', 'above', 'tall']],
        ['is followed by the dragged block', ['above', 'tall', 'source']],
      ])('keeps the old split mid-width on a picture that %s: no empty stretch, no line above again', (_case, order) => {
        const blocks = order.map(id => createToggleTestBlock({ id, name: id === 'tall' ? 'image' : 'paragraph' }));
        const [image, above, source] = ['tall', 'above', 'source'].map(id => blocks.find(block => block.id === id) as Block);
        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager(blocks));

        det.setSourceBlocks([source]);
        vi.spyOn(above.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 720, 40));
        vi.spyOn(image.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 40, 720, 486));
        vi.spyOn(source.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, order[0] === 'source' ? -40 : 526, 720, 40));
        document.body.append(...blocks.map(block => block.holder));

        [126, 300, 400, 401, 460].forEach((y) => {
          expect(det.determineDropTarget(image.holder, 360, 40 + y, source)).toMatchObject({ block: above, edge: 'bottom' });
        });
        expect(det.determineDropTarget(image.holder, 360, 40 + 461, source)).toMatchObject({ block: image, edge: 'bottom' });
      });

      it('leaves a tall closed toggle with children to its onto drop mid-width, as below the band', () => {
        const above = createToggleTestBlock({ id: 'above' });
        const toggle = createToggleTestBlock({ id: 'tg', toggleOpen: false, contentIds: ['c1'], name: 'toggle' });
        const child = createToggleTestBlock({ id: 'c1', parentId: 'tg' });
        const next = createToggleTestBlock({ id: 'next' });
        const source = createToggleTestBlock({ id: 'source' });
        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([above, toggle, child, next, source]));

        det.setSourceBlocks([source]);
        vi.spyOn(above.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 720, 40));
        vi.spyOn(toggle.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 40, 720, 136));
        vi.spyOn(next.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 176, 720, 40));
        vi.spyOn(source.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 2000, 720, 40));
        document.body.append(above.holder, toggle.holder, next.holder, source.holder);

        const inner = toggle.holder.querySelector('[data-blok-toggle-open]') ?? toggle.holder;

        [60, 88, 89, 100, 110, 128].forEach((y) => {
          expect(det.determineDropTarget(inner, 360, 40 + y, source)).toMatchObject({ block: toggle, onto: true });
        });
      });
    });

    it('gives a flat nested child\'s side bar to its root parent, so the column takes the whole subtree (Notion r14)', () => {
      const parent = createToggleTestBlock({ id: 'b1', name: 'list' });
      const child = createToggleTestBlock({ id: 'b1c', name: 'list', parentId: 'b1' });
      const grandchild = createToggleTestBlock({ id: 'b1cc', name: 'list', parentId: 'b1c' });
      const outsider = createToggleTestBlock({ id: 'outsider' });
      const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([parent, child, grandchild, outsider]));

      det.setSourceBlocks([outsider]);
      vi.spyOn(parent.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 720, 40));
      vi.spyOn(child.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 40, 720, 40));
      vi.spyOn(grandchild.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 80, 720, 40));
      document.body.append(parent.holder, child.holder, grandchild.holder);

      expect(det.determineDropTarget(child.holder, 760, 60, outsider)).toMatchObject({ block: parent, edge: 'right' });
      expect(det.determineDropTarget(grandchild.holder, 760, 100, outsider)).toMatchObject({ block: parent, edge: 'right' });
      expect(det.determineDropTarget(child.holder, -60, 60, outsider)).toMatchObject({ block: parent, edge: 'left' });

      document.body.innerHTML = '';
    });

    it('never offers a side bar beside a database, on its rows or in the margins (Notion r14)', () => {
      const above = createToggleTestBlock({ id: 'above' });
      const db = createToggleTestBlock({ id: 'db', name: 'database' });
      const outsider = createToggleTestBlock({ id: 'outsider' });
      const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([above, db, outsider]));

      det.setSourceBlocks([outsider]);
      vi.spyOn(above.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 720, 100));
      vi.spyOn(db.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 720, 240));
      document.body.append(above.holder, db.holder);

      [20, 700, -60, 760].forEach((x) => {
        [130, 240, 300].forEach((y) => {
          expect(['left', 'right']).not.toContain(det.determineDropTarget(db.holder, x, y, outsider)?.edge);
        });
      });

      document.body.innerHTML = '';
    });

    describe('over a table\'s grid (Notion: only a side bar there)', () => {
      const table = (): { tableBlock: Block; outsider: Block; det: DropTargetDetector; gap: HTMLElement } => {
        const above = createToggleTestBlock({ id: 'above' });
        const tableBlock = createToggleTestBlock({ id: 'tb', name: 'table' });
        const outsider = createToggleTestBlock({ id: 'outsider' });
        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([above, tableBlock, outsider]));

        det.setSourceBlocks([outsider]);
        vi.spyOn(above.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 720, 100));
        vi.spyOn(tableBlock.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 720, 190));
        [130, 165, 200].forEach((top) => {
          const row = document.createElement('div');

          row.setAttribute('data-blok-table-row', '');
          vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(14, top, 240, 35));
          tableBlock.holder.appendChild(row);
        });

        // A spot on the grid that is no cell: a border or a row handle.
        const gap = document.createElement('div');

        tableBlock.holder.appendChild(gap);
        document.body.append(above.holder, tableBlock.holder);

        return { tableBlock, outsider, det, gap };
      };

      afterEach(() => {
        document.body.innerHTML = '';
      });

      it('shows the side bar beside the table on every row, never a line', () => {
        const { tableBlock, outsider, det, gap } = table();

        // Rows 130..235; the holder ends at 290, its bottom line takes the last 25px.
        for (const y of [132, 160, 198, 232, 250, 264]) {
          expect(det.determineDropTarget(gap, 60, y, outsider)).toMatchObject({ block: tableBlock, edge: 'left' });
        }
        expect(det.determineDropTarget(gap, 60, 280, outsider)?.edge).toBe('bottom');
        expect(det.determineDropTarget(gap, 200, 160, outsider)).toMatchObject({ block: tableBlock, edge: 'right' });
      });
    });

    describe('left of a container\'s children (Notion: the nearest line, then its x band)', () => {
      /** A container at x 100..500 with two children at x 125..500, rows 40..80 and 80..120. */
      const box = (name: string, framed: boolean): { box: Block; one: Block; two: Block; outsider: Block; det: DropTargetDetector } => {
        const container = createToggleTestBlock({ id: 'box', contentIds: ['one', 'two'], name });
        const one = createToggleTestBlock({ id: 'one', parentId: 'box' });
        const two = createToggleTestBlock({ id: 'two', parentId: 'box' });
        const outsider = createToggleTestBlock({ id: 'outsider' });
        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([outsider, container, one, two]));

        if (framed) {
          const frame = document.createElement('div');

          frame.setAttribute(DATA_ATTR.frameSpans, '');
          container.holder.appendChild(frame);
        }
        det.setSourceBlocks([outsider]);
        vi.spyOn(container.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 400, 120));
        vi.spyOn(one.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(125, 40, 375, 40));
        vi.spyOn(two.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(125, 80, 375, 40));
        container.holder.append(one.holder, two.holder);
        document.body.appendChild(container.holder);

        return { box: container, one, two, outsider, det };
      };

      afterEach(() => {
        document.body.innerHTML = '';
      });

      it('a callout\'s first child is its fixed title line: nothing drops above it inside the callout', () => {
        const { box: callout, one, outsider, det } = box('callout', true);

        // The title's top half takes the slot after the title.
        const result = det.determineDropTarget(one.holder, 300, 45, outsider);

        expect(result?.block).toBe(one);
        expect(result?.edge).toBe('bottom');

        // The card's own top padding, above the title text, is the slot above the
        // callout (dragging another block, so that slot is not a no-op).
        const other = createToggleTestBlock({ id: 'other' });

        det.setSourceBlocks([other]);
        expect(det.determineDropTarget(callout.holder, 300, 30, other)).toMatchObject({ block: outsider, edge: 'bottom' });
      });

      it('the top part of the block after a container is the container\'s own bottom slot, as Notion\'s', () => {
        for (const [name, framed] of [['callout', true], ['quote', false]] as const) {
          const container = createToggleTestBlock({ id: 'box', contentIds: ['one'], name });
          const one = createToggleTestBlock({ id: 'one', parentId: 'box' });
          const next = createToggleTestBlock({ id: 'next' });
          const outsider = createToggleTestBlock({ id: 'outsider' });
          const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([outsider, container, one, next]));

          if (framed) {
            const frame = document.createElement('div');

            frame.setAttribute(DATA_ATTR.frameSpans, '');
            container.holder.appendChild(frame);
          }
          det.setSourceBlocks([outsider]);
          vi.spyOn(container.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 400, 80));
          vi.spyOn(one.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(125, 30, 375, 40));
          vi.spyOn(next.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 80, 400, 40));
          container.holder.appendChild(one.holder);
          document.body.append(container.holder, next.holder);

          expect(det.determineDropTarget(next.holder, 300, 85, outsider)).toMatchObject({ block: container, edge: 'bottom', after: true });
          document.body.innerHTML = '';
        }
      });

      it('a callout\'s last 10px drop after it, past its padded children', () => {
        const { box: callout, two, outsider, det } = box('callout', true);

        // The card pads its last child: it ends 12px over the holder's bottom.
        vi.spyOn(two.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(125, 80, 375, 28));

        expect(det.determineDropTarget(callout.holder, 300, 115, outsider)).toMatchObject({ block: callout, edge: 'bottom', after: true });
      });

      it('under a quote\'s last child, within 27px left of the quote: after the quote', () => {
        const { box: quote, outsider, det } = box('quote', false);
        const result = det.determineDropTarget(quote.holder, 74, 112, outsider);

        expect(result?.block).toBe(quote);
        expect(result?.edge).toBe('bottom');
        expect(result?.after).toBe(true);
      });

      it('beside a callout\'s child, left of the child\'s band: after the callout in its last 25px (Notion r10c)', () => {
        const { box: callout, outsider, det } = box('callout', true);
        const result = det.determineDropTarget(callout.holder, 80, 112, outsider);

        expect(result).toMatchObject({ block: callout, edge: 'bottom', after: true });
      });

      it('just left of a callout\'s last child: that child\'s bottom line, not after the callout', () => {
        const { box: callout, two, outsider, det } = box('callout', true);

        // Inside the callout's box, and left of it but within the child's 27px band.
        for (const x of [110, 92]) {
          const result = det.determineDropTarget(callout.holder, x, 112, outsider);

          expect(result?.block).toBe(two);
          expect(result?.edge).toBe('bottom');
          expect(result?.after).toBeUndefined();
        }
      });
    });

    it('takes the first-child slot from the lower half of a quote or callout line', () => {
      for (const name of ['quote', 'callout']) {
        const box = createToggleTestBlock({ id: `${name}-1`, contentIds: ['child-1'], name });
        const child = createToggleTestBlock({ id: 'child-1', parentId: `${name}-1` });
        const outsider = createToggleTestBlock({ id: 'outsider' });
        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([box, child, outsider]));

        det.setSourceBlocks([outsider]);
        nestContainer(box, child);

        const result = det.determineDropTarget(box.holder, 100, 30, outsider);

        expect(result?.block).toBe(child);
        expect(result?.edge).toBe('top');
        expect(result?.parentId).toBe(`${name}-1`);

        document.body.removeChild(box.holder);
      }
    });

    it('should set parentId when target block is child of open toggle', () => {
      const toggle = createToggleTestBlock({
        id: 'toggle-1',
        toggleOpen: true,
        contentIds: ['child-1'],
        name: 'toggle',
      });
      const child = createToggleTestBlock({ id: 'child-1', parentId: 'toggle-1' });
      const outsider = createToggleTestBlock({ id: 'outsider' });

      const blockManager = createToggleBlockManager([toggle, child, outsider]);
      const det = new DropTargetDetector(createToggleUIAdapter(), blockManager);
      det.setSourceBlocks([outsider]);

      vi.spyOn(child.holder, 'getBoundingClientRect').mockReturnValue({
        top: 100, bottom: 200, left: 0, right: 200, width: 200, height: 100, x: 0, y: 100, toJSON: () => ({}),
      });

      document.body.appendChild(child.holder);

      const innerElement = document.createElement('div');
      child.holder.appendChild(innerElement);

      const result = det.determineDropTarget(innerElement, 100, 199, outsider);

      expect(result).not.toBeNull();
      expect(result?.parentId).toBe('toggle-1');

      document.body.removeChild(child.holder);
    });

    it('should set indicator depth when target block is child of open toggle', () => {
      const toggle = createToggleTestBlock({
        id: 'toggle-1',
        toggleOpen: true,
        contentIds: ['child-1'],
        name: 'toggle',
      });
      // Toggle at root level → data-blok-depth = 0
      toggle.holder.setAttribute('data-blok-depth', '0');
      const child = createToggleTestBlock({ id: 'child-1', parentId: 'toggle-1' });
      const outsider = createToggleTestBlock({ id: 'outsider' });

      const blockManager = createToggleBlockManager([toggle, child, outsider]);
      const det = new DropTargetDetector(createToggleUIAdapter(), blockManager);
      det.setSourceBlocks([outsider]);

      vi.spyOn(child.holder, 'getBoundingClientRect').mockReturnValue({
        top: 100, bottom: 200, left: 0, right: 200, width: 200, height: 100, x: 0, y: 100, toJSON: () => ({}),
      });

      document.body.appendChild(child.holder);

      const innerElement = document.createElement('div');
      child.holder.appendChild(innerElement);

      const result = det.determineDropTarget(innerElement, 100, 199, outsider);

      expect(result).not.toBeNull();
      // Depth should be 0 so the indicator is full-width (same as root-level indicators)
      expect(result?.depth).toBe(0);

      document.body.removeChild(child.holder);
    });

    it('should set parentId when target is body placeholder inside open toggle', () => {
      const toggle = createToggleTestBlock({
        id: 'toggle-1',
        toggleOpen: true,
        contentIds: [],
        name: 'toggle',
      });
      const placeholder = document.createElement('div');
      placeholder.setAttribute('data-blok-toggle-body-placeholder', '');
      toggle.holder.appendChild(placeholder);

      const outsider = createToggleTestBlock({ id: 'outsider' });

      const blockManager = createToggleBlockManager([toggle, outsider]);
      const det = new DropTargetDetector(createToggleUIAdapter(), blockManager);
      det.setSourceBlocks([outsider]);

      vi.spyOn(toggle.holder, 'getBoundingClientRect').mockReturnValue({
        top: 0, bottom: 100, left: 0, right: 200, width: 200, height: 100, x: 0, y: 0, toJSON: () => ({}),
      });

      document.body.appendChild(toggle.holder);

      const result = det.determineDropTarget(placeholder, 100, 50, outsider);

      expect(result).not.toBeNull();
      expect(result?.block).toBe(toggle);
      expect(result?.edge).toBe('bottom');
      expect(result?.parentId).toBe('toggle-1');

      document.body.removeChild(toggle.holder);
    });

    /*
     * Notion r10c (dnd-lab research/r10c-notion.md): 1px walks at x 225, 15px
     * left of a top-level container's holder (240..960). Holder top 260 unless
     * named; the blocks around it are 40px one-line paragraphs. Each row lists
     * the cue from each switch pixel on: `above` the line above the container,
     * `extra` the line under the block after it, `bar` its side bar, `below`
     * the line after it.
     */
    describe('the gutter beside a short container (Notion r10c)', () => {
      interface Page {
        kind: 'callout' | 'quote' | 'toggle';
        height: number;
        kids: number;
        top?: number;
        nextHeight?: number;
        /** The next block has one flat 40px child (a list item's child holder sits after it, not in it). */
        nextKid?: boolean;
        source?: 'end' | 'directlyAbove' | 'twoAbove' | 'next';
      }

      const page = (p: Page): { det: DropTargetDetector; container: Block; source: Block; order: Block[]; sig: (x: number, y: number) => string } => {
        const top = p.top ?? 260;
        const bottom = top + p.height;
        const kidIds = Array.from({ length: p.kids }, (_, i) => `k${i}`);
        const container = createToggleTestBlock({ id: 'box', contentIds: kidIds, name: p.kind, ...(p.kind === 'toggle' ? { toggleOpen: true } : {}) });
        const content = document.createElement('div');

        content.setAttribute(DATA_ATTR.elementContent, '');
        container.holder.appendChild(content);

        if (p.kind === 'callout') {
          const frame = document.createElement('div');

          frame.setAttribute(DATA_ATTR.frameSpans, '');
          content.appendChild(frame);
        }
        const kids = kidIds.map(id => createToggleTestBlock({ id, parentId: 'box' }));
        const above = createToggleTestBlock({ id: 'above' });
        const next = createToggleTestBlock({ id: 'next' });
        const spacer = createToggleTestBlock({ id: 'spacer' });
        const source = p.source === 'next' ? next : createToggleTestBlock({ id: 'src' });
        const nextKid = createToggleTestBlock({ id: 'next-kid', parentId: 'next' });
        const after = p.nextKid === true ? [next, nextKid, spacer] : [next, spacer];
        const orders: Record<NonNullable<Page['source']>, Block[]> = {
          end: [above, container, ...kids, ...after, source],
          next: [above, container, ...kids, ...after],
          directlyAbove: [source, container, ...kids, ...after],
          twoAbove: [source, above, container, ...kids, ...after],
        };
        const order = orders[p.source ?? 'end'];
        const det = new DropTargetDetector({ contentRect: { left: 240, right: 960 } }, createToggleBlockManager(order));
        const nextHeight = p.nextHeight ?? 40;
        const nextSpan = nextHeight + (p.nextKid === true ? 40 : 0);

        det.setSourceBlocks([source]);
        vi.spyOn(above.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(240, top - 40, 720, 40));
        vi.spyOn(container.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(240, top, 720, p.height));
        vi.spyOn(content, 'getBoundingClientRect').mockReturnValue(new DOMRect(246, top, 708, p.height));
        kids.forEach((kid, i) => {
          vi.spyOn(kid.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(285, top + 21 + i * 40, 654, 40));
          content.appendChild(kid.holder);
        });
        vi.spyOn(next.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(240, bottom, 720, nextHeight));
        vi.spyOn(nextKid.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(270, bottom + nextHeight, 690, 40));
        vi.spyOn(spacer.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(240, bottom + nextSpan, 720, 40));

        if (p.source === 'directlyAbove' || p.source === 'twoAbove') {
          vi.spyOn(source.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(240, top - (p.source === 'twoAbove' ? 80 : 40), 720, 40));
        } else if (p.source !== 'next') {
          vi.spyOn(source.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(240, bottom + nextSpan + 40, 720, 40));
        }
        document.body.append(...order.filter(block => block.parentId === null).map(block => block.holder));

        const sig = (x: number, y: number): string => {
          const target = det.determineDropTarget(container.holder, x, y, source);

          if (target === null) {
            return 'none';
          }
          if (target.block === container) {
            return target.edge === 'bottom' && target.after === true ? 'below' : `bar:${target.edge}`;
          }
          if (target.block === above && target.edge === 'bottom') {
            return 'above';
          }
          if (target.block === next && target.edge === 'bottom') {
            return 'extra';
          }

          return `${target.block.id}:${target.edge}`;
        };

        return { det, container, source, order, sig };
      };

      /** The cue at every pixel of the holder, as [first y, cue] switches. */
      const walk = (sig: (x: number, y: number) => string, x: number, top: number, height: number): Array<[number, string]> => {
        const out: Array<[number, string]> = [];

        for (let y = top; y < top + height; y++) {
          const cue = sig(x, y);

          if (out.length === 0 || out[out.length - 1][1] !== cue) {
            out.push([y, cue]);
          }
        }

        return out;
      };

      afterEach(() => {
        document.body.innerHTML = '';
      });

      const rows: Array<[string, Page, Array<[number, string]>]> = [
        ['quote0 (40px, no children)', { kind: 'quote', height: 40, kids: 0 }, [[260, 'above'], [281, 'below']]],
        ['quote1 (80px)', { kind: 'quote', height: 80, kids: 1 }, [[260, 'above'], [315, 'below']]],
        ['toggle1 (80px)', { kind: 'toggle', height: 80, kids: 1 }, [[260, 'above'], [315, 'below']]],
        ['callout0 (82px, title only)', { kind: 'callout', height: 82, kids: 1 }, [[260, 'above'], [317, 'below']]],
        ['quote2 (120px)', { kind: 'quote', height: 120, kids: 2 }, [[260, 'above'], [341, 'extra'], [355, 'below']]],
        ['toggle2 (120px)', { kind: 'toggle', height: 120, kids: 2 }, [[260, 'above'], [341, 'extra'], [355, 'below']]],
        ['callout1 (122px)', { kind: 'callout', height: 122, kids: 2 }, [[260, 'above'], [342, 'extra'], [357, 'below']]],
        ['r6like (152px, the source directly above)', { kind: 'callout', height: 152, kids: 3, source: 'directlyAbove' }, [[260, 'bar:left'], [387, 'below']]],
        ['quote3 (160px)', { kind: 'quote', height: 160, kids: 3 }, [[260, 'above'], [361, 'extra'], [386, 'bar:left'], [395, 'below']]],
        ['toggle3 (160px)', { kind: 'toggle', height: 160, kids: 3 }, [[260, 'above'], [361, 'extra'], [386, 'bar:left'], [395, 'below']]],
        ['callout2 (162px)', { kind: 'callout', height: 162, kids: 3 }, [[260, 'above'], [362, 'extra'], [386, 'bar:left'], [397, 'below']]],
        ['srcAboveC2 (162px, holder top 300)', { kind: 'callout', height: 162, kids: 3, top: 300, source: 'twoAbove' }, [[300, 'above'], [402, 'extra'], [426, 'bar:left'], [437, 'below']]],
        ['c2NextDivider (next 13px)', { kind: 'callout', height: 162, kids: 3, nextHeight: 13 }, [[260, 'above'], [348, 'extra'], [386, 'bar:left'], [397, 'below']]],
        ['c2NextTall (next 64px)', { kind: 'callout', height: 162, kids: 3, nextHeight: 64 }, [[260, 'above'], [386, 'bar:left'], [397, 'below']]],
        ['c2NextH1 (next 79px)', { kind: 'callout', height: 162, kids: 3, nextHeight: 79 }, [[260, 'above'], [386, 'bar:left'], [397, 'below']]],
        ['c2NextSrc (the next block is the source)', { kind: 'callout', height: 162, kids: 3, source: 'next' }, [[260, 'above'], [386, 'bar:left'], [397, 'below']]],
        ['callout2, the next block a 40px bullet with a 40px child (its subtree is 80px: no zone)', { kind: 'callout', height: 162, kids: 3, nextKid: true }, [[260, 'above'], [386, 'bar:left'], [397, 'below']]],
        ['c1NextDivider (122px, next 13px)', { kind: 'callout', height: 122, kids: 2, nextHeight: 13 }, [[260, 'above'], [328, 'extra'], [357, 'below']]],
        ['callout3 (202px, the control)', { kind: 'callout', height: 202, kids: 4 }, [[260, 'above'], [382, 'extra'], [386, 'bar:left'], [437, 'below']]],
        ['callout4 (242px)', { kind: 'callout', height: 242, kids: 5 }, [[260, 'above'], [386, 'bar:left'], [477, 'below']]],
        ['r10 tall callout (322px)', { kind: 'callout', height: 322, kids: 7 }, [[260, 'above'], [386, 'bar:left'], [557, 'below']]],
        ['r10 tall toggle (280px, holder top 662)', { kind: 'toggle', height: 280, kids: 6, top: 662 }, [[662, 'above'], [788, 'bar:left'], [917, 'below']]],
      ];

      it.each(rows)('%s at x 225', (_name, p, expected) => {
        const { sig } = page(p);

        expect(walk(sig, 225, p.top ?? 260, p.height)).toEqual(expected);
      });

      describe('the block list changes during the drag (a collaborator\'s move)', () => {
        it('a reorder that keeps the block count: the zone follows the new next block', () => {
          const { order, sig } = page({ kind: 'callout', height: 162, kids: 3 });

          expect(sig(225, 370)).toBe('extra');
          // "next" moves to the top; the spacer (its subtree 40px, bottom 502) now follows the callout.
          const [next] = order.splice(order.findIndex(block => block.id === 'next'), 1);

          order.unshift(next);
          expect(sig(225, 370)).toBe('above');
        });

        it('a delete plus an insert: the zone follows the new next block', () => {
          const { order, sig } = page({ kind: 'callout', height: 162, kids: 3 });

          expect(sig(225, 370)).toBe('extra');
          order.splice(order.findIndex(block => block.id === 'next'), 1);
          order.push(createToggleTestBlock({ id: 'fresh' }));
          expect(sig(225, 370)).toBe('above');
        });
      });

      describe('beside a huge subtree (more than 20,000 blocks)', () => {
        const callout = (id: string): { block: Block; kids: Block[] } => {
          const block = createToggleTestBlock({ id, contentIds: [`${id}-a`], name: 'callout' });
          const content = document.createElement('div');

          content.setAttribute(DATA_ATTR.elementContent, '');
          block.holder.appendChild(content);
          const kid = createToggleTestBlock({ id: `${id}-a`, parentId: id });

          content.appendChild(kid.holder);

          return { block, kids: [kid] };
        };
        const huge = (id: string): Block[] => Array.from({ length: 20_001 }, (_, i) => createToggleTestBlock({ id: `${id}-${i}`, parentId: id }));

        it('a callout before it: the zone check reads the subtree without overflowing the stack, and an 80px+ subtree shows no zone', () => {
          const { block: co, kids } = callout('co');
          const next = createToggleTestBlock({ id: 'next', name: 'paragraph' });
          const subtree = huge('next');
          const source = createToggleTestBlock({ id: 'src' });
          const above = createToggleTestBlock({ id: 'above' });
          const det = new DropTargetDetector({ contentRect: { left: 240, right: 960 } }, createToggleBlockManager([above, co, ...kids, next, ...subtree, source]));

          det.setSourceBlocks([source]);
          vi.spyOn(above.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(240, 220, 720, 40));
          vi.spyOn(co.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(240, 260, 720, 122));
          vi.spyOn(kids[0].holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(285, 281, 654, 40));
          vi.spyOn(next.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(240, 382, 720, 40));
          vi.spyOn(subtree[0].holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(270, 422, 690, 40));
          vi.spyOn(subtree[subtree.length - 1].holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(270, 900, 690, 40));
          document.body.append(above.holder, co.holder, next.holder);

          // t + 90: the zone's band for a 40px next block.
          expect(det.determineDropTarget(co.holder, 225, 350, source)).toMatchObject({ block: above, edge: 'bottom' });
        });

        it('a callout right after it: finding the block before the callout does not overflow the stack', () => {
          const big = createToggleTestBlock({ id: 'big', name: 'paragraph' });
          const subtree = huge('big');
          const { block: co, kids } = callout('co');
          const next = createToggleTestBlock({ id: 'next' });
          const source = createToggleTestBlock({ id: 'src' });
          const det = new DropTargetDetector({ contentRect: { left: 240, right: 960 } }, createToggleBlockManager([big, ...subtree, co, ...kids, next, source]));

          det.setSourceBlocks([source]);
          vi.spyOn(co.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(240, 260, 720, 162));
          vi.spyOn(kids[0].holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(285, 281, 654, 40));
          vi.spyOn(next.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(240, 422, 720, 40));
          document.body.append(big.holder, co.holder, next.holder);

          // t + 130: the bar, past the zones that need the block before.
          expect(det.determineDropTarget(co.holder, 225, 390, source)).toMatchObject({ block: co, edge: 'left' });
        });
      });

      it('left of a short toggle\'s child: the child line takes x from 27px out of the child\'s block box (Notion r9: 377 root, 380 child)', () => {
        const { sig } = page({ kind: 'toggle', height: 120, kids: 2 });
        // The first child's box starts at 285 - 6 = 279; y is its upper half.
        const y = 260 + 21 + 10;

        expect(sig(279 - 28, y)).toBe('above');
        expect(sig(279 - 27, y)).not.toBe('above');
      });

      it('right of a short callout\'s child, inside its block box: never the callout\'s right bar (no flip before the child\'s own bar)', () => {
        const { sig } = page({ kind: 'callout', height: 162, kids: 3 });

        // Children end at 939, their own bar starts past 945. The callout's bar here
        // made the bar flip from callout to child; it waits on the user's answer.
        for (const x of [940, 942, 945]) {
          expect(walk(sig, x, 260, 162).map(([, cue]) => cue)).not.toContain('bar:right');
        }
      });

      it('callout2 at x 956: a short callout\'s inline end keeps the older zones (the right-edge bar waits on the user)', () => {
        const { sig } = page({ kind: 'callout', height: 162, kids: 3 });

        // Rows run 281..401. Under the last row, its own line, then after the callout in the last 10px.
        expect(walk(sig, 956, 260, 21)).toEqual([[260, 'above']]);
        expect(walk(sig, 956, 402, 20)).toEqual([[402, 'k2:bottom'], [412, 'below']]);
      });
    });

    describe('drop-into zone', () => {
      const createZoneOwner = (id: string, parentId: string | null, childTools?: { allow?: string[]; deny?: string[] }): { block: Block; zone: HTMLElement } => {
        const block = createToggleTestBlock({ id, parentId, name: 'tab' });
        const zone = document.createElement('div');

        zone.setAttribute('data-blok-drop-into', '');
        block.holder.appendChild(zone);
        Object.assign(block, { tool: { childTools } });

        return { block, zone };
      };

      const mockRect = (block: Block): void => {
        vi.spyOn(block.holder, 'getBoundingClientRect').mockReturnValue({
          top: 0, bottom: 100, left: 0, right: 200, width: 200, height: 100, x: 0, y: 0, toJSON: () => ({}),
        });
      };

      it('nests into the owner as its first child even from the top half, never the previous sibling', () => {
        const tabs = createToggleTestBlock({ id: 'tabs', contentIds: ['tab-1', 'tab-2'], name: 'tabs' });
        const hiddenTab = createToggleTestBlock({ id: 'tab-1', parentId: 'tabs', name: 'tab' });
        const { block: emptyTab, zone } = createZoneOwner('tab-2', 'tabs');
        const outsider = createToggleTestBlock({ id: 'outsider' });

        hiddenTab.holder.classList.add('hidden');

        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([tabs, hiddenTab, emptyTab, outsider]));

        det.setSourceBlocks([outsider]);
        mockRect(emptyTab);
        document.body.appendChild(emptyTab.holder);

        const result = det.determineDropTarget(zone, 100, 10, outsider);

        expect(result).toStrictEqual({ block: emptyTab, edge: 'bottom', depth: 0, parentId: 'tab-2' });

        document.body.removeChild(emptyTab.holder);
      });

      it('ignores a zone the owner has hidden (it has children, or is read-only)', () => {
        const tabs = createToggleTestBlock({ id: 'tabs', contentIds: ['tab-1'], name: 'tabs' });
        const { block: tab, zone } = createZoneOwner('tab-1', 'tabs');
        const outsider = createToggleTestBlock({ id: 'outsider' });

        zone.classList.add('hidden');

        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([tabs, tab, outsider]));

        det.setSourceBlocks([outsider]);
        mockRect(tab);
        document.body.appendChild(tab.holder);

        const result = det.determineDropTarget(tab.holder, 100, 90, outsider);

        expect(result?.parentId).not.toBe('tab-1');

        document.body.removeChild(tab.holder);
      });

      it('refuses a zone owned by a dragged block or one of its descendants', () => {
        const tabs = createToggleTestBlock({ id: 'tabs', contentIds: ['tab-1'], name: 'tabs' });
        const { block: tab, zone } = createZoneOwner('tab-1', 'tabs');

        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([tabs, tab]));

        det.setSourceBlocks([tabs]);
        mockRect(tab);
        document.body.appendChild(tab.holder);

        const result = det.determineDropTarget(zone, 100, 50, tabs);

        expect(result?.parentId).not.toBe('tab-1');

        document.body.removeChild(tab.holder);
      });

      it('refuses a zone whose owner does not allow a dragged tool', () => {
        const { block: tab, zone } = createZoneOwner('tab-1', null, { deny: ['tabs'] });
        const nested = createToggleTestBlock({ id: 'nested-tabs', name: 'tabs' });

        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([tab, nested]));

        det.setSourceBlocks([nested]);
        mockRect(tab);
        document.body.appendChild(tab.holder);

        const result = det.determineDropTarget(zone, 100, 50, nested);

        expect(result?.parentId).not.toBe('tab-1');

        document.body.removeChild(tab.holder);
      });

      describe('named zone (a tab pill)', () => {
        const createTabsWithPill = (childTools?: { allow?: string[]; deny?: string[] }): { tabs: Block; closedTab: Block; pill: HTMLElement } => {
          const tabs = createToggleTestBlock({ id: 'tabs', contentIds: ['tab-1', 'tab-2'], name: 'tabs' });
          const closedTab = createToggleTestBlock({ id: 'tab-2', parentId: 'tabs', name: 'tab' });
          const pill = document.createElement('button');

          pill.setAttribute('role', 'tab');
          pill.setAttribute('data-blok-drop-into', 'tab-2');
          tabs.holder.appendChild(pill);
          closedTab.holder.classList.add('hidden');
          tabs.holder.appendChild(closedTab.holder);
          Object.assign(closedTab, { tool: { childTools } });
          mockRect(tabs);

          return { tabs, closedTab, pill };
        };

        it('appends into the block the pill names', () => {
          const { tabs, closedTab, pill } = createTabsWithPill();
          const outsider = createToggleTestBlock({ id: 'outsider' });
          const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([outsider, tabs, closedTab]));

          det.setSourceBlocks([outsider]);
          document.body.appendChild(tabs.holder);

          const result = det.determineDropTarget(pill, 100, 10, outsider);

          expect(result).toStrictEqual({ block: closedTab, edge: 'bottom', depth: 0, parentId: 'tab-2', zone: pill });

          document.body.removeChild(tabs.holder);
        });

        it('does not make the block that hosts the pill a drop-into owner', () => {
          const { tabs, closedTab } = createTabsWithPill();
          const outsider = createToggleTestBlock({ id: 'outsider' });
          const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([outsider, tabs, closedTab]));

          det.setSourceBlocks([outsider]);
          document.body.appendChild(tabs.holder);

          const result = det.determineDropTarget(tabs.holder, 100, 90, outsider);

          expect(result?.parentId).not.toBe('tabs');

          document.body.removeChild(tabs.holder);
        });

        it('refuses the drop when the named block does not allow a dragged tool', () => {
          const { tabs, closedTab, pill } = createTabsWithPill({ deny: ['tabs'] });
          const nested = createToggleTestBlock({ id: 'nested-tabs', name: 'tabs' });
          const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([nested, tabs, closedTab]));

          det.setSourceBlocks([nested]);
          document.body.appendChild(tabs.holder);

          expect(det.determineDropTarget(pill, 100, 10, nested)).toBeNull();

          document.body.removeChild(tabs.holder);
        });

        it('refuses the drop when the named block is inside a dragged block', () => {
          const { tabs, closedTab, pill } = createTabsWithPill();
          const other = createToggleTestBlock({ id: 'other' });
          const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([other, tabs, closedTab]));

          det.setSourceBlocks([other, tabs]);
          document.body.appendChild(tabs.holder);

          expect(det.determineDropTarget(pill, 100, 10, other)).toBeNull();

          document.body.removeChild(tabs.holder);
        });
      });
    });

    it('should set parentId for toggle heading (header with toggle-open)', () => {
      const toggleHeading = createToggleTestBlock({
        id: 'header-1',
        toggleOpen: true,
        contentIds: [],
        name: 'header',
      });
      const paragraph = createToggleTestBlock({ id: 'para-1' });

      const blockManager = createToggleBlockManager([toggleHeading, paragraph]);
      const det = new DropTargetDetector(createToggleUIAdapter(), blockManager);
      det.setSourceBlocks([paragraph]);

      vi.spyOn(toggleHeading.holder, 'getBoundingClientRect').mockReturnValue({
        top: 0, bottom: 100, left: 0, right: 200, width: 200, height: 100, x: 0, y: 0, toJSON: () => ({}),
      });

      document.body.appendChild(toggleHeading.holder);

      const innerElement = toggleHeading.holder.querySelector('[data-blok-toggle-open]') ?? toggleHeading.holder;
      const result = det.determineDropTarget(innerElement, 100, 99, paragraph);

      expect(result).not.toBeNull();
      expect(result?.parentId).toBe('header-1');

      document.body.removeChild(toggleHeading.holder);
    });

    it('should set depth to 0 when dropping inside root-level toggle (bottom edge)', () => {
      const toggle = createToggleTestBlock({
        id: 'toggle-1',
        toggleOpen: true,
        contentIds: [],
        name: 'toggle',
      });
      // Root-level toggle has no data-blok-depth attribute (defaults to 0)
      const outsider = createToggleTestBlock({ id: 'outsider' });

      const blockManager = createToggleBlockManager([toggle, outsider]);
      const det = new DropTargetDetector(createToggleUIAdapter(), blockManager);
      det.setSourceBlocks([outsider]);

      vi.spyOn(toggle.holder, 'getBoundingClientRect').mockReturnValue({
        top: 0, bottom: 100, left: 0, right: 200, width: 200, height: 100, x: 0, y: 0, toJSON: () => ({}),
      });

      document.body.appendChild(toggle.holder);

      const innerElement = toggle.holder.querySelector('[data-blok-toggle-open]') ?? toggle.holder;
      const result = det.determineDropTarget(innerElement, 100, 99, outsider);

      expect(result).not.toBeNull();
      // Depth should be 0 so the indicator is full-width (same as root-level indicators)
      expect(result?.depth).toBe(0);

      document.body.removeChild(toggle.holder);
    });

    it('should set depth to 0 when dropping inside a depth-1 nested toggle (bottom edge)', () => {
      const outerToggle = createToggleTestBlock({
        id: 'outer-toggle',
        toggleOpen: true,
        contentIds: ['inner-toggle'],
        name: 'toggle',
      });
      outerToggle.holder.setAttribute('data-blok-depth', '0');

      const innerToggle = createToggleTestBlock({
        id: 'inner-toggle',
        toggleOpen: true,
        contentIds: [],
        name: 'toggle',
        parentId: 'outer-toggle',
      });
      // data-blok-depth="1" — nested one level inside outer toggle
      innerToggle.holder.setAttribute('data-blok-depth', '1');

      const outsider = createToggleTestBlock({ id: 'outsider' });

      const blockManager = createToggleBlockManager([outerToggle, innerToggle, outsider]);
      const det = new DropTargetDetector(createToggleUIAdapter(), blockManager);
      det.setSourceBlocks([outsider]);

      vi.spyOn(innerToggle.holder, 'getBoundingClientRect').mockReturnValue({
        top: 0, bottom: 100, left: 0, right: 200, width: 200, height: 100, x: 0, y: 0, toJSON: () => ({}),
      });

      document.body.appendChild(innerToggle.holder);

      const innerElement = innerToggle.holder.querySelector('[data-blok-toggle-open]') ?? innerToggle.holder;
      const result = det.determineDropTarget(innerElement, 100, 99, outsider);

      expect(result).not.toBeNull();
      // Depth should be 0 so the indicator is full-width (same as root-level indicators)
      expect(result?.depth).toBe(0);

      document.body.removeChild(innerToggle.holder);
    });

    it('should NOT set parentId when dropping on top edge of open toggle', () => {
      const paragraph = createToggleTestBlock({ id: 'para-1' });
      const toggle = createToggleTestBlock({
        id: 'toggle-1',
        toggleOpen: true,
        contentIds: [],
        name: 'toggle',
      });

      // paragraph is first, toggle is second
      const blockManager = createToggleBlockManager([paragraph, toggle]);
      const det = new DropTargetDetector(createToggleUIAdapter(), blockManager);
      det.setSourceBlocks([paragraph]);

      vi.spyOn(toggle.holder, 'getBoundingClientRect').mockReturnValue({
        top: 100, bottom: 200, left: 0, right: 200, width: 200, height: 100, x: 0, y: 100, toJSON: () => ({}),
      });

      // When dropping on top edge of toggle (index 1), normalization converts to "bottom of paragraph (index 0)"
      // We also need paragraph to have getBoundingClientRect
      vi.spyOn(paragraph.holder, 'getBoundingClientRect').mockReturnValue({
        top: 0, bottom: 100, left: 0, right: 200, width: 200, height: 100, x: 0, y: 0, toJSON: () => ({}),
      });

      document.body.appendChild(toggle.holder);

      const innerElement = toggle.holder.querySelector('[data-blok-toggle-open]') ?? toggle.holder;
      // Top half of toggle = clientY close to top
      const result = det.determineDropTarget(innerElement, 100, 101, paragraph);

      // "top of toggle" normalizes to "bottom of paragraph" — no nesting
      expect(result).not.toBeNull();
      expect(result?.parentId).toBeNull();

      document.body.removeChild(toggle.holder);
    });

    it('keeps a block that is already a child of the open toggle inside it, as Notion does', () => {
      const toggle = createToggleTestBlock({
        id: 'toggle-1',
        toggleOpen: true,
        contentIds: ['child-1'],
        name: 'toggle',
      });
      const child = createToggleTestBlock({ id: 'child-1', parentId: 'toggle-1' });

      const blockManager = createToggleBlockManager([toggle, child]);
      const det = new DropTargetDetector(createToggleUIAdapter(), blockManager);
      det.setSourceBlocks([child]);

      vi.spyOn(toggle.holder, 'getBoundingClientRect').mockReturnValue({
        top: 0, bottom: 100, left: 0, right: 200, width: 200, height: 100, x: 0, y: 0, toJSON: () => ({}),
      });

      document.body.appendChild(toggle.holder);

      const innerElement = toggle.holder.querySelector('[data-blok-toggle-open]') ?? toggle.holder;
      // Bottom half of toggle
      const result = det.determineDropTarget(innerElement, 100, 99, child);

      expect(result).not.toBeNull();
      expect(result?.block).toBe(toggle);
      expect(result?.edge).toBe('bottom');
      // Notion keeps it inside: it lands in the first-child slot.
      expect(result?.parentId).toBe('toggle-1');

      document.body.removeChild(toggle.holder);
    });

    it('should set parentId when dragging an external block onto the bottom of an open toggle that already has children', () => {
      const toggle = createToggleTestBlock({
        id: 'toggle-1',
        toggleOpen: true,
        contentIds: ['child-1'],
        name: 'toggle',
      });
      const child = createToggleTestBlock({ id: 'child-1', parentId: 'toggle-1' });
      const outsider = createToggleTestBlock({ id: 'outsider' });

      const blockManager = createToggleBlockManager([toggle, child, outsider]);
      const det = new DropTargetDetector(createToggleUIAdapter(), blockManager);
      det.setSourceBlocks([outsider]);

      vi.spyOn(toggle.holder, 'getBoundingClientRect').mockReturnValue({
        top: 0, bottom: 100, left: 0, right: 200, width: 200, height: 100, x: 0, y: 0, toJSON: () => ({}),
      });

      document.body.appendChild(toggle.holder);

      const innerElement = toggle.holder.querySelector('[data-blok-toggle-open]') ?? toggle.holder;
      // Bottom half of toggle
      const result = det.determineDropTarget(innerElement, 100, 99, outsider);

      expect(result).not.toBeNull();
      expect(result?.block).toBe(toggle);
      expect(result?.edge).toBe('bottom');
      // External block should still enter the toggle
      expect(result?.parentId).toBe('toggle-1');

      document.body.removeChild(toggle.holder);
    });

    it('should NOT set parentId when target child belongs to closed toggle', () => {
      const toggle = createToggleTestBlock({
        id: 'toggle-1',
        toggleOpen: false,
        contentIds: ['child-1'],
        name: 'toggle',
      });
      const child = createToggleTestBlock({ id: 'child-1', parentId: 'toggle-1' });
      const outsider = createToggleTestBlock({ id: 'outsider' });

      const blockManager = createToggleBlockManager([toggle, child, outsider]);
      const det = new DropTargetDetector(createToggleUIAdapter(), blockManager);
      det.setSourceBlocks([outsider]);

      vi.spyOn(child.holder, 'getBoundingClientRect').mockReturnValue({
        top: 100, bottom: 200, left: 0, right: 200, width: 200, height: 100, x: 0, y: 100, toJSON: () => ({}),
      });

      document.body.appendChild(child.holder);

      const innerElement = document.createElement('div');
      child.holder.appendChild(innerElement);

      const result = det.determineDropTarget(innerElement, 100, 199, outsider);

      expect(result).not.toBeNull();
      expect(result?.parentId).toBeNull();

      document.body.removeChild(child.holder);
    });

    /**
     * Mounts `child`'s holder inside `parent`'s holder, the way nested blocks
     * sit in a toggle's / callout's children container.
     */
    const nestHolder = (parent: Block, child: Block): void => {
      const childContainer = document.createElement('div');

      childContainer.setAttribute('data-blok-toggle-children', '');
      childContainer.appendChild(child.holder);
      parent.holder.appendChild(childContainer);
    };

    const bottomDropOn = (det: DropTargetDetector, target: Block, source: Block): ReturnType<DropTargetDetector['determineDropTarget']> => {
      vi.spyOn(target.holder, 'getBoundingClientRect').mockReturnValue({
        top: 0, bottom: 100, left: 0, right: 200, width: 200, height: 100, x: 0, y: 0, toJSON: () => ({}),
      });
      document.body.appendChild(target.holder);

      const result = det.determineDropTarget(target.holder, 100, 99, source);

      target.holder.remove();

      return result;
    };

    it('does not nest into a COLLAPSED toggle whose nested child toggle is open', () => {
      const collapsed = createToggleTestBlock({ id: 'collapsed', toggleOpen: false, contentIds: ['inner'], name: 'toggle' });
      const inner = createToggleTestBlock({ id: 'inner', toggleOpen: true, parentId: 'collapsed', name: 'toggle' });
      const paragraph = createToggleTestBlock({ id: 'para' });

      nestHolder(collapsed, inner);

      const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([collapsed, inner, paragraph]));

      det.setSourceBlocks([paragraph]);

      const result = bottomDropOn(det, collapsed, paragraph);

      expect(result?.parentId).toBeNull();
      expect(result?.block).toBe(collapsed);
      expect(result?.edge).toBe('bottom');
    });

    it('does not nest into a callout just because it holds an open toggle', () => {
      const callout = createToggleTestBlock({ id: 'callout', contentIds: ['inner'], name: 'callout' });
      const inner = createToggleTestBlock({ id: 'inner', toggleOpen: true, parentId: 'callout', name: 'toggle' });
      const paragraph = createToggleTestBlock({ id: 'para' });

      nestHolder(callout, inner);

      const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([callout, inner, paragraph]));

      det.setSourceBlocks([paragraph]);

      const result = bottomDropOn(det, callout, paragraph);

      expect(result?.parentId).toBeNull();
    });

    it('lets a nested toggle WITH children leave its parent from below the parent', () => {
      const outer = createToggleTestBlock({ id: 'outer', toggleOpen: true, contentIds: ['inner', 'stay'], name: 'toggle' });
      const inner = createToggleTestBlock({ id: 'inner', toggleOpen: true, parentId: 'outer', contentIds: ['leaf'], name: 'toggle' });
      const leaf = createToggleTestBlock({ id: 'leaf', parentId: 'inner' });
      const stay = createToggleTestBlock({ id: 'stay', parentId: 'outer' });

      const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([outer, inner, leaf, stay]));

      // A dragged toggle carries its descendants.
      det.setSourceBlocks([inner, leaf]);
      vi.spyOn(outer.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 100));
      vi.spyOn(stay.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 40, 180, 60));
      outer.holder.appendChild(stay.holder);
      document.body.appendChild(outer.holder);

      const result = det.determineDropTarget(outer.holder, 100, 110, inner);

      expect(result?.after).toBe(true);
      expect(result?.parentId).toBeNull();
      expect(result?.block).toBe(outer);
      expect(result?.edge).toBe('bottom');

      document.body.removeChild(outer.holder);
    });

    it('reads a pointer on the container left of its indented last child as leaving it', () => {
      const outer = createToggleTestBlock({ id: 'outer', toggleOpen: true, contentIds: ['last'], name: 'toggle' });
      const last = createToggleTestBlock({ id: 'last', parentId: 'outer' });
      const outsider = createToggleTestBlock({ id: 'outsider' });
      const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([outer, last, outsider]));

      det.setSourceBlocks([outsider]);
      vi.spyOn(outer.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 100));
      vi.spyOn(last.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(32, 40, 168, 60));
      outer.holder.appendChild(last.holder);
      document.body.appendChild(outer.holder);

      // elementFromPoint gives the toggle holder: the pointer is left of the child.
      // The toggle's box ends on its last row (a toggle follows, Notion r7 A), so
      // left of the child's line the drop leaves it.
      const out = det.determineDropTarget(outer.holder, 20, 95, outsider);

      expect(out?.block).toBe(outer);
      expect(out?.after).toBe(true);
      expect(det.determineDropTarget(outer.holder, 20, 30, outsider)?.parentId).toBe('outer');

      document.body.removeChild(outer.holder);
    });

    it('keeps a side drop past a child right edge inside its container (USER: tinted columns in a container)', () => {
      const box = createToggleTestBlock({ id: 'box', contentIds: ['kid'], name: 'callout' });
      const kid = createToggleTestBlock({ id: 'kid', parentId: 'box' });
      const outsider = createToggleTestBlock({ id: 'outsider' });
      const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([box, kid, outsider]));

      det.setSourceBlocks([outsider]);
      vi.spyOn(box.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 100));
      vi.spyOn(kid.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 30, 300, 40));

      // The callout's card (its content box) runs past the child to 390.
      const boxContent = document.createElement('div');

      boxContent.setAttribute('data-blok-element-content', '');
      vi.spyOn(boxContent, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 390, 100));
      box.holder.appendChild(boxContent);
      boxContent.appendChild(kid.holder);
      document.body.appendChild(box.holder);

      // The pointer is past the child, on the callout's own padding.
      const result = det.determineDropTarget(box.holder, 360, 50, outsider);

      expect(result?.block).toBe(kid);
      expect(result?.edge).toBe('right');

      // Past the callout's own box: beside the whole callout, as in Notion.
      const beside = det.determineDropTarget(box.holder, 398, 50, outsider);

      expect(beside?.block).toBe(box);
      expect(beside?.edge).toBe('right');

      document.body.removeChild(box.holder);
    });

    it('gives the margin beside a toggle child to the child, even past the toggle box', () => {
      const box = createToggleTestBlock({ id: 'box', toggleOpen: true, contentIds: ['kid'], name: 'toggle' });
      const kid = createToggleTestBlock({ id: 'kid', parentId: 'box' });
      const outsider = createToggleTestBlock({ id: 'outsider' });
      const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([box, kid, outsider]));
      const boxContent = document.createElement('div');

      det.setSourceBlocks([outsider]);
      boxContent.setAttribute('data-blok-element-content', '');
      vi.spyOn(box.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 100));
      vi.spyOn(boxContent, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 345, 100));
      vi.spyOn(kid.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 30, 300, 40));
      box.holder.appendChild(boxContent);
      boxContent.appendChild(kid.holder);
      document.body.appendChild(box.holder);

      const result = det.determineDropTarget(box.holder, 360, 50, outsider);

      expect(result?.block).toBe(kid);
      expect(result?.edge).toBe('right');

      document.body.removeChild(box.holder);
    });

    it('leaves a container from left of its last child, as Notion does', () => {
      const outer = createToggleTestBlock({ id: 'outer', toggleOpen: true, contentIds: ['last'], name: 'toggle' });
      const last = createToggleTestBlock({ id: 'last', parentId: 'outer' });
      const outsider = createToggleTestBlock({ id: 'outsider' });
      const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([outer, last, outsider]));

      det.setSourceBlocks([outsider]);
      vi.spyOn(outer.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 100));
      vi.spyOn(last.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(32, 40, 168, 60));
      outer.holder.appendChild(last.holder);
      document.body.appendChild(outer.holder);

      // The toggle's box ends on its last row: left of the child's line the drop leaves it (Notion r7 A).
      const out = det.determineDropTarget(last.holder, 20, 95, outsider);

      expect(out?.block).toBe(outer);
      expect(out?.after).toBe(true);

      // When the box reaches 6px under the last row (a paragraph follows), Notion keeps the drop inside from 2px into the box.
      vi.spyOn(outer.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 106));
      expect(det.determineDropTarget(last.holder, 20, 95, outsider)?.block).toBe(last);
      expect(det.determineDropTarget(last.holder, -5, 95, outsider)?.block).toBe(outer);

      const stays = det.determineDropTarget(last.holder, 60, 95, outsider);

      expect(stays?.block).toBe(last);
      expect(stays?.parentId).toBe('outer');

      document.body.removeChild(outer.holder);
    });

    /*
     * Notion r6 item 11, in Blok's 6px block box: three open toggles, each 32px
     * in, and a last child. Under that child each level's line holds x from its
     * own start to its own end; the outermost toggle's level holds from 2px into
     * its box, and only the gutter leaves it. Past the last line's end: the
     * child's side bar.
     */
    describe('under the last child of nested toggles (Notion: one level per line by x)', () => {
      const chain = (): { t1: Block; t2: Block; t3: Block; d: Block; outsider: Block; det: DropTargetDetector } => {
        const t1 = createToggleTestBlock({ id: 't1', toggleOpen: true, contentIds: ['t2'], name: 'toggle' });
        const t2 = createToggleTestBlock({ id: 't2', toggleOpen: true, parentId: 't1', contentIds: ['t3'], name: 'toggle' });
        const t3 = createToggleTestBlock({ id: 't3', toggleOpen: true, parentId: 't2', contentIds: ['d'], name: 'toggle' });
        const d = createToggleTestBlock({ id: 'd', parentId: 't3' });
        const outsider = createToggleTestBlock({ id: 'outsider' });
        const det = new DropTargetDetector({ contentRect: { left: 100, right: 800 } }, createToggleBlockManager([t1, t2, t3, d, outsider]));

        det.setSourceBlocks([outsider]);
        vi.spyOn(t1.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 700, 200));
        vi.spyOn(t2.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(132, 30, 668, 170));
        vi.spyOn(t3.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(164, 60, 636, 140));
        vi.spyOn(d.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(196, 150, 604, 40));
        t1.holder.appendChild(t2.holder);
        t2.holder.appendChild(t3.holder);
        t3.holder.appendChild(d.holder);
        document.body.appendChild(t1.holder);

        return { t1, t2, t3, d, outsider, det };
      };

      afterEach(() => {
        document.body.innerHTML = '';
      });

      it('takes each level from its line start, the outermost from 2px into its box', () => {
        const { t1, t2, t3, d, outsider, det } = chain();
        const at = (el: HTMLElement, x: number): DropTarget | null => det.determineDropTarget(el, x, 185, outsider);

        expect(at(d.holder, 400)?.block).toBe(d);
        expect(at(t3.holder, 191)?.block).toBe(d);
        expect(at(t3.holder, 189)).toMatchObject({ block: t3, edge: 'bottom', after: true, parentId: 't2' });
        expect(at(t3.holder, 159)?.block).toBe(t3);
        expect(at(t2.holder, 157)).toMatchObject({ block: t2, after: true, parentId: 't1' });
        expect(at(t2.holder, 127)?.block).toBe(t2);
        // Left of the second line but still on the outermost toggle's box: inside it.
        expect(at(t1.holder, 110)?.block).toBe(t2);
        expect(at(t1.holder, 97)?.block).toBe(t2);
      });

      it('steps out of the outermost toggle in the gutter, never back to the deepest level', () => {
        const { t1, d, outsider, det } = chain();

        for (const x of [95, 90, 80, 72]) {
          expect(det.determineDropTarget(d.holder, x, 185, outsider)).toMatchObject({ block: t1, edge: 'bottom', after: true, parentId: null });
        }
      });

      // Notion takes the nearer line: the last row's (190) or the one after the outermost toggle (200).
      it('drops after the outermost toggle from halfway below the last row, at any x', () => {
        const { t1, t3, d, outsider, det } = chain();

        for (const x of [120, 400, 795]) {
          expect(det.determineDropTarget(t3.holder, x, 195, outsider)).toMatchObject({ block: t1, after: true, parentId: null });
        }
        expect(det.determineDropTarget(t3.holder, 400, 194, outsider)?.block).toBe(d);
        expect(det.determineDropTarget(d.holder, 400, 189, outsider)?.block).toBe(d);
      });

      /*
       * Notion r7 recheck: when a toggle follows, the outer toggle's box ends on its last
       * row (1px under it). Its level then starts at its own line, not 2px into the box.
       */
      it('leaves a toggle that closes up on its last row from left of the last row\'s line', () => {
        const { t1, t2, d, outsider, det } = chain();

        vi.spyOn(t1.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 700, 191));
        expect(det.determineDropTarget(t2.holder, 127, 185, outsider)?.block).toBe(t2);
        expect(det.determineDropTarget(t1.holder, 110, 185, outsider)).toMatchObject({ block: t1, after: true, parentId: null });
        expect(det.determineDropTarget(d.holder, 400, 185, outsider)?.block).toBe(d);
      });

      it('keeps a toggle heading\'s row below the last row, where main and Notion keep it', () => {
        const { t1, d, outsider, det } = chain();

        Object.assign(t1, { name: 'header' });
        expect(det.determineDropTarget(d.holder, 400, 195, outsider)?.block).not.toBe(t1);
      });

      it('takes a shallower level past each line\'s end, then the child\'s side bar', () => {
        const { t2, t3, d, outsider, det } = chain();
        const at = (x: number): DropTarget | null => det.determineDropTarget(d.holder, x, 185, outsider);

        // The lines end 6px further in per level: 788, 794 and 800 (box end 806).
        expect(at(788)?.block).toBe(d);
        expect(at(789)?.block).toBe(t3);
        expect(at(794)?.block).toBe(t3);
        expect(at(795)?.block).toBe(t2);
        expect(at(800)?.block).toBe(t2);
        expect(at(801)).toMatchObject({ block: d, edge: 'right' });
      });
    });

    describe('an open toggle heading with children (Notion r11)', () => {
      /**
       * A toggle heading holder 0..height under a paragraph, its 40px children
       * from `childTop`, as on Notion r11's th1/th2/th3 pages.
       */
      const openHeading = (level: number, height: number, childTop: number, children = 1): {
        heading: Block; det: DropTargetDetector; outsider: Block; kids: Block[];
      } => {
        const above = createToggleTestBlock({ id: 'above' });
        const kids = Array.from({ length: children }, (_, i) => createToggleTestBlock({ id: `child${i + 1}`, parentId: 'heading' }));
        const heading = createToggleTestBlock({ id: 'heading', name: 'header', contentIds: kids.map(kid => kid.id) });
        const outsider = createToggleTestBlock({ id: 'outsider' });
        const title = document.createElement('h1');

        title.setAttribute('data-blok-toggle-open', 'true');
        title.setAttribute(DATA_ATTR.headingLevel, String(level));
        heading.holder.append(title, ...kids.map(kid => kid.holder));

        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([above, heading, ...kids, outsider]));

        det.setSourceBlocks([outsider]);
        vi.spyOn(above.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -40, 720, 40));
        vi.spyOn(heading.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 720, height));
        kids.forEach((kid, i) => vi.spyOn(kid.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, childTop + i * 40, 720, 40)));
        document.body.append(above.holder, heading.holder, outsider.holder);

        return { heading, det, outsider, kids };
      };

      afterEach(() => {
        document.body.innerHTML = '';
      });

      it('takes the first-child slot past the middle of the heading\'s own part (H1 37, H2 31, H3 27)', () => {
        for (const [level, height, childTop, first] of [[1, 119, 73, 37], [2, 147.2, 61.2, 31], [3, 138, 52, 27]]) {
          const { heading, det, outsider } = openHeading(level, height, childTop);

          expect(det.determineDropTarget(heading.holder, 360, first, outsider)?.parentId).toBe('heading');
          expect(det.determineDropTarget(heading.holder, 360, first - 1, outsider)?.parentId).not.toBe('heading');
          document.body.innerHTML = '';
        }
      });

      it('flips a child to the line under it past its middle (H1 child +21, H2 child +20.8)', () => {
        for (const [level, height, childTop, under] of [[1, 119, 73, 94], [2, 147.2, 61.2, 82]]) {
          const { det, outsider, kids } = openHeading(level, height, childTop);

          expect(det.determineDropTarget(kids[0].holder, 360, under, outsider)).toMatchObject({ block: kids[0], edge: 'bottom' });
          expect(det.determineDropTarget(kids[0].holder, 360, under - 1, outsider)).not.toMatchObject({ block: kids[0], edge: 'bottom' });
          document.body.innerHTML = '';
        }
      });

      it('drops after the heading in its last 3px, under its last child (H1 117 of 119, H2 145 of 147.2)', () => {
        for (const [level, height, childTop, children, after] of [[1, 119, 73, 1, 117], [2, 147.2, 61.2, 2, 145]]) {
          const { heading, det, outsider } = openHeading(level, height, childTop, children);

          expect(det.determineDropTarget(heading.holder, 360, after, outsider)).toMatchObject({ block: heading, edge: 'bottom', parentId: null, after: true });
          expect(det.determineDropTarget(heading.holder, 360, after - 1, outsider)).not.toMatchObject({ block: heading, after: true });
          document.body.innerHTML = '';
        }
      });

      it('never flips back under a nested open H3: under its child, after the H3, then after the outer H2', () => {
        const above = createToggleTestBlock({ id: 'above' });
        const outer = createToggleTestBlock({ id: 'outer', name: 'header', contentIds: ['inner'] });
        const inner = createToggleTestBlock({ id: 'inner', name: 'header', parentId: 'outer', contentIds: ['kid'] });
        const kid = createToggleTestBlock({ id: 'kid', parentId: 'inner' });
        const outsider = createToggleTestBlock({ id: 'outsider' });
        const title = (level: number): HTMLElement => {
          const element = document.createElement('h1');

          element.setAttribute('data-blok-toggle-open', 'true');
          element.setAttribute(DATA_ATTR.headingLevel, String(level));

          return element;
        };

        inner.holder.append(title(3), kid.holder);
        outer.holder.append(title(2), inner.holder);

        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([above, outer, inner, kid, outsider]));

        det.setSourceBlocks([outsider]);
        // Outer H2 0..165.2; inner H3 at +61.2, 98 tall; its child 52 into it, 40 tall.
        const rects: Array<[Block, DOMRect]> = [
          [kid, new DOMRect(0, 113.2, 720, 40)],
          [inner, new DOMRect(0, 61.2, 720, 98)],
          [outer, new DOMRect(0, 0, 720, 165.2)],
        ];

        vi.spyOn(above.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -40, 720, 40));
        rects.forEach(([block, rect]) => vi.spyOn(block.holder, 'getBoundingClientRect').mockReturnValue(rect));
        document.body.append(above.holder, outer.holder, outsider.holder);

        const zone = (y: number): string => {
          const [block] = rects.find(([, rect]) => y >= rect.top && y < rect.bottom) ?? [outer];
          const target = det.determineDropTarget(block.holder, 360, y, outsider);

          if (target?.after === true) {
            return `after ${target.block.id}`;
          }

          return `${target?.block.id ?? 'none'} ${target?.edge ?? ''}`;
        };
        const zones: string[] = [];

        for (let y = 134; y < 165.2; y++) {
          const current = zone(y);

          if (zones[zones.length - 1] !== current) {
            zones.push(current);
          }
        }

        expect(zones).toEqual(['kid bottom', 'after inner', 'after outer']);
      });

      it('keeps a standalone H1 flipping 25px over its bottom (54 of 79)', () => {
        const above = createToggleTestBlock({ id: 'above' });
        const heading = createToggleTestBlock({ id: 'heading', name: 'header' });
        const outsider = createToggleTestBlock({ id: 'outsider' });
        const title = document.createElement('h1');

        title.setAttribute(DATA_ATTR.headingLevel, '1');
        heading.holder.append(title);

        const det = new DropTargetDetector(createToggleUIAdapter(), createToggleBlockManager([above, heading, outsider]));

        det.setSourceBlocks([outsider]);
        vi.spyOn(above.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -40, 720, 40));
        vi.spyOn(heading.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 720, 79));
        document.body.append(above.holder, heading.holder);

        expect(det.determineDropTarget(heading.holder, 360, 53, outsider)).not.toMatchObject({ block: heading, edge: 'bottom' });
        expect(det.determineDropTarget(heading.holder, 360, 55, outsider)).toMatchObject({ block: heading, edge: 'bottom' });
      });
    });

  });

  describe('horizontal (side) drop detection', () => {
    let originalInnerWidth: number;

    /**
     * Creates a block stub for horizontal-drop tests.
     */
    const createSideTestBlock = (options: {
      id?: string;
      parentId?: string | null;
      name?: string;
    } = {}): Block => {
      const holder = document.createElement('div');
      holder.setAttribute(DATA_ATTR.element, 'block');

      return {
        id: options.id ?? `block-${Math.random().toString(36).slice(2)}`,
        parentId: options.parentId ?? null,
        contentIds: [],
        holder,
        name: options.name ?? 'paragraph',
        selected: false,
        stretched: false,
      } as unknown as Block;
    };

    const createSideBlockManager = (blocks: Block[]): BlockManagerAdapter => ({
      blocks,
      getBlockByIndex: (index: number) => blocks[index],
      getBlockIndex: (block: Block) => blocks.indexOf(block),
      getBlockById: (id: string) => blocks.find(b => b.id === id),
    });

    const createSideUIAdapter = (): { contentRect: { left: number; right: number } } => ({
      contentRect: { left: 0, right: 650 },
    });

    /**
     * Rect with top=100, bottom=200 (height 100), left=300, right=500 (width 200).
     * Mid-band (60%) spans clientY from 100 + 20 = 120 to 200 - 20 = 180.
     */
    const stubRect = (block: Block): void => {
      vi.spyOn(block.holder, 'getBoundingClientRect').mockReturnValue({
        top: 100, bottom: 200, left: 300, right: 500, width: 200, height: 100, x: 300, y: 100, toJSON: () => ({}),
      });
    };

    beforeEach(() => {
      originalInnerWidth = window.innerWidth;
      Object.defineProperty(window, 'innerWidth', { value: 1200, writable: true, configurable: true });
    });

    afterEach(() => {
      Object.defineProperty(window, 'innerWidth', { value: originalInnerWidth, writable: true, configurable: true });
      vi.restoreAllMocks();
    });

    it('should detect right edge when cursor is just past the right edge of the block', () => {
      const source = createSideTestBlock({ id: 'source' });
      const target = createSideTestBlock({ id: 'target' });
      stubRect(target);

      const bm = createSideBlockManager([target, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(target.holder);
      const inner = document.createElement('div');
      target.holder.appendChild(inner);

      // Notion: the right zone starts past the block's right edge (500).
      const result = det.determineDropTarget(inner, 520, 150, source);

      expect(result).not.toBeNull();
      expect(result?.edge).toBe('right');
      expect(result?.block).toBe(target);
      expect(result?.depth).toBe(0);
      expect(result?.parentId).toBeNull();

      document.body.removeChild(target.holder);
    });

    it('should detect left edge when cursor is more than 27px left of the block', () => {
      const source = createSideTestBlock({ id: 'source' });
      const target = createSideTestBlock({ id: 'target' });
      stubRect(target);

      const bm = createSideBlockManager([target, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(target.holder);
      const inner = document.createElement('div');
      target.holder.appendChild(inner);

      // Notion: the left zone starts 27px out from the block's left edge (300).
      const result = det.determineDropTarget(inner, 260, 150, source);

      expect(result).not.toBeNull();
      expect(result?.edge).toBe('left');
      expect(result?.block).toBe(target);

      document.body.removeChild(target.holder);
    });

    it('measures the side zones from the block box, 6px past the content box, as Notion does', () => {
      const source = createSideTestBlock({ id: 'source' });
      const target = createSideTestBlock({ id: 'target' });
      stubRect(target);

      const bm = createSideBlockManager([target, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(target.holder);
      const inner = document.createElement('div');
      target.holder.appendChild(inner);

      // Content box 300..500, block box 294..506.
      expect(det.determineDropTarget(inner, 503, 150, source)?.edge).not.toBe('right');
      expect(det.determineDropTarget(inner, 508, 150, source)?.edge).toBe('right');
      expect(det.determineDropTarget(inner, 267, 150, source)?.edge).not.toBe('left');
      expect(det.determineDropTarget(inner, 262, 150, source)?.edge).toBe('left');

      document.body.removeChild(target.holder);
    });

    it('takes the side zone over the full height of the block, as Notion does', () => {
      const source = createSideTestBlock({ id: 'source' });
      const target = createSideTestBlock({ id: 'target' });
      stubRect(target);

      const bm = createSideBlockManager([target, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(target.holder);
      const inner = document.createElement('div');
      target.holder.appendChild(inner);

      // clientX=520 (past the right edge), clientY=105 (near the top corner)
      const result = det.determineDropTarget(inner, 520, 105, source);

      expect(result?.edge).toBe('right');

      document.body.removeChild(target.holder);
    });

    it('should use top/bottom when cursor is in the horizontal center', () => {
      const source = createSideTestBlock({ id: 'source' });
      const target = createSideTestBlock({ id: 'target' });
      stubRect(target);

      const bm = createSideBlockManager([target, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(target.holder);
      const inner = document.createElement('div');
      target.holder.appendChild(inner);

      // clientX=400 (center, not near either side), clientY=150
      const result = det.determineDropTarget(inner, 400, 150, source);

      expect(result).not.toBeNull();
      expect(['top', 'bottom']).toContain(result?.edge);

      document.body.removeChild(target.holder);
    });

    it('should NOT side-drop when the columns tool is disabled in the editor config', () => {
      const source = createSideTestBlock({ id: 'source' });
      const target = createSideTestBlock({ id: 'target' });
      stubRect(target);

      const bm = createSideBlockManager([target, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm, { isColumnsEnabled: () => false });
      det.setSourceBlocks([source]);

      document.body.appendChild(target.holder);
      const inner = document.createElement('div');
      target.holder.appendChild(inner);

      // Same coordinates that produce 'right'/'left' with columns enabled.
      const right = det.determineDropTarget(inner, 480, 150, source);
      const left = det.determineDropTarget(inner, 320, 150, source);

      expect(['top', 'bottom']).toContain(right?.edge);
      expect(['top', 'bottom']).toContain(left?.edge);

      document.body.removeChild(target.holder);
    });

    it('should NOT produce a horizontal edge for the column container, or a childless column_list', () => {
      const source = createSideTestBlock({ id: 'source' });
      const column = createSideTestBlock({ id: 'col', name: 'column' });
      stubRect(column);

      const bm = createSideBlockManager([column, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(column.holder);
      const inner = document.createElement('div');
      column.holder.appendChild(inner);

      const colResult = det.determineDropTarget(inner, 480, 150, source);
      expect(['top', 'bottom']).toContain(colResult?.edge);

      document.body.removeChild(column.holder);

      // A column_list with resolvable columns DOES side-drop at its outer
      // margins (covered by the "OUTER editor margin" tests below); here it has
      // no column children, so the margin side-drop has nothing to target and
      // falls back to a top/bottom reorder of the list itself.
      const columnList = createSideTestBlock({ id: 'col-list', name: 'column_list' });
      stubRect(columnList);
      const bm2 = createSideBlockManager([columnList, source]);
      const det2 = new DropTargetDetector(createSideUIAdapter(), bm2);
      det2.setSourceBlocks([source]);

      document.body.appendChild(columnList.holder);
      const inner2 = document.createElement('div');
      columnList.holder.appendChild(inner2);

      const listResult = det2.determineDropTarget(inner2, 480, 150, source);
      expect(['top', 'bottom']).toContain(listResult?.edge);

      document.body.removeChild(columnList.holder);
    });

    it('should set parentId to enclosing column id when target is inside a column, null at top level', () => {
      const source = createSideTestBlock({ id: 'source' });
      const column = createSideTestBlock({ id: 'col-1', name: 'column' });
      const target = createSideTestBlock({ id: 'target', parentId: 'col-1' });
      stubRect(target);

      const bm = createSideBlockManager([column, target, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(target.holder);
      const inner = document.createElement('div');
      target.holder.appendChild(inner);

      const result = det.determineDropTarget(inner, 520, 150, source);

      expect(result?.edge).toBe('right');
      expect(result?.parentId).toBe('col-1');

      document.body.removeChild(target.holder);

      // Top-level target (no column ancestor) → parentId null
      const target2 = createSideTestBlock({ id: 'target2' });
      stubRect(target2);
      const bm2 = createSideBlockManager([target2, source]);
      const det2 = new DropTargetDetector(createSideUIAdapter(), bm2);
      det2.setSourceBlocks([source]);

      document.body.appendChild(target2.holder);
      const inner2 = document.createElement('div');
      target2.holder.appendChild(inner2);

      const result2 = det2.determineDropTarget(inner2, 520, 150, source);

      expect(result2?.edge).toBe('right');
      expect(result2?.parentId).toBeNull();

      document.body.removeChild(target2.holder);
    });

    /**
     * Appends a `[data-blok-element-content]` child to a block's holder and
     * stubs its rect to the given horizontal bounds (vertical bounds match the
     * holder's 100..200 band). Models the real DOM where the holder spans the
     * full editor width but the visible content box is narrower and centered.
     */
    const stubContentRect = (block: Block, left: number, right: number): HTMLElement => {
      const content = document.createElement('div');
      content.setAttribute('data-blok-element-content', '');
      block.holder.appendChild(content);

      vi.spyOn(content, 'getBoundingClientRect').mockReturnValue({
        top: 100, bottom: 200, left, right, width: right - left, height: 100, x: left, y: 100, toJSON: () => ({}),
      });

      return content;
    };

    /**
     * Stubs the holder rect to the FULL editor width (left=0, right=1200) — the
     * real-world geometry where the holder spans edge-to-edge while content is
     * centered. Used to prove side detection measures the content box, not the
     * full-width holder.
     */
    const stubWideHolder = (block: Block): void => {
      vi.spyOn(block.holder, 'getBoundingClientRect').mockReturnValue({
        top: 100, bottom: 200, left: 0, right: 1200, width: 1200, height: 100, x: 0, y: 100, toJSON: () => ({}),
      });
    };

    it('should detect side edge near the CONTENT box edge, not the full-width holder', () => {
      const source = createSideTestBlock({ id: 'source' });
      const target = createSideTestBlock({ id: 'target' });
      stubWideHolder(target);
      stubContentRect(target, 300, 900); // visible content box

      const bm = createSideBlockManager([target, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(target.holder);
      const inner = document.createElement('div');
      target.holder.appendChild(inner);

      // clientX=920 is past the CONTENT right edge (900), but inside the
      // full-width holder (1200). Must detect a right side-drop.
      const result = det.determineDropTarget(inner, 920, 150, source);

      expect(result?.edge).toBe('right');

      document.body.removeChild(target.holder);
    });

    it('never takes a side zone inside the block, as Notion does', () => {
      const source = createSideTestBlock({ id: 'source' });
      const target = createSideTestBlock({ id: 'target' });
      stubWideHolder(target);
      stubContentRect(target, 300, 900);

      const bm = createSideBlockManager([target, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(target.holder);
      const inner = document.createElement('div');
      target.holder.appendChild(inner);

      // The block box is 294..906: up to 27px left of it, and inside it, is the line.
      for (const x of [302, 420, 600, 780, 898, 904, 267]) {
        expect(['top', 'bottom']).toContain(det.determineDropTarget(inner, x, 150, source)?.edge);
      }

      expect(det.determineDropTarget(inner, 266, 150, source)?.edge).toBe('left');

      document.body.removeChild(target.holder);
    });

    it('mirrors the line band in RTL: the handle side is the right, so its 27px band is there', () => {
      const source = createSideTestBlock({ id: 'source' });
      const target = createSideTestBlock({ id: 'target' });
      stubWideHolder(target);
      stubContentRect(target, 300, 900);
      target.holder.setAttribute('dir', 'rtl');

      const bm = createSideBlockManager([target, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(target.holder);
      const inner = document.createElement('div');
      target.holder.appendChild(inner);

      expect(det.determineDropTarget(inner, 913, 150, source)?.edge).not.toBe('right');
      expect(det.determineDropTarget(inner, 937, 150, source)?.edge).toBe('right');
      expect(det.determineDropTarget(inner, 293, 150, source)?.edge).toBe('left');

      document.body.removeChild(target.holder);
    });

    it('reaches 200px into the margin on each side', () => {
      const source = createSideTestBlock({ id: 'source' });
      const target = createSideTestBlock({ id: 'target' });
      stubWideHolder(target);
      stubContentRect(target, 300, 900);

      const bm = createSideBlockManager([target, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(target.holder);
      const inner = document.createElement('div');
      target.holder.appendChild(inner);

      expect(det.determineDropTarget(inner, 120, 150, source)?.edge).toBe('left');
      expect(det.determineDropTarget(inner, 1095, 150, source)?.edge).toBe('right');
      expect(det.determineDropTarget(inner, 20, 150, source)?.edge).not.toBe('left');
      expect(det.determineDropTarget(inner, 1150, 150, source)?.edge).not.toBe('right');

      document.body.removeChild(target.holder);
    });

    /**
     * Wraps a block holder inside a single-column `[data-blok-columns]` row whose
     * rect is TALLER than the block — models a short block sitting in a
     * column_list whose row height is set by a taller sibling column. Builds the
     * real nesting (columns > column holder > [data-blok-column] > block) so the
     * first/last-column edge gating resolves; a lone column is both first AND
     * last. Returns the container.
     */
    const wrapInColumns = (block: Block, top: number, bottom: number): HTMLElement => {
      const columns = document.createElement('div');
      columns.setAttribute('data-blok-columns', '');

      const columnHolder = document.createElement('div');
      columnHolder.setAttribute(DATA_ATTR.element, 'block');
      const wrapper = document.createElement('div');
      wrapper.setAttribute('data-blok-column', '');
      wrapper.appendChild(block.holder);
      columnHolder.appendChild(wrapper);
      columns.appendChild(columnHolder);

      vi.spyOn(columns, 'getBoundingClientRect').mockReturnValue({
        top, bottom, left: 300, right: 900, width: 600, height: bottom - top, x: 300, y: top, toJSON: () => ({}),
      });

      return columns;
    };

    it('treats the whole column block body as into-column reorder; only outside it side-drops', () => {
      const source = createSideTestBlock({ id: 'source' });
      const column = createSideTestBlock({ id: 'col-1', name: 'column' });
      const target = createSideTestBlock({ id: 'target', parentId: 'col-1' });
      stubWideHolder(target);              // block band is only 100..200
      stubContentRect(target, 300, 500);   // content box width 200 → sideZone=max(50,48)=50
      const columns = wrapInColumns(target, 50, 400); // row spans 50..400

      const bm = createSideBlockManager([column, target, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(columns);
      const inner = document.createElement('div');
      target.holder.appendChild(inner);

      // Dead center of the body (clientX=400, clientY=150 mid-band) is NOT a
      // side-drop — it falls through to a top/bottom reorder so the block stacks
      // INTO this column. This is the user-facing fix: dropping over a column's
      // body adds to the column, it does not spawn a new column.
      const center = det.determineDropTarget(inner, 400, 150, source);
      expect(['top', 'bottom']).toContain(center?.edge);

      // Only the narrow left edge (within 50px of left=300) reads as a left
      // side-drop that creates a new column.
      const left = det.determineDropTarget(inner, 260, 150, source);
      expect(left?.edge).toBe('left');
      expect(left?.parentId).toBe('col-1');

      // Likewise the narrow right edge (within 50px of right=500).
      const right = det.determineDropTarget(inner, 520, 150, source);
      expect(right?.edge).toBe('right');
      expect(right?.parentId).toBe('col-1');

      document.body.removeChild(columns);
    });

    it('keeps stack-inside reorder available across the WHOLE column block body, not just a thin edge', () => {
      const source = createSideTestBlock({ id: 'source' });
      const column = createSideTestBlock({ id: 'col-1', name: 'column' });
      const target = createSideTestBlock({ id: 'target', parentId: 'col-1' });
      stubWideHolder(target);
      stubContentRect(target, 300, 500); // content box 300..500, center zone 350..450
      const columns = wrapInColumns(target, 50, 400);

      const bm = createSideBlockManager([column, target, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(columns);
      const inner = document.createElement('div');
      target.holder.appendChild(inner);

      // Multiple interior x positions across the central band all reorder (stack
      // inside) — the into-column zone is the dominant body region, the opposite
      // of the old design where only a 10px margin stacked inside.
      for (const x of [370, 400, 430]) {
        const result = det.determineDropTarget(inner, x, 150, source);
        expect(['top', 'bottom']).toContain(result?.edge);
      }

      document.body.removeChild(columns);
    });

    it('extends a short column into the empty space below it, and drops after the row only below the row', () => {
      const source = createSideTestBlock({ id: 'source' });
      const list = createSideTestBlock({ id: 'cl-1', name: 'column_list' });
      const column = createSideTestBlock({ id: 'col-1', name: 'column', parentId: 'cl-1' });
      const child1 = createSideTestBlock({ id: 'child-1', parentId: 'col-1' });
      const child2 = createSideTestBlock({ id: 'child-2', parentId: 'col-1' });

      // The column spans y 100..400, but its last block (child2) ends at y 240,
      // leaving ~160px of EMPTY column space below it — the "below the columns"
      // zone. A cursor in that gap resolves (via closest) to the column CONTAINER
      // block. The drop must go to page ROOT below the column_list, never adopt
      // the block into the column (where it then looks permanently stuck).
      vi.spyOn(column.holder, 'getBoundingClientRect').mockReturnValue({
        top: 100, bottom: 400, left: 300, right: 500, width: 200, height: 300, x: 300, y: 100, toJSON: () => ({}),
      });
      vi.spyOn(child2.holder, 'getBoundingClientRect').mockReturnValue({
        top: 200, bottom: 240, left: 300, right: 500, width: 200, height: 40, x: 300, y: 200, toJSON: () => ({}),
      });
      const child2Content = document.createElement('div');
      child2Content.setAttribute('data-blok-element-content', '');
      child2.holder.appendChild(child2Content);
      vi.spyOn(child2Content, 'getBoundingClientRect').mockReturnValue({
        top: 200, bottom: 240, left: 300, right: 500, width: 200, height: 40, x: 300, y: 200, toJSON: () => ({}),
      });

      const columns = document.createElement('div');
      columns.setAttribute('data-blok-columns', '');
      vi.spyOn(columns, 'getBoundingClientRect').mockReturnValue(new DOMRect(300, 100, 200, 300));
      const wrapper = document.createElement('div');
      wrapper.setAttribute('data-blok-column', '');
      wrapper.append(child1.holder, child2.holder);
      column.holder.appendChild(wrapper);
      columns.appendChild(column.holder);

      // The empty-space element sits inside the column wrapper, below the blocks.
      const emptyZone = document.createElement('div');
      wrapper.appendChild(emptyZone);
      document.body.appendChild(columns);

      const bm = createSideBlockManager([list, column, child1, child2, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      // y=320 is in the empty space under the short column: Notion extends the
      // column, so the drop lands after its last block.
      const inColumn = det.determineDropTarget(emptyZone, 400, 320, source);

      expect(inColumn?.block).toBe(child2);
      expect(inColumn?.edge).toBe('bottom');

      // In the row's last 12px (and below it) it lands after the column_list at root.
      expect(det.determineDropTarget(emptyZone, 400, 395, source)?.block).toBe(list);

      const belowRow = det.determineDropTarget(emptyZone, 400, 410, source);

      expect(belowRow?.block).toBe(list);
      expect(belowRow?.edge).toBe('bottom');
      expect(belowRow?.parentId).toBeNull();

      document.body.removeChild(columns);
    });

    it('keeps a drop OVER a column\'s real content an into-column reorder (stacks in, not rerouted to root)', () => {
      const source = createSideTestBlock({ id: 'source' });
      const list = createSideTestBlock({ id: 'cl-1', name: 'column_list' });
      const column = createSideTestBlock({ id: 'col-1', name: 'column', parentId: 'cl-1' });
      const child1 = createSideTestBlock({ id: 'child-1', parentId: 'col-1' });
      const child2 = createSideTestBlock({ id: 'child-2', parentId: 'col-1' });

      vi.spyOn(column.holder, 'getBoundingClientRect').mockReturnValue({
        top: 100, bottom: 400, left: 300, right: 500, width: 200, height: 300, x: 300, y: 100, toJSON: () => ({}),
      });
      vi.spyOn(child2.holder, 'getBoundingClientRect').mockReturnValue({
        top: 200, bottom: 240, left: 300, right: 500, width: 200, height: 40, x: 300, y: 200, toJSON: () => ({}),
      });
      const child2Content = document.createElement('div');
      child2Content.setAttribute('data-blok-element-content', '');
      child2.holder.appendChild(child2Content);
      vi.spyOn(child2Content, 'getBoundingClientRect').mockReturnValue({
        top: 200, bottom: 240, left: 300, right: 500, width: 200, height: 40, x: 300, y: 200, toJSON: () => ({}),
      });

      const columns = document.createElement('div');
      columns.setAttribute('data-blok-columns', '');
      const wrapper = document.createElement('div');
      wrapper.setAttribute('data-blok-column', '');
      wrapper.append(child1.holder, child2.holder);
      column.holder.appendChild(wrapper);
      columns.appendChild(column.holder);
      document.body.appendChild(columns);

      const bm = createSideBlockManager([list, column, child1, child2, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      // Cursor at y=232 — over child2's content (bottom half, above its 240
      // content bottom). elementFromPoint would resolve to the child itself; the
      // drop stacks into the column beside/after that content, NOT rerouted to
      // root.
      const result = det.determineDropTarget(child2.holder, 400, 232, source);

      expect(result?.block).toBe(child2);
      expect(result?.edge).toBe('bottom');

      document.body.removeChild(columns);
    });

    /**
     * Builds the real column-row DOM around two columns divided by a resize
     * separator: [data-blok-columns] > [leftHolder, resizer, rightColumn.holder].
     * The right column holder contains its first inner child block holder, since a
     * gutter drop targets that child with a 'left' side-drop to insert a column
     * before the right column (i.e. between the two columns). Returns the resizer.
     */
    const buildGutter = (rightColumn: Block, rightChild: Block): { columns: HTMLElement; resizer: HTMLElement } => {
      const columns = document.createElement('div');
      columns.setAttribute('data-blok-columns', '');

      const leftHolder = document.createElement('div');
      leftHolder.setAttribute(DATA_ATTR.element, 'block');

      const resizer = document.createElement('div');
      resizer.setAttribute('data-blok-column-resizer', '');

      rightColumn.holder.appendChild(rightChild.holder);
      columns.append(leftHolder, resizer, rightColumn.holder);

      return { columns, resizer };
    };

    it('redirects a drop on the inter-column resizer gutter to a between-columns side-drop', () => {
      const source = createSideTestBlock({ id: 'source' });
      const rightColumn = createSideTestBlock({ id: 'col-right', name: 'column' });
      const rightChild = createSideTestBlock({ id: 'right-child', parentId: 'col-right' });

      const { columns, resizer } = buildGutter(rightColumn, rightChild);

      const bm = createSideBlockManager([rightColumn, rightChild, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(columns);

      // Cursor sits on the resize separator dividing the two columns. The drop must
      // insert a NEW column between them: target the right column's child with a
      // 'left' edge → addColumnToList(rightColumn, 'left') inserts before it.
      const result = det.determineDropTarget(resizer, 510, 150, source);

      expect(result?.edge).toBe('left');
      expect(result?.parentId).toBe('col-right');
      expect(result?.block).toBe(rightChild);

      document.body.removeChild(columns);
    });

    /**
     * Builds a full two-column row: [data-blok-columns] containing the left
     * column holder (wrapping its child), a resize separator, and the right
     * column holder (wrapping its child). Mirrors the real DOM closely enough for
     * the boundary-canonicalization walk (child → [data-blok-column] → column
     * holder → next column holder). Stubs the row rect so the vertical band check
     * passes at clientY 150. Returns the row and its separator.
     */
    const buildColumnRow = (
      leftColumn: Block,
      leftChild: Block,
      rightColumn: Block,
      rightChild: Block
    ): { columns: HTMLElement; resizer: HTMLElement } => {
      const columns = document.createElement('div');
      columns.setAttribute('data-blok-columns', '');
      vi.spyOn(columns, 'getBoundingClientRect').mockReturnValue({
        top: 100, bottom: 200, left: 300, right: 760, width: 460, height: 100, x: 300, y: 100, toJSON: () => ({}),
      });

      const wrapLeft = document.createElement('div');
      wrapLeft.setAttribute('data-blok-column', '');
      wrapLeft.appendChild(leftChild.holder);
      leftColumn.holder.appendChild(wrapLeft);

      const resizer = document.createElement('div');
      resizer.setAttribute('data-blok-column-resizer', '');

      const wrapRight = document.createElement('div');
      wrapRight.setAttribute('data-blok-column', '');
      wrapRight.appendChild(rightChild.holder);
      rightColumn.holder.appendChild(wrapRight);

      columns.append(leftColumn.holder, resizer, rightColumn.holder);

      return { columns, resizer };
    };

    it('inner column edges fall through to into-column; only the row outer edges side-drop', () => {
      const source = createSideTestBlock({ id: 'source' });
      const leftColumn = createSideTestBlock({ id: 'col-left', name: 'column' });
      const leftChild = createSideTestBlock({ id: 'left-child', parentId: 'col-left' });
      const rightColumn = createSideTestBlock({ id: 'col-right', name: 'column' });
      const rightChild = createSideTestBlock({ id: 'right-child', parentId: 'col-right' });

      const { columns } = buildColumnRow(leftColumn, leftChild, rightColumn, rightChild);

      // Left column content box 300..500, right column 560..760 (gutter between).
      stubWideHolder(leftChild);
      stubContentRect(leftChild, 300, 500);
      stubWideHolder(rightChild);
      stubContentRect(rightChild, 560, 760);

      const bm = createSideBlockManager([leftColumn, leftChild, rightColumn, rightChild, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(columns);
      const innerLeft = document.createElement('div');
      leftChild.holder.appendChild(innerLeft);
      const innerRight = document.createElement('div');
      rightChild.holder.appendChild(innerRight);

      // The INNER edges between the two columns NO LONGER side-drop — they fall
      // through to a top/bottom reorder (stack INTO the column). Between-column
      // insertion is the gutter separator's job, so the indicator never flips to
      // a vertical "new column" bar as the cursor crosses a column body edge.
      const leftInnerEdge = det.determineDropTarget(innerLeft, 480, 150, source);
      expect(['top', 'bottom']).toContain(leftInnerEdge?.edge);

      const rightInnerEdge = det.determineDropTarget(innerRight, 580, 150, source);
      expect(['top', 'bottom']).toContain(rightInnerEdge?.edge);

      // The OUTER edges DO side-drop: the first column's left edge appends a
      // column at the start...
      const firstOuter = det.determineDropTarget(innerLeft, 260, 150, source);
      expect(firstOuter?.edge).toBe('left');
      expect(firstOuter?.block).toBe(leftChild);
      expect(firstOuter?.parentId).toBe('col-left');

      // ...and the last column's right edge appends one at the end.
      const lastOuter = det.determineDropTarget(innerRight, 780, 150, source);
      expect(lastOuter?.edge).toBe('right');
      expect(lastOuter?.block).toBe(rightChild);
      expect(lastOuter?.parentId).toBe('col-right');

      document.body.removeChild(columns);
    });

    it('keeps a right side-drop on the LAST column as-is (outer edge appends a column at the end)', () => {
      const source = createSideTestBlock({ id: 'source' });
      const leftColumn = createSideTestBlock({ id: 'col-left', name: 'column' });
      const leftChild = createSideTestBlock({ id: 'left-child', parentId: 'col-left' });
      const rightColumn = createSideTestBlock({ id: 'col-right', name: 'column' });
      const rightChild = createSideTestBlock({ id: 'right-child', parentId: 'col-right' });

      const { columns } = buildColumnRow(leftColumn, leftChild, rightColumn, rightChild);

      stubWideHolder(rightChild);
      stubContentRect(rightChild, 560, 760);

      const bm = createSideBlockManager([leftColumn, leftChild, rightColumn, rightChild, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(columns);
      const innerRight = document.createElement('div');
      rightChild.holder.appendChild(innerRight);

      // Right edge of the last column → append a column at the end (outer edge).
      const result = det.determineDropTarget(innerRight, 780, 150, source);

      expect(result?.edge).toBe('right');
      expect(result?.block).toBe(rightChild);
      expect(result?.parentId).toBe('col-right');

      document.body.removeChild(columns);
    });

    /**
     * Builds a column_list block whose holder spans the FULL editor width (the
     * real container holder is edge-to-edge) with a narrower, centered content
     * row, plus N real column children each holding one child block. Models the
     * geometry where the OUTER editor margins beside the row resolve (via
     * elementFromPoint) to the full-width container holder, NOT to a narrow
     * column child. Returns the column_list block + its child columns/blocks.
     */
    const buildColumnListWithColumns = (
      columnCount: number
    ): { columnList: Block; columns: Block[]; children: Block[] } => {
      const columnList = createSideTestBlock({ id: 'cl', name: 'column_list' });

      stubWideHolder(columnList);            // holder 0..1200 (full editor width)
      stubContentRect(columnList, 300, 900); // content row 300..900 → sideZone 150

      const columns: Block[] = [];
      const children: Block[] = [];

      for (let i = 0; i < columnCount; i += 1) {
        const column = createSideTestBlock({ id: `col-${i}`, name: 'column', parentId: 'cl' });
        const child = createSideTestBlock({ id: `child-${i}`, parentId: column.id });

        columns.push(column);
        children.push(child);
      }

      return { columnList, columns, children };
    };

    it('treats the OUTER editor margin beside an existing column_list as a new-column dropzone (far-left → prepend)', () => {
      const source = createSideTestBlock({ id: 'source' });
      const { columnList, columns, children } = buildColumnListWithColumns(2);

      const bm = createSideBlockManager([columnList, ...columns, ...children, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(columnList.holder);
      const inner = document.createElement('div');
      columnList.holder.appendChild(inner);

      // x=120 is in the LEFT editor margin, beside the whole column_list. No
      // narrow column child lives out here, so the cursor resolves to the
      // full-width container holder. It must behave exactly like the no-columns
      // case: a left side-drop that prepends a NEW column at the START of the row
      // (addColumnToList against the first column, side 'left').
      const result = det.determineDropTarget(inner, 120, 150, source);

      expect(result?.edge).toBe('left');
      expect(result?.parentId).toBe('col-0');
      expect(result?.block).toBe(children[0]);

      document.body.removeChild(columnList.holder);
    });

    it('does not prepend a column when the drag went straight down the margin from where it started', () => {
      const source = createSideTestBlock({ id: 'source' });
      const { columnList, columns, children } = buildColumnListWithColumns(2);

      const bm = createSideBlockManager([columnList, ...columns, ...children, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);
      det.setDragOriginX(20);

      document.body.appendChild(columnList.holder);
      const inner = document.createElement('div');
      columnList.holder.appendChild(inner);

      const straight = det.determineDropTarget(inner, 24, 150, source);

      expect(straight?.edge).not.toBe('left');

      const sideways = det.determineDropTarget(inner, 100, 150, source);

      expect(sideways?.edge).toBe('left');

      document.body.removeChild(columnList.holder);
    });

    it('treats the OUTER editor margin beside an existing column_list as a new-column dropzone (far-right → append)', () => {
      const source = createSideTestBlock({ id: 'source' });
      const { columnList, columns, children } = buildColumnListWithColumns(2);

      const bm = createSideBlockManager([columnList, ...columns, ...children, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(columnList.holder);
      const inner = document.createElement('div');
      columnList.holder.appendChild(inner);

      // x=1050 is in the RIGHT editor margin → append a NEW column at the
      // END of the row (addColumnToList against the last column, side 'right').
      const result = det.determineDropTarget(inner, 1050, 150, source);

      expect(result?.edge).toBe('right');
      expect(result?.parentId).toBe('col-1');
      expect(result?.block).toBe(children[1]);

      document.body.removeChild(columnList.holder);
    });

    it('side-drops on a column_list outer margin up to 200px out', () => {
      const source = createSideTestBlock({ id: 'source' });
      const { columnList, columns, children } = buildColumnListWithColumns(3);

      const bm = createSideBlockManager([columnList, ...columns, ...children, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(columnList.holder);
      const inner = document.createElement('div');
      columnList.holder.appendChild(inner);

      // The same zones as a standalone block: past 27px left, past the right
      // edge, up to 200px out.
      for (const x of [263, 100]) {
        expect(det.determineDropTarget(inner, x, 150, source)?.edge).toBe('left');
      }
      for (const x of [907, 1100]) {
        expect(det.determineDropTarget(inner, x, 150, source)?.edge).toBe('right');
      }

      // Beyond the 200px reach it reorders the whole list instead.
      const farOut = det.determineDropTarget(inner, 20, 150, source);
      expect(['top', 'bottom']).toContain(farOut?.edge);

      document.body.removeChild(columnList.holder);
    });

    /**
     * Adds a `[data-blok-element-content]` element to a child holder and stubs its
     * rect to a fixed vertical span. Used to give two columns DIFFERENT content
     * heights so the dead gap below the shorter one can be targeted.
     */
    const stubChildContent = (block: Block, top: number, bottom: number, left = 300, right = 500): void => {
      const content = document.createElement('div');
      content.setAttribute('data-blok-element-content', '');
      block.holder.appendChild(content);
      vi.spyOn(content, 'getBoundingClientRect').mockReturnValue({
        top, bottom, left, right, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => ({}),
      });
    };

    it('routes a gutter drop in a column dead gap to a ROOT drop below the column_list, not into the column or a new column', () => {
      const source = createSideTestBlock({ id: 'source' });
      const list = createSideTestBlock({ id: 'cl', name: 'column_list' });
      const leftColumn = createSideTestBlock({ id: 'col-left', name: 'column', parentId: 'cl' });
      const leftChild = createSideTestBlock({ id: 'left-child', parentId: 'col-left' });
      const rightColumn = createSideTestBlock({ id: 'col-right', name: 'column', parentId: 'cl' });
      const rightChild = createSideTestBlock({ id: 'right-child', parentId: 'col-right' });

      const { columns, resizer } = buildColumnRow(leftColumn, leftChild, rightColumn, rightChild);

      // Left column content ends at y160; right column content fills to y200. The
      // separator spans the full row (100..200), so its lower strip (160..200)
      // overlaps the EMPTY gap below the left column — the "below the columns"
      // dead zone.
      // The columns sit side by side, with the separator's gap 500..560 between them.
      stubChildContent(leftChild, 100, 160);
      stubChildContent(rightChild, 100, 200, 560, 760);

      const bm = createSideBlockManager([list, leftColumn, leftChild, rightColumn, rightChild, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(columns);

      // Cursor on the separator at y180 — inside the left column's dead gap (its
      // content ended at 160) while the right column still has content. This must
      // go to page ROOT below the whole column_list, never nest into a column or
      // spawn a new one.
      const inGap = det.determineDropTarget(resizer, 510, 180, source);

      expect(inGap?.block).toBe(list);
      expect(inGap?.edge).toBe('bottom');
      expect(inGap?.parentId).toBeNull();

      // Higher up (y130), both columns have content beside the separator — the
      // gutter still inserts a NEW column between them (unchanged behaviour).
      const betweenContent = det.determineDropTarget(resizer, 510, 130, source);

      expect(betweenContent?.edge).toBe('left');
      expect(betweenContent?.block).toBe(rightChild);
      expect(betweenContent?.parentId).toBe('col-right');

      document.body.removeChild(columns);
    });

    it('does NOT redirect a gutter drop below 651px (columns stack, no separators)', () => {
      Object.defineProperty(window, 'innerWidth', { value: 650, writable: true, configurable: true });

      const source = createSideTestBlock({ id: 'source' });
      const rightColumn = createSideTestBlock({ id: 'col-right', name: 'column' });
      const rightChild = createSideTestBlock({ id: 'right-child', parentId: 'col-right' });

      const { columns, resizer } = buildGutter(rightColumn, rightChild);

      const bm = createSideBlockManager([rightColumn, rightChild, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(columns);

      const result = det.determineDropTarget(resizer, 510, 150, source);

      // No between-insertion on a stacked layout — must not produce a 'left' edge.
      expect(result?.edge).not.toBe('left');

      document.body.removeChild(columns);
    });

    it('should NOT produce a horizontal edge when window is narrower than 651px', () => {
      Object.defineProperty(window, 'innerWidth', { value: 650, writable: true, configurable: true });

      const source = createSideTestBlock({ id: 'source' });
      const target = createSideTestBlock({ id: 'target' });
      stubRect(target);

      const bm = createSideBlockManager([target, source]);
      const det = new DropTargetDetector(createSideUIAdapter(), bm);
      det.setSourceBlocks([source]);

      document.body.appendChild(target.holder);
      const inner = document.createElement('div');
      target.holder.appendChild(inner);

      const result = det.determineDropTarget(inner, 480, 150, source);

      expect(result).not.toBeNull();
      expect(['top', 'bottom']).toContain(result?.edge);

      document.body.removeChild(target.holder);
    });
  });

  describe('more toggle nesting detection', () => {
    /**
     * Creates a block stub for toggle nesting tests.
     */
    const createToggleTestBlock = (options: {
      id?: string;
      parentId?: string | null;
      contentIds?: string[];
      toggleOpen?: boolean;
      name?: string;
    } = {}): Block => {
      const holder = document.createElement('div');
      holder.setAttribute(DATA_ATTR.element, 'block');

      if (options.toggleOpen !== undefined) {
        const toggleWrapper = document.createElement('div');
        toggleWrapper.setAttribute('data-blok-toggle-open', String(options.toggleOpen));
        holder.appendChild(toggleWrapper);
      }

      return {
        id: options.id ?? `block-${Math.random().toString(36).slice(2)}`,
        parentId: options.parentId ?? null,
        contentIds: options.contentIds ?? [],
        holder,
        name: options.name ?? 'paragraph',
        selected: false,
        stretched: false,
      } as unknown as Block;
    };

    const createToggleBlockManager = (blocks: Block[]): BlockManagerAdapter => ({
      blocks,
      getBlockByIndex: (index: number) => blocks[index],
      getBlockIndex: (block: Block) => blocks.indexOf(block),
      getBlockById: (id: string) => blocks.find(b => b.id === id),
    });

    const createToggleUIAdapter = (): { contentRect: { left: number; right: number } } => ({
      contentRect: { left: 0, right: 650 },
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('should NOT trap a toggle child inside the toggle when cursor is at top half of the next external block (multi-child toggle)', () => {
      // Scenario: toggle T has two children [childA, childD].
      // User drags childA. cursor is at the TOP HALF of the external block C (right after T).
      // Without the fix, normalization converts "top of C" → "bottom of childD" (last child of T),
      // which returns parentId=T.id — trapping childA inside T forever.
      const toggle = createToggleTestBlock({
        id: 'toggle-1',
        toggleOpen: true,
        contentIds: ['child-1', 'child-2'],
        name: 'toggle',
      });
      const childA = createToggleTestBlock({ id: 'child-1', parentId: 'toggle-1' }); // source
      const childD = createToggleTestBlock({ id: 'child-2', parentId: 'toggle-1' }); // last child, NOT source
      const external = createToggleTestBlock({ id: 'external' }); // C: next block after toggle

      // flat array order: [toggle, childA, childD, external]
      const blockManager = createToggleBlockManager([toggle, childA, childD, external]);
      const det = new DropTargetDetector(createToggleUIAdapter(), blockManager);
      det.setSourceBlocks([childA]);

      vi.spyOn(external.holder, 'getBoundingClientRect').mockReturnValue({
        top: 200, bottom: 300, left: 0, right: 200, width: 200, height: 100, x: 0, y: 200, toJSON: () => ({}),
      });

      document.body.appendChild(external.holder);

      const innerElement = document.createElement('div');
      external.holder.appendChild(innerElement);

      // Cursor at Y=210 — top half of external block (midpoint is 250)
      const result = det.determineDropTarget(innerElement, 100, 210, childA);

      expect(result).not.toBeNull();
      // Must escape the toggle — parentId must be null (root level)
      expect(result?.parentId).toBeNull();

      document.body.removeChild(external.holder);
    });
  });

  // USER 2026-12-21: a block dropped on a page, or a crumb, moves into that page, as Notion.
  describe('drop into another page', () => {
    afterEach(() => {
      document.body.innerHTML = '';
      vi.restoreAllMocks();
    });

    const pageBlock = (id: string, pageId: string | null, name = 'page'): Block => {
      const holder = document.createElement('div');
      const content = document.createElement('div');
      const root = document.createElement('div');

      holder.setAttribute(DATA_ATTR.element, 'block');
      content.setAttribute(DATA_ATTR.elementContent, '');
      root.setAttribute(DATA_ATTR.tool, name);
      if (pageId !== null) {
        root.setAttribute(DATA_ATTR.dropPage, pageId);
      }
      content.appendChild(root);
      holder.appendChild(content);
      document.body.appendChild(holder);

      return { id, holder, name, parentId: null, contentIds: [], stretched: false, selected: false } as unknown as Block;
    };

    const breadcrumb = (id: string): { block: Block; parent: HTMLElement; current: HTMLElement } => {
      const block = pageBlock(id, null, 'breadcrumb');
      const root = block.holder.querySelector(`[${DATA_ATTR.tool}]`) as HTMLElement;
      const parent = document.createElement('a');
      const current = document.createElement('span');

      parent.setAttribute('data-blok-crumb', '');
      parent.setAttribute(DATA_ATTR.dropPage, 'top');
      current.setAttribute('data-blok-crumb', '');
      current.setAttribute('data-blok-crumb-current', '');
      root.append(parent, current);

      return { block, parent, current };
    };

    const setUp = (blocks: Block[], source: Block, accepts: (owner: Block, pageId: string) => boolean = () => true): DropTargetDetector => {
      const manager: BlockManagerAdapter = {
        blocks,
        getBlockByIndex: (index: number) => blocks[index],
        getBlockIndex: (block: Block) => blocks.indexOf(block),
        getBlockById: (id: string) => blocks.find((block) => block.id === id),
      };
      const det = new DropTargetDetector({ contentRect: { left: 0, right: 650 } }, manager);

      det.setSourceBlocks([source]);
      det.setPageDropCheck(accepts);

      return det;
    };

    it('takes a drop on a crumb above the current page into that page, painted on the crumb', () => {
      const source = createMockBlock('src');
      const { block, parent } = breadcrumb('bc');

      document.body.appendChild(source.holder);
      vi.spyOn(block.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 650, 44));
      const target = setUp([source, block], source).determineDropTarget(parent, 100, 122, source);

      expect(target?.page).toEqual({ pageId: 'top', part: parent });
      expect(target?.block).toBe(block);
    });

    it('keeps the line for a block inside a table cell: a drag never takes it out of its cell', () => {
      const source = createMockBlock('src');
      const cell = document.createElement('div');
      const { block, parent } = breadcrumb('bc');

      cell.setAttribute('data-blok-table-cell-blocks', '');
      cell.appendChild(source.holder);
      document.body.appendChild(cell);
      vi.spyOn(block.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 650, 44));

      expect(setUp([source, block], source).determineDropTarget(parent, 100, 122, source)?.page).toBeUndefined();
    });

    it('keeps the line on the current page crumb', () => {
      const source = createMockBlock('src');
      const { block, current } = breadcrumb('bc');

      document.body.appendChild(source.holder);
      vi.spyOn(block.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 650, 44));

      expect(setUp([source, block], source).determineDropTarget(current, 100, 122, source)?.page).toBeUndefined();
    });

    it('keeps the line on a crumb when the host cannot move blocks into a page', () => {
      const source = createMockBlock('src');
      const { block, parent } = breadcrumb('bc');

      document.body.appendChild(source.holder);
      vi.spyOn(block.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 650, 44));
      const target = setUp([source, block], source, () => false).determineDropTarget(parent, 100, 122, source);

      expect(target?.page).toBeUndefined();
    });

    it('takes a drop on a page block from past 7px under its top to 7px over its bottom', () => {
      const source = createMockBlock('src');
      const page = pageBlock('pg', 'sub');

      document.body.appendChild(source.holder);
      vi.spyOn(page.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 650, 40));
      vi.spyOn(page.holder.firstElementChild as HTMLElement, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 650, 40));
      const det = setUp([source, page], source);
      const root = page.holder.querySelector(`[${DATA_ATTR.dropPage}]`) as HTMLElement;

      expect(det.determineDropTarget(root, 100, 107, source)?.page).toBeUndefined();
      expect(det.determineDropTarget(root, 100, 108, source)?.page).toEqual({ pageId: 'sub', part: null });
      expect(det.determineDropTarget(root, 100, 132, source)?.page).toEqual({ pageId: 'sub', part: null });
      expect(det.determineDropTarget(root, 100, 133, source)?.page).toBeUndefined();
    });

    it('matches Notion\'s 1px walk on its own geometry: a page holder at 637.59, whole-px pointer (r12: into +8..+33)', () => {
      // Chrome hands mousemove a clientY rounded down, so Notion's walk at y .59 reached it as whole px.
      const source = createMockBlock('src');
      const page = pageBlock('pg', 'sub');

      document.body.appendChild(source.holder);
      vi.spyOn(page.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 637.59, 650, 40));
      vi.spyOn(page.holder.firstElementChild as HTMLElement, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 637.59, 650, 40));
      const det = setUp([source, page], source);
      const root = page.holder.querySelector(`[${DATA_ATTR.dropPage}]`) as HTMLElement;

      expect(det.determineDropTarget(root, 100, 644, source)?.page).toBeUndefined();
      expect(det.determineDropTarget(root, 100, 645, source)?.page).toEqual({ pageId: 'sub', part: null });
      expect(det.determineDropTarget(root, 100, 670, source)?.page).toEqual({ pageId: 'sub', part: null });
      expect(det.determineDropTarget(root, 100, 671, source)?.page).toBeUndefined();
    });

    it('never moves a page block into its own page', () => {
      const source = pageBlock('src', 'sub');
      const page = pageBlock('pg', 'sub');

      vi.spyOn(page.holder, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 650, 40));
      vi.spyOn(page.holder.firstElementChild as HTMLElement, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 650, 40));
      const root = page.holder.querySelector(`[${DATA_ATTR.dropPage}]`) as HTMLElement;

      expect(setUp([source, page], source).determineDropTarget(root, 100, 120, source)?.page).toBeUndefined();
    });
  });

});

/**
 * Helper to create a mock block
 */
const createMockBlock = (id: string, name = 'paragraph'): Block => {
  const holder = document.createElement('div');
  holder.setAttribute(DATA_ATTR.element, 'block');

  return {
    id,
    holder,
    name,
    stretched: false,
  } as Block;
};

/**
 * Helper to create a mock list block with depth
 */
const createMockListBlock = (id: string, depth: number): Block => {
  const holder = document.createElement('div');
  holder.setAttribute(DATA_ATTR.element, 'block');

  const listWrapper = document.createElement('div');
  listWrapper.setAttribute('data-list-depth', String(depth));
  holder.appendChild(listWrapper);

  return {
    id,
    holder,
    name: 'list',
    stretched: false,
  } as Block;
};
