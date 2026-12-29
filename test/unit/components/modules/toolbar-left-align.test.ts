/**
 * Tests for toolbar alignment with block content:
 *
 * 1. moveAndOpen() updates the toolbox's leftAlignElement to the
 *    current block's content element so the popover aligns with the visible
 *    block content rather than the toolbar's internal content wrapper.
 *
 * 2. moveAndOpen() syncs the toolbar content wrapper's marginLeft with
 *    the block content element's computed marginLeft so toolbar buttons
 *    align with the block content edge.
 *
 * 3. moveAndOpenForMultipleBlocks() also syncs marginLeft.
 *
 * 4. close() resets the toolbar content wrapper's marginLeft.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { EventsDispatcher } from '../../../../src/components/utils/events';
import { Toolbar } from '../../../../src/components/modules/toolbar';
import type { BlokEventMap } from '../../../../src/components/events';
import type { BlokModules } from '../../../../src/types-internal/blok-modules';
import type { Block } from '../../../../src/components/block';
import { DATA_ATTR } from '../../../../src/components/constants/data-attributes';
import { editingKit } from '../../../../src/components/modules/editing';

/**
 * Create a minimal Toolbar instance pre-wired for moveAndOpen testing.
 */
function createToolbar(blokOverrides: Partial<BlokModules> = {}): {
  toolbar: Toolbar;
  wrapper: HTMLDivElement;
  content: HTMLDivElement;
} {
  const eventsDispatcher = new EventsDispatcher<BlokEventMap>();
  const toolbar = new Toolbar({ config: {}, eventsDispatcher });

  const wrapper = document.createElement('div');
  const content = document.createElement('div');
  const actions = document.createElement('div');
  const plusButton = document.createElement('button');
  const settingsToggler = document.createElement('button');

  toolbar.nodes = { wrapper, content, actions, plusButton, settingsToggler };

  const priv = toolbar as unknown as Record<string, unknown>;

  priv.positioner = {
    calculateToolbarY: vi.fn().mockReturnValue(100),
    moveToY: vi.fn(),
    setHoveredTarget: vi.fn(),
    resetCachedPosition: vi.fn(),
    applyContentOffset: vi.fn(),
    watchTargetResize: vi.fn(),
    stopWatchingTargetResize: vi.fn(),
  };
  priv.plusButtonHandler = { setHoveredBlock: vi.fn() };
  priv.settingsTogglerHandler = { setHoveredBlock: vi.fn() };

  const defaultBlok: Partial<BlokModules> = {
    BlockSettings: {
      opened: false,
      isOpening: false,
      close: vi.fn(),
    } as unknown as BlokModules['BlockSettings'],
    BlockManager: {
      currentBlock: null,
      currentBlockIndex: 0,
      blocks: [],
      getBlockByChildNode: vi.fn().mockReturnValue(null),
    } as unknown as BlokModules['BlockManager'],
    UI: {
      isMobile: false,
      resetBlockHoverState: vi.fn(),
      nodes: {
        wrapper: document.createElement('div'),
      },
    } as unknown as BlokModules['UI'],
    ReadOnly: {
      isEnabled: false,
    } as unknown as BlokModules['ReadOnly'],
    DragManager: {
      isDragging: false,
    } as unknown as BlokModules['DragManager'],
    RectangleSelection: {
      isRectActivated: vi.fn().mockReturnValue(false),
    } as unknown as BlokModules['RectangleSelection'],
  };

  toolbar.state = { ...defaultBlok, ...blokOverrides } as BlokModules;

  return { toolbar, wrapper, content };
}

// ─── tests ──────────────────────────────────────────────────────────────────

// The toolbox comes with the editing kit.
beforeAll(async () => {
  await editingKit.load();
});

