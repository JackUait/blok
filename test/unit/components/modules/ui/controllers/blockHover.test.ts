import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlockHoverController } from '../../../../../../src/components/modules/uiControllers/controllers/blockHover';
import { BlockHovered } from '../../../../../../src/components/events/BlockHovered';
import { holdGutter, releaseGutter } from '../../../../../../src/components/utils/gutter-hold';
import type { Block } from '../../../../../../src/components/block';
import type { BlokModules } from '../../../../../../src/types-internal/blok-modules';
import type { BlokConfig } from '../../../../../../types';
import type { ModuleConfig } from '../../../../../../src/types-internal/module-config';

const createBlokStub = (): BlokModules => {
  return {
    BlockManager: {
      blocks: [],
      getBlockByChildNode: vi.fn(),
      // Mirrors the real rule: a column or a tab is never a unit; the column list is (RULES C5).
      isSelectionUnit: vi.fn((block: Block) => block.name !== 'column' && block.name !== 'tab'),
    },
    Toolbar: {
      opened: false,
      close: vi.fn(),
      closeOnHoverLeave: vi.fn(),
      settleAt: vi.fn(),
      toolbox: { opened: false },
    },
    BlockSettings: {
      opened: false,
      isOpening: false,
    },
    InlineToolbar: {
      opened: false,
    },
    DragManager: {
      isDragging: false,
    },
  } as unknown as BlokModules;
};

