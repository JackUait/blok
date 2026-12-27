import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

import { DragController as DragManager } from '../../../../src/components/modules/drag/DragController';
import type { DragPreview } from '../../../../src/components/modules/drag/preview/DragPreview';
import { EventsDispatcher } from '../../../../src/components/utils/events';
import type { BlokEventMap } from '../../../../src/components/events';
import type { BlokModules } from '../../../../src/types-internal/blok-modules';
import type { Block } from '../../../../src/components/block';
import { DATA_ATTR } from '../../../../src/components/constants';
import * as tooltip from '../../../../src/components/utils/tooltip';
import * as announcer from '../../../../src/components/utils/announcer';
import { selectMany } from '../../helpers/select-many';

/**
 * Store for original document.elementFromPoint
 */
let originalElementFromPoint: typeof document.elementFromPoint;

type DragManagerSetup = {
  dragManager: DragManager;
  modules: BlokModules;
  blocks: Block[];
  wrapper: HTMLDivElement;
};

type ModuleOverrides = Partial<BlokModules>;

/**
 * Creates a mock block for testing
 */
const createBlockStub = (options: {
  id?: string;
  selected?: boolean;
  stretched?: boolean;
  listDepth?: number | null;
} = {}): Block => {
  const holder = document.createElement('div');

  holder.setAttribute('data-blok-element', '');

  // Create content element structure
  const contentElement = document.createElement('div');

  contentElement.setAttribute('data-blok-element-content', '');
  holder.appendChild(contentElement);

  // Add tool content
  const toolElement = document.createElement('div');

  toolElement.textContent = 'Block content';
  contentElement.appendChild(toolElement);

  // Add list depth if provided
  if (options.listDepth !== undefined && options.listDepth !== null) {
    const listWrapper = document.createElement('div');

    listWrapper.setAttribute('data-list-depth', String(options.listDepth));
    contentElement.appendChild(listWrapper);
  }

  // Mock getBoundingClientRect
  holder.getBoundingClientRect = vi.fn(() => ({
    top: 0,
    bottom: 50,
    left: 0,
    right: 100,
    width: 100,
    height: 50,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  }));

  contentElement.getBoundingClientRect = vi.fn(() => ({
    top: 0,
    bottom: 50,
    left: 0,
    right: 100,
    width: 100,
    height: 50,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  }));

  let isSelected = options.selected ?? false;

  const block = {
    id: options.id ?? `block-${Math.random().toString(16).slice(2)}`,
    holder,
    stretched: options.stretched ?? false,
    name: 'paragraph',
    save: vi.fn().mockResolvedValue({ data: {}, tunes: {} }),
    call: vi.fn(),
  };

  Object.defineProperty(block, 'selected', {
    configurable: true,
    enumerable: true,
    get: () => isSelected,
    set: (value: boolean) => {
      isSelected = value;
    },
  });

  return block as unknown as Block;
};

/**
 * Creates a DragManager instance with mocked dependencies
 */
const createDragManager = (overrides: ModuleOverrides = {}): DragManagerSetup => {
  const wrapper = document.createElement('div');

  wrapper.setAttribute('data-blok-editor', '');

  const blocks = [
    createBlockStub({ id: 'block-1' }),
    createBlockStub({ id: 'block-2' }),
    createBlockStub({ id: 'block-3' }),
  ];

  const blockManager = {
    blocks,
    getBlockIndex: vi.fn((block: Block) => blocks.indexOf(block)),
    getBlockByIndex: vi.fn((index: number) => blocks[index]),
    getBlockById: vi.fn((id: string) => blocks.find(b => b.id === id)),
    move: vi.fn(),
    insert: vi.fn(),
    setBlockParent: vi.fn(),
  };

  const blockSelection = {
    selectedBlocks: [] as Block[],
    clearSelection: vi.fn(),
    selectBlock: vi.fn(),
    ...selectMany,
  };

  const toolbar = {
    close: vi.fn(),
    moveAndOpen: vi.fn(),
    skipNextSettingsToggle: vi.fn(),
  };

  const ui = {
    nodes: {
      wrapper,
      redactor: document.createElement('div'),
      holder: document.createElement('div'),
    },
    contentRect: { left: 0 },
  };

  const i18n = {
    t: vi.fn((key: string, vars?: Record<string, unknown>) => {
      let text = key;

      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          text = text.replace(`{${k}}`, String(v));
        }
      }

      return text;
    }),
    has: vi.fn(() => false),
  };

  // Side (left/right) drops are gated on the columns tool being registered.
  const tools = {
    blockTools: new Map([['column_list', {}], ['column', {}]]),
  };

  const defaults: ModuleOverrides = {
    BlockManager: blockManager as unknown as BlokModules['BlockManager'],
    BlockSelection: blockSelection as unknown as BlokModules['BlockSelection'],
    Toolbar: toolbar as unknown as BlokModules['Toolbar'],
    UI: ui as unknown as BlokModules['UI'],
    I18n: i18n as unknown as BlokModules['I18n'],
    Tools: tools as unknown as BlokModules['Tools'],
    ReadOnly: { isEnabled: false } as unknown as BlokModules['ReadOnly'],
  };

  const yjsManager = {
    transact: vi.fn((callback: () => void) => callback()),
    transactMoves: vi.fn((callback: () => void) => callback()),
    markBlocksBefore: vi.fn(),
  };

  const mergedState = {
    ...defaults,
    ...overrides,
    YjsManager: yjsManager as unknown as BlokModules['YjsManager'],
  } as BlokModules;
  const dragManager = new DragManager({
    config: {},
    eventsDispatcher: new EventsDispatcher<BlokEventMap>(),
  });

  dragManager.state = mergedState;

  // Call prepare to initialize internal components
  void dragManager.prepare();

  // Track drag manager for cleanup
  activeDragManagers.push(dragManager);

  return {
    dragManager,
    modules: mergedState,
    blocks,
    wrapper,
  };
};

