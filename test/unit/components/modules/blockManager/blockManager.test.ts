import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as Y from 'yjs';
import { BlockManager } from '../../../../../src/components/modules/blockManager/blockManager';
import { BlockHierarchy } from '../../../../../src/components/modules/blockManager/hierarchy';
import { BlockRepository } from '../../../../../src/components/modules/blockManager/repository';
import type { BlocksStore } from '../../../../../src/components/modules/blockManager/types';
import { Blocks } from '../../../../../src/components/blocks';
import type { Block } from '../../../../../src/components/block';
import { EventsDispatcher } from '../../../../../src/components/utils/events';
import type { BlokEventMap } from '../../../../../src/components/events';
import type { ModuleConfig } from '../../../../../src/types-internal/module-config';
import type { BlokModules } from '../../../../../src/types-internal/blok-modules';
import { BlockChangedMutationType } from '../../../../../types/events/block/BlockChanged';
import { BlockAddedMutationType } from '../../../../../types/events/block/BlockAdded';
import { YjsManager } from '../../../../../src/components/modules/yjs';
import { DocumentStore } from '../../../../../src/components/modules/yjs/document-store';
import { YBlockSerializer } from '../../../../../src/components/modules/yjs/serializer';
import { ToolsCollection } from '../../../../../src/components/tools/collection';
import type { BlockToolAdapter } from '../../../../../src/components/tools/block';
import { REPARENT_IN_PLACE } from '../../../../../src/components/utils/index-move-neighbours';

/**
 * Create a minimal ModuleConfig for constructing BlockManager without calling prepare().
 */
const createModuleConfig = (): ModuleConfig => ({
  config: { defaultBlock: 'paragraph' },
  eventsDispatcher: new EventsDispatcher<BlokEventMap>(),
});

/**
 * Create a minimal Blok stub with a mocked YjsManager.
 */
const createBlokStub = () => ({
  YjsManager: {
    stopCapturing: vi.fn(),
    holdCapture: vi.fn(),
    releaseCapture: vi.fn(),
    onPendingBlockWritesSettled: vi.fn((callback: () => void) => {
      callback();

      return vi.fn();
    }),
  },
});

/**
 * Create a BlockManager without calling prepare().
 * Sets state (Blok) and patches the private `operations` field
 * with a minimal stub so transactForTool can run.
 */
const createBlockManager = (): {
  blockManager: BlockManager;
  stopCapturing: ReturnType<typeof vi.fn>;
  holdCapture: ReturnType<typeof vi.fn>;
  releaseCapture: ReturnType<typeof vi.fn>;
} => {
  const blockManager = new BlockManager(createModuleConfig());
  const blokStub = createBlokStub();

  blockManager.state = blokStub as unknown as BlokModules;

  // Patch the private `operations` field with a minimal stub.
  // transactForTool holds stopCapturing and runs the body through withDevChecksAtEnd.
  const holds = { count: 0 };

  (blockManager as unknown as Record<string, unknown>).operations = {
    get suppressStopCapturing(): boolean {
      return holds.count > 0;
    },
    holdStopCapturing: (): (() => void) => {
      holds.count++;

      return (): void => {
        holds.count--;
      };
    },
    withDevChecksAtEnd: (fn: () => void): void => fn(),
  };

  return {
    blockManager,
    stopCapturing: blokStub.YjsManager.stopCapturing,
    holdCapture: blokStub.YjsManager.holdCapture,
    releaseCapture: blokStub.YjsManager.releaseCapture,
  };
};

describe('BlockManager.transactForTool', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls stopCapturing synchronously at start, then defers the boundary call to a microtask', async () => {
    const { blockManager, stopCapturing } = createBlockManager();

    let fnExecuted = false;

    blockManager.transactForTool(() => { fnExecuted = true; });

    // The callback must have been executed synchronously
    expect(fnExecuted).toBe(true);

    // Synchronously after call: only the initial stopCapturing (start of transaction) should have fired
    expect(stopCapturing).toHaveBeenCalledTimes(1);

    // Flush two levels of the microtask queue.
    // transactForTool uses two nested queueMicrotask calls (see implementation comment),
    // so we need two flushes to reach the inner callback.
    await Promise.resolve();
    await Promise.resolve();

    // After both microtask flushes: the deferred boundary stopCapturing should have fired
    expect(stopCapturing).toHaveBeenCalledTimes(2);
  });

  it('holds the undo capture from begin until the group closes', async () => {
    const { blockManager, holdCapture, releaseCapture } = createBlockManager();

    blockManager.transactForTool(() => {
      expect(holdCapture).toHaveBeenCalledTimes(1);
    });

    expect(releaseCapture).not.toHaveBeenCalled();

    await Promise.resolve();
    await Promise.resolve();

    expect(holdCapture).toHaveBeenCalledTimes(1);
    expect(releaseCapture).toHaveBeenCalledTimes(1);
  });

  it('does not release a hold it never took when an end has no begin', async () => {
    const { blockManager, releaseCapture } = createBlockManager();

    blockManager.endToolTransaction();

    await Promise.resolve();
    await Promise.resolve();

    expect(releaseCapture).not.toHaveBeenCalled();
  });
});