describe('Toolbar moveAndOpen — leftAlignElement update', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('updates toolbox leftAlignElement with the block content element on moveAndOpen', () => {
    // Build block holder with a content element inside
    const blockHolder = document.createElement('div');
    const blockContent = document.createElement('div');

    blockContent.setAttribute(DATA_ATTR.elementContent, '');
    blockHolder.appendChild(blockContent);
    document.body.appendChild(blockHolder);

    const block = {
      id: 'block-1',
      name: 'paragraph',
      holder: blockHolder,
      isEmpty: false,
      setupDraggable: vi.fn(),
      cleanupDraggable: vi.fn(),
      getTunes: vi.fn().mockReturnValue({ toolTunes: [], commonTunes: [] }),
    } as unknown as Block;

    const { toolbar } = createToolbar({
      BlockManager: {
        currentBlock: block,
        currentBlockIndex: 0,
        blocks: [block],
      } as unknown as BlokModules['BlockManager'],
    });

    const priv = toolbar as unknown as Record<string, unknown>;
    const mockUpdateLeftAlignElement = vi.fn();

    priv.toolboxInstance = {
      opened: false,
      close: vi.fn(),
      open: vi.fn(),
      updateLeftAlignElement: mockUpdateLeftAlignElement,
    };

    // Act
    toolbar.moveAndOpen(block);

    // Assert: updateLeftAlignElement was called with the block's content element
    expect(mockUpdateLeftAlignElement).toHaveBeenCalledWith(blockContent);

    document.body.removeChild(blockHolder);
  });

  it('syncs toolbar content wrapper marginLeft with block content element on moveAndOpen', () => {
    const blockHolder = document.createElement('div');
    const blockContent = document.createElement('div');

    blockContent.setAttribute(DATA_ATTR.elementContent, '');
    blockContent.style.marginLeft = '0px';
    blockHolder.appendChild(blockContent);
    document.body.appendChild(blockHolder);

    const block = {
      id: 'block-1',
      name: 'paragraph',
      holder: blockHolder,
      isEmpty: false,
      setupDraggable: vi.fn(),
      cleanupDraggable: vi.fn(),
      getTunes: vi.fn().mockReturnValue({ toolTunes: [], commonTunes: [] }),
    } as unknown as Block;

    const { toolbar, content } = createToolbar({
      BlockManager: {
        currentBlock: block,
        currentBlockIndex: 0,
        blocks: [block],
      } as unknown as BlokModules['BlockManager'],
    });

    const priv = toolbar as unknown as Record<string, unknown>;

    priv.toolboxInstance = {
      opened: false,
      close: vi.fn(),
      open: vi.fn(),
      updateLeftAlignElement: vi.fn(),
    };

    // Act
    toolbar.moveAndOpen(block);

    // Assert: toolbar content wrapper's marginLeft matches block content's marginLeft
    expect(content.style.marginLeft).toBe('0px');

    document.body.removeChild(blockHolder);
  });

  it('clamps toolbar marginLeft to actionsWidth when block content is left-aligned (keeps buttons reachable)', () => {
    const blockHolder = document.createElement('div');
    const blockContent = document.createElement('div');

    blockContent.setAttribute(DATA_ATTR.elementContent, '');
    blockContent.style.marginLeft = '0px';
    blockHolder.appendChild(blockContent);
    document.body.appendChild(blockHolder);

    const block = {
      id: 'block-1',
      name: 'paragraph',
      holder: blockHolder,
      isEmpty: false,
      setupDraggable: vi.fn(),
      cleanupDraggable: vi.fn(),
      getTunes: vi.fn().mockReturnValue({ toolTunes: [], commonTunes: [] }),
    } as unknown as Block;

    const { toolbar, content } = createToolbar({
      BlockManager: {
        currentBlock: block,
        currentBlockIndex: 0,
        blocks: [block],
      } as unknown as BlokModules['BlockManager'],
    });

    const priv = toolbar as unknown as Record<string, unknown>;

    priv.toolboxInstance = {
      opened: false,
      close: vi.fn(),
      open: vi.fn(),
      updateLeftAlignElement: vi.fn(),
    };

    // Simulate actions having a real width (e.g. plus button + settings toggler)
    const actions = toolbar.nodes.actions!;

    vi.spyOn(actions, 'offsetWidth', 'get').mockReturnValue(51);

    // Act
    toolbar.moveAndOpen(block);

    // Assert: toolbar content marginLeft is clamped to actionsWidth (51px) so that
    // the actions container (positioned via right:100%) never extends beyond the left
    // viewport edge, keeping plus button and drag handle reachable by pointer events.
    expect(content.style.marginLeft).toBe('51px');

    document.body.removeChild(blockHolder);
  });

  it('preserves block content visual offset for centered content even with actions width', () => {
    const blockHolder = document.createElement('div');
    const blockContent = document.createElement('div');

    blockContent.setAttribute(DATA_ATTR.elementContent, '');
    blockHolder.appendChild(blockContent);
    document.body.appendChild(blockHolder);

    const block = {
      id: 'block-1',
      name: 'paragraph',
      holder: blockHolder,
      isEmpty: false,
      setupDraggable: vi.fn(),
      cleanupDraggable: vi.fn(),
      getTunes: vi.fn().mockReturnValue({ toolTunes: [], commonTunes: [] }),
    } as unknown as Block;

    const { toolbar, content, wrapper } = createToolbar({
      BlockManager: {
        currentBlock: block,
        currentBlockIndex: 0,
        blocks: [block],
      } as unknown as BlokModules['BlockManager'],
    });

    const priv = toolbar as unknown as Record<string, unknown>;

    priv.toolboxInstance = {
      opened: false,
      close: vi.fn(),
      open: vi.fn(),
      updateLeftAlignElement: vi.fn(),
    };

    const actions = toolbar.nodes.actions!;

    vi.spyOn(actions, 'offsetWidth', 'get').mockReturnValue(51);

    // Simulate centered content: holder at left=0, content at left=153px (e.g. margin: 0 auto)
    vi.spyOn(wrapper, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0,
      x: 0, y: 0, toJSON: () => ({}),
    });
    vi.spyOn(blockContent, 'getBoundingClientRect').mockReturnValue({
      left: 153, top: 0, right: 0, bottom: 0, width: 720, height: 0,
      x: 153, y: 0, toJSON: () => ({}),
    });

    // Act
    toolbar.moveAndOpen(block);

    // Assert: marginLeft matches the visual offset (153px), not clamped to actionsWidth (51px)
    expect(content.style.marginLeft).toBe('153px');

    document.body.removeChild(blockHolder);
  });

  it('syncs toolbar content wrapper marginLeft on moveAndOpenForMultipleBlocks', () => {
    const blockHolder = document.createElement('div');
    const blockContent = document.createElement('div');

    blockContent.setAttribute(DATA_ATTR.elementContent, '');
    blockContent.style.marginLeft = '0px';
    blockHolder.appendChild(blockContent);
    document.body.appendChild(blockHolder);

    const block = {
      id: 'block-1',
      name: 'paragraph',
      holder: blockHolder,
      isEmpty: false,
      setupDraggable: vi.fn(),
      cleanupDraggable: vi.fn(),
      getTunes: vi.fn().mockReturnValue({ toolTunes: [], commonTunes: [] }),
    } as unknown as Block;

    const block2 = {
      id: 'block-2',
      name: 'paragraph',
      holder: document.createElement('div'),
      isEmpty: false,
      setupDraggable: vi.fn(),
      cleanupDraggable: vi.fn(),
      getTunes: vi.fn().mockReturnValue({ toolTunes: [], commonTunes: [] }),
    } as unknown as Block;

    const { toolbar, content } = createToolbar({
      BlockManager: {
        currentBlock: block,
        currentBlockIndex: 0,
        blocks: [block, block2],
      } as unknown as BlokModules['BlockManager'],
      BlockSelection: {
        selectedBlocks: [block, block2],
      } as unknown as BlokModules['BlockSelection'],
    });

    const priv = toolbar as unknown as Record<string, unknown>;

    priv.toolboxInstance = {
      opened: false,
      close: vi.fn(),
      open: vi.fn(),
      updateLeftAlignElement: vi.fn(),
    };

    // Act
    toolbar.moveAndOpenForMultipleBlocks(block);

    // Assert: toolbar content wrapper's marginLeft matches block content's marginLeft
    expect(content.style.marginLeft).toBe('0px');

    document.body.removeChild(blockHolder);
  });

  it('clamps toolbar marginLeft to actionsWidth on moveAndOpenForMultipleBlocks (keeps buttons reachable)', () => {
    const blockHolder = document.createElement('div');
    const blockContent = document.createElement('div');

    blockContent.setAttribute(DATA_ATTR.elementContent, '');
    blockContent.style.marginLeft = '0px';
    blockHolder.appendChild(blockContent);
    document.body.appendChild(blockHolder);

    const block = {
      id: 'block-1',
      name: 'paragraph',
      holder: blockHolder,
      isEmpty: false,
      setupDraggable: vi.fn(),
      cleanupDraggable: vi.fn(),
      getTunes: vi.fn().mockReturnValue({ toolTunes: [], commonTunes: [] }),
    } as unknown as Block;

    const block2 = {
      id: 'block-2',
      name: 'paragraph',
      holder: document.createElement('div'),
      isEmpty: false,
      setupDraggable: vi.fn(),
      cleanupDraggable: vi.fn(),
      getTunes: vi.fn().mockReturnValue({ toolTunes: [], commonTunes: [] }),
    } as unknown as Block;

    const { toolbar, content } = createToolbar({
      BlockManager: {
        currentBlock: block,
        currentBlockIndex: 0,
        blocks: [block, block2],
      } as unknown as BlokModules['BlockManager'],
      BlockSelection: {
        selectedBlocks: [block, block2],
      } as unknown as BlokModules['BlockSelection'],
    });

    const priv = toolbar as unknown as Record<string, unknown>;

    priv.toolboxInstance = {
      opened: false,
      close: vi.fn(),
      open: vi.fn(),
      updateLeftAlignElement: vi.fn(),
    };

    const actions = toolbar.nodes.actions!;

    vi.spyOn(actions, 'offsetWidth', 'get').mockReturnValue(51);

    // Act
    toolbar.moveAndOpenForMultipleBlocks(block);

    // Assert: marginLeft is clamped to actionsWidth (51px) so that the actions container
    // (positioned via right:100%) never extends beyond the left viewport edge.
    expect(content.style.marginLeft).toBe('51px');

    document.body.removeChild(blockHolder);
  });

  it('aligns toolbar buttons with block content left edge when content has no CSS margin but is visually offset from the block holder (wide-mode scenario)', () => {
    const blockHolder = document.createElement('div');
    const blockContent = document.createElement('div');

    blockContent.setAttribute(DATA_ATTR.elementContent, '');
    // No CSS margin — wide-mode scenario: max-width: none, marginLeft: 0px
    blockContent.style.marginLeft = '0px';
    blockHolder.appendChild(blockContent);
    document.body.appendChild(blockHolder);

    const block = {
      id: 'block-1',
      name: 'paragraph',
      holder: blockHolder,
      isEmpty: false,
      setupDraggable: vi.fn(),
      cleanupDraggable: vi.fn(),
      getTunes: vi.fn().mockReturnValue({ toolTunes: [], commonTunes: [] }),
    } as unknown as Block;

    const { toolbar, content, wrapper } = createToolbar({
      BlockManager: {
        currentBlock: block,
        currentBlockIndex: 0,
        blocks: [block],
      } as unknown as BlokModules['BlockManager'],
    });

    const priv = toolbar as unknown as Record<string, unknown>;

    priv.toolboxInstance = {
      opened: false,
      close: vi.fn(),
      open: vi.fn(),
      updateLeftAlignElement: vi.fn(),
    };

    // The toolbar wrapper sits at viewport left = 0
    vi.spyOn(wrapper, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0,
      x: 0, y: 0, toJSON: () => ({}),
    });

    // The block content element is visually offset 200px from the left edge
    // (e.g. in wide-mode the editor container has a left offset of 200px)
    vi.spyOn(blockContent, 'getBoundingClientRect').mockReturnValue({
      left: 200, top: 0, right: 0, bottom: 0, width: 1208, height: 0,
      x: 200, y: 0, toJSON: () => ({}),
    });

    // actionsWidth = 51px; Math.max(200, 51) = 200
    const actions = toolbar.nodes.actions!;

    vi.spyOn(actions, 'offsetWidth', 'get').mockReturnValue(51);

    // Act
    toolbar.moveAndOpen(block);

    // Assert: toolbar content marginLeft should be 200px (the actual visual offset),
    // NOT 51px (the actionsWidth-clamped value based on CSS marginLeft=0).
    // Currently the code reads CSS marginLeft (0px) and clamps to actionsWidth (51px),
    // so this assertion will FAIL, demonstrating the wide-mode misalignment bug.
    expect(content.style.marginLeft).toBe('200px');

    document.body.removeChild(blockHolder);
  });

  it('does not push buttons into nested block text when block holder is offset from viewport left (callout child scenario)', () => {
    /**
     * Reproduction of the "buttons overlap text" bug for callout non-first children:
     *
     * When a block is nested inside a callout, its holder sits ~264px from the
     * viewport left (editor offset + callout padding + emoji + gap). The
     * [data-blok-element-content] fills the holder width so visualOffset ≈ 0.
     *
     * The old code: content.marginLeft = Math.max(visualOffset=0, actionsWidth=51) = 51px.
     * The actions (right:100% of content) extend from x=0 to x=51 inside the wrapper.
     * The text also starts at x=0 → the buttons overlap the text.
     *
     * The fix: clamp marginLeft to at most max(0, actionsWidth - holderLeft),
     * so when the holder is far enough from the viewport left, content.marginLeft = 0
     * and actions extend outside the holder into the parent's padding area.
     */
    const blockHolder = document.createElement('div');
    const blockContent = document.createElement('div');

    blockContent.setAttribute(DATA_ATTR.elementContent, '');
    blockHolder.appendChild(blockContent);
    document.body.appendChild(blockHolder);

    const block = {
      id: 'block-callout-child',
      name: 'paragraph',
      holder: blockHolder,
      isEmpty: false,
      setupDraggable: vi.fn(),
      cleanupDraggable: vi.fn(),
      getTunes: vi.fn().mockReturnValue({ toolTunes: [], commonTunes: [] }),
    } as unknown as Block;

    const { toolbar, content, wrapper } = createToolbar({
      BlockManager: {
        currentBlock: block,
        currentBlockIndex: 0,
        blocks: [block],
      } as unknown as BlokModules['BlockManager'],
    });

    const priv = toolbar as unknown as Record<string, unknown>;

    priv.toolboxInstance = {
      opened: false,
      close: vi.fn(),
      open: vi.fn(),
      updateLeftAlignElement: vi.fn(),
    };

    const actions = toolbar.nodes.actions!;

    vi.spyOn(actions, 'offsetWidth', 'get').mockReturnValue(51);

    // Simulate the holder being at viewport left = 264px (editor at 200px + callout indent 64px).
    // The toolbar wrapper is appended into the holder, so it shares the same left.
    vi.spyOn(wrapper, 'getBoundingClientRect').mockReturnValue({
      left: 264, top: 100, right: 864, bottom: 124, width: 600, height: 24,
      x: 264, y: 100, toJSON: () => ({}),
    });

    // The block content fills the holder (no centering margin), same left edge.
    vi.spyOn(blockContent, 'getBoundingClientRect').mockReturnValue({
      left: 264, top: 100, right: 864, bottom: 124, width: 600, height: 24,
      x: 264, y: 100, toJSON: () => ({}),
    });

    // Act
    toolbar.moveAndOpen(block);

    // Assert: content.marginLeft should be 0px, NOT 51px.
    // With marginLeft=0, actions (right:100% of content, width=51px) extend from
    // viewport x=213 to x=264 — into the callout's padding area, NOT over the text.
    // With the buggy marginLeft=51px, actions extend from x=264 to x=315 — on top of text.
    expect(content.style.marginLeft).toBe('0px');

    document.body.removeChild(blockHolder);
  });

  it('resets toolbar content wrapper marginLeft on close', () => {
    const { toolbar, content } = createToolbar();

    const priv = toolbar as unknown as Record<string, unknown>;

    priv.toolboxInstance = {
      opened: false,
      close: vi.fn(),
      open: vi.fn(),
      updateLeftAlignElement: vi.fn(),
    };

    // Simulate a previous moveAndOpen that set marginLeft
    content.style.marginLeft = '0px';

    // Act
    toolbar.close();

    // Assert: marginLeft is reset
    expect(content.style.marginLeft).toBe('');
  });
});