/**
 * Simulates a mouse event
 */
const createMouseEvent = (type: string, options: Partial<MouseEventInit> = {}): MouseEvent => {
  return new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: 0,
    clientY: 0,
    button: 0,
    ...options,
  });
};

/**
 * Track all drag managers created during tests to ensure proper cleanup
 */
const activeDragManagers: Array<{ destroy: () => void }> = [];

describe('DragManager', () => {

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(tooltip, 'hide').mockImplementation(() => undefined);
    vi.spyOn(announcer, 'announce').mockImplementation(() => undefined);

    // Mock document.elementFromPoint which is not available in JSDOM
    originalElementFromPoint = document.elementFromPoint;
    document.elementFromPoint = vi.fn().mockReturnValue(null);
  });

  afterEach(() => {
    // Clean up all active drag managers to remove event listeners
    activeDragManagers.forEach(dragManager => {
      try {
        dragManager.destroy();
      } catch {
        // Ignore errors during cleanup
      }
    });
    activeDragManagers.length = 0;

    document.body.innerHTML = '';
    document.elementFromPoint = originalElementFromPoint;
  });

  describe('isDragging', () => {
    it('returns false when no drag operation is in progress', () => {
      const { dragManager } = createDragManager();

      expect(dragManager.isDragging).toBe(false);
    });

    it('returns false during drag tracking (before threshold)', () => {
      const { dragManager, blocks } = createDragManager();

      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      // Start tracking
      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      // Still tracking, not dragging yet
      expect(dragManager.isDragging).toBe(false);

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('returns true after drag threshold is passed', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      // Start tracking
      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      // Move past threshold (5px default)
      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      expect(dragManager.isDragging).toBe(true);

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });
  });

  // Notion: moving a Shift+press drags the selection it just made.
  describe('trackSelectionDrag', () => {
    it('drags a selected block once the press passes the threshold', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);
      Object.assign(blocks[0], { selected: true });

      dragManager.trackSelectionDrag(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }), blocks[0]);
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 110, clientY: 100 }));

      expect(dragManager.isDragging).toBe(true);
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    // A plain Shift+click must not build a ghost or touch the toolbar.
    it('builds nothing for a press released before the threshold', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);
      Object.assign(blocks[0], { selected: true });

      dragManager.trackSelectionDrag(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }), blocks[0]);
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 101, clientY: 100 }));

      expect((dragManager as unknown as { preview: DragPreview }).preview.getElement()).toBeNull();

      document.dispatchEvent(createMouseEvent('mouseup'));
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 140, clientY: 100 }));

      expect(dragManager.isDragging).toBe(false);
      expect((dragManager as unknown as { preview: DragPreview }).preview.getElement()).toBeNull();
    });

    it('never drags in a read-only editor', () => {
      const { dragManager, blocks, wrapper } = createDragManager({ ReadOnly: { isEnabled: true } as unknown as BlokModules['ReadOnly'] });

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);
      Object.assign(blocks[0], { selected: true });

      dragManager.trackSelectionDrag(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }), blocks[0]);
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 140, clientY: 100 }));

      expect(dragManager.isDragging).toBe(false);
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('never drags from the handle in a read-only editor', () => {
      const { dragManager, blocks, wrapper } = createDragManager({ ReadOnly: { isEnabled: true } as unknown as BlokModules['ReadOnly'] });
      const handle = document.createElement('div');

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);
      blocks[0].holder.appendChild(handle);
      dragManager.setupDragHandle(handle, blocks[0]);

      handle.dispatchEvent(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }));
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 140, clientY: 100 }));

      expect(dragManager.isDragging).toBe(false);
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('leaves a block that is not selected alone', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);
      Object.assign(blocks[0], { selected: false });

      dragManager.trackSelectionDrag(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }), blocks[0]);
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 110, clientY: 100 }));

      expect(dragManager.isDragging).toBe(false);
      document.dispatchEvent(createMouseEvent('mouseup'));
    });
  });

  // A body overlay paints under a top-layer panel, such as a database peek whose page body is dragged.
  describe('drag preview mount', () => {
    it('puts the preview in the top-layer panel that holds the dragged block', () => {
      const { dragManager, blocks, wrapper } = createDragManager();
      const panel = document.createElement('div');

      panel.setAttribute('data-blok-top-layer', 'true');
      document.body.appendChild(wrapper);
      wrapper.appendChild(panel);
      panel.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);
      dragHandle.dispatchEvent(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }));
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 110, clientY: 100 }));

      const preview = (dragManager as unknown as { preview: DragPreview }).preview.getElement();

      expect(preview?.parentElement).toBe(panel);
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('keeps the preview on body for a block outside the top layer', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);
      dragHandle.dispatchEvent(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }));
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 110, clientY: 100 }));

      expect((dragManager as unknown as { preview: DragPreview }).preview.getElement()?.parentElement).toBe(document.body);
      document.dispatchEvent(createMouseEvent('mouseup'));
    });
  });

  describe('setupDragHandle', () => {
    it('returns a cleanup function', () => {
      const { dragManager, blocks } = createDragManager();
      const dragHandle = document.createElement('div');
      const block = blocks[0];

      const cleanup = dragManager.setupDragHandle(dragHandle, block);

      expect(typeof cleanup).toBe('function');
    });

    it('only responds to left mouse button', () => {
      const { dragManager, blocks } = createDragManager();
      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      // Right mouse button should not start tracking
      const rightClickEvent = createMouseEvent('mousedown', { button: 2 });

       
      dragHandle.dispatchEvent(rightClickEvent);

      // isDragging should remain false
      expect(dragManager.isDragging).toBe(false);
    });

    it('cleanup function removes event listener', () => {
      const { dragManager, blocks } = createDragManager();
      const dragHandle = document.createElement('div');
      const block = blocks[0];

      const cleanup = dragManager.setupDragHandle(dragHandle, block);

      cleanup();

      // After cleanup, mousedown should not start tracking
      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      // Move past threshold - should not trigger drag
      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      expect(dragManager.isDragging).toBe(false);
    });

    it('does not start drag if block has no content element', () => {
      const { dragManager } = createDragManager();

      // Create block without content element
      const holder = document.createElement('div');

      holder.setAttribute('data-blok-element', '');
      const block = { id: 'no-content', holder } as unknown as Block;

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, block);

      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      expect(dragManager.isDragging).toBe(false);
    });
  });

  describe('cancelTracking', () => {
    it('cancels tracking before drag has started', () => {
      const { dragManager, blocks } = createDragManager();
      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      // Start tracking
      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      // Cancel tracking
      dragManager.cancelTracking();

      // Move past threshold - should not trigger drag since tracking was cancelled
      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      expect(dragManager.isDragging).toBe(false);
    });

    it('does not cancel if drag has already started', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      // Start tracking
      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      // Move past threshold
      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      expect(dragManager.isDragging).toBe(true);

      // Try to cancel - should have no effect since drag is in progress
      dragManager.cancelTracking();

      expect(dragManager.isDragging).toBe(true);

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });
  });

  describe('drag threshold', () => {
    it('does not start drag until threshold is passed', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      // Start tracking
      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      // Move less than the threshold
      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 103, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      expect(dragManager.isDragging).toBe(false);

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('waits at exactly 6px and starts past it, as Notion does', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      // Start tracking
      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 106, clientY: 100 }));

      expect(dragManager.isDragging).toBe(false);

      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 107, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      expect(dragManager.isDragging).toBe(true);

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('uses diagonal distance for threshold calculation', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      // Start tracking
      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      // Diagonal 4px each way = ~5.66px, inside the 6px threshold
      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 104, clientY: 104 });

       
      document.dispatchEvent(mouseMoveEvent);

      expect(dragManager.isDragging).toBe(false);

      // Diagonal 5px each way = ~7.07px, past it
      const mouseMoveEvent2 = createMouseEvent('mousemove', { clientX: 105, clientY: 105 });

       
      document.dispatchEvent(mouseMoveEvent2);

      expect(dragManager.isDragging).toBe(true);

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });
  });

  describe('drag start', () => {
    it('sets dragging attribute on wrapper', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      expect(wrapper).toHaveAttribute(DATA_ATTR.dragging, 'true');

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('hides tooltip when drag starts', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      // Verify drag state changed (observable behavior)
      expect(dragManager.isDragging).toBe(true);
      expect(tooltip.hide).toHaveBeenCalled();

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('closes toolbar when drag starts', () => {
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      // Verify drag state changed (observable behavior)
      expect(dragManager.isDragging).toBe(true);
      expect(modules.Toolbar.close).toHaveBeenCalled();

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('clears selection for single-block drag', () => {
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      // Verify drag state changed (observable behavior)
      expect(dragManager.isDragging).toBe(true);
      expect(modules.BlockSelection.clearSelection).toHaveBeenCalled();

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('announces drag started to screen readers', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      // Verify drag state changed (observable behavior)
      expect(dragManager.isDragging).toBe(true);
      expect(announcer.announce).toHaveBeenCalled();

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });
  });

  describe('multi-block drag', () => {
    it('sets multi-block dragging attribute when multiple blocks selected', () => {
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));

      // Select multiple blocks
      blocks[0].selected = true;
      blocks[1].selected = true;
      (modules.BlockSelection as unknown as { selectedBlocks: Block[] }).selectedBlocks = [blocks[0], blocks[1]];

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);

      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      expect(wrapper).toHaveAttribute(DATA_ATTR.draggingMulti, 'true');

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('keeps selection visible during multi-block drag', () => {
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));

      // Select multiple blocks
      blocks[0].selected = true;
      blocks[1].selected = true;
      (modules.BlockSelection as unknown as { selectedBlocks: Block[] }).selectedBlocks = [blocks[0], blocks[1]];

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);

      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      // Selection should NOT be cleared for multi-block drag
      expect(modules.BlockSelection.clearSelection).not.toHaveBeenCalled();

      // Clean up

      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('excludes nested cell blocks from the drag preview when table and cells are selected alongside other blocks', () => {
      const { dragManager, modules, wrapper } = createDragManager();

      document.body.appendChild(wrapper);

      // A paragraph before the table (root-level, no parentId)
      const paraBlock = createBlockStub({ id: 'para-before', selected: true });

      (paraBlock as unknown as { parentId: null }).parentId = null;

      // Table block with cell blocks registered as hierarchy children
      const tableBlock = createBlockStub({ id: 'table-block', selected: true });

      (tableBlock as unknown as { contentIds: string[] }).contentIds = ['cell-1', 'cell-2'];
      (tableBlock as unknown as { parentId: null }).parentId = null;
      (tableBlock as unknown as { name: string }).name = 'table';

      // Cell blocks nested inside the table (parentId points to tableBlock)
      const cellBlock1 = createBlockStub({ id: 'cell-1', selected: true });

      (cellBlock1 as unknown as { parentId: string }).parentId = 'table-block';

      const cellBlock2 = createBlockStub({ id: 'cell-2', selected: true });

      (cellBlock2 as unknown as { parentId: string }).parentId = 'table-block';

      // Simulate Cmd+A: selectedBlocks includes the para, table, AND its cell blocks
      (modules.BlockSelection as unknown as { selectedBlocks: Block[] }).selectedBlocks =
        [paraBlock, tableBlock, cellBlock1, cellBlock2];

      wrapper.appendChild(paraBlock.holder);
      wrapper.appendChild(tableBlock.holder);
      // Cell holders are inside the table's DOM (simulating table structure)
      tableBlock.holder.appendChild(cellBlock1.holder);
      tableBlock.holder.appendChild(cellBlock2.holder);

      const createMultiSpy = vi.spyOn(
        (dragManager as unknown as { preview: DragPreview }).preview,
        'createMulti'
      );

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, paraBlock);

      dragHandle.dispatchEvent(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }));

      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 110, clientY: 100 }));

      // createMulti should be called with ONLY the root blocks (para + table),
      // not the cell blocks whose parentId is in the selection set
      expect(createMultiSpy).toHaveBeenCalledOnce();
      expect(createMultiSpy).toHaveBeenCalledWith([paraBlock, tableBlock]);

      // Clean up
      document.dispatchEvent(createMouseEvent('mouseup'));
    });
  });

  describe('escape key cancellation', () => {
    it('cancels drag when escape key is pressed', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      expect(dragManager.isDragging).toBe(true);

      // Press escape
      const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });

       
      document.dispatchEvent(escapeEvent);

      expect(dragManager.isDragging).toBe(false);
    });

    it('announces cancellation when escape pressed during drag', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      // Clear previous announce calls
      vi.mocked(announcer.announce).mockClear();

      // Press escape
      const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });

       
      document.dispatchEvent(escapeEvent);

      // Verify drag ended (observable behavior)
      expect(dragManager.isDragging).toBe(false);
      expect(announcer.announce).toHaveBeenCalled();
    });
  });

  describe('cleanup', () => {
    it('removes dragging attributes from wrapper on cleanup', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      expect(wrapper).toHaveAttribute(DATA_ATTR.dragging, 'true');

      // Mouse up triggers cleanup
       
      document.dispatchEvent(createMouseEvent('mouseup'));

      expect(wrapper).not.toHaveAttribute(DATA_ATTR.dragging);
    });

    it('removes preview element from DOM on cleanup', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      // Preview should be in DOM during drag
      const previewBefore = document.body.querySelector('[class*="fixed"][class*="pointer-events-none"]');

      expect(previewBefore).not.toBeNull();

      // Mouse up triggers cleanup
       
      document.dispatchEvent(createMouseEvent('mouseup'));

      const previewAfter = document.body.querySelector('[class*="fixed"][class*="pointer-events-none"]');

      expect(previewAfter).toBeNull();
    });

    it('removes document event listeners on cleanup', () => {
      const { dragManager, blocks } = createDragManager();

      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      // Mouse up triggers cleanup
       
      document.dispatchEvent(createMouseEvent('mouseup'));

      // Start a new drag to verify listeners were properly cleaned up
      expect(dragManager.isDragging).toBe(false);
    });
  });

  describe('drop handling', () => {
    it('moves block when dropped on target', () => {
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start drag
      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      // Move past threshold
      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      // Mock document.elementFromPoint to return target block
      vi.mocked(document.elementFromPoint).mockReturnValue(blocks[2].holder);

      // Mock block holder position
      (blocks[2].holder.getBoundingClientRect as Mock).mockReturnValue({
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

      // Move over target (bottom half of block)
      const moveOverTarget = createMouseEvent('mousemove', { clientX: 50, clientY: 130 });

       
      document.dispatchEvent(moveOverTarget);

      // Drop
       
      document.dispatchEvent(createMouseEvent('mouseup'));

      // Verify drag ended (observable behavior)
      expect(dragManager.isDragging).toBe(false);
      expect(modules.BlockManager.move).toHaveBeenCalled();
    });

    it('marks the dragged blocks as the selection the move starts from, so undo selects them', () => {
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);
      dragHandle.dispatchEvent(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }));
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 110, clientY: 100 }));
      vi.mocked(document.elementFromPoint).mockReturnValue(blocks[2].holder);
      (blocks[2].holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 100, bottom: 150, left: 0, right: 100, width: 100, height: 50, x: 0, y: 100, toJSON: () => ({}),
      });
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 50, clientY: 130 }));
      document.dispatchEvent(createMouseEvent('mouseup'));

      const marked = vi.mocked(modules.YjsManager.markBlocksBefore);
      const moved = vi.mocked(modules.BlockManager.move);

      expect(marked).toHaveBeenCalledWith([blocks[0].id], []);
      expect(marked.mock.invocationCallOrder[0]).toBeLessThan(moved.mock.invocationCallOrder[0]);
    });

    it('re-opens the toolbar beside the block under the pointer, as Notion does', () => {
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start drag
      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      // Move past threshold
      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      // Mock document.elementFromPoint
      vi.mocked(document.elementFromPoint).mockReturnValue(blocks[2].holder);

      (blocks[2].holder.getBoundingClientRect as Mock).mockReturnValue({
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

      // Move over target
      const moveOverTarget = createMouseEvent('mousemove', { clientX: 50, clientY: 130 });

       
      document.dispatchEvent(moveOverTarget);

      // Drop
       
      document.dispatchEvent(createMouseEvent('mouseup'));

      expect(modules.Toolbar.skipNextSettingsToggle).toHaveBeenCalled();
      expect(modules.Toolbar.moveAndOpen).toHaveBeenLastCalledWith(blocks[2], undefined, { place: 'before-paint' });
    });

    it('does not move block when dropped on itself', () => {
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start drag
      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      // Move past threshold
      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      // Mock document.elementFromPoint to return source block
      vi.mocked(document.elementFromPoint).mockReturnValue(blocks[0].holder);

      // Move over source block
      const moveOverTarget = createMouseEvent('mousemove', { clientX: 50, clientY: 25 });

       
      document.dispatchEvent(moveOverTarget);

      // Drop
       
      document.dispatchEvent(createMouseEvent('mouseup'));

      expect(modules.BlockManager.move).not.toHaveBeenCalled();
    });
  });

  describe('drop indicator', () => {
    it('adds drop indicator attribute to target block', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start drag
      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      // Move past threshold
      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      // Mock document.elementFromPoint
      vi.mocked(document.elementFromPoint).mockReturnValue(blocks[2].holder);

      (blocks[2].holder.getBoundingClientRect as Mock).mockReturnValue({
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

      // Move over target (bottom half)
      const moveOverTarget = createMouseEvent('mousemove', { clientX: 50, clientY: 130 });

       
      document.dispatchEvent(moveOverTarget);

      expect(blocks[2].holder).toHaveAttribute('data-drop-indicator', 'bottom');

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('draws a bottom line on the block box\'s edge, where list rows overlap their holders (Notion\'s seam)', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);
      dragHandle.dispatchEvent(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }));
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 110, clientY: 100 }));
      vi.mocked(document.elementFromPoint).mockReturnValue(blocks[2].holder);
      (blocks[2].holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 100, 100, 50));
      // The row's box ends 5px above its holder: the next row's holder overlaps it.
      blocks[2].holder.style.setProperty('--_blok-plate-pull-bottom', '5px');

      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 50, clientY: 140 }));

      expect(blocks[2].holder).toHaveAttribute('data-drop-indicator', 'bottom');
      expect(blocks[2].holder.style.getPropertyValue('--drop-line-shift')).toBe('-5px');

      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('fades the drop line out on its target\'s edge: a vertical drop that moves the target carries the line along (Notion\'s 200ms exit)', () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);
      dragHandle.dispatchEvent(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }));
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 110, clientY: 100 }));
      vi.mocked(document.elementFromPoint).mockReturnValue(blocks[2].holder);
      (blocks[2].holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 100, 100, 50));

      // jsdom has no pseudo-element boxes: the line paints 4px tall under the holder.
      const realStyle = window.getComputedStyle.bind(window);

      vi.spyOn(window, 'getComputedStyle').mockImplementation((element: Element, pseudo?: string | null) => {
        if (element === blocks[2].holder && pseudo === '::before' && blocks[2].holder.hasAttribute('data-drop-indicator')) {
          return { content: '""', display: 'block', left: '0px', top: '50px', width: '100px', height: '4px', transform: 'none', backgroundColor: 'rgba(35, 131, 226, 0.43)', backgroundImage: 'none', boxShadow: 'none', borderRadius: '0px' } as unknown as CSSStyleDeclaration;
        }

        return realStyle(element, pseudo);
      });
      // The drop moves the target block 200px down.
      vi.mocked(modules.BlockManager.move).mockImplementation(() => {
        (blocks[2].holder.getBoundingClientRect as Mock).mockReturnValue(new DOMRect(0, 300, 100, 50));
      });

      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 50, clientY: 130 }));
      expect(blocks[2].holder).toHaveAttribute('data-drop-indicator', 'bottom');

      document.dispatchEvent(createMouseEvent('mouseup', { clientX: 50, clientY: 130 }));

      const layer = document.querySelector<HTMLElement>('[data-blok-drop-fade]');
      const fading = layer?.firstElementChild as HTMLElement | null | undefined;

      // Measured at release, then moved with the target: Notion's line lives in the target's box.
      expect(fading?.style.top).toBe('150px');
      expect(fading?.style.left).toBe('0px');
      expect(fading?.style.width).toBe('100px');
      expect(layer?.style.transform).toBe('translate(0px, 200px)');
      expect(blocks[2].holder).not.toHaveAttribute('data-drop-indicator');

      vi.advanceTimersByTime(200);

      expect(document.querySelector('[data-blok-drop-fade]')).toBeNull();
      vi.useRealTimers();
    });
  });

  describe('list item descendants', () => {
    it('includes list item descendants when dragging a list item', () => {
      const { dragManager, modules, wrapper } = createDragManager();

      // Create blocks with list structure
      const parentBlock = createBlockStub({ id: 'parent', listDepth: 0 });
      const childBlock1 = createBlockStub({ id: 'child-1', listDepth: 1 });
      const childBlock2 = createBlockStub({ id: 'child-2', listDepth: 2 });
      const siblingBlock = createBlockStub({ id: 'sibling', listDepth: 0 });

      const blocks = [parentBlock, childBlock1, childBlock2, siblingBlock];

      (modules.BlockManager as unknown as { blocks: Block[] }).blocks = blocks;
      (modules.BlockManager.getBlockIndex as Mock).mockImplementation((block: Block) => blocks.indexOf(block));
      (modules.BlockManager.getBlockByIndex as Mock).mockImplementation((index: number) => blocks[index]);

      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, parentBlock);

      // Start drag
      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      // Move past threshold
      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      // Check that multi-block dragging is set (because descendants are included)
      expect(wrapper).toHaveAttribute(DATA_ATTR.draggingMulti, 'true');

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('stops collecting descendants at sibling level', () => {
      // This tests the getListItemDescendants logic - siblings should not be included
      const { dragManager, modules, wrapper } = createDragManager();

      // Create blocks: parent at depth 0, then sibling also at depth 0
      const parentBlock = createBlockStub({ id: 'parent', listDepth: 0 });
      const siblingBlock = createBlockStub({ id: 'sibling', listDepth: 0 });

      const blocks = [parentBlock, siblingBlock];

      (modules.BlockManager as unknown as { blocks: Block[] }).blocks = blocks;
      (modules.BlockManager.getBlockIndex as Mock).mockImplementation((block: Block) => blocks.indexOf(block));
      (modules.BlockManager.getBlockByIndex as Mock).mockImplementation((index: number) => blocks[index]);

      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, parentBlock);

      // Start drag
      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      // Move past threshold
      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      // Should NOT be multi-block drag since sibling is not a descendant
      expect(wrapper).not.toHaveAttribute(DATA_ATTR.draggingMulti);

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });
  });

  describe('destroy', () => {
    it('cleans up any ongoing drag operation', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');
      const block = blocks[0];

      dragManager.setupDragHandle(dragHandle, block);

      // Start drag
      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      // Move past threshold
      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      expect(dragManager.isDragging).toBe(true);

      // Destroy
      dragManager.destroy();

      expect(dragManager.isDragging).toBe(false);
      expect(wrapper).not.toHaveAttribute(DATA_ATTR.dragging);
    });
  });

  describe('prepare', () => {
    it('resolves without error', async () => {
      const { dragManager } = createDragManager();

      await expect(dragManager.prepare()).resolves.toBeUndefined();
    });

    it('leaves the drag dependencies to the first drag: prepare only listens for a touch press', () => {
      const { dragManager } = createDragManager();

      void dragManager.prepare();

      // Verify dependencies are still null - they should be lazily initialized
      expect((dragManager as unknown as { targetDetector: unknown }).targetDetector).toBeNull();
      expect((dragManager as unknown as { operations: unknown }).operations).toBeNull();
      expect((dragManager as unknown as { a11y: unknown }).a11y).toBeNull();
      expect((dragManager as unknown as { listItemDescendants: unknown }).listItemDescendants).toBeNull();
    });
  });

  describe('lazy initialization', () => {
    it('initializes dependencies on first drag start', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      // Initially, dependencies should be null
      expect((dragManager as unknown as { targetDetector: unknown }).targetDetector).toBeNull();
      expect((dragManager as unknown as { operations: unknown }).operations).toBeNull();
      expect((dragManager as unknown as { a11y: unknown }).a11y).toBeNull();
      expect((dragManager as unknown as { listItemDescendants: unknown }).listItemDescendants).toBeNull();

      const dragHandle = document.createElement('div');
      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start drag tracking - this should trigger lazy initialization
      dragHandle.dispatchEvent(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }));

      // Now dependencies should be initialized
      expect((dragManager as unknown as { targetDetector: unknown }).targetDetector).not.toBeNull();
      expect((dragManager as unknown as { operations: unknown }).operations).not.toBeNull();
      expect((dragManager as unknown as { a11y: unknown }).a11y).not.toBeNull();
      expect((dragManager as unknown as { listItemDescendants: unknown }).listItemDescendants).not.toBeNull();

      // Clean up
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('does not re-initialize dependencies on subsequent drag operations', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));

      const dragHandle1 = document.createElement('div');
      const dragHandle2 = document.createElement('div');

      dragManager.setupDragHandle(dragHandle1, blocks[0]);
      dragManager.setupDragHandle(dragHandle2, blocks[1]);

      // First drag - triggers lazy init
      dragHandle1.dispatchEvent(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }));

      const targetDetectorAfterFirst = (dragManager as unknown as { targetDetector: unknown }).targetDetector;
      const operationsAfterFirst = (dragManager as unknown as { operations: unknown }).operations;
      const a11yAfterFirst = (dragManager as unknown as { a11y: unknown }).a11y;
      const descendantsAfterFirst = (dragManager as unknown as { listItemDescendants: unknown }).listItemDescendants;

      // Clean up first drag
      document.dispatchEvent(createMouseEvent('mouseup'));

      // Second drag - should NOT re-initialize
      dragHandle2.dispatchEvent(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }));

      // Verify same instances are still being used (no re-initialization)
      expect((dragManager as unknown as { targetDetector: unknown }).targetDetector).toBe(targetDetectorAfterFirst);
      expect((dragManager as unknown as { operations: unknown }).operations).toBe(operationsAfterFirst);
      expect((dragManager as unknown as { a11y: unknown }).a11y).toBe(a11yAfterFirst);
      expect((dragManager as unknown as { listItemDescendants: unknown }).listItemDescendants).toBe(descendantsAfterFirst);

      // Clean up
      document.dispatchEvent(createMouseEvent('mouseup'));
    });
  });

  describe('duplication mode', () => {
    it('sets duplicating attribute when Alt key is pressed during drag', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start drag
      const mouseDownEvent = createMouseEvent('mousedown', { clientX: 100, clientY: 100 });

       
      dragHandle.dispatchEvent(mouseDownEvent);

      // Move past threshold
      const mouseMoveEvent = createMouseEvent('mousemove', { clientX: 110, clientY: 100 });

       
      document.dispatchEvent(mouseMoveEvent);

      expect(dragManager.isDragging).toBe(true);

      // Press Alt key
       
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', bubbles: true }));

      expect(wrapper).toHaveAttribute(DATA_ATTR.duplicating, 'true');

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('removes duplicating attribute when Alt key is released', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start drag
       
      dragHandle.dispatchEvent(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }));
       
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 110, clientY: 100 }));

      // Press Alt key
       
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', bubbles: true }));
      expect(wrapper).toHaveAttribute(DATA_ATTR.duplicating, 'true');

      // Release Alt key
       
      document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', bubbles: true }));
      expect(wrapper).not.toHaveAttribute(DATA_ATTR.duplicating);

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('does not set duplicating attribute if drag has not started', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start tracking but don't pass threshold
       
      dragHandle.dispatchEvent(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }));

      expect(dragManager.isDragging).toBe(false);

      // Press Alt key - should not set attribute since not dragging
       
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', bubbles: true }));

      expect(wrapper).not.toHaveAttribute(DATA_ATTR.duplicating);

      // Clean up
       
      document.dispatchEvent(createMouseEvent('mouseup'));
    });

    it('removes duplicating attribute on cleanup', () => {
      const { dragManager, blocks, wrapper } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start drag
       
      dragHandle.dispatchEvent(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }));
       
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 110, clientY: 100 }));

      // Press Alt key
       
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', bubbles: true }));
      expect(wrapper).toHaveAttribute(DATA_ATTR.duplicating, 'true');

      // Clean up via mouseup
       
      document.dispatchEvent(createMouseEvent('mouseup'));

      expect(wrapper).not.toHaveAttribute(DATA_ATTR.duplicating);
    });

    it('calls insert instead of move when Alt key is held during drop', async () => {
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      // Add mock for block.save()
      const mockSaveResult = {
        data: { text: 'Block content' },
        tunes: {},
      };

      (blocks[0] as unknown as { save: () => Promise<typeof mockSaveResult>; name: string }).save =
        vi.fn().mockResolvedValue(mockSaveResult);
      (blocks[0] as unknown as { name: string }).name = 'paragraph';

      // Add mock for insert
      (modules.BlockManager.insert as Mock).mockReturnValue(blocks[0]);

      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start drag
       
      dragHandle.dispatchEvent(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }));
       
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 110, clientY: 100 }));

      // Set up target
      vi.mocked(document.elementFromPoint).mockReturnValue(blocks[2].holder);
      (blocks[2].holder.getBoundingClientRect as Mock).mockReturnValue({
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

      // Move over target
       
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 50, clientY: 130 }));

      // Drop with Alt key held
       
      document.dispatchEvent(createMouseEvent('mouseup', { altKey: true }));

      // Wait for async duplication
      await new Promise(resolve => setTimeout(resolve, 0));

      // Verify drag ended (observable behavior)
      expect(dragManager.isDragging).toBe(false);
      // Should have called insert instead of move
      expect(modules.BlockManager.insert).toHaveBeenCalled();
      expect(modules.BlockManager.move).not.toHaveBeenCalled();
    });

    it('marks the dragged blocks and the tabs shown at pickup before the Alt-drop inserts its copies', async () => {
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      (blocks[0] as unknown as { save: () => Promise<unknown>; name: string }).save =
        vi.fn().mockResolvedValue({ data: { text: 'Block content' }, tunes: {} });
      (blocks[0] as unknown as { name: string }).name = 'paragraph';
      (modules.BlockManager.insert as Mock).mockReturnValue(blocks[0]);

      document.body.appendChild(wrapper);
      blocks.forEach(block => wrapper.appendChild(block.holder));

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);
      dragHandle.dispatchEvent(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }));
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 110, clientY: 100 }));
      vi.mocked(document.elementFromPoint).mockReturnValue(blocks[2].holder);
      (blocks[2].holder.getBoundingClientRect as Mock).mockReturnValue({
        top: 100, bottom: 150, left: 0, right: 100, width: 100, height: 50, x: 0, y: 100, toJSON: () => ({}),
      });
      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 50, clientY: 130 }));
      document.dispatchEvent(createMouseEvent('mouseup', { altKey: true }));
      await new Promise(resolve => setTimeout(resolve, 0));

      const marked = vi.mocked(modules.YjsManager.markBlocksBefore);
      const inserted = vi.mocked(modules.BlockManager.insert);

      expect(marked).toHaveBeenCalledWith([blocks[0].id], []);
      expect(inserted).toHaveBeenCalled();
      expect(marked.mock.invocationCallOrder[0]).toBeLessThan(inserted.mock.invocationCallOrder[0]);
    });

    it('does not duplicate when drop target is not set', async () => {
      const { dragManager, blocks, wrapper, modules } = createDragManager();

      document.body.appendChild(wrapper);
      wrapper.appendChild(blocks[0].holder);

      // Make other blocks not visible (not in viewport) so fallback doesn't find them
      (blocks[1].holder.getBoundingClientRect as Mock).mockReturnValue({
        top: -100,
        bottom: -50,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: -100,
        toJSON: () => ({}),
      });
      (blocks[2].holder.getBoundingClientRect as Mock).mockReturnValue({
        top: -100,
        bottom: -50,
        left: 0,
        right: 100,
        width: 100,
        height: 50,
        x: 0,
        y: -100,
        toJSON: () => ({}),
      });

      const dragHandle = document.createElement('div');

      dragManager.setupDragHandle(dragHandle, blocks[0]);

      // Start drag

      dragHandle.dispatchEvent(createMouseEvent('mousedown', { clientX: 100, clientY: 100 }));

      document.dispatchEvent(createMouseEvent('mousemove', { clientX: 110, clientY: 100 }));

      // Drop with Alt key held but no target

      document.dispatchEvent(createMouseEvent('mouseup', { altKey: true }));

      // Wait for async duplication
      await new Promise(resolve => setTimeout(resolve, 0));

      // Verify drag ended (observable behavior)
      expect(dragManager.isDragging).toBe(false);
      // Should not have called insert or move
      expect(modules.BlockManager.insert).not.toHaveBeenCalled();
      expect(modules.BlockManager.move).not.toHaveBeenCalled();
    });
  });
});