describe('BlockManager.setPointerDragActive', () => {
  type BlockManagerPrivate = {
    yjsSync: { isSyncingFromYjs: boolean };
    syncBlockDataToYjs: (block: unknown) => Promise<void>;
    blockDidMutated: (mutationType: string, block: unknown, detail: Record<string, unknown>) => unknown;
  };

  const getPrivate = (bm: BlockManager): BlockManagerPrivate =>
    bm as unknown as BlockManagerPrivate;

  const createBlockStub = () => ({
    id: 'test-block-id',
    name: 'paragraph',
    holder: document.createElement('div'),
    tool: { name: 'paragraph' },
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('suppresses Yjs sync when activated', () => {
    const { blockManager } = createBlockManager();
    const priv = getPrivate(blockManager);

    priv.yjsSync = { isSyncingFromYjs: false };
    const syncSpy = vi.fn().mockResolvedValue(undefined);

    priv.syncBlockDataToYjs = syncSpy;

    blockManager.setPointerDragActive(true);
    priv.blockDidMutated(BlockChangedMutationType, createBlockStub(), {});

    expect(syncSpy).not.toHaveBeenCalled();
  });

  it('resumes Yjs sync when deactivated after being active', () => {
    const { blockManager } = createBlockManager();
    const priv = getPrivate(blockManager);

    priv.yjsSync = { isSyncingFromYjs: false };
    const syncSpy = vi.fn().mockResolvedValue(undefined);

    priv.syncBlockDataToYjs = syncSpy;

    blockManager.setPointerDragActive(true);
    blockManager.setPointerDragActive(false);
    priv.blockDidMutated(BlockChangedMutationType, createBlockStub(), {});

    expect(syncSpy).toHaveBeenCalledOnce();
  });

  it('suppresses syncBlockDataToYjs for BlockChanged when drag is active', () => {
    const { blockManager } = createBlockManager();
    const priv = getPrivate(blockManager);

    // Stub out yjsSync and syncBlockDataToYjs
    priv.yjsSync = { isSyncingFromYjs: false };
    const syncSpy = vi.fn().mockResolvedValue(undefined);

    priv.syncBlockDataToYjs = syncSpy;

    blockManager.setPointerDragActive(true);

    priv.blockDidMutated(BlockChangedMutationType, createBlockStub(), {});

    expect(syncSpy).not.toHaveBeenCalled();
  });

  it('calls syncBlockDataToYjs for BlockChanged when drag is NOT active', () => {
    const { blockManager } = createBlockManager();
    const priv = getPrivate(blockManager);

    priv.yjsSync = { isSyncingFromYjs: false };
    const syncSpy = vi.fn().mockResolvedValue(undefined);

    priv.syncBlockDataToYjs = syncSpy;

    blockManager.setPointerDragActive(false);

    priv.blockDidMutated(BlockChangedMutationType, createBlockStub(), {});

    expect(syncSpy).toHaveBeenCalledOnce();
  });

  it('does NOT suppress syncBlockDataToYjs for BlockAdded even when drag is active', () => {
    const { blockManager } = createBlockManager();
    const priv = getPrivate(blockManager);

    priv.yjsSync = { isSyncingFromYjs: false };
    const syncSpy = vi.fn().mockResolvedValue(undefined);

    priv.syncBlockDataToYjs = syncSpy;

    blockManager.setPointerDragActive(true);

    // BlockAdded should not be suppressed
    priv.blockDidMutated(BlockAddedMutationType, createBlockStub(), {});

    // syncBlockDataToYjs is only called for BlockChanged, so it should not be called for BlockAdded either way
    expect(syncSpy).not.toHaveBeenCalled();
  });

  it('re-enables syncBlockDataToYjs after drag ends', () => {
    const { blockManager } = createBlockManager();
    const priv = getPrivate(blockManager);

    priv.yjsSync = { isSyncingFromYjs: false };
    const syncSpy = vi.fn().mockResolvedValue(undefined);

    priv.syncBlockDataToYjs = syncSpy;

    blockManager.setPointerDragActive(true);
    priv.blockDidMutated(BlockChangedMutationType, createBlockStub(), {});
    expect(syncSpy).not.toHaveBeenCalled();

    blockManager.setPointerDragActive(false);
    priv.blockDidMutated(BlockChangedMutationType, createBlockStub(), {});
    expect(syncSpy).toHaveBeenCalledOnce();
  });
});

describe('BlockManager.moveCurrentBlockUp/Down (drag guard)', () => {
  const createBlockManagerWithOps = (isDragging: boolean): {
    blockManager: BlockManager;
    moveUpSpy: ReturnType<typeof vi.fn>;
    moveDownSpy: ReturnType<typeof vi.fn>;
  } => {
    const blockManager = new BlockManager(createModuleConfig());
    const moveUpSpy = vi.fn();
    const moveDownSpy = vi.fn();

    (blockManager as unknown as Record<string, unknown>).operations = {
      suppressStopCapturing: false,
      currentBlockIndexValue: 0,
      endUndoStepIfCurrentIndexChanged: vi.fn(),
      moveCurrentBlockUp: moveUpSpy,
      moveCurrentBlockDown: moveDownSpy,
    };
     
    (blockManager as unknown as Record<string, unknown>)._blocks = {};

    blockManager.state = {
      YjsManager: { stopCapturing: vi.fn() },
      DragManager: { isDragging },
    } as unknown as BlokModules;

    return { blockManager, moveUpSpy, moveDownSpy };
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does NOT call operations.moveCurrentBlockUp while a drag is active (regression: wrong-block-dropped)', () => {
    const { blockManager, moveUpSpy } = createBlockManagerWithOps(true);

    blockManager.moveCurrentBlockUp();

    expect(moveUpSpy).not.toHaveBeenCalled();
  });

  it('does NOT call operations.moveCurrentBlockDown while a drag is active (regression: wrong-block-dropped)', () => {
    const { blockManager, moveDownSpy } = createBlockManagerWithOps(true);

    blockManager.moveCurrentBlockDown();

    expect(moveDownSpy).not.toHaveBeenCalled();
  });

  it('calls operations.moveCurrentBlockUp when no drag is active', () => {
    const { blockManager, moveUpSpy } = createBlockManagerWithOps(false);

    blockManager.moveCurrentBlockUp();

    expect(moveUpSpy).toHaveBeenCalledOnce();
  });

  it('calls operations.moveCurrentBlockDown when no drag is active', () => {
    const { blockManager, moveDownSpy } = createBlockManagerWithOps(false);

    blockManager.moveCurrentBlockDown();

    expect(moveDownSpy).toHaveBeenCalledOnce();
  });
});

/**
 * H13 (multi-block move) + M8 (block selection survives a move).
 *
 * BlockManager.moveCurrentBlockUp/Down must hand the active block-level
 * selection to operations so the whole contiguous group moves together, and
 * must re-apply that selection afterwards so the user can repeat the shortcut
 * without the selection collapsing into a text caret.
 */
describe('BlockManager.moveCurrentBlockUp/Down (block selection)', () => {
  const createBlockManagerWithSelection = (selectedBlocks: Block[]): {
    blockManager: BlockManager;
    moveUpSpy: ReturnType<typeof vi.fn>;
    moveDownSpy: ReturnType<typeof vi.fn>;
    selectBlockSpy: ReturnType<typeof vi.fn>;
  } => {
    const blockManager = new BlockManager(createModuleConfig());
    const moveUpSpy = vi.fn();
    const moveDownSpy = vi.fn();
    const selectBlockSpy = vi.fn();

    (blockManager as unknown as Record<string, unknown>).operations = {
      suppressStopCapturing: false,
      currentBlockIndexValue: 0,
      endUndoStepIfCurrentIndexChanged: vi.fn(),
      moveCurrentBlockUp: moveUpSpy,
      moveCurrentBlockDown: moveDownSpy,
    };

    (blockManager as unknown as Record<string, unknown>)._blocks = {};

    blockManager.state = {
      YjsManager: { stopCapturing: vi.fn() },
      DragManager: { isDragging: false },
      BlockSelection: {
        anyBlockSelected: selectedBlocks.length > 0,
        selectedBlocks,
        selectBlock: selectBlockSpy,
      },
    } as unknown as BlokModules;

    return { blockManager, moveUpSpy, moveDownSpy, selectBlockSpy };
  };

  /**
   * Whether the drop-slot move (RULES K25) takes the set. It does not for a
   * table's cell lines, which keep the sibling move in `operations`. Its
   * slots are covered in selection-move-slots.integration.test.ts.
   * @param blockManager - the manager under test
   * @param takes - what the slot move answers
   */
  const slotMoveTakes = (blockManager: BlockManager, takes: boolean): void => {
    vi.spyOn(blockManager as unknown as { moveSelectionBySlot: () => boolean }, 'moveSelectionBySlot').mockReturnValue(takes);
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('passes a selection the slot move does not take to operations.moveCurrentBlockDown', () => {
    const selected = [
      { id: 'a', holder: document.createElement('div') },
      { id: 'b', holder: document.createElement('div') },
    ] as unknown as Block[];
    const { blockManager, moveDownSpy } = createBlockManagerWithSelection(selected);

    slotMoveTakes(blockManager, false);
    blockManager.moveCurrentBlockDown();

    expect(moveDownSpy).toHaveBeenCalledWith(expect.anything(), selected);
  });

  it('passes a selection the slot move does not take to operations.moveCurrentBlockUp', () => {
    const selected = [
      { id: 'a', holder: document.createElement('div') },
      { id: 'b', holder: document.createElement('div') },
    ] as unknown as Block[];
    const { blockManager, moveUpSpy } = createBlockManagerWithSelection(selected);

    slotMoveTakes(blockManager, false);
    blockManager.moveCurrentBlockUp();

    expect(moveUpSpy).toHaveBeenCalledWith(expect.anything(), selected);
  });

  it('re-applies the block selection after a move so it can be repeated', () => {
    const selected = [
      { id: 'a', holder: document.createElement('div') },
      { id: 'b', holder: document.createElement('div') },
    ] as unknown as Block[];
    const { blockManager, selectBlockSpy, moveDownSpy } = createBlockManagerWithSelection(selected);

    slotMoveTakes(blockManager, true);
    blockManager.moveCurrentBlockDown();

    expect(moveDownSpy).not.toHaveBeenCalled();
    expect(selectBlockSpy).toHaveBeenCalledTimes(2);
    expect(selectBlockSpy).toHaveBeenCalledWith(selected[0]);
    expect(selectBlockSpy).toHaveBeenCalledWith(selected[1]);
  });

  it('does not pass a selection or re-select for a plain caret move', () => {
    const { blockManager, moveDownSpy, selectBlockSpy } = createBlockManagerWithSelection([]);

    blockManager.moveCurrentBlockDown();

    expect(moveDownSpy).toHaveBeenCalledWith(expect.anything(), undefined);
    expect(selectBlockSpy).not.toHaveBeenCalled();
  });
});

/**
 * setBlockParent → DocumentStore.applyPlacement delegation.
 *
 * A reparent is ONE placement transaction owned by the document store:
 * parentId set/delete + order-array membership (old parent's contentIds,
 * new parent's contentIds, AND the root order). BlockManager never touches
 * contentIds Y.Arrays directly — killing the old double-writer where both
 * DocumentStore.addBlock and blockManager's helpers wrote parent order.
 */
describe('BlockManager.setBlockParent applyPlacement delegation', () => {
  type Harness = {
    blockManager: BlockManager;
    store: DocumentStore;
    undoManager: Y.UndoManager;
    repository: BlockRepository;
    recordParentChange: ReturnType<typeof vi.fn>;
    setMoveGroupActive: (active: boolean) => void;
    transactionOrigins: unknown[];
    getContentIds: (id: string) => string[];
    getRootOrder: () => string[];
    getParentId: (id: string) => unknown;
  };

  const createChildBlockStub = (options: {
    id: string;
    parentId?: string | null;
    contentIds?: string[];
  }): Block => {
    const holder = document.createElement('div');

    holder.setAttribute('data-blok-element', '');

    return {
      id: options.id,
      holder,
      parentId: options.parentId ?? null,
      contentIds: options.contentIds ?? [],
      call: vi.fn(),
      has: vi.fn(() => true),
      tool: { isLayout: false },
    } as unknown as Block;
  };

  const createHarness = (
    blockConfigs: Array<{ id: string; parentId?: string | null; contentIds?: string[] }>
  ): Harness => {
    const workingArea = document.createElement('div');

    document.body.appendChild(workingArea);

    const blocksStore = new Blocks(workingArea);
    const repository = new BlockRepository();

    for (const config of blockConfigs) {
      blocksStore.push(createChildBlockStub(config));
    }
    repository.initialize(blocksStore as unknown as BlocksStore);

    // Seed the doc through the real write path (schema v2).
    const store = new DocumentStore(new YBlockSerializer());

    store.fromJSON(blockConfigs.map((config) => ({
      id: config.id,
      type: 'paragraph',
      data: {},
      parent: config.parentId ?? undefined,
      content: config.contentIds !== undefined && config.contentIds.length > 0
        ? config.contentIds
        : undefined,
    })));

    const undoManager = new Y.UndoManager(store.undoScope, {
      captureTimeout: 500,
      trackedOrigins: new Set(['local']),
    });

    const transactionOrigins: unknown[] = [];

    store.onUpdate((_update, origin) => {
      transactionOrigins.push(origin);
    });

    const recordParentChange = vi.fn();
    let moveGroupActive = false;

    // Mirrors YjsManager's facade surface backed by a REAL DocumentStore,
    // so assertions run against actual doc state and transaction counts.
    const yjsManager = {
      getBlockById: (id: string): Y.Map<unknown> | undefined => store.getBlockById(id),
      getBlockPlacement: (id: string): { parentId: string | null; afterId: string | null } | null =>
        store.getPlacement(id),
      applyBlockPlacement: (
        id: string,
        placement: { parentId: string | null; afterId: string | null },
        options?: { capture?: boolean }
      ): void => {
        store.applyPlacement(id, placement, options?.capture === false ? 'no-capture' : 'local');
      },
      get isInMoveGroup(): boolean {
        return moveGroupActive;
      },
      isDragMoveGroupActive: false,
      recordParentChangeForPendingMove: recordParentChange,
      stopCapturing: vi.fn(),
    };

    const blockManager = new BlockManager(createModuleConfig());

    blockManager.state = { YjsManager: yjsManager } as unknown as BlokModules;

    const priv = blockManager as unknown as Record<string, unknown>;
    const hierarchy = new BlockHierarchy(repository);

    priv.hierarchy = hierarchy;
    priv.repository = repository;
    priv.yjsSync = {
      isSyncingFromYjs: false,
      placeFromDocument: (): boolean => false,
      withAtomicOperation: (fn: () => void): void => {
        fn();
      },
    };

    priv._blocks = blocksStore;
    priv.operations = { suppressStopCapturing: false, endUndoStepIfCurrentIndexChanged: vi.fn() };

    const readContentIds = (id: string): string[] => {
      const contentIds = store.getBlockById(id)?.get('contentIds');

      return contentIds instanceof Y.Array ? (contentIds.toArray() as string[]) : [];
    };

    return {
      blockManager,
      store,
      undoManager,
      repository,
      recordParentChange,
      setMoveGroupActive: (active: boolean): void => {
        moveGroupActive = active;
      },
      transactionOrigins,
      getContentIds: readContentIds,
      getRootOrder: (): string[] => store.rootOrder.toArray(),
      getParentId: (id: string): unknown => store.getBlockById(id)?.get('parentId'),
    };
  };

  const getChild = (harness: Harness, id = 'child'): Block => {
    const child = harness.repository.getBlockById(id);

    if (child === undefined) {
      throw new Error(`${id} block missing`);
    }

    return child;
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('delegates the reparent to ONE transaction owning parentId + order membership', () => {
    const harness = createHarness([
      { id: 'parent-a', parentId: null, contentIds: [] },
      { id: 'parent-b', parentId: null, contentIds: [] },
      { id: 'child', parentId: null, contentIds: [] },
    ]);

    harness.transactionOrigins.length = 0;
    harness.blockManager.setBlockParent(getChild(harness), 'parent-b');

    expect(harness.transactionOrigins).toEqual(['local']);
    expect(harness.getParentId('child')).toBe('parent-b');
    expect(harness.getContentIds('parent-b')).toEqual(['child']);
    // The root array is maintained too: the nested id leaves it.
    expect(harness.getRootOrder()).toEqual(['parent-a', 'parent-b']);
  });

  it('places the child after its preceding in-memory sibling in the new parent', () => {
    const harness = createHarness([
      { id: 'parent-b', parentId: null, contentIds: ['existing'] },
      { id: 'existing', parentId: 'parent-b', contentIds: [] },
      { id: 'child', parentId: null, contentIds: [] },
    ]);

    harness.blockManager.setBlockParent(getChild(harness), 'parent-b');

    expect(harness.getContentIds('parent-b')).toEqual(['existing', 'child']);
  });

  it('captured flavor lands the reparent on the undo stack', () => {
    const harness = createHarness([
      { id: 'parent-b', parentId: null, contentIds: [] },
      { id: 'child', parentId: null, contentIds: [] },
    ]);

    expect(harness.undoManager.undoStack).toHaveLength(0);

    harness.blockManager.setBlockParent(getChild(harness), 'parent-b');

    expect(harness.undoManager.undoStack).toHaveLength(1);
    expect(harness.recordParentChange).not.toHaveBeenCalled();
  });

  it('move-group flavor uses no-capture and attaches the change to the pending move entry', () => {
    const harness = createHarness([
      { id: 'parent-b', parentId: null, contentIds: [] },
      { id: 'child', parentId: null, contentIds: [] },
    ]);

    harness.setMoveGroupActive(true);
    harness.transactionOrigins.length = 0;
    harness.blockManager.setBlockParent(getChild(harness), 'parent-b');

    // The write still happened, as ONE no-capture transaction …
    expect(harness.transactionOrigins).toEqual(['no-capture']);
    expect(harness.getParentId('child')).toBe('parent-b');
    expect(harness.getContentIds('parent-b')).toEqual(['child']);
    // … but off the Y.UndoManager stack: the in-flight move entry owns it.
    expect(harness.undoManager.undoStack).toHaveLength(0);
    // The recorded from-placement is the doc placement BEFORE the write.
    expect(harness.recordParentChange).toHaveBeenCalledWith(
      'child',
      { parentId: null, afterId: 'parent-b' },
      { parentId: 'parent-b', afterId: null }
    );
  });

  it('fires the block tool MOVED lifecycle hook on a real reparent (so tools re-render their nesting UI)', () => {
    // Regression: keyboard Tab/Shift+Tab nest via setBlockParent, which emitted
    // the BlockMoved event but never invoked the tool's MOVED hook — so the list
    // tool's adjustDepthTo (the visual indent) never ran and Tab "did nothing".
    const harness = createHarness([
      { id: 'parent-a', parentId: null, contentIds: [] },
      { id: 'child', parentId: null, contentIds: [] },
    ]);
    const child = getChild(harness);

    harness.blockManager.setBlockParent(child, 'parent-a');

    expect(child.call).toHaveBeenCalledWith('moved', expect.objectContaining({
      fromIndex: expect.any(Number),
      toIndex: expect.any(Number),
    }));
  });

  it('marks the MOVED hook of a reparent as in place, so a list keeps its depth', () => {
    const harness = createHarness([
      { id: 'parent-a', parentId: null, contentIds: [] },
      { id: 'child', parentId: null, contentIds: [] },
    ]);
    const child = getChild(harness);

    harness.blockManager.setBlockParent(child, 'parent-a');

    expect(child.call).toHaveBeenCalledWith('moved', expect.objectContaining({
      [REPARENT_IN_PLACE]: true,
    }));
  });

  it('fires the block tool MOVED hook on reparentFromHistoryReplay (undo/redo restores structural depth)', () => {
    // Regression (undo-redo.spec "nested list indentation"): Tab-indent on a flat
    // list item performs a structural reparent whose MOVED hook makes the list tool
    // recompute _data.depth. Undo replays that reparent through
    // reparentFromHistoryReplay, which called hierarchy.setBlockParent directly and
    // never fired MOVED — so parentId was restored but the list tool's flat depth
    // carrier stayed stale and save() returned the wrong depth.
    const harness = createHarness([
      { id: 'parent-a', parentId: null, contentIds: ['child'] },
      { id: 'child', parentId: 'parent-a', contentIds: [] },
    ]);
    const child = getChild(harness);

    harness.blockManager.reparentFromHistoryReplay(child, null);

    expect(child.call).toHaveBeenCalledWith('moved', expect.objectContaining({
      fromIndex: expect.any(Number),
      toIndex: expect.any(Number),
    }));
  });

  it('extends the replay atomic window through RAF so deferred container echoes cannot clear the redo stack', () => {
    // Regression: undoing a reparent OUT of a toggle heading makes the toggle
    // re-render its empty state on a deferred DOM callback. Without the RAF
    // extension that callback fires syncBlockDataToYjs with 'local' origin
    // AFTER the replay window closed — a fresh tracked undo item that clears
    // the caret redo stack, so the reparent's move entry can never be redone.
    // Same window the block-removal replay already uses.
    const harness = createHarness([
      { id: 'parent-a', parentId: null, contentIds: ['child'] },
      { id: 'child', parentId: 'parent-a', contentIds: [] },
    ]);
    const child = getChild(harness);

    const priv = harness.blockManager as unknown as {
      yjsSync: { withAtomicOperation: (fn: () => void, options?: { extendThroughRAF?: boolean }) => void };
    };
    const atomicSpy = vi.spyOn(priv.yjsSync, 'withAtomicOperation');

    harness.blockManager.reparentFromHistoryReplay(child, null);

    expect(atomicSpy).toHaveBeenCalledWith(expect.any(Function), { extendThroughRAF: true });
  });

  it('does NOT fire MOVED when the parent does not actually change (no-op reparent)', () => {
    const harness = createHarness([
      { id: 'parent-a', parentId: null, contentIds: ['child'] },
      { id: 'child', parentId: 'parent-a', contentIds: [] },
    ]);
    const child = getChild(harness);

    harness.blockManager.setBlockParent(child, 'parent-a');

    expect(child.call).not.toHaveBeenCalledWith('moved', expect.anything());
  });

  it('removes the child id from the old parent Yjs contentIds Y.Array on reparent', () => {
    const harness = createHarness([
      { id: 'parent-a', parentId: null, contentIds: ['child'] },
      { id: 'parent-b', parentId: null, contentIds: [] },
      { id: 'child', parentId: 'parent-a', contentIds: [] },
    ]);

    harness.blockManager.setBlockParent(getChild(harness), 'parent-b');

    expect(harness.getContentIds('parent-a')).not.toContain('child');
    expect(harness.getContentIds('parent-b')).toContain('child');
  });

  it('detaching to root removes the old contentIds entry AND inserts into the root order in flat position', () => {
    const harness = createHarness([
      { id: 'parent-a', parentId: null, contentIds: ['child'] },
      { id: 'child', parentId: 'parent-a', contentIds: [] },
      { id: 'tail', parentId: null, contentIds: [] },
    ]);

    harness.blockManager.setBlockParent(getChild(harness), null);

    expect(harness.getContentIds('parent-a')).not.toContain('child');
    expect(harness.getParentId('child')).toBeUndefined();
    // Root = absent parentId key + membership in the root order, right
    // after its preceding root-level sibling in the flat block order.
    expect(harness.getRootOrder()).toEqual(['parent-a', 'child', 'tail']);
  });

  it('converges two Yjs peers on reparent so the remote peer sees the move', () => {
    const harness = createHarness([
      { id: 'parent-a', parentId: null, contentIds: ['child'] },
      { id: 'parent-b', parentId: null, contentIds: [] },
      { id: 'child', parentId: 'parent-a', contentIds: [] },
    ]);

    const remote = new DocumentStore(new YBlockSerializer());

    remote.applyRemoteUpdate(harness.store.encodeStateAsUpdate());

    harness.blockManager.setBlockParent(getChild(harness), 'parent-b');
    remote.applyRemoteUpdate(harness.store.encodeStateAsUpdate(remote.getStateVector()));

    const readRemoteContent = (id: string): string[] => {
      const contentIds = remote.getBlockById(id)?.get('contentIds');

      return contentIds instanceof Y.Array ? (contentIds.toArray() as string[]) : [];
    };

    expect(readRemoteContent('parent-a')).not.toContain('child');
    expect(readRemoteContent('parent-b')).toContain('child');
    expect(remote.getBlockById('child')?.get('parentId')).toBe('parent-b');

    remote.destroy();
  });
});

/**
 * Fix 2 (insertMany symmetric reconcile) + Fix 3 (insertMany runs assertHierarchy).
 *
 * insertMany previously reconciled children-to-parents (fills parent.contentIds
 * from child.parentId) but not the inverse. insertMany must also run
 * assertHierarchy in test mode so any residual drift throws instead of being
 * smuggled into Yjs.
 */
describe('BlockManager.insertMany hierarchy reconciliation', () => {
  const createInsertBlockStub = (options: {
    id: string;
    parentId?: string | null;
    contentIds?: string[];
  }): Block => {
    const holder = document.createElement('div');

    holder.setAttribute('data-blok-element', '');

    return {
      id: options.id,
      name: 'paragraph',
      holder,
      parentId: options.parentId ?? null,
      contentIds: options.contentIds ?? [],
      preservedData: {},
      preservedTunes: {},
      call: vi.fn(),
      has: vi.fn(() => true),
      destroy: vi.fn(),
    } as unknown as Block;
  };

  type Harness = {
    blockManager: BlockManager;
    insertMany: (blocks: Block[]) => void;
  };

  const createHarness = (): Harness => {
    const blockManager = new BlockManager(createModuleConfig());

    blockManager.state = {
      YjsManager: {
        fromJSON: vi.fn(),
        stopCapturing: vi.fn(),
        transactWithoutCapture: (fn: () => void): void => fn(),
      },
    } as unknown as BlokModules;

    const priv = blockManager as unknown as Record<string, unknown>;

     
    priv._blocks = {
      insertMany: vi.fn(),
    };
    priv.yjsSync = {
      withAtomicOperation: (fn: () => void): void => {
        fn();
      },
      isSyncingFromYjs: false,
    };
    priv.hierarchy = {
      updateBlockIndentation: vi.fn(),
    };

    return {
      blockManager,
      insertMany: (blocks: Block[]): void => blockManager.insertMany(blocks),
    };
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('Fix 2: fills child.parentId from parent.contentIds (inverse reconcile)', () => {
    const harness = createHarness();
    const parent = createInsertBlockStub({ id: 'cal1', contentIds: ['hdr1'] });
    const child = createInsertBlockStub({ id: 'hdr1', parentId: null });

    harness.insertMany([parent, child]);

    expect(child.parentId).toBe('cal1');
  });

  it('Fix 2: sanitises parent.contentIds when child claims a different parent', () => {
    const harness = createHarness();
    const parent = createInsertBlockStub({ id: 'cal1', contentIds: ['hdr1'] });
    const otherParent = createInsertBlockStub({ id: 'cal2', contentIds: [] });
    const child = createInsertBlockStub({ id: 'hdr1', parentId: 'cal2' });

    harness.insertMany([parent, otherParent, child]);

    expect(child.parentId).toBe('cal2');
    expect(parent.contentIds).not.toContain('hdr1');
    expect(otherParent.contentIds).toContain('hdr1');
  });

  it('Fix 2: strips dangling contentIds entries pointing at non-existent blocks', () => {
    const harness = createHarness();
    const parent = createInsertBlockStub({ id: 'cal1', contentIds: ['ghost'] });

    harness.insertMany([parent]);

    expect(parent.contentIds).not.toContain('ghost');
  });

  it('Fix 3: throws in test mode when reconcile cannot restore the invariant', () => {
    const harness = createHarness();
    // Duplicate child ids in parent.contentIds survive both reconcile passes
    // (reconcileParentsToChildren keeps an entry once per sanitised filter
    // call). assertHierarchy must fire on this residual drift.
    const parent = createInsertBlockStub({ id: 'cal1', contentIds: ['hdr1', 'hdr1'] });
    const child = createInsertBlockStub({ id: 'hdr1', parentId: 'cal1' });

    expect(() => harness.insertMany([parent, child])).toThrow(/hierarchy/i);
  });

  it('Fix 3: clears dangling child.parentId pointers so pre-existing permissive orphans still load', () => {
    const harness = createHarness();
    const orphan = createInsertBlockStub({ id: 'orphan', parentId: 'ghost-parent' });

    expect(() => harness.insertMany([orphan])).not.toThrow();
    expect(orphan.parentId).toBeNull();
  });
});

describe('BlockManager yjs-sync wiring carries config.sanitizer', () => {
  type PreparedHarness = {
    blockManager: BlockManager;
    yjsManager: YjsManager;
    block: Block;
    setData: ReturnType<typeof vi.fn>;
  };

  let harness: PreparedHarness | null = null;

  const createPreparedHarness = (): PreparedHarness => {
    const redactor = document.createElement('div');
    const wrapper = document.createElement('div');

    document.body.appendChild(wrapper);
    wrapper.appendChild(redactor);

    const yjsManager = new YjsManager({
      config: {},
      eventsDispatcher: {
        on: vi.fn(),
        off: vi.fn(),
        emit: vi.fn(),
      } as unknown as YjsManager['eventsDispatcher'],
    });

    const tools = new ToolsCollection<BlockToolAdapter>();

    tools.set('paragraph', { sanitizeConfig: { text: { b: {} } } } as unknown as BlockToolAdapter);

    const blockManager = new BlockManager({
      // The global sanitizer allows a tag the tool config does not — markup
      // that survives ONLY when prepare() hands config.sanitizer to yjs-sync.
      config: { defaultBlock: 'paragraph', sanitizer: { u: {} } },
      eventsDispatcher: new EventsDispatcher<BlokEventMap>(),
    });

    blockManager.state = {
      YjsManager: yjsManager,
      UI: { nodes: { redactor, wrapper } },
      BlockEvents: { handleCommandC: vi.fn() },
      API: {},
      Tools: { blockTools: tools },
      Caret: {},
      I18n: {},
      ReadOnly: { isEnabled: false },
    } as unknown as BlokModules;

    blockManager.prepare();

    const setData = vi.fn((): Promise<boolean> => Promise.resolve(true));
    const holder = document.createElement('div');

    holder.setAttribute('data-blok-element', '');

    const block = {
      id: 'block-1',
      holder,
      parentId: null,
      contentIds: [],
      inputs: [],
      preservedTunes: {},
      setData: setData as unknown as Block['setData'],
      // The block shows what it was last set with, as a real block's DOM does.
      save: vi.fn(() => Promise.resolve({
        id: 'block-1',
        tool: 'paragraph',
        data: (setData.mock.calls.at(-1) as unknown[] | undefined)?.[0] ?? {},
      })),
      call: vi.fn(),
      has: vi.fn(() => true),
      destroy: vi.fn(),
      name: 'paragraph',
      on: vi.fn(),
      off: vi.fn(),
      emit: vi.fn(),
      destroyEvents: vi.fn(),
    } as unknown as Block;

    (blockManager as unknown as { _blocks: { push(b: Block): void } })._blocks.push(block);

    return { blockManager, yjsManager, block, setData };
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (harness !== null) {
      const priv = harness.blockManager as unknown as { shortcuts: { unregister(): void } };

      priv.shortcuts.unregister();
      harness = null;
    }
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('applies the editor-level sanitizer to remote block data through the real prepare() wiring', async () => {
    harness = createPreparedHarness();
    const { yjsManager, setData } = harness;

    yjsManager.fromJSON([{ id: 'block-1', type: 'paragraph', data: { text: 'hello' } }]);

    const yblock = yjsManager.getBlockById('block-1');

    if (yblock === undefined || yblock.doc === null) {
      throw new Error('Y.Doc not reachable');
    }

    // An origin outside LOCAL_ORIGIN_TAGS classifies as 'remote'.
    yblock.doc.transact(() => {
      const ydata = yblock.get('data') as Y.Map<unknown>;

      ydata.set('text', '<b>tool</b><u>global</u><img src="x" onerror="alert(1)">');
    }, 'test-provider');

    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(setData).toHaveBeenCalledTimes(1);

    const [dataArg] = setData.mock.calls[0] as [Record<string, unknown>];
    const text = String(dataArg.text);

    // <u> survives ONLY via the injected config.sanitizer; <b> via tool config.
    expect(text).toContain('<u>');
    expect(text).toContain('<b>');
    expect(text).not.toContain('onerror');
  });
});