describe('Toolbar — the content column moves after the toolbar opened', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('re-aligns the handle with the content column when the block holder resizes', () => {
    const blockHolder = document.createElement('div');
    const blockContent = document.createElement('div');

    blockContent.setAttribute(DATA_ATTR.elementContent, '');
    blockHolder.appendChild(blockContent);
    document.body.appendChild(blockHolder);

    const block = {
      id: 'block-1',
      name: 'paragraph',
      holder: blockHolder,
      isEmpty: false,
      setupDraggable: vi.fn(),
      cleanupDraggable: vi.fn(),
      getTunes: vi.fn().mockReturnValue({ toolTunes: [], commonTunes: [] }),
    } as unknown as Block;

    const { toolbar, content, wrapper } = createToolbar({
      BlockManager: {
        currentBlock: block,
        currentBlockIndex: 0,
        blocks: [block],
      } as unknown as BlokModules['BlockManager'],
    });

    const priv = toolbar as unknown as Record<string, unknown>;
    const onResize: Array<() => void> = [];

    priv.positioner = {
      calculateToolbarY: vi.fn().mockReturnValue(100),
      moveToY: vi.fn(),
      setHoveredTarget: vi.fn(),
      resetCachedPosition: vi.fn(),
      applyContentOffset: vi.fn(),
      repositionToolbar: vi.fn().mockReturnValue(false),
      watchTargetResize: vi.fn((_target: Element, cb: () => void) => {
        onResize.push(cb);
      }),
      stopWatchingTargetResize: vi.fn(),
      target: null,
    };
    priv.toolboxInstance = {
      opened: false,
      close: vi.fn(),
      open: vi.fn(),
      updateLeftAlignElement: vi.fn(),
    };

    vi.spyOn(toolbar.nodes.actions as HTMLElement, 'offsetWidth', 'get').mockReturnValue(47);
    const rect = (left: number, width: number): DOMRect => ({
      left, top: 0, right: left + width, bottom: 0, width, height: 0, x: left, y: 0, toJSON: () => ({}),
    });

    // A wide page: the column is centred 316px into the holder.
    vi.spyOn(wrapper, 'getBoundingClientRect').mockReturnValue(rect(56, 1352));
    const contentRect = vi.spyOn(blockContent, 'getBoundingClientRect').mockReturnValue(rect(372, 720));

    toolbar.moveAndOpen(block);
    expect(content.style.marginLeft).toBe('316px');

    // The page narrows (e.g. beside a side peek) and the column now starts at the holder's edge.
    vi.spyOn(wrapper, 'getBoundingClientRect').mockReturnValue(rect(56, 700));
    contentRect.mockReturnValue(rect(56, 700));
    onResize.forEach((cb) => cb());

    expect(content.style.marginLeft).toBe('0px');
    expect(content.style.maxWidth).toBe('700px');

    document.body.removeChild(blockHolder);
  });
});