describe('BlockHoverController', () => {
  const controllers: BlockHoverController[] = [];

  const createBlockHoverController = (options?: {
    blokOverrides?: Partial<BlokModules>;
    configOverrides?: Partial<BlokConfig>;
  }): {
    controller: BlockHoverController;
    blok: BlokModules;
    eventsDispatcher: ModuleConfig['eventsDispatcher'];
  } => {
    const eventsDispatcher = {
      on: vi.fn(),
      off: vi.fn(),
      emit: vi.fn(),
    } as unknown as ModuleConfig['eventsDispatcher'];

    const blok = createBlokStub();

    if (options?.blokOverrides) {
      Object.assign(blok, options.blokOverrides);
    }

    const controller = new BlockHoverController({
      config: {
        holder: document.createElement('div'),
        minHeight: 50,
        ...options?.configOverrides,
      },
      eventsDispatcher: eventsDispatcher,
    });

    controller.state = blok;

    // Register for cleanup
    controllers.push(controller);

    return { controller, blok, eventsDispatcher };
  };

  const createMockBlock = (id: string, top: number, bottom: number): Block => {
    const holder = document.createElement('div');
    const rect = {
      left: 100,
      right: 700,
      top,
      bottom,
      width: 600,
      height: bottom - top,
      x: 100,
      y: top,
      toJSON: () => ({}),
    };

    vi.spyOn(holder, 'getBoundingClientRect').mockReturnValue(rect);

    const block = {
      id,
      name: 'paragraph',
      holder,
      tool: {
        // Mirrors the real column / column_list declarations.
        get isLayout(): boolean {
          return block.name === 'column' || block.name === 'column_list';
        },
      },
    };

    return block as unknown as Block;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    // Disable all controllers to remove event listeners
    controllers.forEach((controller) => {
      (controller as unknown as { disable: () => void }).disable();
    });
    controllers.length = 0;

    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  describe('initialization', () => {
    it('creates controller with dependencies', () => {
      const { controller } = createBlockHoverController();

      expect(controller).toBeInstanceOf(BlockHoverController);
    });

    it('can be enabled and disabled', () => {
      const { controller } = createBlockHoverController();

      expect(() => {
        (controller as unknown as { enable: () => void }).enable();
        (controller as unknown as { disable: () => void }).disable();
      }).not.toThrow();
    });

    it('resets hover state', () => {
      const { controller } = createBlockHoverController();

      (controller as unknown as {
        blockHoveredState: { lastHoveredBlockId: string | null };
      }).blockHoveredState.lastHoveredBlockId = 'block-1';

      controller.resetHoverState();

      expect(
        (controller as unknown as {
          blockHoveredState: { lastHoveredBlockId: string | null };
        }).blockHoveredState.lastHoveredBlockId
      ).toBeNull();
    });
  });

  describe('a tool that holds the gutter', () => {
    const setUp = (): ReturnType<typeof createBlockHoverController> & { move: () => void } => {
      const harness = createBlockHoverController();
      const block = createMockBlock('block-1', 100, 200);
      const wrapper = document.createElement('div');

      wrapper.setAttribute('data-blok-testid', 'block-wrapper');
      document.body.appendChild(wrapper);
      (harness.controller as unknown as { enable: () => void }).enable();
      (harness.blok.BlockManager as { blocks: Block[] }).blocks = [block];
      vi.mocked(harness.blok.BlockManager.getBlockByChildNode).mockReturnValue(block);

      return {
        ...harness,
        move: () => {
          wrapper.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 150, clientY: 150 }));
          vi.advanceTimersByTime(50);
        },
      };
    };

    it('answers no hover until the tool lets go', () => {
      const { eventsDispatcher, move } = setUp();

      holdGutter();
      move();
      expect(eventsDispatcher.emit).not.toHaveBeenCalled();

      releaseGutter();
      move();
      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, expect.objectContaining({ block: expect.objectContaining({ id: 'block-1' }) }));
    });

    it('places the gutter at the point the tool names, and nowhere without one', () => {
      const { blok } = setUp();

      holdGutter();
      releaseGutter();
      expect(blok.Toolbar.settleAt).not.toHaveBeenCalled();

      holdGutter();
      releaseGutter({ x: 12, y: 34 });
      expect(blok.Toolbar.settleAt).toHaveBeenCalledWith({ x: 12, y: 34 });
    });
  });

  describe('direct block hover detection', () => {
    it('emits BlockHovered event when hovering over block wrapper', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const block = createMockBlock('block-1', 100, 200);
      const blockWrapper = document.createElement('div');

      blockWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      document.body.appendChild(blockWrapper);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(block);

      const event = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 150,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: blockWrapper });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block,
        target: blockWrapper,
      });
    });

    // r19 db-table-column-reorder: Notion shows no block gutter while a column header slides.
    it('lets go of the block while the pointer is on a floating copy with its own controls', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const block = createMockBlock('block-1', 100, 200);
      const copy = document.createElement('div');

      Object.assign(blok.Toolbar, { opened: true });
      copy.setAttribute('data-blok-own-controls', '');
      document.body.appendChild(copy);
      (controller as unknown as { enable: () => void }).enable();
      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(block);

      copy.dispatchEvent(new MouseEvent('mousemove', { clientX: 400, clientY: 150, bubbles: true }));
      vi.runAllTimers();

      expect(eventsDispatcher.emit).not.toHaveBeenCalledWith(BlockHovered, expect.anything());
      expect(blok.Toolbar.closeOnHoverLeave).toHaveBeenCalled();
    });

    it('does not emit duplicate events for same block', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const block = createMockBlock('block-1', 100, 200);
      const blockWrapper = document.createElement('div');

      blockWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      document.body.appendChild(blockWrapper);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(block);

      const event = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 150,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: blockWrapper });

      document.dispatchEvent(event);
      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledTimes(1);
      // Verify that the single emitted event was for the correct block
      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block,
        target: blockWrapper,
      });
    });

    it('does not emit event when block not found', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const blockWrapper = document.createElement('div');

      blockWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      document.body.appendChild(blockWrapper);

      (controller as unknown as { enable: () => void }).enable();

      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(undefined);

      const event = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 150,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: blockWrapper });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).not.toHaveBeenCalled();
    });

    it('emits event when moving to different block', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const block1 = createMockBlock('block-1', 100, 200);
      const block2 = createMockBlock('block-2', 200, 300);
      const blockWrapper1 = document.createElement('div');
      const blockWrapper2 = document.createElement('div');

      blockWrapper1.setAttribute('data-blok-testid', 'block-wrapper');
      blockWrapper2.setAttribute('data-blok-testid', 'block-wrapper');
      document.body.appendChild(blockWrapper1);
      document.body.appendChild(blockWrapper2);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block1, block2];
      vi.mocked(blok.BlockManager.getBlockByChildNode)
        .mockReturnValueOnce(block1)
        .mockReturnValueOnce(block2);

      const event1 = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 150,
        bubbles: true,
      });
      Object.defineProperty(event1, 'target', { value: blockWrapper1 });

      const event2 = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 250,
        bubbles: true,
      });
      Object.defineProperty(event2, 'target', { value: blockWrapper2 });

      document.dispatchEvent(event1);
      document.dispatchEvent(event2);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledTimes(2);
      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: block1,
        target: blockWrapper1,
      });
      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: block2,
        target: blockWrapper2,
      });
    });
  });

  describe('nearest block detection (LTR)', () => {
    it('finds nearest block when cursor is to the left of content area', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();

      const block = createMockBlock('block-1', 150, 250);
      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];

      // Cursor is to the left of content, nearest block detection finds block by Y
      const event = new MouseEvent('mousemove', {
        clientX: 50, // Left of content area
        clientY: 200,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: nonBlockElement });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block,
        target: block.holder,
      });
    });

    it('finds nearest block when cursor is inside content area but not on a block element', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();

      const block = createMockBlock('block-1', 150, 250);
      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];

      // Cursor is inside the content area but not on a block element
      const event = new MouseEvent('mousemove', {
        clientX: 400, // Inside content area (100 < 400 < 700)
        clientY: 200,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: nonBlockElement });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block,
        target: block.holder,
      });
    });

    it('finds correct block by Y position when cursor is outside content area', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();

      const block1 = createMockBlock('block-1', 100, 200);
      const block2 = createMockBlock('block-2', 200, 300);
      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block1, block2];

      // Cursor is outside content area and at Y position of block2
      const event = new MouseEvent('mousemove', {
        clientX: 50, // Outside content area
        clientY: 250, // Within block2's vertical range
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: nonBlockElement });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: block2,
        target: block2.holder,
      });
    });
  });

  describe('nearest block detection (hover zone with real content element)', () => {
    /**
     * Like createMockBlock, but the holder contains a [data-blok-element-content]
     * child with a mocked rect, so emitNearestBlockHoveredInZone takes the
     * zone-check path instead of the no-content fallback.
     */
    const createMockBlockWithContent = (
      id: string,
      top: number,
      bottom: number,
      contentLeft: number,
      contentRight: number
    ): Block => {
      const block = createMockBlock(id, top, bottom);
      const content = document.createElement('div');

      content.setAttribute('data-blok-element-content', '');
      vi.spyOn(content, 'getBoundingClientRect').mockReturnValue({
        left: contentLeft,
        right: contentRight,
        top,
        bottom,
        width: contentRight - contentLeft,
        height: bottom - top,
        x: contentLeft,
        y: top,
        toJSON: () => ({}),
      });
      block.holder.appendChild(content);

      return block;
    };

    const dispatchMouseMoveAt = (clientX: number, clientY: number): void => {
      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      const event = new MouseEvent('mousemove', {
        clientX,
        clientY,
        bubbles: true,
      });

      Object.defineProperty(event, 'target', { value: nonBlockElement });
      document.dispatchEvent(event);
      vi.runAllTimers();
    };

    it('emits when the cursor is inside the content column, even far from both edges', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();

      /**
       * Wide content column (64..784, like a 720px column behind a 56px gutter).
       * Cursor x=668 sits inside the column but more than 100px from both edges —
       * the exact geometry of the "toolbar when cursor is below all blocks" e2e.
       */
      const block = createMockBlockWithContent('block-1', 100, 138, 64, 784);

      (controller as unknown as { enable: () => void }).enable();
      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];

      dispatchMouseMoveAt(668, 300);

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block,
        target: block.holder,
      });
    });

    it('emits when the cursor is within 100px outside the content edge', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();

      const block = createMockBlockWithContent('block-1', 100, 138, 64, 784);

      (controller as unknown as { enable: () => void }).enable();
      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];

      dispatchMouseMoveAt(850, 300);

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block,
        target: block.holder,
      });
    });

    it('does not emit when the cursor is beyond the zone outside the content edge', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();

      const block = createMockBlockWithContent('block-1', 100, 138, 64, 784);

      (controller as unknown as { enable: () => void }).enable();
      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];

      dispatchMouseMoveAt(950, 300);

      expect(eventsDispatcher.emit).not.toHaveBeenCalled();
    });

    describe('pointer away from the editor', () => {
      const createWrapper = (top: number, bottom: number): HTMLElement => {
        const wrapper = document.createElement('div');

        vi.spyOn(wrapper, 'getBoundingClientRect').mockReturnValue({
          left: 0,
          right: 900,
          top,
          bottom,
          width: 900,
          height: bottom - top,
          x: 0,
          y: top,
          toJSON: () => ({}),
        });
        document.body.appendChild(wrapper);

        return wrapper;
      };

      const setUp = (): ReturnType<typeof createBlockHoverController> & { block: Block } => {
        const setup = createBlockHoverController();
        const block = createMockBlockWithContent('block-1', 300, 338, 200, 700);

        setup.controller.setWrapperElement(createWrapper(250, 800));
        (setup.controller as unknown as { enable: () => void }).enable();
        (setup.blok.BlockManager as { blocks: typeof setup.blok.BlockManager.blocks }).blocks = [block];
        (setup.blok.Toolbar as unknown as { opened: boolean }).opened = true;

        return { ...setup, block };
      };

      it('hides the controls when the pointer is above the editor (e.g. over the page title)', () => {
        const { blok, eventsDispatcher } = setUp();

        dispatchMouseMoveAt(400, 200);

        expect(blok.Toolbar.closeOnHoverLeave).toHaveBeenCalled();
        expect(eventsDispatcher.emit).not.toHaveBeenCalled();
      });

      it('hides the controls when the pointer is below the editor', () => {
        const { blok, eventsDispatcher } = setUp();

        dispatchMouseMoveAt(400, 900);

        expect(blok.Toolbar.closeOnHoverLeave).toHaveBeenCalled();
        expect(eventsDispatcher.emit).not.toHaveBeenCalled();
      });

      it('hides the controls when the pointer is beyond the side hover zone', () => {
        const { blok } = setUp();

        dispatchMouseMoveAt(850, 400);

        expect(blok.Toolbar.closeOnHoverLeave).toHaveBeenCalled();
      });

      it('keeps the controls when the pointer is in the gutter inside the editor', () => {
        const { blok, eventsDispatcher, block } = setUp();

        dispatchMouseMoveAt(150, 500);

        expect(blok.Toolbar.closeOnHoverLeave).not.toHaveBeenCalled();
        expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
          block,
          target: block.holder,
        });
      });

      it('keeps the controls while a mouse button is held (a drag gesture left the editor)', () => {
        const { blok } = setUp();
        const outside = document.createElement('div');

        document.body.appendChild(outside);

        const event = new MouseEvent('mousemove', { clientX: 400, clientY: 100, buttons: 1, bubbles: true });

        Object.defineProperty(event, 'target', { value: outside });
        document.dispatchEvent(event);
        vi.runAllTimers();

        expect(blok.Toolbar.closeOnHoverLeave).not.toHaveBeenCalled();
      });

      it('keeps the controls while a menu is open', () => {
        const { blok } = setUp();

        (blok.BlockSettings as unknown as { opened: boolean }).opened = true;

        dispatchMouseMoveAt(400, 200);

        expect(blok.Toolbar.closeOnHoverLeave).not.toHaveBeenCalled();
      });
    });
  });

  describe('nearest block detection (RTL)', () => {
    it('finds nearest block when cursor is to the right of content area (RTL)', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();

      const block = createMockBlock('block-1', 150, 250);
      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];

      // Cursor is to the right of content area, nearest block detection finds block by Y
      const event = new MouseEvent('mousemove', {
        clientX: 750, // Right of content area
        clientY: 200,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: nonBlockElement });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block,
        target: block.holder,
      });
    });

    it('finds nearest block when cursor is inside content area but not on a block element (RTL)', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();

      const block = createMockBlock('block-1', 150, 250);
      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];

      // Cursor is inside the content area but not on a block element
      const event = new MouseEvent('mousemove', {
        clientX: 400, // Inside content area (100 < 400 < 700)
        clientY: 200,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: nonBlockElement });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block,
        target: block.holder,
      });
    });
  });

  describe('throttling', () => {
    it('throttles mousemove events', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const block = createMockBlock('block-1', 100, 200);
      const blockWrapper = document.createElement('div');

      blockWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      document.body.appendChild(blockWrapper);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(block);

      // Trigger multiple rapid events
      for (let i = 0; i < 10; i++) {
        const event = new MouseEvent('mousemove', {
          clientX: 400 + i,
          clientY: 150 + i,
          bubbles: true,
        });
        Object.defineProperty(event, 'target', { value: blockWrapper });
        document.dispatchEvent(event);
      }

      vi.runAllTimers();

      // Should be throttled, not all 10 events processed
      expect(eventsDispatcher.emit).toHaveBeenCalledTimes(1);
      // Verify that the throttled event was for the correct block
      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block,
        target: blockWrapper,
      });
    });
  });

  describe('table cell hover', () => {
    it('emits BlockHovered for the table block when hovering over a nested cell block', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const tableBlock = createMockBlock('table-block', 100, 400);

      /**
       * Build DOM hierarchy matching the real table structure:
       * Table Block wrapper (data-blok-testid="block-wrapper")
       *   └── Cell Blocks Container (data-blok-table-cell-blocks)
       *       └── Nested Block wrapper (data-blok-testid="block-wrapper")
       *           └── Paragraph content
       */
      const tableWrapper = tableBlock.holder;

      tableWrapper.setAttribute('data-blok-testid', 'block-wrapper');

      const cellBlocksContainer = document.createElement('div');

      cellBlocksContainer.setAttribute('data-blok-table-cell-blocks', '');
      tableWrapper.appendChild(cellBlocksContainer);

      const nestedBlockWrapper = document.createElement('div');

      nestedBlockWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      cellBlocksContainer.appendChild(nestedBlockWrapper);

      const paragraphContent = document.createElement('p');

      paragraphContent.textContent = 'Cell text';
      nestedBlockWrapper.appendChild(paragraphContent);

      document.body.appendChild(tableWrapper);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [tableBlock];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(tableBlock);

      const event = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 250,
        bubbles: true,
      });

      Object.defineProperty(event, 'target', { value: paragraphContent });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: tableBlock,
        target: paragraphContent,
      });

      /**
       * Verify getBlockByChildNode was called with the TABLE wrapper, not the nested one
       */
      expect(blok.BlockManager.getBlockByChildNode).toHaveBeenCalledWith(tableWrapper);
    });
  });

  describe('container empty hint (data-blok-child-stand-in)', () => {
    const setUp = (): ReturnType<typeof createBlockHoverController> & { block: Block; hint: HTMLElement; title: HTMLElement } => {
      const setup = createBlockHoverController();
      const block = createMockBlock('toggle-block', 100, 300);
      const title = document.createElement('div');
      const hint = document.createElement('div');

      block.holder.setAttribute('data-blok-testid', 'block-wrapper');
      hint.setAttribute('data-blok-child-stand-in', '');
      block.holder.append(title, hint);
      document.body.appendChild(block.holder);
      (setup.controller as unknown as { enable: () => void }).enable();
      (setup.blok.BlockManager as { blocks: typeof setup.blok.BlockManager.blocks }).blocks = [block];
      vi.mocked(setup.blok.BlockManager.getBlockByChildNode).mockReturnValue(block);
      (setup.blok.Toolbar as unknown as { opened: boolean }).opened = true;

      return { ...setup, block, hint, title };
    };

    const moveOver = (target: Element): void => {
      const event = new MouseEvent('mousemove', { clientX: 300, clientY: 200, bubbles: true });

      Object.defineProperty(event, 'target', { value: target });
      document.dispatchEvent(event);
      vi.runAllTimers();
    };

    it('hides the controls while the pointer is over the hint', () => {
      const { blok, eventsDispatcher, hint } = setUp();

      moveOver(hint);

      expect(blok.Toolbar.closeOnHoverLeave).toHaveBeenCalled();
      expect(eventsDispatcher.emit).not.toHaveBeenCalled();
    });

    // The hover handler is throttled: a move queued over the hint can run just
    // after a click replaced the hint with the block it created. That hidden
    // hint stands in for nothing and must not close the new block's toolbar.
    it('keeps the controls when a late move lands on a hint that is no longer shown', () => {
      const { blok, hint } = setUp();

      Object.assign(hint, { checkVisibility: () => false });
      moveOver(hint);

      expect(blok.Toolbar.closeOnHoverLeave).not.toHaveBeenCalled();
    });

    // The hint sits inside its block, so leaving it for the block's own line
    // must count as a new hover even though the block id did not change.
    it('brings the controls back when the pointer leaves the hint for the same block', () => {
      const { eventsDispatcher, block, hint, title } = setUp();

      moveOver(title);
      moveOver(hint);
      vi.mocked(eventsDispatcher.emit).mockClear();
      moveOver(title);

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, { block, target: title });
    });
  });

  describe('callout child toolbar (data-blok-child-toolbar)', () => {
    it('resolves first child to parent when container has data-blok-child-toolbar', () => {
      /**
       * The first child of a callout overlaps with the emoji icon.
       * On hover, it should resolve to the parent callout so the callout's
       * own toolbar controls display normally outside the callout.
       */
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const calloutBlock = createMockBlock('callout-block', 100, 400);

      const calloutWrapper = calloutBlock.holder;

      calloutWrapper.setAttribute('data-blok-testid', 'block-wrapper');

      const childrenContainer = document.createElement('div');

      childrenContainer.setAttribute('data-blok-toggle-children', '');
      childrenContainer.setAttribute('data-blok-child-toolbar', '');
      calloutWrapper.appendChild(childrenContainer);

      const firstChildWrapper = document.createElement('div');

      firstChildWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      childrenContainer.appendChild(firstChildWrapper);

      const paragraphContent = document.createElement('p');

      paragraphContent.textContent = 'First child text';
      firstChildWrapper.appendChild(paragraphContent);

      document.body.appendChild(calloutWrapper);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [calloutBlock];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(calloutBlock);

      const event = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 150,
        bubbles: true,
      });

      Object.defineProperty(event, 'target', { value: paragraphContent });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: calloutBlock,
        target: paragraphContent,
      });

      // First child resolves to the PARENT callout wrapper
      expect(blok.BlockManager.getBlockByChildNode).toHaveBeenCalledWith(calloutWrapper);
    });

    it('resolves the first drawn child to the callout when the first child draws nothing', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const calloutBlock = createMockBlock('callout-block', 100, 400);
      const emptyFirstChild = createMockBlock('empty-columns', 120, 120);
      const lineChild = createMockBlock('line', 120, 160);
      const calloutWrapper = calloutBlock.holder;
      const childrenContainer = document.createElement('div');
      const lineContent = document.createElement('p');

      calloutWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      childrenContainer.setAttribute('data-blok-toggle-children', '');
      childrenContainer.setAttribute('data-blok-child-toolbar', '');
      emptyFirstChild.holder.setAttribute('data-blok-testid', 'block-wrapper');
      lineChild.holder.setAttribute('data-blok-testid', 'block-wrapper');
      lineChild.holder.appendChild(lineContent);
      childrenContainer.append(emptyFirstChild.holder, lineChild.holder);
      calloutWrapper.appendChild(childrenContainer);
      document.body.appendChild(calloutWrapper);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [calloutBlock, emptyFirstChild, lineChild];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(calloutBlock);

      const event = new MouseEvent('mousemove', { clientX: 400, clientY: 140, bubbles: true });

      Object.defineProperty(event, 'target', { value: lineContent });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(blok.BlockManager.getBlockByChildNode).toHaveBeenCalledWith(calloutWrapper);
      expect(blok.BlockManager.getBlockByChildNode).not.toHaveBeenCalledWith(lineChild.holder);
      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, expect.objectContaining({ block: calloutBlock }));
    });

    it('emits BlockHovered for non-first child when container has data-blok-child-toolbar', () => {
      /**
       * Non-first children of a callout get their own toolbar inside the callout.
       * Hovering over a non-first child should emit BlockHovered for the child itself.
       */
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const calloutBlock = createMockBlock('callout-block', 100, 400);
      const secondChild = createMockBlock('child-2', 200, 250);

      const calloutWrapper = calloutBlock.holder;

      calloutWrapper.setAttribute('data-blok-testid', 'block-wrapper');

      const childrenContainer = document.createElement('div');

      childrenContainer.setAttribute('data-blok-toggle-children', '');
      childrenContainer.setAttribute('data-blok-child-toolbar', '');
      calloutWrapper.appendChild(childrenContainer);

      // First child (not the one being hovered)
      const firstChildWrapper = createMockBlock('child-1', 150, 200).holder;

      firstChildWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      childrenContainer.appendChild(firstChildWrapper);

      // Second child (the one being hovered)
      const secondChildWrapper = secondChild.holder;

      secondChildWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      childrenContainer.appendChild(secondChildWrapper);

      const paragraphContent = document.createElement('p');

      paragraphContent.textContent = 'Second child text';
      secondChildWrapper.appendChild(paragraphContent);

      document.body.appendChild(calloutWrapper);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [calloutBlock, secondChild];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(secondChild);

      const event = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 225,
        bubbles: true,
      });

      Object.defineProperty(event, 'target', { value: paragraphContent });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: secondChild,
        target: paragraphContent,
      });

      // Non-first child keeps its OWN wrapper
      expect(blok.BlockManager.getBlockByChildNode).toHaveBeenCalledWith(secondChildWrapper);
    });

    it('does not emit BlockHovered when cursor is in the gap between children', () => {
      /**
       * When the cursor is between two child blocks (on the children container itself,
       * not on any child block-wrapper), the toolbar should NOT jump to the parent callout.
       * Instead, no event is emitted so the toolbar stays at its previous position.
       */
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const calloutBlock = createMockBlock('callout-block', 100, 400);

      const calloutWrapper = calloutBlock.holder;

      calloutWrapper.setAttribute('data-blok-testid', 'block-wrapper');

      const childrenContainer = document.createElement('div');

      childrenContainer.setAttribute('data-blok-toggle-children', '');
      childrenContainer.setAttribute('data-blok-child-toolbar', '');
      calloutWrapper.appendChild(childrenContainer);

      // Two child blocks with a gap between them
      const firstChildWrapper = document.createElement('div');

      firstChildWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      childrenContainer.appendChild(firstChildWrapper);

      const secondChildWrapper = document.createElement('div');

      secondChildWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      childrenContainer.appendChild(secondChildWrapper);

      document.body.appendChild(calloutWrapper);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [calloutBlock];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(calloutBlock);

      // Cursor hovers the children container itself (the gap), not a child block
      const event = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 200,
        bubbles: true,
      });

      Object.defineProperty(event, 'target', { value: childrenContainer });

      document.dispatchEvent(event);
      vi.runAllTimers();

      // No BlockHovered event should be emitted — toolbar stays at previous position
      expect(eventsDispatcher.emit).not.toHaveBeenCalled();
    });

    it('emits BlockHovered for a toggle child block itself (children own their menus)', () => {
      /**
       * Toggle children (toggle list / toggle heading sections) each own their
       * block menu, like in Notion. Hovering a child must anchor the toolbar to
       * the CHILD, never bounce it up to the toggle parent — otherwise the
       * child's menu is uncatchable (it jumps away as the pointer approaches).
       */
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const toggleBlock = createMockBlock('toggle-block', 100, 400);
      const childBlock = createMockBlock('toggle-child', 200, 250);

      const toggleWrapper = toggleBlock.holder;

      toggleWrapper.setAttribute('data-blok-testid', 'block-wrapper');

      const childrenContainer = document.createElement('div');

      childrenContainer.setAttribute('data-blok-toggle-children', '');
      childrenContainer.setAttribute('data-blok-nested-blocks', '');
      // NO data-blok-child-toolbar attribute
      toggleWrapper.appendChild(childrenContainer);

      const nestedWrapper = childBlock.holder;

      nestedWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      childrenContainer.appendChild(nestedWrapper);

      const paragraphContent = document.createElement('p');

      paragraphContent.textContent = 'Toggle child text';
      nestedWrapper.appendChild(paragraphContent);

      document.body.appendChild(toggleWrapper);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [toggleBlock, childBlock];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockImplementation(
        (node) => (node === nestedWrapper ? childBlock : toggleBlock)
      );

      const event = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 250,
        bubbles: true,
      });

      Object.defineProperty(event, 'target', { value: paragraphContent });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: childBlock,
        target: paragraphContent,
      });

      expect(blok.BlockManager.getBlockByChildNode).toHaveBeenCalledWith(nestedWrapper);
    });
  });

  describe('nested block hover (toggle sections)', () => {
    /**
     * Builds toggleWrapper > childrenContainer(+attrs of a real toggle/header
     * container) and returns both. Children are appended by each test.
     */
    const createToggleDom = (toggleBlock: Block): HTMLElement => {
      const toggleWrapper = toggleBlock.holder;

      toggleWrapper.setAttribute('data-blok-testid', 'block-wrapper');

      const childrenContainer = document.createElement('div');

      childrenContainer.setAttribute('data-blok-toggle-children', '');
      childrenContainer.setAttribute('data-blok-nested-blocks', '');
      toggleWrapper.appendChild(childrenContainer);
      document.body.appendChild(toggleWrapper);

      return childrenContainer;
    };

    const mockRect = (element: Element, rect: { top: number; bottom: number; left: number; right: number }): void => {
      vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
        ...rect,
        width: rect.right - rect.left,
        height: rect.bottom - rect.top,
        x: rect.left,
        y: rect.top,
        toJSON: () => ({}),
      });
    };

    const dispatchMove = (target: Element, clientX: number, clientY: number): void => {
      const event = new MouseEvent('mousemove', {
        clientX,
        clientY,
        bubbles: true,
      });

      Object.defineProperty(event, 'target', { value: target });
      document.dispatchEvent(event);
      vi.runAllTimers();
    };

    it('resolves table chrome inside a toggle container to the table block, not the toggle parent', () => {
      /**
       * The pointer over a table's own chrome (td padding, borders, grabbers)
       * targets the table wrapper. That must anchor the toolbar to the TABLE —
       * bouncing to the toggle parent makes the table's menu flicker away
       * exactly while the user reaches for it.
       */
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const toggleBlock = createMockBlock('toggle-block', 100, 400);
      const tableBlock = createMockBlock('table-block', 150, 250);
      const childrenContainer = createToggleDom(toggleBlock);

      const tableWrapper = tableBlock.holder;

      tableWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      childrenContainer.appendChild(tableWrapper);

      const td = document.createElement('td');
      const tr = document.createElement('tr');
      const table = document.createElement('table');

      tr.appendChild(td);
      table.appendChild(tr);
      tableWrapper.appendChild(table);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [toggleBlock, tableBlock];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockImplementation(
        (node) => (node === tableWrapper ? tableBlock : toggleBlock)
      );

      dispatchMove(td, 170, 200);

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: tableBlock,
        target: td,
      });
      expect(blok.BlockManager.getBlockByChildNode).toHaveBeenCalledWith(tableWrapper);
    });

    it('descends from the toggle gutter strip to the child block on that line', () => {
      /**
       * The toggle container's own padding (the gutter strip where the child's
       * plus/drag icons render) lies left of every child wrapper. Hovering it
       * at a child's line must anchor that child, like Notion's margin hover.
       */
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const toggleBlock = createMockBlock('toggle-block', 100, 400);
      const childBlock = createMockBlock('toggle-child', 200, 240);
      const childrenContainer = createToggleDom(toggleBlock);

      const childWrapper = childBlock.holder;

      childWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      childrenContainer.appendChild(childWrapper);
      mockRect(childWrapper, { top: 200, bottom: 240, left: 160, right: 700 });

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [toggleBlock, childBlock];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockImplementation(
        (node) => (node === childWrapper ? childBlock : toggleBlock)
      );

      dispatchMove(childrenContainer, 130, 220);

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: childBlock,
        target: childrenContainer,
      });
      expect(blok.BlockManager.getBlockByChildNode).toHaveBeenCalledWith(childWrapper);
    });

    it('keeps the previous anchor when the pointer is in a vertical gap between toggle children', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const toggleBlock = createMockBlock('toggle-block', 100, 400);
      const firstChild = createMockBlock('child-1', 120, 160);
      const secondChild = createMockBlock('child-2', 200, 240);
      const childrenContainer = createToggleDom(toggleBlock);

      for (const child of [firstChild, secondChild]) {
        child.holder.setAttribute('data-blok-testid', 'block-wrapper');
        childrenContainer.appendChild(child.holder);
      }
      mockRect(firstChild.holder, { top: 120, bottom: 160, left: 160, right: 700 });
      mockRect(secondChild.holder, { top: 200, bottom: 240, left: 160, right: 700 });

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [toggleBlock, firstChild, secondChild];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(toggleBlock);

      dispatchMove(childrenContainer, 130, 180);

      expect(eventsDispatcher.emit).not.toHaveBeenCalled();
    });

    it('descends through nested toggles to the deepest child on the hovered line', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const outerToggle = createMockBlock('outer-toggle', 100, 400);
      const innerToggle = createMockBlock('inner-toggle', 120, 300);
      const innerChild = createMockBlock('inner-child', 180, 220);
      const outerContainer = createToggleDom(outerToggle);

      const innerWrapper = innerToggle.holder;

      innerWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      outerContainer.appendChild(innerWrapper);
      mockRect(innerWrapper, { top: 120, bottom: 300, left: 160, right: 700 });

      const innerContainer = document.createElement('div');

      innerContainer.setAttribute('data-blok-toggle-children', '');
      innerContainer.setAttribute('data-blok-nested-blocks', '');
      innerWrapper.appendChild(innerContainer);

      const innerChildWrapper = innerChild.holder;

      innerChildWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      innerContainer.appendChild(innerChildWrapper);
      mockRect(innerChildWrapper, { top: 180, bottom: 220, left: 190, right: 700 });

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [outerToggle, innerToggle, innerChild];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockImplementation(
        (node) => {
          if (node === innerChildWrapper) {
            return innerChild;
          }

          return node === innerWrapper ? innerToggle : outerToggle;
        }
      );

      dispatchMove(outerContainer, 130, 200);

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: innerChild,
        target: outerContainer,
      });
      expect(blok.BlockManager.getBlockByChildNode).toHaveBeenCalledWith(innerChildWrapper);
    });

    it('margin hover at a toggle child line anchors the child, not the section holder', () => {
      /**
       * The pointer in the page margin beside a toggle section: the section
       * holder spans the whole section, so its band contains every line. The
       * DEEPEST block whose band contains the pointer line must win —
       * otherwise the margin next to a nested table summons the heading's
       * menu instead of the table's.
       */
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const toggleBlock = createMockBlock('toggle-block', 336, 500);
      const childBlock = createMockBlock('nested-table', 389, 421);
      const childrenContainer = createToggleDom(toggleBlock);

      const childWrapper = childBlock.holder;

      childWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      childrenContainer.appendChild(childWrapper);
      mockRect(childWrapper, { top: 389, bottom: 421, left: 160, right: 700 });

      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [toggleBlock, childBlock];

      const event = new MouseEvent('mousemove', {
        clientX: 50,
        clientY: 405,
        bubbles: true,
      });

      Object.defineProperty(event, 'target', { value: nonBlockElement });
      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: childBlock,
        target: childWrapper,
      });
    });

    it('margin hover skips collapsed (hidden) toggle children', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const toggleBlock = createMockBlock('toggle-block', 336, 380);
      const hiddenChild = createMockBlock('hidden-child', 0, 0);
      const childrenContainer = createToggleDom(toggleBlock);

      const childWrapper = hiddenChild.holder;

      childWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      childrenContainer.appendChild(childWrapper);
      mockRect(childWrapper, { top: 0, bottom: 0, left: 0, right: 0 });

      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [toggleBlock, hiddenChild];

      const event = new MouseEvent('mousemove', {
        clientX: 50,
        clientY: 350,
        bubbles: true,
      });

      Object.defineProperty(event, 'target', { value: nonBlockElement });
      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: toggleBlock,
        target: toggleBlock.holder,
      });
    });

    it('margin hover ties between side-by-side blocks break by horizontal distance', () => {
      /**
       * Two blocks in side-by-side columns share the same line. The margin
       * hover must anchor the horizontally nearest one, not whichever happens
       * to come first in the flat block order.
       */
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const rightChild = createMockBlock('right-child', 140, 200);
      const leftChild = createMockBlock('left-child', 140, 200);

      mockRect(rightChild.holder, { top: 140, bottom: 200, left: 410, right: 700 });
      mockRect(leftChild.holder, { top: 140, bottom: 200, left: 100, right: 390 });

      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [rightChild, leftChild];

      const event = new MouseEvent('mousemove', {
        clientX: 50,
        clientY: 170,
        bubbles: true,
      });

      Object.defineProperty(event, 'target', { value: nonBlockElement });
      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: leftChild,
        target: leftChild.holder,
      });
    });

    it('never re-anchors while the pointer is over the block toolbar itself', () => {
      /**
       * The toolbar (plus button, drag handle) is what the user is aiming for.
       * Once the pointer is over it, hover resolution must stand down entirely —
       * re-resolving from under the icons is how the menu escapes the cursor.
       */
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const block = createMockBlock('block-a', 100, 200);

      const wrapper = block.holder;

      wrapper.setAttribute('data-blok-testid', 'block-wrapper');

      const toolbar = document.createElement('div');

      toolbar.setAttribute('data-blok-testid', 'toolbar');
      wrapper.appendChild(toolbar);

      const toggler = document.createElement('span');

      toggler.setAttribute('data-blok-testid', 'settings-toggler');
      toolbar.appendChild(toggler);
      document.body.appendChild(wrapper);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(block);

      dispatchMove(toggler, 130, 150);

      expect(eventsDispatcher.emit).not.toHaveBeenCalled();
    });
  });

  describe('column container hover', () => {
    it('does NOT emit a hover for a column block (container is not selectable)', () => {
      /**
       * A column is a structural container, not an independent block: it must
       * not own a drag handle / settings menu. Hovering the column chrome emits
       * nothing so no toolbar attaches to the column itself.
       */
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const columnBlock = createMockBlock('col-1', 100, 400);

      (columnBlock as unknown as { name: string }).name = 'column';

      const columnWrapper = columnBlock.holder;

      columnWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      document.body.appendChild(columnWrapper);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [columnBlock];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(columnBlock);

      const event = new MouseEvent('mousemove', {
        clientX: 200,
        clientY: 200,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: columnWrapper });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).not.toHaveBeenCalled();
    });

    // Notion r6 item 5: over a column's empty area or the list's padding no ⋮⋮ shows.
    it('hides the controls over a column\'s empty area, instead of leaving the last block\'s', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const columnBlock = createMockBlock('col-1', 100, 400);

      (columnBlock as unknown as { name: string }).name = 'column';

      const columnWrapper = columnBlock.holder;

      columnWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      document.body.appendChild(columnWrapper);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [columnBlock];
      (blok.Toolbar as unknown as { opened: boolean }).opened = true;
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(columnBlock);

      const event = new MouseEvent('mousemove', {
        clientX: 200,
        clientY: 200,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: columnWrapper });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(blok.Toolbar.closeOnHoverLeave).toHaveBeenCalled();
      expect(eventsDispatcher.emit).not.toHaveBeenCalled();
    });

    it('does NOT emit a hover for any block whose tool declares isLayout', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const tabBlock = { ...createMockBlock('tab-1', 100, 400), name: 'tab', tool: { isLayout: true } } as unknown as Block;
      const tabWrapper = tabBlock.holder;

      tabWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      document.body.appendChild(tabWrapper);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [tabBlock];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(tabBlock);

      const event = new MouseEvent('mousemove', {
        clientX: 200,
        clientY: 200,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: tabWrapper });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).not.toHaveBeenCalled();
    });

    // RULES C5: the column list is a block of its own, so its padding hovers it.
    it('emits a hover for a column_list block', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const columnListBlock = createMockBlock('cl-1', 100, 400);

      (columnListBlock as unknown as { name: string }).name = 'column_list';

      const listWrapper = columnListBlock.holder;

      listWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      document.body.appendChild(listWrapper);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [columnListBlock];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(columnListBlock);

      const event = new MouseEvent('mousemove', {
        clientX: 200,
        clientY: 200,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: listWrapper });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: columnListBlock,
        target: listWrapper,
      });
    });

    it('picks the block inside a column from the gutter, never the column or its list', () => {
      /**
       * The list is a candidate (RULES C5) but its holder wraps the child, so
       * the deeper child owns the gutter on its line.
       */
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const columnListBlock = createMockBlock('cl-1', 100, 300);
      const columnBlock = createMockBlock('col-1', 100, 300);
      const childBlock = createMockBlock('p-1', 140, 200);

      (columnListBlock as unknown as { name: string }).name = 'column_list';
      (columnBlock as unknown as { name: string }).name = 'column';

      for (const nested of [columnListBlock, columnBlock, childBlock]) {
        nested.holder.setAttribute('data-blok-testid', 'block-wrapper');
      }
      columnListBlock.holder.appendChild(columnBlock.holder);
      columnBlock.holder.appendChild(childBlock.holder);
      document.body.appendChild(columnListBlock.holder);

      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [columnListBlock, columnBlock, childBlock];

      // Cursor in the left gutter at the child's Y range
      const event = new MouseEvent('mousemove', {
        clientX: 50,
        clientY: 170,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: nonBlockElement });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: childBlock,
        target: childBlock.holder,
      });
    });

    it('keeps a column child block as its own hover target', () => {
      /**
       * Blocks INSIDE a column keep their own toolbar so the user can add,
       * move, or convert them. Only the column wrapper itself is suppressed.
       */
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const childBlock = createMockBlock('p-1', 100, 200);

      const childWrapper = childBlock.holder;

      childWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      document.body.appendChild(childWrapper);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [childBlock];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(childBlock);

      const event = new MouseEvent('mousemove', {
        clientX: 200,
        clientY: 150,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: childWrapper });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: childBlock,
        target: childWrapper,
      });
    });
  });

  describe('top-layer floating chrome', () => {
    it('does not emit a nearest-block hover when the cursor is over a top-layer element', () => {
      /**
       * Promoted floating chrome (link hover card, popovers, tooltips) lives in
       * document.body, outside any block-wrapper. Without guarding, the cursor
       * resting on it falls through to nearest-block detection and the block
       * toolbar "goes through" the popup onto the block behind it. Hovering
       * blok's own floating UI must suppress block-hover entirely.
       */
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const block = createMockBlock('block-1', 150, 250);

      const topLayerEl = document.createElement('div');

      topLayerEl.setAttribute('data-blok-top-layer', 'true');
      document.body.appendChild(topLayerEl);

      const innerButton = document.createElement('button');

      topLayerEl.appendChild(innerButton);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];

      // Cursor rests on a button inside the promoted card, at the block's Y range.
      const event = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 200,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: innerButton });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).not.toHaveBeenCalled();
    });
    // A database side or center peek is in the top layer but holds the page's own blocks.
    it('hovers a block that sits inside a top-layer panel', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const block = createMockBlock('peek-body-1', 100, 200);
      const panel = document.createElement('div');
      const wrapper = block.holder;

      panel.setAttribute('data-blok-top-layer', 'true');
      wrapper.setAttribute('data-blok-testid', 'block-wrapper');
      panel.appendChild(wrapper);
      document.body.appendChild(panel);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];
      vi.mocked(blok.BlockManager.getBlockByChildNode).mockReturnValue(block);

      const event = new MouseEvent('mousemove', { clientX: 200, clientY: 150, bubbles: true });

      Object.defineProperty(event, 'target', { value: wrapper });
      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, { block, target: wrapper });
      panel.remove();
    });
  });

  describe('multiple editors on one page', () => {
    /**
     * Every Blok instance binds its own document-level mousemove handler, so
     * without page-level arbitration each instance resolves hover on its own and
     * several editors show their plus/drag controls at the same time. The page
     * must behave as if it hosted a single editor: exactly one editor owns the
     * pointer, every other one closes its toolbar.
     */
    const createEditorWrapper = (top: number, bottom: number): HTMLElement => {
      const wrapper = document.createElement('div');

      wrapper.setAttribute('data-blok-editor', '');
      vi.spyOn(wrapper, 'getBoundingClientRect').mockReturnValue({
        left: 100,
        right: 700,
        top,
        bottom,
        width: 600,
        height: bottom - top,
        x: 100,
        y: top,
        toJSON: () => ({}),
      });
      document.body.appendChild(wrapper);

      return wrapper;
    };

    const dispatchMouseMove = (target: Element, clientX: number, clientY: number): void => {
      const event = new MouseEvent('mousemove', {
        clientX,
        clientY,
        bubbles: true,
      });

      Object.defineProperty(event, 'target', { value: target });
      document.dispatchEvent(event);
      vi.runAllTimers();
    };

    it('closes its toolbar when the pointer moves onto another editor\'s block', () => {
      const first = createBlockHoverController();
      const second = createBlockHoverController();

      const firstWrapper = createEditorWrapper(0, 400);
      const secondWrapper = createEditorWrapper(500, 900);

      first.controller.setWrapperElement(firstWrapper);
      second.controller.setWrapperElement(secondWrapper);

      const secondBlock = createMockBlock('block-b', 600, 700);
      const secondBlockWrapper = secondBlock.holder;

      secondBlockWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      secondWrapper.appendChild(secondBlockWrapper);

      (first.controller as unknown as { enable: () => void }).enable();
      (second.controller as unknown as { enable: () => void }).enable();

      /** The first editor's toolbar is currently showing */
      (first.blok.Toolbar as unknown as { opened: boolean }).opened = true;

      /** The second editor resolves the block, the first one owns nothing there */
      (second.blok.BlockManager as { blocks: typeof second.blok.BlockManager.blocks }).blocks = [secondBlock];
      vi.mocked(second.blok.BlockManager.getBlockByChildNode).mockReturnValue(secondBlock);
      vi.mocked(first.blok.BlockManager.getBlockByChildNode).mockReturnValue(undefined);

      dispatchMouseMove(secondBlockWrapper, 400, 650);

      /** The second editor takes over */
      expect(second.eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: secondBlock,
        target: secondBlockWrapper,
      });

      /** and the first one gives up its controls instead of leaving them behind */
      expect(first.blok.Toolbar.closeOnHoverLeave).toHaveBeenCalled();
      expect(first.eventsDispatcher.emit).not.toHaveBeenCalled();
    });

    it('shows no controls in the gap between two editors', () => {
      const first = createBlockHoverController();
      const second = createBlockHoverController();

      const firstWrapper = createEditorWrapper(0, 400);
      const secondWrapper = createEditorWrapper(500, 900);

      first.controller.setWrapperElement(firstWrapper);
      second.controller.setWrapperElement(secondWrapper);

      const firstBlock = createMockBlock('block-a', 100, 200);
      const secondBlock = createMockBlock('block-b', 600, 700);

      (first.controller as unknown as { enable: () => void }).enable();
      (second.controller as unknown as { enable: () => void }).enable();

      (first.blok.BlockManager as { blocks: typeof first.blok.BlockManager.blocks }).blocks = [firstBlock];
      (second.blok.BlockManager as { blocks: typeof second.blok.BlockManager.blocks }).blocks = [secondBlock];
      (first.blok.Toolbar as unknown as { opened: boolean }).opened = true;
      (second.blok.Toolbar as unknown as { opened: boolean }).opened = true;

      /** Page background between the editors, closer to the first one */
      const pageBackground = document.createElement('div');

      document.body.appendChild(pageBackground);

      dispatchMouseMove(pageBackground, 400, 430);

      expect(first.eventsDispatcher.emit).not.toHaveBeenCalled();
      expect(second.eventsDispatcher.emit).not.toHaveBeenCalled();
      expect(first.blok.Toolbar.closeOnHoverLeave).toHaveBeenCalled();
      expect(second.blok.Toolbar.closeOnHoverLeave).toHaveBeenCalled();
    });

    it('keeps a single editor answering gutter hovers regardless of its rect', () => {
      /**
       * Arbitration must never make a lone editor stop responding — a page with
       * one editor keeps the existing nearest-block behaviour untouched.
       */
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const block = createMockBlock('block-1', 100, 200);
      const pageBackground = document.createElement('div');

      document.body.appendChild(pageBackground);

      (controller as unknown as { enable: () => void }).enable();
      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];

      dispatchMouseMove(pageBackground, 400, 5000);

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block,
        target: block.holder,
      });
      expect(blok.Toolbar.closeOnHoverLeave).not.toHaveBeenCalled();
    });

    it('breaks an exact distance tie so side-by-side editors never both claim it', () => {
      const first = createBlockHoverController();
      const second = createBlockHoverController();

      /** Two editors in the same box, so a point inside both is equidistant */
      first.controller.setWrapperElement(createEditorWrapper(200, 400));
      second.controller.setWrapperElement(createEditorWrapper(200, 400));

      const firstBlock = createMockBlock('block-a', 200, 300);
      const secondBlock = createMockBlock('block-b', 200, 300);

      (first.controller as unknown as { enable: () => void }).enable();
      (second.controller as unknown as { enable: () => void }).enable();

      (first.blok.BlockManager as { blocks: typeof first.blok.BlockManager.blocks }).blocks = [firstBlock];
      (second.blok.BlockManager as { blocks: typeof second.blok.BlockManager.blocks }).blocks = [secondBlock];

      const pageBackground = document.createElement('div');

      document.body.appendChild(pageBackground);

      dispatchMouseMove(pageBackground, 400, 350);

      expect(first.eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: firstBlock,
        target: firstBlock.holder,
      });
      expect(second.eventsDispatcher.emit).not.toHaveBeenCalled();
    });

    it('stops arbitrating once its editor is destroyed', () => {
      /**
       * A destroyed editor must drop out of the page-level registry, otherwise
       * the surviving editor keeps yielding to a corpse and never shows its
       * controls again.
       */
      const destroyed = createBlockHoverController();
      const survivor = createBlockHoverController();

      /**
       * Same box, and the destroyed editor registered first, so it would win
       * the distance tie if it were still in the registry.
       */
      destroyed.controller.setWrapperElement(createEditorWrapper(500, 900));
      survivor.controller.setWrapperElement(createEditorWrapper(500, 900));

      const block = createMockBlock('block-1', 600, 700);

      (destroyed.controller as unknown as { enable: () => void }).enable();
      (survivor.controller as unknown as { enable: () => void }).enable();
      (destroyed.controller as unknown as { disable: () => void }).disable();

      (survivor.blok.BlockManager as { blocks: typeof survivor.blok.BlockManager.blocks }).blocks = [block];

      const pageBackground = document.createElement('div');

      document.body.appendChild(pageBackground);

      dispatchMouseMove(pageBackground, 400, 800);

      expect(survivor.eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block,
        target: block.holder,
      });
    });

    it('does not steal the toolbar away while a menu is open in another editor', () => {
      const first = createBlockHoverController();
      const second = createBlockHoverController();

      const firstWrapper = createEditorWrapper(0, 400);
      const secondWrapper = createEditorWrapper(500, 900);

      first.controller.setWrapperElement(firstWrapper);
      second.controller.setWrapperElement(secondWrapper);

      const secondBlock = createMockBlock('block-b', 600, 700);
      const secondBlockWrapper = secondBlock.holder;

      secondBlockWrapper.setAttribute('data-blok-testid', 'block-wrapper');
      secondWrapper.appendChild(secondBlockWrapper);

      (first.controller as unknown as { enable: () => void }).enable();
      (second.controller as unknown as { enable: () => void }).enable();

      /** The user has the block settings menu of the first editor open */
      (first.blok.Toolbar as unknown as { opened: boolean }).opened = true;
      (first.blok.BlockSettings as unknown as { opened: boolean }).opened = true;

      vi.mocked(second.blok.BlockManager.getBlockByChildNode).mockReturnValue(secondBlock);
      (second.blok.BlockManager as { blocks: typeof second.blok.BlockManager.blocks }).blocks = [secondBlock];

      dispatchMouseMove(secondBlockWrapper, 400, 650);

      expect(first.blok.Toolbar.closeOnHoverLeave).not.toHaveBeenCalled();
    });
  });

  describe('edge cases', () => {
    it('handles MouseEvent type check', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();
      const block = createMockBlock('block-1', 100, 200);
      const target = document.createElement('div');
      document.body.appendChild(target);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];

      // Dispatch non-MouseEvent to verify type guard behavior
       
      document.dispatchEvent(new Event('mousemove'));
      vi.runAllTimers();

      expect(eventsDispatcher.emit).not.toHaveBeenCalled();
    });

    it('handles empty blocks array', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [];

      const target = document.createElement('div');
      document.body.appendChild(target);

      const event = new MouseEvent('mousemove', {
        clientX: 50,
        clientY: 200,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: target, writable: false });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).not.toHaveBeenCalled();
    });
  });

  describe('nearest block detection (always-visible toolbar)', () => {
    it('finds nearest block when cursor is between two blocks vertically', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();

      const block1 = createMockBlock('block-1', 100, 200);
      const block2 = createMockBlock('block-2', 250, 350);
      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block1, block2];

      // Cursor at Y=230: block1 center=150, block2 center=300. Closer to block2.
      const event = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 230,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: nonBlockElement });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: block2,
        target: block2.holder,
      });
    });

    it('finds first block when cursor is above all blocks', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();

      const block1 = createMockBlock('block-1', 200, 300);
      const block2 = createMockBlock('block-2', 300, 400);
      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block1, block2];

      // Cursor at Y=50, above all blocks
      const event = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 50,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: nonBlockElement });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: block1,
        target: block1.holder,
      });
    });

    it('finds last block when cursor is below all blocks', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();

      const block1 = createMockBlock('block-1', 100, 200);
      const block2 = createMockBlock('block-2', 200, 300);
      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block1, block2];

      // Cursor at Y=500, below all blocks
      const event = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 500,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: nonBlockElement });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: block2,
        target: block2.holder,
      });
    });

    it('finds nearest block when cursor is inside content area but not on a block element', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();

      const block = createMockBlock('block-1', 150, 250);
      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];

      // Cursor inside content area but not on a block element
      const event = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 200,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: nonBlockElement });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block,
        target: block.holder,
      });
    });

    it('returns single block regardless of cursor position', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();

      const block = createMockBlock('block-1', 100, 200);
      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];

      // Cursor far below the only block
      const event = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 900,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: nonBlockElement });

      document.dispatchEvent(event);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block,
        target: block.holder,
      });
    });

    it('skips cell blocks in nearest-block detection and returns the table block instead', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();

      /**
       * Build DOM hierarchy:
       * Table block wrapper (top 100–400) contains a cell-blocks container
       * with a cell paragraph block (top 200–250).
       * A paragraph block (top 500–600) sits below the table.
       *
       * When the cursor is in the gap at Y=220 (inside the table's Y range),
       * the cell block center (225) is closest (distance=5).
       * Without filtering, the cell block would be returned.
       * With filtering, the table block (center=250, dist=30) should be returned
       * instead of the paragraph block (center=550, dist=330).
       */
      const tableBlock = createMockBlock('table-block', 100, 400);
      const cellBlock = createMockBlock('cell-block', 200, 250);
      const paragraphBlock = createMockBlock('paragraph-block', 500, 600);

      /** Nest cell block's holder inside a [data-blok-table-cell-blocks] container within the table */
      const cellBlocksContainer = document.createElement('div');

      cellBlocksContainer.setAttribute('data-blok-table-cell-blocks', '');
      tableBlock.holder.appendChild(cellBlocksContainer);
      cellBlocksContainer.appendChild(cellBlock.holder);
      document.body.appendChild(tableBlock.holder);

      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [tableBlock, cellBlock, paragraphBlock];

      /** Cursor at Y=220 — within the table area, very close to cell block center */
      const event = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 220,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: nonBlockElement });

      document.dispatchEvent(event);
      vi.runAllTimers();

      /** Should emit the TABLE block (center=250, distance=30), not the cell block (center=225, distance=5) */
      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block: tableBlock,
        target: tableBlock.holder,
      });
      // Each box of an off-screen cell is a layout of its own, on every move of the pointer.
      expect(vi.spyOn(cellBlock.holder, 'getBoundingClientRect')).not.toHaveBeenCalled();
    });

    it('handles case where all blocks are inside table cells gracefully', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();

      /**
       * Edge case: if the ONLY blocks in BlockManager are cell blocks
       * (shouldn't normally happen but guards against crashes).
       */
      const cellBlock = createMockBlock('cell-block', 100, 200);
      const cellBlocksContainer = document.createElement('div');

      cellBlocksContainer.setAttribute('data-blok-table-cell-blocks', '');
      cellBlocksContainer.appendChild(cellBlock.holder);
      document.body.appendChild(cellBlocksContainer);

      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [cellBlock];

      const event = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 150,
        bubbles: true,
      });
      Object.defineProperty(event, 'target', { value: nonBlockElement });

      document.dispatchEvent(event);
      vi.runAllTimers();

      /** No top-level blocks available — should not emit anything */
      expect(eventsDispatcher.emit).not.toHaveBeenCalled();
    });

    it('deduplicates events for nearest block same as direct hover', () => {
      const { controller, blok, eventsDispatcher } = createBlockHoverController();

      const block = createMockBlock('block-1', 100, 200);
      const nonBlockElement = document.createElement('div');

      document.body.appendChild(nonBlockElement);

      (controller as unknown as { enable: () => void }).enable();

      (blok.BlockManager as { blocks: typeof blok.BlockManager.blocks }).blocks = [block];

      // Two mousemove events at different Y positions, both resolve to the same nearest block
      const event1 = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 50,
        bubbles: true,
      });
      Object.defineProperty(event1, 'target', { value: nonBlockElement });

      const event2 = new MouseEvent('mousemove', {
        clientX: 400,
        clientY: 60,
        bubbles: true,
      });
      Object.defineProperty(event2, 'target', { value: nonBlockElement });

      document.dispatchEvent(event1);
      vi.runAllTimers();

      document.dispatchEvent(event2);
      vi.runAllTimers();

      expect(eventsDispatcher.emit).toHaveBeenCalledTimes(1);
      expect(eventsDispatcher.emit).toHaveBeenCalledWith(BlockHovered, {
        block,
        target: block.holder,
      });
    });
  });
});
