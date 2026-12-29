import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Mock } from 'vitest';

import { BlocksAPI } from '../../../../../src/components/modules/api/blocks';
import { EventsDispatcher } from '../../../../../src/components/utils/events';
import * as utils from '../../../../../src/components/utils';

import type { ModuleConfig } from '../../../../../src/types-internal/module-config';
import type { BlokConfig, OutputBlockData, OutputData, BlockToolData } from '../../../../../types';
import type { BlokEventMap } from '../../../../../src/components/events';
import type { BlockTuneData } from '../../../../../types/block-tunes/block-tune-data';
import type { BlokModules } from '../../../../../src/types-internal/blok-modules';

type MockBlockConstructorOptions = {
  tool?: { name: string };
  data?: BlockToolData;
};

const { blockConstructorSpy, blockAPIConstructorSpy } = vi.hoisted(() => {
  return {
    blockConstructorSpy: vi.fn<(options?: MockBlockConstructorOptions) => Record<string, unknown>>(function (this: Record<string, unknown>) {
      return this;
    }),
    blockAPIConstructorSpy: vi.fn<(block: unknown) => Record<string, unknown>>(function (this: Record<string, unknown>) {
      return this;
    }),
  };
});

vi.mock('../../../../../src/components/block', () => ({
  ['__esModule']: true,
  Block: blockConstructorSpy,
}));

vi.mock('../../../../../src/components/block/api', () => ({
  ['__esModule']: true,
  BlockAPI: blockAPIConstructorSpy,
}));

// Spy on the announcer so tests can assert screen-reader announcements without
// touching the real ARIA live regions.
const { mockAnnounce } = vi.hoisted(() => ({ mockAnnounce: vi.fn() }));

vi.mock('../../../../../src/components/utils/announcer', () => ({
  announce: mockAnnounce,
  registerAnnouncer: vi.fn(),
  destroyAnnouncer: vi.fn(),
}));

type BlockStub = {
  id: string;
  name: string;
  holder: HTMLElement;
  stretched: boolean;
  data: BlockToolData;
};

type BlockManagerInsertOptions = {
  id?: string;
  tool: string;
  data?: BlockToolData;
  index?: number;
  needToFocus?: boolean;
  replace?: boolean;
};

const createBlockStub = (overrides: Partial<BlockStub> = {}): BlockStub => {
  return {
    id: overrides.id ?? `block-${Math.random()
      .toString(36)
      .slice(2, 8)}`,
    name: overrides.name ?? 'paragraph',
    holder: overrides.holder ?? document.createElement('div'),
    stretched: overrides.stretched ?? false,
    data: overrides.data ?? {},
  };
};

type BlockManagerMock = {
  blocks: BlockStub[];
  currentBlockIndex: number;
  currentBlock: BlockStub | null;
  // Typed with its real signature (not the bare `ReturnType<typeof vi.fn>`,
  // which resolves to a non-callable `Mock<Procedure | Constructable>`) so the
  // tests can CALL the mock directly to assert what core would read.
  getBlockByIndex: Mock<(index: number) => BlockStub | undefined>;
  getBlockById: ReturnType<typeof vi.fn>;
  getBlockIndex: ReturnType<typeof vi.fn>;
  getBlock: ReturnType<typeof vi.fn>;
  move: ReturnType<typeof vi.fn>;
  removeBlock: ReturnType<typeof vi.fn>;
  removeTogether: ReturnType<typeof vi.fn>;
  insert: ReturnType<typeof vi.fn>;
  insertMany: ReturnType<typeof vi.fn>;
  composeBlock: ReturnType<typeof vi.fn>;
  clear: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  convert: ReturnType<typeof vi.fn>;
  splitBlockWithData: ReturnType<typeof vi.fn>;
  beginToolTransaction: ReturnType<typeof vi.fn>;
  endToolTransaction: ReturnType<typeof vi.fn>;
  insertInsideParent: ReturnType<typeof vi.fn>;
  isPointerDragActive: boolean;
};

const createBlockManagerMock = (initialBlocks: BlockStub[] = [ createBlockStub() ]): BlockManagerMock => {
  const blockManager: BlockManagerMock = {
    blocks: [ ...initialBlocks ],
    currentBlockIndex: 0,
    currentBlock: initialBlocks[0] ?? null,
    getBlockByIndex: vi.fn((index: number): BlockStub | undefined => {
      return blockManager.blocks[index];
    }),
    getBlockById: vi.fn((id: string) => {
      return blockManager.blocks.find((block) => block.id === id);
    }) as ReturnType<typeof vi.fn>,
    getBlockIndex: vi.fn((block: BlockStub) => {
      return blockManager.blocks.indexOf(block);
    }) as ReturnType<typeof vi.fn>,
    getBlock: vi.fn((element: HTMLElement) => {
      return blockManager.blocks.find((block) => block.holder === element);
    }) as ReturnType<typeof vi.fn>,
    move: vi.fn(),
    removeTogether: vi.fn(),
    removeBlock: vi.fn((block?: BlockStub) => {
      if (!block) {
        throw new Error('Block not found');
      }

      const index = blockManager.blocks.indexOf(block);

      if (index === -1) {
        throw new Error('Block not found');
      }
      blockManager.blocks.splice(index, 1);
      blockManager.currentBlock = blockManager.blocks[blockManager.currentBlockIndex] ?? null;
    }) as ReturnType<typeof vi.fn>,
    insert: vi.fn((options?: BlockManagerInsertOptions) => {
      const initialLength = blockManager.blocks.length;

      const resolvedOptions: BlockManagerInsertOptions = options ?? {
        tool: 'paragraph',
        data: {},
      };

      const block = createBlockStub({
        id: resolvedOptions.id,
        name: resolvedOptions.tool,
        data: resolvedOptions.data ?? {},
      });

      if (typeof resolvedOptions.index === 'number') {
        if (resolvedOptions.replace) {
          blockManager.blocks.splice(resolvedOptions.index, 1, block);
        } else {
          blockManager.blocks.splice(resolvedOptions.index + 1, 0, block);
        }
      } else {
        blockManager.blocks.push(block);
      }

      if (initialLength > 0) {
        blockManager.currentBlock = blockManager.blocks[blockManager.currentBlockIndex] ?? null;
      }

      return block;
    }) as ReturnType<typeof vi.fn>,
    insertMany: vi.fn((blocksToInsert: BlockStub[], index: number) => {
      blockManager.blocks.splice(index, 0, ...blocksToInsert);
      blockManager.currentBlock = blockManager.blocks[blockManager.currentBlockIndex] ?? null;
    }) as ReturnType<typeof vi.fn>,
    composeBlock: vi.fn(({ id, tool, data }: { id?: string; tool: string; data?: BlockToolData }) => {
      return createBlockStub({
        id,
        name: tool,
        data: data ?? {},
      });
    }) as ReturnType<typeof vi.fn>,
    clear: vi.fn(async () => {
      blockManager.blocks = [];
      blockManager.currentBlock = null;
    }) as ReturnType<typeof vi.fn>,
    update: vi.fn(async (block: BlockStub, data?: Partial<BlockToolData>, _tunes?: Record<string, BlockTuneData>) => {
      const updatedBlock: BlockStub = {
        ...block,
        data: {
          ...block.data,
          ...(data ?? {}),
        },
      };

      const index = blockManager.blocks.indexOf(block);

      if (index !== -1) {
        blockManager.blocks.splice(index, 1, updatedBlock);
      }

      return updatedBlock;
    }) as ReturnType<typeof vi.fn>,
    convert: vi.fn(async (block: BlockStub, newType: string, dataOverrides?: BlockToolData) => {
      const converted: BlockStub = {
        ...createBlockStub({
          id: block.id,
          name: newType,
          data: {
            ...block.data,
            ...dataOverrides,
          },
        }),
        holder: block.holder,
        stretched: block.stretched,
      };

      const index = blockManager.blocks.indexOf(block);

      if (index !== -1) {
        blockManager.blocks.splice(index, 1, converted);
      }

      return converted;
    }) as ReturnType<typeof vi.fn>,
    beginToolTransaction: vi.fn(),
    endToolTransaction: vi.fn(),
    splitBlockWithData: vi.fn((
      currentBlockId: string,
      _currentBlockData: Partial<BlockToolData>,
      newBlockType: string,
      newBlockData: BlockToolData,
      insertIndex: number
    ) => {
      const currentBlock = blockManager.blocks.find((b) => b.id === currentBlockId);

      if (!currentBlock) {
        throw new Error(`Block with id "${currentBlockId}" not found`);
      }

      const newBlock = createBlockStub({
        id: `new-${Date.now()}`,
        name: newBlockType,
        data: newBlockData,
      });

      blockManager.blocks.splice(insertIndex, 0, newBlock);

      return newBlock;
    }) as ReturnType<typeof vi.fn>,
    insertInsideParent: vi.fn((parentId: string) => createBlockStub({ id: `child-of-${parentId}` })) as ReturnType<typeof vi.fn>,
    isPointerDragActive: false,
  };

  return blockManager;
};

type BlokStub = {
  BlockManager: BlockManagerMock;
  Caret: {
    setToBlock: ReturnType<typeof vi.fn>;
    positions: {
      END: string;
    };
  };
  Toolbar: {
    close: ReturnType<typeof vi.fn>;
  };
  InlineToolbar: {
    close: ReturnType<typeof vi.fn>;
  };
  ModificationsObserver: {
    disable: ReturnType<typeof vi.fn>;
    enable: ReturnType<typeof vi.fn>;
    discardPendingChanges: ReturnType<typeof vi.fn>;
  };
  ReadOnly: { isEnabled: boolean };
  Renderer: {
    render: ReturnType<typeof vi.fn>;
    markRenderStart: ReturnType<typeof vi.fn>;
    markRenderEnd: ReturnType<typeof vi.fn>;
    pendingHashScroll: string | null;
  };
  Saver: {
    save: ReturnType<typeof vi.fn>;
    adoptDocumentRecordId: ReturnType<typeof vi.fn>;
    resetDocumentRecordId: ReturnType<typeof vi.fn>;
  };
  BlockSelection: {
    selectBlock: ReturnType<typeof vi.fn>;
    clearSelection: ReturnType<typeof vi.fn>;
    copySelectedBlocks: ReturnType<typeof vi.fn>;
  };
  Paste: {
    load: ReturnType<typeof vi.fn>;
    processText: ReturnType<typeof vi.fn>;
  };
  Tools: {
    blockTools: Map<string, { conversionConfig?: { export?: () => unknown; import?: () => unknown } }>;
  };
  YjsManager: {
    stopCapturing: ReturnType<typeof vi.fn>;
    beginApiCall: ReturnType<typeof vi.fn>;
    removeBlocks: ReturnType<typeof vi.fn>;
    holdCapture: ReturnType<typeof vi.fn>;
    releaseCapture: ReturnType<typeof vi.fn>;
    isTransactingWithoutCapture: boolean;
    runAfterSavesOf: Mock<(blockId: string, run: () => void) => void>;
    loadPage: ReturnType<typeof vi.fn>;
    getPageFields: ReturnType<typeof vi.fn>;
  };
  I18n: {
    t: ReturnType<typeof vi.fn>;
  };
  API: Record<string, unknown>;
  // Left OUT of the base stub on purpose: single-player tests must exercise the
  // "no Collaboration module at all" shape, which is what the wholesale-replace
  // gate's optional chaining has to survive.
  Collaboration?: {
    isEnabled: boolean;
  };
  // Also left out of the base stub: the anchor lookup must survive an editor
  // whose UI module has not mounted a holder yet.
  UI?: {
    nodes: { holder: HTMLElement };
  };
};

const createBlokStub = (
  blockManager: BlockManagerMock,
  overrides: Partial<BlokStub> = {}
): BlokStub => {
  const base: BlokStub = {
    BlockManager: blockManager,
    Caret: {
      setToBlock: vi.fn(() => true) as ReturnType<typeof vi.fn>,
      positions: {
        END: 'end',
      },
    },
    Toolbar: {
      close: vi.fn(),
    },
    InlineToolbar: {
      close: vi.fn(),
    },
    ModificationsObserver: {
      disable: vi.fn(),
      enable: vi.fn(),
      discardPendingChanges: vi.fn(),
    },
    ReadOnly: { isEnabled: false },
    Renderer: {
      render: vi.fn(async (_blocks: OutputBlockData[]) => {}) as ReturnType<typeof vi.fn>,
      markRenderStart: vi.fn(),
      markRenderEnd: vi.fn(),
      pendingHashScroll: null,
    },
    // render() serializes the current content for its echo-equality check;
    // resolving undefined disables the skip so every test exercises a real render.
    Saver: {
      save: vi.fn(async () => undefined) as ReturnType<typeof vi.fn>,
      adoptDocumentRecordId: vi.fn(),
      resetDocumentRecordId: vi.fn(),
    },
    Paste: {
      load: vi.fn(async () => {}) as ReturnType<typeof vi.fn>,
      processText: vi.fn(async (_html: string, _sanitize: boolean) => {}) as ReturnType<typeof vi.fn>,
    },
    BlockSelection: {
      selectBlock: vi.fn(),
      clearSelection: vi.fn(),
      copySelectedBlocks: vi.fn(async () => {}),
    },
    Tools: {
      blockTools: new Map(),
    },
    YjsManager: {
      stopCapturing: vi.fn(),
      beginApiCall: vi.fn(),
      removeBlocks: vi.fn(),
      holdCapture: vi.fn(),
      releaseCapture: vi.fn(),
      isTransactingWithoutCapture: false,
      runAfterSavesOf: vi.fn((_blockId: string, run: () => void) => run()),
      loadPage: vi.fn(),
      getPageFields: vi.fn(() => ({})),
    },
    I18n: {
      t: vi.fn((key: string) => key),
    },
    API: {},
  };

  return {
    ...base,
    ...overrides,
  };
};

const createBlocksApi = (options: {
  blocks?: BlockStub[];
  blockManager?: BlockManagerMock;
  blokOverrides?: Partial<BlokStub>;
  configOverrides?: Partial<BlokConfig>;
} = {}): { blocksApi: BlocksAPI; blok: BlokStub; blockManager: BlockManagerMock } => {
  const blockManager = options.blockManager ?? createBlockManagerMock(options.blocks);
  const blok = createBlokStub(blockManager, options.blokOverrides);

  const eventsDispatcher = new EventsDispatcher<BlokEventMap>();
  const moduleConfig: ModuleConfig = {
    config: {
      defaultBlock: 'paragraph',
      ...(options.configOverrides ?? {}),
    },
    eventsDispatcher,
  };

  const blocksApi = new BlocksAPI(moduleConfig);

  blocksApi.state = blok as unknown as BlokModules;

  return {
    blocksApi,
    blok,
    blockManager,
  };
};

describe('BlocksAPI', () => {
  beforeEach(() => {
    blockConstructorSpy.mockReset();
    blockConstructorSpy.mockImplementation(function (this: { data: BlockToolData }, options: MockBlockConstructorOptions = {}) {
      if (!options?.tool) {
        throw new Error('Tool is required');
      }

      this.data = options.data ?? {
        mock: true,
      };

      return this;
    });

    blockAPIConstructorSpy.mockReset();
    blockAPIConstructorSpy.mockImplementation(function (this: { wrappedBlock: unknown }, block: unknown) {
      this.wrappedBlock = block;

      return this;
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('basic getters', () => {
    it('returns amount of blocks via getBlocksCount()', () => {
      const initialBlocks = [createBlockStub(), createBlockStub()];
      const { blocksApi } = createBlocksApi({ blocks: initialBlocks });

      expect(blocksApi.getBlocksCount()).toBe(initialBlocks.length);
    });

    /**
     * CONTRACT PIN — getBlocksCount() is the size of the FLAT index space, not the
     * number of top-level blocks.
     *
     * Nested-block children (table cell paragraphs, column children, toggle
     * children) live in the same flat array, so the count includes them. That is
     * deliberate and must NOT be "fixed" by filtering: getBlocksCount() is paired
     * with getBlockByIndex(index) / insert(…, index) / move(…, index), which all
     * address the same flat index space. Table cells are literally created with
     * `api.blocks.insert(tool, data, {}, api.blocks.getBlocksCount(), false)`
     * (src/tools/table/table-cell-blocks.ts) — filtering the count would make that
     * index point into the middle of the document.
     *
     * Consumers that want "the document's blocks" must derive the tree
     * (`parentId === null`, see src/components/utils/blocks-tree.ts) — which is what
     * the React/Vue/Angular useBlocks adapters already do.
     */
    it('counts the FLAT index space including nested children (paired with getBlockByIndex)', () => {
      const paragraph = createBlockStub({ id: 'paragraph' });
      const table = createBlockStub({ id: 'table', name: 'table' });
      const cell1 = createBlockStub({ id: 'cell-1' });
      const cell2 = createBlockStub({ id: 'cell-2' });
      const blocks = [paragraph, table, cell1, cell2];

      const { blocksApi, blockManager } = createBlocksApi({ blocks });

      blockManager.getBlockByIndex.mockImplementation((index: number) => blocks[index]);

      expect(blocksApi.getBlocksCount()).toBe(4);

      // The last flat index must resolve — count and index space stay in lockstep
      const lastIndex = blocksApi.getBlocksCount() - 1;

      expect(blockManager.getBlockByIndex(lastIndex)).toBe(cell2);
    });

    it('returns current block index via getCurrentBlockIndex()', () => {
      const { blocksApi, blockManager } = createBlocksApi();

      blockManager.currentBlockIndex = 2;

      expect(blocksApi.getCurrentBlockIndex()).toBe(2);
    });

    it('exposes live pointer-drag state via isPointerDragActive getter', () => {
      const { blocksApi, blockManager } = createBlocksApi();

      expect(blocksApi.methods.isPointerDragActive).toBe(false);

      blockManager.isPointerDragActive = true;

      // Reads the LIVE flag each access (getter, not a snapshotted value),
      // so the Vue commit-debounce can defer a dispatchChange mid-drag.
      expect(blocksApi.methods.isPointerDragActive).toBe(true);
    });
  });

  describe('block lookup helpers', () => {
    it('returns block index when block exists', () => {
      const block = createBlockStub({ id: 'target' });
      const { blocksApi } = createBlocksApi({ blocks: [ block ] });

      expect(blocksApi.getBlockIndex('target')).toBe(0);
    });

    it('logs warning when block index requested for missing id', () => {
      const { blocksApi } = createBlocksApi({ blocks: [] });
      const logSpy = vi.spyOn(utils, 'logLabeled').mockImplementation(() => {});

      expect(blocksApi.getBlockIndex('missing')).toBeUndefined();
      expect(logSpy).toHaveBeenCalledWith('There is no block with id `missing`', 'warn');

      logSpy.mockRestore();
    });

    it('wraps block by index into a LIVE BlockAPI instance', () => {
      const block = createBlockStub({ id: 'b-1' });
      const { blocksApi, blockManager, blok } = createBlocksApi({ blocks: [ block ] });

      const result = blocksApi.getBlockByIndex(0);

      expect(blockManager.getBlockByIndex).toHaveBeenCalledWith(0);
      // The editor API module must be handed over, otherwise the returned
      // BlockAPI's connection methods silently answer [] / no-op.
      expect(blockAPIConstructorSpy).toHaveBeenCalledWith(block, blok.API);
      expect(result).toEqual({ wrappedBlock: block });
    });

    it('logs warning when requesting block by missing index', () => {
      const { blocksApi, blockManager } = createBlocksApi({ blocks: [] });
      const logSpy = vi.spyOn(utils, 'logLabeled').mockImplementation(() => {});

      blockManager.getBlockByIndex.mockReturnValueOnce(undefined);

      expect(blocksApi.getBlockByIndex(0)).toBeUndefined();
      expect(logSpy).toHaveBeenCalledWith('There is no block at index `0`', 'warn');

      logSpy.mockRestore();
    });

    it('wraps block by id into a LIVE BlockAPI instance', () => {
      const block = createBlockStub({ id: 'block-id' });
      const { blocksApi, blockManager, blok } = createBlocksApi({ blocks: [ block ] });

      const result = blocksApi.getById('block-id');

      expect(blockManager.getBlockById).toHaveBeenCalledWith('block-id');
      expect(blockAPIConstructorSpy).toHaveBeenCalledWith(block, blok.API);
      expect(result).toEqual({ wrappedBlock: block });
    });

    it('returns null when block by id is missing', () => {
      const { blocksApi, blockManager } = createBlocksApi({ blocks: [] });
      const logSpy = vi.spyOn(utils, 'logLabeled').mockImplementation(() => {});

      blockManager.getBlockById.mockReturnValueOnce(undefined);

      expect(blocksApi.getById('missing-id')).toBeNull();
      expect(logSpy).toHaveBeenCalledWith('There is no block with id `missing-id`', 'warn');

      logSpy.mockRestore();
    });

    it('wraps block by element into a LIVE BlockAPI instance', () => {
      const block = createBlockStub();
      const { blocksApi, blockManager, blok } = createBlocksApi({ blocks: [ block ] });

      blockManager.getBlock.mockReturnValueOnce(block);

      const result = blocksApi.getBlockByElement(block.holder);

      expect(blockManager.getBlock).toHaveBeenCalledWith(block.holder);
      expect(blockAPIConstructorSpy).toHaveBeenCalledWith(block, blok.API);
      expect(result).toEqual({ wrappedBlock: block });
    });

    it('logs warning when block is not found for element', () => {
      const { blocksApi, blockManager } = createBlocksApi({ blocks: [] });
      const logSpy = vi.spyOn(utils, 'logLabeled').mockImplementation(() => {});
      const element = document.createElement('div');

      blockManager.getBlock.mockReturnValueOnce(undefined);

      expect(blocksApi.getBlockByElement(element)).toBeUndefined();
      expect(logSpy).toHaveBeenCalledWith(
        `There is no block corresponding to element <${element.tagName.toLowerCase()}>`,
        'warn'
      );

      logSpy.mockRestore();
    });

    it('handles element without tagName property gracefully', () => {
      const { blocksApi, blockManager } = createBlocksApi({ blocks: [] });
      const logSpy = vi.spyOn(utils, 'logLabeled').mockImplementation(() => {});

      // Create an element-like object without tagName (simulates text node or malformed element)
      const elementWithoutTagName = {} as HTMLElement;

      blockManager.getBlock.mockReturnValueOnce(undefined);

      expect(blocksApi.getBlockByElement(elementWithoutTagName)).toBeUndefined();
      expect(logSpy).toHaveBeenCalledWith(
        'There is no block corresponding to element <unknown>',
        'warn'
      );

      logSpy.mockRestore();
    });
  });

  describe('block ordering', () => {
    it('delegates move to BlockManager', () => {
      const { blocksApi, blockManager } = createBlocksApi();

      blocksApi.move(4, 1);

      expect(blockManager.move).toHaveBeenCalledWith(4, 1);
    });
  });

  describe('block deletion', () => {
    it('does not delay non-table child deletion for a pending parent save', async () => {
      const parent = createBlockStub({ id: 'parent', name: 'toggle' });
      const child = { ...createBlockStub({ id: 'child' }), parentId: 'parent' };
      const { blocksApi, blok } = createBlocksApi({ blocks: [parent, child] });

      blok.YjsManager.runAfterSavesOf.mockImplementation(() => {});
      const deletion = blocksApi.delete(1, false);

      await Promise.resolve();
      expect(blok.Toolbar.close).toHaveBeenCalledOnce();
      await deletion;
    });

    it('takes blocks that go together out in one go, last first, and closes the toolbar once', async () => {
      const blocks = ['a', 'b', 'c'].map((id) => createBlockStub({ id }));
      const { blocksApi, blockManager, blok } = createBlocksApi({ blocks });

      await blocksApi.methods.delete(2, false, { together: ['a', 'gone', 'c'] });

      expect(blockManager.removeTogether.mock.calls).toEqual([[[blocks[2], blocks[0]], { addLastBlock: true }]]);
      expect(blockManager.removeBlock).not.toHaveBeenCalled();
      expect(blok.Toolbar.close).toHaveBeenCalledOnce();
    });

    it('removes block and re-focuses current block', async () => {
      const blocks = [createBlockStub({ id: 'a' }), createBlockStub({ id: 'b' })];
      const { blocksApi, blockManager, blok } = createBlocksApi({ blocks });

      blockManager.currentBlockIndex = 0;

      await blocksApi.delete(0);

      expect(blockManager.getBlockByIndex).toHaveBeenCalledWith(0);
      expect(blockManager.removeBlock).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
      expect(blok.Caret.setToBlock).toHaveBeenCalledWith(
        blockManager.currentBlock,
        blok.Caret.positions.END
      );
      expect(blok.Toolbar.close).toHaveBeenCalled();
    });

    it('does not re-focus the current block when setCaret is false', async () => {
      const blocks = [createBlockStub({ id: 'a' }), createBlockStub({ id: 'b' })];
      const { blocksApi, blockManager, blok } = createBlocksApi({ blocks });

      blockManager.currentBlockIndex = 0;

      await blocksApi.delete(0, false);

      expect(blockManager.removeBlock).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
      // Programmatic deletion (e.g. React useBlocks.remove) must not steal the caret.
      expect(blok.Caret.setToBlock).not.toHaveBeenCalled();
      expect(blok.Toolbar.close).toHaveBeenCalled();
    });

    it('does not insert default block from delete — removeBlock handles it', async () => {
      const block = createBlockStub({ id: 'only' });
      const { blocksApi, blockManager, blok } = createBlocksApi({ blocks: [ block ] });

      blockManager.removeBlock.mockImplementationOnce(() => {
        // Simulate removeBlock(addLastBlock=true): removes block then adds default
        blockManager.blocks = [];
        blockManager.currentBlock = null;
        // In real code, removeBlock inserts a default block synchronously.
        // The api.blocks.delete() should NOT also insert one.
      });

      await blocksApi.delete(0);

      // delete() should NOT call insert — removeBlock handles the empty-store case
      expect(blockManager.insert).not.toHaveBeenCalled();
      expect(blok.Caret.setToBlock).not.toHaveBeenCalled();
      expect(blok.Toolbar.close).toHaveBeenCalled();
    });

    it('does not insert orphan block when delete microtask runs after clear repopulates store', async () => {
      /**
       * Regression: when table.destroy() fires void api.blocks.delete() for cell blocks,
       * the await in delete() defers the blocks.length check to a microtask. If clear()
       * has already repopulated the store by then, the check must not insert a default block.
       */
      const cellBlock = createBlockStub({ id: 'cell-para' });
      const { blocksApi, blockManager } = createBlocksApi({ blocks: [ cellBlock ] });

      // Simulate removeBlock clearing the cell block
      blockManager.removeBlock.mockImplementationOnce(() => {
        blockManager.blocks = [];
        blockManager.currentBlock = null;
      });

      // Fire delete without awaiting (matches void this.api.blocks.delete() in deleteBlocks)
      const deletePromise = blocksApi.delete(0);

      // Simulate clear() + render() repopulating the store before the microtask runs
      blockManager.blocks = [createBlockStub({ id: 'new-1' }), createBlockStub({ id: 'new-2' })];

      await deletePromise;

      // delete() must NOT insert a default block — the store is no longer empty
      expect(blockManager.insert).not.toHaveBeenCalled();
    });

    it('logs warning when block removal throws', async () => {
      const block = createBlockStub({ id: 'faulty' });
      const { blocksApi, blockManager, blok } = createBlocksApi({ blocks: [ block ] });
      const error = new Error('remove failed');
      const logSpy = vi.spyOn(utils, 'logLabeled').mockImplementation(() => {});

      blockManager.removeBlock.mockImplementationOnce(() => {
        throw error;
      });

      await blocksApi.delete(0);

      expect(logSpy).toHaveBeenCalledWith(error, 'warn');
      expect(blockManager.insert).not.toHaveBeenCalled();
      expect(blok.Toolbar.close).not.toHaveBeenCalled();

      logSpy.mockRestore();
    });
  });

  describe('clearing and rendering', () => {
    it('clears blok via BlockManager and closes inline toolbar', async () => {
      const { blocksApi, blockManager, blok } = createBlocksApi();

      await blocksApi.clear();

      expect(blockManager.clear).toHaveBeenCalledWith(true);
      expect(blok.InlineToolbar.close).toHaveBeenCalled();
    });

    it('renders new data via renderer', async () => {
      const { blocksApi, blockManager, blok } = createBlocksApi();
      const data: OutputData = {
        blocks: [
          {
            id: 'id-1',
            type: 'paragraph',
            data: { text: 'text' },
          },
        ],
      };

      await blocksApi.render(data);

      expect(blok.ModificationsObserver.disable).toHaveBeenCalled();
      expect(blockManager.clear).toHaveBeenCalledWith();
      expect(blok.Renderer.render).toHaveBeenCalledWith(data.blocks);
      expect(blok.ModificationsObserver.enable).toHaveBeenCalled();

      const disableOrder = blok.ModificationsObserver.disable.mock.invocationCallOrder[0];
      const clearOrder = blockManager.clear.mock.invocationCallOrder[0];
      const renderOrder = blok.Renderer.render.mock.invocationCallOrder[0];
      const enableOrder = blok.ModificationsObserver.enable.mock.invocationCallOrder[0];

      expect(disableOrder).toBeLessThan(clearOrder);
      expect(clearOrder).toBeLessThan(renderOrder);
      expect(renderOrder).toBeLessThan(enableOrder);
    });

    it('throws when render data is malformed', async () => {
      const { blocksApi } = createBlocksApi();

      await expect(blocksApi.render({} as OutputData)).rejects.toThrow('Incorrect data passed to the render() method');
    });

    it('renders from HTML string', async () => {
      const { blocksApi, blockManager, blok } = createBlocksApi();

      await blocksApi.renderFromHTML('<p>Hello</p>');

      expect(blockManager.clear).toHaveBeenCalledWith();
      expect(blok.Paste.processText).toHaveBeenCalledWith('<p>Hello</p>', true);
    });
  });

  /**
   * The wholesale-replace guard (Phase 3 plan, decision 6 / risk R1).
   *
   * render() and clear() replace the WHOLE document from local data. Under
   * collaboration the document belongs to the sync service, and the framework
   * adapters call render() whenever a controlled `data` prop changes — which
   * would re-seed the shared document and re-arm exactly the dual-seeding
   * corruption sync-first load exists to prevent. Both refuse; every other
   * block operation stays legal.
   */
  describe('wholesale-replace guard under collaboration', () => {
    const collaborating = {
      blokOverrides: { Collaboration: { isEnabled: true } },
      configOverrides: { collaboration: { doc: 'my-doc' } },
    };

    it('refuses render() and names the reset endpoint for the configured doc', async () => {
      const { blocksApi } = createBlocksApi(collaborating);

      await expect(blocksApi.render({ blocks: [] })).rejects.toThrow(/POST \/sync\/my-doc\/reset/);
      await expect(blocksApi.render({ blocks: [] })).rejects.toThrow(/blocks\.insert\(\)/);
    });

    it('does not touch the document when render() is refused', async () => {
      const { blocksApi, blockManager, blok } = createBlocksApi(collaborating);

      await expect(blocksApi.render({
        blocks: [ { id: 'id-1',
          type: 'paragraph',
          data: { text: 'text' } } ],
      })).rejects.toThrow();

      expect(blockManager.clear).not.toHaveBeenCalled();
      expect(blok.Renderer.render).not.toHaveBeenCalled();
      expect(blok.ModificationsObserver.disable).not.toHaveBeenCalled();
      // Saver.save is the echo-equality check inside render(). Not calling it
      // pins the guard ABOVE that check: a refused call does zero work.
      expect(blok.Saver.save).not.toHaveBeenCalled();
    });

    it('refuses clear() and leaves the blocks in place', async () => {
      const { blocksApi, blockManager, blok } = createBlocksApi({
        ...collaborating,
        blocks: [ createBlockStub(), createBlockStub() ],
      });

      await expect(blocksApi.clear()).rejects.toThrow(/POST \/sync\/my-doc\/reset/);

      expect(blockManager.clear).not.toHaveBeenCalled();
      expect(blok.InlineToolbar.close).not.toHaveBeenCalled();
      expect(blockManager.blocks).toHaveLength(2);
    });

    it('keeps insert(), update() and delete() legal under collaboration', async () => {
      const existing = createBlockStub({ id: 'to-update' });
      const { blocksApi, blockManager } = createBlocksApi({
        ...collaborating,
        blocks: [ existing ],
      });

      blocksApi.insert('paragraph', { text: 'added' });
      expect(blockManager.insert).toHaveBeenCalled();

      await blocksApi.update('to-update', { text: 'changed' });
      expect(blockManager.update).toHaveBeenCalled();

      await blocksApi.delete(0);
      expect(blockManager.removeBlock).toHaveBeenCalled();
    });

    it('refuses renderFromHTML(), the third wholesale-replace path', async () => {
      const { blocksApi } = createBlocksApi(collaborating);

      await expect(blocksApi.renderFromHTML('<p>hi</p>')).rejects.toThrow(/POST \/sync\/my-doc\/reset/);
    });

    it('refuses importMarkdown() naming the method the caller actually invoked', async () => {
      // importMarkdown delegates to render(), so the refusal used to blame
      // `blocks.render()` — a method the caller never touched.
      const { blocksApi, blok, blockManager } = createBlocksApi(collaborating);

      await expect(blocksApi.importMarkdown('# Title')).rejects.toThrow(/blocks\.importMarkdown\(\)/);
      await expect(blocksApi.importMarkdown('# Title')).rejects.toThrow(/POST \/sync\/my-doc\/reset/);

      expect(blockManager.clear).not.toHaveBeenCalled();
      expect(blok.Renderer.render).not.toHaveBeenCalled();
    });

    it('falls back to a placeholder doc segment when the config carries no doc', async () => {
      const { blocksApi } = createBlocksApi({ blokOverrides: { Collaboration: { isEnabled: true } } });

      await expect(blocksApi.clear()).rejects.toThrow(/POST \/sync\/\{doc\}\/reset/);
    });

    it('leaves render() and clear() untouched when collaboration is configured off', async () => {
      const { blocksApi, blockManager, blok } = createBlocksApi({
        blokOverrides: { Collaboration: { isEnabled: false } },
      });

      await blocksApi.render({ blocks: [ { id: 'id-1',
        type: 'paragraph',
        data: { text: 'text' } } ] });
      expect(blok.Renderer.render).toHaveBeenCalled();

      await blocksApi.clear();
      expect(blockManager.clear).toHaveBeenCalledWith(true);
    });
  });

  describe('deferred hash scroll after render()', () => {
    let originalScrollTo: typeof window.scrollTo;
    let originalQuerySelector: typeof document.querySelector;
    let mockScrollTo: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      originalScrollTo = window.scrollTo;
      originalQuerySelector = document.querySelector.bind(document);
      mockScrollTo = vi.fn();
      window.scrollTo = mockScrollTo as unknown as typeof window.scrollTo;
      Object.defineProperty(window, 'scrollY', { value: 0, writable: true, configurable: true });
    });

    afterEach(() => {
      window.scrollTo = originalScrollTo;
      document.querySelector = originalQuerySelector;
    });

    it('scrolls to and selects the hash-referenced block after render() when pendingHashScroll is set', async () => {
      const targetBlock = createBlockStub({ id: 'Wioa6QcE52' });
      const { blocksApi, blok, blockManager } = createBlocksApi({ blocks: [ targetBlock ] });

      blok.Renderer.pendingHashScroll = 'Wioa6QcE52';

      // After render() clears and re-renders, the block should be findable.
      // Override getBlockById to return the target block after rendering.
      blockManager.getBlockById.mockImplementation((id: string) =>
        id === 'Wioa6QcE52' ? targetBlock : undefined
      );

      const el = document.createElement('div');

      el.getBoundingClientRect = () =>
        ({ top: 400, bottom: 400, left: 0, right: 0, width: 0, height: 0, x: 0, y: 400, toJSON: () => ({}) });

      document.querySelector = vi.fn((selector: string): Element | null => {
        if (selector === '[data-blok-id="Wioa6QcE52"]') {
          return el;
        }

        return originalQuerySelector(selector);
      });

      const data: OutputData = {
        blocks: [{ id: 'Wioa6QcE52', type: 'paragraph', data: { text: 'target' } }],
      };

      await blocksApi.render(data);

      expect(mockScrollTo).toHaveBeenCalledWith({ top: 400, behavior: 'smooth' });
      expect(blok.BlockSelection.selectBlock).toHaveBeenCalledWith(targetBlock);
      expect(blok.Renderer.pendingHashScroll).toBeNull();
    });

    it('applies topOffset from config when scrolling after render()', async () => {
      const targetBlock = createBlockStub({ id: 'blockABC' });
      const { blocksApi, blok } = createBlocksApi({
        blocks: [ targetBlock ],
        configOverrides: { scrollToBlock: { topOffset: 60 } },
      });

      blok.Renderer.pendingHashScroll = 'blockABC';

      const el = document.createElement('div');

      el.getBoundingClientRect = () =>
        ({ top: 300, bottom: 300, left: 0, right: 0, width: 0, height: 0, x: 0, y: 300, toJSON: () => ({}) });

      document.querySelector = vi.fn((selector: string): Element | null => {
        if (selector === '[data-blok-id="blockABC"]') {
          return el;
        }

        return originalQuerySelector(selector);
      });

      const data: OutputData = {
        blocks: [{ id: 'blockABC', type: 'paragraph', data: { text: 'target' } }],
      };

      await blocksApi.render(data);

      // 300 (top) + 0 (scrollY) - 60 (topOffset) = 240
      expect(mockScrollTo).toHaveBeenCalledWith({ top: 240, behavior: 'smooth' });
    });

    it('does not scroll when pendingHashScroll is null', async () => {
      const { blocksApi, blok } = createBlocksApi();

      blok.Renderer.pendingHashScroll = null;

      const data: OutputData = {
        blocks: [{ id: 'id-1', type: 'paragraph', data: { text: 'text' } }],
      };

      await blocksApi.render(data);

      expect(mockScrollTo).not.toHaveBeenCalled();
      expect(blok.BlockSelection.selectBlock).not.toHaveBeenCalled();
    });

    it('clears pendingHashScroll even when block element is not found after render()', async () => {
      const { blocksApi, blok } = createBlocksApi();

      blok.Renderer.pendingHashScroll = 'missingBlock';

      // querySelector returns null by default

      const data: OutputData = {
        blocks: [{ id: 'id-1', type: 'paragraph', data: { text: 'text' } }],
      };

      await blocksApi.render(data);

      // No scroll should occur
      expect(mockScrollTo).not.toHaveBeenCalled();
      // But pendingHashScroll should be cleared (no infinite retries)
      expect(blok.Renderer.pendingHashScroll).toBeNull();
    });

    it('selects the target after deferred render, with no pulse or flash', async () => {
      const targetBlock = createBlockStub({ id: 'Wioa6QcE52' });
      const { blocksApi, blok, blockManager } = createBlocksApi({ blocks: [ targetBlock ] });

      blok.Renderer.pendingHashScroll = 'Wioa6QcE52';

      blockManager.getBlockById.mockImplementation((id: string) =>
        id === 'Wioa6QcE52' ? targetBlock : undefined
      );

      const el = document.createElement('div');

      el.getBoundingClientRect = () =>
        ({ top: 400, bottom: 400, left: 0, right: 0, width: 0, height: 0, x: 0, y: 400, toJSON: () => ({}) });

      document.querySelector = vi.fn((selector: string): Element | null => {
        if (selector === '[data-blok-id="Wioa6QcE52"]') {
          return el;
        }

        return originalQuerySelector(selector);
      });

      const data: OutputData = {
        blocks: [{ id: 'Wioa6QcE52', type: 'paragraph', data: { text: 'target' } }],
      };

      await blocksApi.render(data);

      expect(blok.BlockSelection.selectBlock).toHaveBeenCalledWith(targetBlock);
      expect(el.hasAttribute('data-blok-flash')).toBe(false);
      expect(targetBlock.holder.hasAttribute('data-blok-flash')).toBe(false);
      expect(el.classList.contains('blok-block--target')).toBe(false);
    });

    it('announces navigation arrival to screen readers via the I18n key after deferred render', async () => {
      const targetBlock = createBlockStub({ id: 'Wioa6QcE52' });
      const { blocksApi, blok, blockManager } = createBlocksApi({ blocks: [ targetBlock ] });

      blok.Renderer.pendingHashScroll = 'Wioa6QcE52';

      blockManager.getBlockById.mockImplementation((id: string) =>
        id === 'Wioa6QcE52' ? targetBlock : undefined
      );

      const el = document.createElement('div');

      el.getBoundingClientRect = () =>
        ({ top: 400, bottom: 400, left: 0, right: 0, width: 0, height: 0, x: 0, y: 400, toJSON: () => ({}) });

      document.querySelector = vi.fn((selector: string): Element | null => {
        if (selector === '[data-blok-id="Wioa6QcE52"]') {
          return el;
        }

        return originalQuerySelector(selector);
      });

      const data: OutputData = {
        blocks: [{ id: 'Wioa6QcE52', type: 'paragraph', data: { text: 'target' } }],
      };

      await blocksApi.render(data);

      expect(blok.I18n.t).toHaveBeenCalledWith('a11y.navigatedToBlock');
      expect(mockAnnounce).toHaveBeenCalledWith('a11y.navigatedToBlock');
    });

    it('does not announce navigation when the deferred hash block element is not found', async () => {
      const { blocksApi, blok } = createBlocksApi();

      blok.Renderer.pendingHashScroll = 'missingBlock';

      // querySelector returns null by default

      const data: OutputData = {
        blocks: [{ id: 'id-1', type: 'paragraph', data: { text: 'text' } }],
      };

      await blocksApi.render(data);

      expect(mockAnnounce).not.toHaveBeenCalled();
    });

    it('scrolls but does not select when DOM element exists but BlockManager has no matching block', async () => {
      const { blocksApi, blok, blockManager } = createBlocksApi();

      blok.Renderer.pendingHashScroll = 'orphanEl123';

      // BlockManager returns undefined for this id (block not tracked)
      blockManager.getBlockById.mockReturnValue(undefined);

      const el = document.createElement('div');

      el.getBoundingClientRect = () =>
        ({ top: 250, bottom: 250, left: 0, right: 0, width: 0, height: 0, x: 0, y: 250, toJSON: () => ({}) });

      document.querySelector = vi.fn((selector: string): Element | null => {
        if (selector === '[data-blok-id="orphanEl123"]') {
          return el;
        }

        return originalQuerySelector(selector);
      });

      const data: OutputData = {
        blocks: [{ id: 'id-1', type: 'paragraph', data: { text: 'text' } }],
      };

      await blocksApi.render(data);

      // Scroll should still happen (DOM element found)
      expect(mockScrollTo).toHaveBeenCalledWith({ top: 250, behavior: 'smooth' });
      // But no selection (BlockManager doesn't know this block)
      expect(blok.BlockSelection.selectBlock).not.toHaveBeenCalled();
      expect(blok.Renderer.pendingHashScroll).toBeNull();
    });
  });

  describe('copy (public API)', () => {
    it('writes the blocks with these ids to the clipboard event, in the given order, skipping unknown ids', () => {
      const first = createBlockStub({ id: 'first' });
      const second = createBlockStub({ id: 'second' });
      const { blocksApi, blok } = createBlocksApi({ blocks: [first, second] });
      const event = new Event('copy') as ClipboardEvent;

      blocksApi.methods.copy?.(event, ['second', 'missing', 'first']);

      expect(blok.BlockSelection.copySelectedBlocks).toHaveBeenCalledWith(event, { blocks: [second, first] });
    });

    it('writes nothing when no id names a block', () => {
      const { blocksApi, blok } = createBlocksApi();

      blocksApi.methods.copy?.(new Event('copy') as ClipboardEvent, ['missing']);

      expect(blok.BlockSelection.copySelectedBlocks).not.toHaveBeenCalled();
    });
  });

  describe('scrollToBlock (public API)', () => {
    let originalScrollTo: typeof window.scrollTo;
    let originalQuerySelector: typeof document.querySelector;
    let mockScrollTo: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      originalScrollTo = window.scrollTo;
      originalQuerySelector = document.querySelector.bind(document);
      mockScrollTo = vi.fn();
      window.scrollTo = mockScrollTo as unknown as typeof window.scrollTo;
      Object.defineProperty(window, 'scrollY', { value: 0, writable: true, configurable: true });
    });

    afterEach(() => {
      window.scrollTo = originalScrollTo;
      document.querySelector = originalQuerySelector;
    });

    const stubElement = (top: number): HTMLElement => {
      const el = document.createElement('div');

      el.getBoundingClientRect = () =>
        ({ top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) });

      return el;
    };

    it('is exposed on the public methods surface', () => {
      const { blocksApi } = createBlocksApi();

      expect(typeof blocksApi.methods.scrollToBlock).toBe('function');
    });

    it('scrolls to, selects and announces the target block by id; the selection is the only cue', () => {
      const targetBlock = createBlockStub({ id: 'target-1' });
      const { blocksApi, blok, blockManager } = createBlocksApi({ blocks: [ targetBlock ] });

      blockManager.getBlockById.mockImplementation((id: string) =>
        id === 'target-1' ? targetBlock : undefined
      );

      const el = stubElement(320);

      document.querySelector = vi.fn((selector: string): Element | null =>
        selector === '[data-blok-id="target-1"]' ? el : originalQuerySelector(selector)
      );

      blocksApi.methods.scrollToBlock?.('target-1');

      expect(mockScrollTo).toHaveBeenCalledWith({ top: 320, behavior: 'smooth' });
      expect(blok.BlockSelection.selectBlock).toHaveBeenCalledWith(targetBlock);
      expect(targetBlock.holder.hasAttribute('data-blok-flash')).toBe(false);
      expect(el.classList.contains('blok-block--target')).toBe(false);
      expect(mockAnnounce).toHaveBeenCalledWith('a11y.navigatedToBlock');
    });

    it('replaces an earlier block selection instead of adding to it', () => {
      // Two jumps used to leave both targets selected; Backspace then deleted both.
      const targetBlock = createBlockStub({ id: 'target-1' });
      const { blocksApi, blok, blockManager } = createBlocksApi({ blocks: [ targetBlock ] });
      const calls: string[] = [];

      blockManager.getBlockById.mockImplementation((id: string) => (id === 'target-1' ? targetBlock : undefined));
      blok.BlockSelection.clearSelection.mockImplementation(() => calls.push('clear'));
      blok.BlockSelection.selectBlock.mockImplementation(() => calls.push('select'));
      document.querySelector = vi.fn((selector: string): Element | null =>
        selector === '[data-blok-id="target-1"]' ? stubElement(10) : originalQuerySelector(selector)
      );

      blocksApi.methods.scrollToBlock?.('target-1');

      expect(calls).toEqual(['clear', 'select']);
    });

    it('scrolls, flashes the plate on the holder and announces without selecting when asked not to select', () => {
      const targetBlock = createBlockStub({ id: 'target-1' });
      const { blocksApi, blok, blockManager } = createBlocksApi({ blocks: [ targetBlock ] });
      const el = stubElement(200);

      blockManager.getBlockById.mockImplementation((id: string) => (id === 'target-1' ? targetBlock : undefined));
      document.querySelector = vi.fn((selector: string): Element | null =>
        selector === '[data-blok-id="target-1"]' ? el : originalQuerySelector(selector)
      );

      blocksApi.methods.scrollToBlock?.('target-1', { select: false });

      expect(blok.BlockSelection.selectBlock).not.toHaveBeenCalled();
      expect(blok.BlockSelection.clearSelection).not.toHaveBeenCalled();
      expect(mockScrollTo).toHaveBeenCalledWith({ top: 200, behavior: 'smooth' });
      expect(targetBlock.holder.hasAttribute('data-blok-flash')).toBe(true);
      expect(el.classList.contains('blok-block--target')).toBe(false);
      expect(mockAnnounce).toHaveBeenCalledWith('a11y.navigatedToBlock');
    });

    it('resolves a heading anchor when no block carries that id', () => {
      /**
       * Imported documents link to their own sections by the anchor the source
       * HTML carried (#h.2y1ok8y7pef0 from a Google Docs table of contents).
       * The block-id lookup misses it, so the heading itself has to answer —
       * and selection must land on the block that owns the heading.
       */
      const holder = document.createElement('div');
      const blockEl = document.createElement('div');
      const heading = stubElement(240);

      heading.id = 'h.2y1ok8y7pef0';
      blockEl.setAttribute('data-blok-id', 'block-1');
      blockEl.appendChild(heading);
      holder.appendChild(blockEl);
      document.body.appendChild(holder);

      const targetBlock = createBlockStub({ id: 'block-1' });
      const { blocksApi, blok, blockManager } = createBlocksApi({
        blocks: [ targetBlock ],
        blokOverrides: { UI: { nodes: { holder } } },
      });

      blockManager.getBlockById.mockImplementation((id: string) =>
        id === 'block-1' ? targetBlock : undefined
      );

      blocksApi.methods.scrollToBlock?.('h.2y1ok8y7pef0');

      expect(mockScrollTo).toHaveBeenCalledWith({ top: 240, behavior: 'smooth' });
      expect(blok.BlockSelection.selectBlock).toHaveBeenCalledWith(targetBlock);
      expect(heading.classList.contains('blok-block--target')).toBe(false);

      holder.remove();
    });

    it('applies the configured topOffset', () => {
      const { blocksApi } = createBlocksApi({
        configOverrides: { scrollToBlock: { topOffset: 50 } },
      });

      const el = stubElement(300);

      document.querySelector = vi.fn((selector: string): Element | null =>
        selector === '[data-blok-id="off-1"]' ? el : originalQuerySelector(selector)
      );

      blocksApi.methods.scrollToBlock?.('off-1');

      // 300 (top) + 0 (scrollY) - 50 (topOffset) = 250
      expect(mockScrollTo).toHaveBeenCalledWith({ top: 250, behavior: 'smooth' });
    });

    it('no-ops when no element matches the id', () => {
      const { blocksApi, blok } = createBlocksApi();

      document.querySelector = vi.fn().mockReturnValue(null) as typeof document.querySelector;

      blocksApi.methods.scrollToBlock?.('missing');

      expect(mockScrollTo).not.toHaveBeenCalled();
      expect(blok.BlockSelection.selectBlock).not.toHaveBeenCalled();
      expect(mockAnnounce).not.toHaveBeenCalled();
    });

    it('drains a matching deferred hash scroll so a later render() cannot re-fire it', () => {
      const targetBlock = createBlockStub({ id: 'deferred-1' });
      const { blocksApi, blok, blockManager } = createBlocksApi({ blocks: [ targetBlock ] });

      blok.Renderer.pendingHashScroll = 'deferred-1';
      blockManager.getBlockById.mockImplementation((id: string) =>
        id === 'deferred-1' ? targetBlock : undefined
      );

      const el = stubElement(120);

      document.querySelector = vi.fn((selector: string): Element | null =>
        selector === '[data-blok-id="deferred-1"]' ? el : originalQuerySelector(selector)
      );

      blocksApi.methods.scrollToBlock?.('deferred-1');

      expect(mockScrollTo).toHaveBeenCalled();
      expect(blok.Renderer.pendingHashScroll).toBeNull();
    });

    it('leaves an unrelated deferred hash scroll intact', () => {
      const { blocksApi, blok } = createBlocksApi();

      blok.Renderer.pendingHashScroll = 'other-block';

      const el = stubElement(100);

      document.querySelector = vi.fn((selector: string): Element | null =>
        selector === '[data-blok-id="scrolled"]' ? el : originalQuerySelector(selector)
      );

      blocksApi.methods.scrollToBlock?.('scrolled');

      // A public scroll to a DIFFERENT block must not consume the pending hash.
      expect(blok.Renderer.pendingHashScroll).toBe('other-block');
    });
  });


  describe('block insertion APIs', () => {
    it('inserts a new block and wraps it with BlockAPI', () => {
      const { blocksApi, blockManager } = createBlocksApi();
      const data: BlockToolData = { text: 'inserted' };

      const result = blocksApi.insert('paragraph', data, {}, 0, true, false, 'custom');

      expect(blockManager.insert).toHaveBeenCalledWith({
        id: 'custom',
        tool: 'paragraph',
        data,
        index: 0,
        needToFocus: true,
        replace: false,
        origin: 'api',
        inferParent: true,
      });
      expect(blockAPIConstructorSpy).toHaveBeenCalled();
      expect(result).toEqual({ wrappedBlock: expect.objectContaining({ id: 'custom' }) as unknown });
    });

    it('forwards tunes to BlockManager.insert', () => {
      const { blocksApi, blockManager } = createBlocksApi();
      const tunes = { align: 'center' };

      blocksApi.insert('paragraph', { text: 'x' }, {}, 0, false, false, 'id1', tunes);

      expect(blockManager.insert).toHaveBeenCalledWith(expect.objectContaining({ tunes }));
    });

    it('uses default block type when insert arguments are omitted', () => {
      const { blocksApi, blockManager } = createBlocksApi({
        configOverrides: { defaultBlock: 'header' },
      });

      blocksApi.insert();

      expect(blockManager.insert).toHaveBeenCalledWith(expect.objectContaining({
        tool: 'header',
      }));
    });

    /**
     * C3: the create-vs-restore signal. A programmatic insert is a creation
     * (`api`), never a user gesture — unless the caller says so — and
     * `composeBlockData` builds an OFF-TREE probe Block that runs render() and
     * rendered() for a block that will never exist, so it must be labelled
     * `probe` or a container tool will seed children into a document it is not
     * even part of.
     */
    it('labels a programmatic insert with the «api» origin', () => {
      const { blocksApi, blockManager } = createBlocksApi();

      blocksApi.insert('paragraph', { text: 'x' });

      expect(blockManager.insert).toHaveBeenCalledWith(expect.objectContaining({ origin: 'api' }));
    });

    it('forwards an explicit origin so a host insertion UI can declare a user gesture', () => {
      const { blocksApi, blockManager } = createBlocksApi();

      blocksApi.insert('paragraph', { text: 'x' }, {}, 0, true, false, undefined, undefined, 'user');

      expect(blockManager.insert).toHaveBeenCalledWith(expect.objectContaining({ origin: 'user' }));
    });

    it('labels the throwaway composeBlockData block with the «probe» origin', async () => {
      const toolName = 'probe-tool';
      const { blocksApi, blok } = createBlocksApi();

      blok.Tools.blockTools.set(toolName, { name: toolName } as never);

      await blocksApi.composeBlockData(toolName);

      expect(blockConstructorSpy).toHaveBeenCalledWith(expect.objectContaining({ origin: 'probe' }));
    });

    it('composes block data through Block constructor', async () => {
      const toolName = 'custom-tool';
      const tool = { name: toolName };
      const { blocksApi, blok } = createBlocksApi();

      blok.Tools.blockTools.set(toolName, tool as { conversionConfig?: { export?: () => unknown; import?: () => unknown } });
      blockConstructorSpy.mockImplementationOnce(function (this: { data: { createdFrom: string } }, options?: MockBlockConstructorOptions) {
        this.data = {
          createdFrom: options?.tool?.name ?? '',
        };

        return this;
      });

      const data = await blocksApi.composeBlockData(toolName);

      expect(blockConstructorSpy).toHaveBeenCalledWith(expect.objectContaining({
        tool,
        readOnly: true,
        data: {},
        tunesData: {},
      }));
      expect(data).toEqual({ createdFrom: toolName });
    });

    it('throws when composeBlockData received unknown tool', async () => {
      const { blocksApi } = createBlocksApi();

      await expect(blocksApi.composeBlockData('unknown')).rejects.toThrow();
    });

    it('inserts multiple blocks via insertMany', () => {
      const { blocksApi, blockManager } = createBlocksApi();
      const blocksToInsert: OutputBlockData[] = [
        { id: '1',
          type: 'paragraph',
          data: { text: 'one' } },
        { id: '2',
          type: 'header',
          data: { text: 'two' } },
      ];

      const result = blocksApi.methods.insertMany(blocksToInsert, 0);

      expect(blockManager.composeBlock).toHaveBeenCalledTimes(2);
      // notify: true so a programmatic bulk insert emits BlockChanged and
      // reactive consumers (React useBlocks insertTree/insertMarkdown) re-render.
      // yjsSync 'add' so the batch joins the document instead of replacing it.
      expect(blockManager.insertMany).toHaveBeenCalledWith(
        expect.arrayContaining([ expect.objectContaining({ id: '1' }) ]),
        0,
        { notify: true, yjsSync: 'add' }
      );
      expect(result).toHaveLength(2);
      expect(result[0]).toHaveProperty('wrappedBlock');
    });

    /**
     * `insertMany(blocks)` with no index means "append to the document". The default
     * used to be `blocks.length - 1` — the index BEFORE the flat tail. With a
     * document ending in a table (whose cell paragraphs are the flat tail), that
     * wedged the new blocks in between the table's cell blocks, breaking DFS
     * contiguity. The adapters' `useBlocks().insertMany(specs)` append path
     * (src/components/utils/blocks-api.ts) rides on this default.
     */
    it('appends at the end of the flat store when no index is given (past nested children)', () => {
      const blocks = [
        createBlockStub({ id: 'paragraph' }),
        createBlockStub({ id: 'table',
          name: 'table' }),
        createBlockStub({ id: 'cell-1' }),
        createBlockStub({ id: 'cell-2' }),
      ];
      const { blocksApi, blockManager } = createBlocksApi({ blocks });

      blocksApi.methods.insertMany([{ id: 'new',
        type: 'paragraph',
        data: { text: 'appended' } }]);

      expect(blockManager.insertMany).toHaveBeenCalledWith(
        expect.arrayContaining([ expect.objectContaining({ id: 'new' }) ]),
        4,
        { notify: true, yjsSync: 'add' }
      );
    });

    it('validates insertMany index type', () => {
      const { blocksApi } = createBlocksApi();

      expect(() => {
        blocksApi.methods.insertMany([], 'invalid' as unknown as number);
      }).toThrow('Index should be a number');
    });

    it('validates insertMany index bounds', () => {
      const { blocksApi } = createBlocksApi();

      expect(() => {
        blocksApi.methods.insertMany([], -1);
      }).toThrow('Index should be greater than or equal to 0');
    });

    it('forwards explicit parent and content through insertMany to composeBlock', () => {
      const { blocksApi, blockManager } = createBlocksApi();
      const blocksToInsert: OutputBlockData[] = [
        {
          id: 'parent-1',
          type: 'table',
          data: { content: [] },
          content: [ 'child-1' ],
        },
        {
          id: 'child-1',
          type: 'paragraph',
          data: { text: 'inside table' },
          parent: 'parent-1',
        },
      ];

      blocksApi.methods.insertMany(blocksToInsert, 0);

      expect(blockManager.composeBlock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'parent-1',
          tool: 'table',
          contentIds: [ 'child-1' ],
        })
      );
      expect(blockManager.composeBlock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'child-1',
          tool: 'paragraph',
          parentId: 'parent-1',
        })
      );
    });

    it('normalizes table cell child refs when insertMany receives flat-array data without parent', () => {
      const { blocksApi, blockManager } = createBlocksApi();
      const blocksToInsert: OutputBlockData[] = [
        {
          id: 'tbl-1',
          type: 'table',
          data: {
            withHeadings: false,
            content: [
              [ { blocks: [ 'p-1' ] } ],
            ],
          },
        },
        {
          id: 'p-1',
          type: 'paragraph',
          data: { text: 'cell child without explicit parent' },
        },
      ];

      blocksApi.methods.insertMany(blocksToInsert, 0);

      expect(blockManager.composeBlock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'p-1',
          tool: 'paragraph',
          parentId: 'tbl-1',
        })
      );
    });
  });

  describe('block updates and conversion', () => {
    it('updates block data via BlockManager', async () => {
      const block = createBlockStub({ id: 'to-update' });
      const { blocksApi, blockManager } = createBlocksApi({ blocks: [ block ] });
      const newData: Partial<BlockToolData> = { text: 'updated' };

      blockManager.update.mockImplementationOnce(async (current: BlockStub, data?: Partial<BlockToolData>, _tunes?: Record<string, BlockTuneData>) => {
        return {
          ...current,
          data: {
            ...current.data,
            ...data,
          },
        };
      });

      const result = await blocksApi.update('to-update', newData);

      expect(blockManager.getBlockById).toHaveBeenCalledWith('to-update');
      expect(blockManager.update).toHaveBeenCalledWith(block, newData, undefined, undefined, undefined, false);
      expect(blockAPIConstructorSpy).toHaveBeenCalled();
      expect(result).toEqual({ wrappedBlock: expect.objectContaining({ id: 'to-update' }) as unknown });
    });

    it('throws when updating block that does not exist', async () => {
      const { blocksApi, blockManager } = createBlocksApi({ blocks: [] });

      blockManager.getBlockById.mockReturnValueOnce(undefined);

      await expect(blocksApi.update('missing', {})).rejects.toThrow('Block with id "missing" not found');
    });

    it('converts block to another type when conversion config exists', async () => {
      const block = createBlockStub({ id: 'convertible',
        name: 'paragraph' });
      const { blocksApi, blockManager, blok } = createBlocksApi({ blocks: [ block ] });
      const originalTool = { conversionConfig: { export: () => ({}) } };
      const targetTool = { conversionConfig: { import: () => ({}) } };

      blok.Tools.blockTools.set('paragraph', originalTool);
      blok.Tools.blockTools.set('header', targetTool);

      const result = await blocksApi.methods.convert('convertible', 'header');

      expect(blockManager.convert).toHaveBeenCalledWith(
        block,
        'header',
        undefined
      );
      expect(blockAPIConstructorSpy).toHaveBeenCalled();
      expect(result).toEqual({ wrappedBlock: expect.objectContaining({ name: 'header' }) as unknown });
    });

    it('throws when conversion target tool lacks conversionConfig', async () => {
      const block = createBlockStub({ id: 'convertible',
        name: 'paragraph' });
      const { blocksApi, blok } = createBlocksApi({ blocks: [ block ] });
      const originalTool = { conversionConfig: { export: () => ({}) } };
      const targetTool = {};

      blok.Tools.blockTools.set('paragraph', originalTool);
      blok.Tools.blockTools.set('header', targetTool);

      await expect(blocksApi.methods.convert('convertible', 'header')).rejects.toThrow(
        'Conversion from "paragraph" to "header" is not possible. Header tool(s) should provide a "conversionConfig"'
      );
    });

    it('throws when block to convert does not exist', async () => {
      const { blocksApi } = createBlocksApi({ blocks: [] });

      await expect(blocksApi.methods.convert('missing', 'header')).rejects.toThrow('Block with id "missing" not found');
    });
  });

  describe('block splitting', () => {
    it('splits block via BlockManager.splitBlockWithData and wraps result', () => {
      const block = createBlockStub({ id: 'list-1', name: 'list', data: { text: 'Hello World' } });
      const { blocksApi, blockManager } = createBlocksApi({ blocks: [ block ] });

      blockManager.currentBlockIndex = 0;

      const result = blocksApi.methods.splitBlock(
        'list-1',
        { text: 'Hello' },
        'list',
        { text: ' World', style: 'unordered' },
        1
      );

      expect(blockManager.splitBlockWithData).toHaveBeenCalledWith(
        'list-1',
        { text: 'Hello' },
        'list',
        { text: ' World', style: 'unordered' },
        1
      );
      expect(blockAPIConstructorSpy).toHaveBeenCalled();
      expect(result).toEqual({ wrappedBlock: expect.objectContaining({ name: 'list' }) as unknown });
    });

    it('throws when splitBlock receives unknown block id', () => {
      const { blocksApi, blockManager } = createBlocksApi({ blocks: [] });

      blockManager.splitBlockWithData.mockImplementationOnce(() => {
        throw new Error('Block with id "missing" not found');
      });

      expect(() => {
        blocksApi.methods.splitBlock('missing', { text: 'a' }, 'paragraph', { text: 'b' }, 1);
      }).toThrow('Block with id "missing" not found');
    });

    it('runs splitBlock inside a tool transaction, so its follow-up writes join the undo step', () => {
      const block = createBlockStub({ id: 'para-1', name: 'paragraph', data: { text: 'Hello World' } });
      const { blocksApi, blockManager } = createBlocksApi({ blocks: [ block ] });

      blockManager.splitBlockWithData.mockImplementationOnce(() => {
        expect(blockManager.beginToolTransaction).toHaveBeenCalledTimes(1);
        expect(blockManager.endToolTransaction).not.toHaveBeenCalled();

        return createBlockStub({ id: 'para-2', name: 'paragraph' });
      });

      blocksApi.methods.splitBlock('para-1', { text: 'Hello' }, 'paragraph', { text: 'World' }, 1);

      expect(blockManager.endToolTransaction).toHaveBeenCalledTimes(1);
    });

    it('closes the tool transaction when splitBlock throws', () => {
      const { blocksApi, blockManager } = createBlocksApi({ blocks: [] });

      blockManager.splitBlockWithData.mockImplementationOnce(() => {
        throw new Error('boom');
      });

      expect(() => blocksApi.methods.splitBlock('missing', {}, 'paragraph', {}, 0)).toThrow('boom');
      expect(blockManager.endToolTransaction).toHaveBeenCalledTimes(1);
    });
  });

  describe('insertInsideParent', () => {
    it('forwards the requested child tool name to BlockManager', () => {
      const parent = createBlockStub({ id: 'toggle-1', name: 'toggle' });
      const { blocksApi, blockManager } = createBlocksApi({ blocks: [ parent ] });

      blocksApi.methods.insertInsideParent('toggle-1', 1, { level: 2 }, 'header');

      expect(blockManager.insertInsideParent).toHaveBeenCalledWith('toggle-1', 1, { level: 2 }, 'header', undefined);
    });

    it('leaves the tool name undefined when the caller does not ask for one', () => {
      const parent = createBlockStub({ id: 'toggle-1', name: 'toggle' });
      const { blocksApi, blockManager } = createBlocksApi({ blocks: [ parent ] });

      blocksApi.methods.insertInsideParent('toggle-1', 1);

      expect(blockManager.insertInsideParent).toHaveBeenCalledWith('toggle-1', 1, undefined, undefined, undefined);
    });
  });

  describe('insert with table cell restrictions', () => {
    it('converts header to paragraph when inserting in table cell', () => {
      const cellBlocks = document.createElement('div');

      cellBlocks.setAttribute('data-blok-table-cell-blocks', '');
      const holder = document.createElement('div');

      cellBlocks.appendChild(holder);
      document.body.appendChild(cellBlocks);

      const mockBlock: BlockStub = {
        id: 'block-1',
        holder,
        name: 'paragraph',
        stretched: false,
        data: {},
      };

      const { blocksApi, blockManager } = createBlocksApi();

      blockManager.getBlockByIndex.mockReturnValue(mockBlock);
      blockManager.currentBlockIndex = 0;

      const insertSpy = vi.spyOn(blockManager, 'insert').mockReturnValue({
        id: 'new-block',
      });

      blocksApi.insert('header', { text: 'Hello' }, {}, 0);

      expect(insertSpy).toHaveBeenCalledWith({
        id: undefined,
        tool: 'paragraph',
        data: { text: 'Hello' },
        index: 0,
        needToFocus: undefined,
        replace: undefined,
        origin: 'api',
        inferParent: true,
      });

      cellBlocks.remove();
    });

    it('converts table to paragraph when inserting in table cell', () => {
      const cellBlocks = document.createElement('div');

      cellBlocks.setAttribute('data-blok-table-cell-blocks', '');
      const holder = document.createElement('div');

      cellBlocks.appendChild(holder);
      document.body.appendChild(cellBlocks);

      const mockBlock: BlockStub = {
        id: 'block-1',
        holder,
        name: 'paragraph',
        stretched: false,
        data: {},
      };

      const { blocksApi, blockManager } = createBlocksApi();

      blockManager.getBlockByIndex.mockReturnValue(mockBlock);
      blockManager.currentBlockIndex = 0;

      const insertSpy = vi.spyOn(blockManager, 'insert').mockReturnValue({
        id: 'new-block',
      });

      blocksApi.insert('table', { content: [] }, {}, 0);

      expect(insertSpy).toHaveBeenCalledWith({
        id: undefined,
        tool: 'paragraph',
        data: { content: [] },
        index: 0,
        needToFocus: undefined,
        replace: undefined,
        origin: 'api',
        inferParent: true,
      });

      cellBlocks.remove();
    });

    it('allows header insertion outside table cell', () => {
      const holder = document.createElement('div');

      document.body.appendChild(holder);

      const mockBlock: BlockStub = {
        id: 'block-1',
        holder,
        name: 'paragraph',
        stretched: false,
        data: {},
      };

      const { blocksApi, blockManager } = createBlocksApi();

      blockManager.getBlockByIndex.mockReturnValue(mockBlock);
      blockManager.currentBlockIndex = 0;

      const insertSpy = vi.spyOn(blockManager, 'insert').mockReturnValue({
        id: 'new-block',
      });

      blocksApi.insert('header', { text: 'Hello' }, {}, 0);

      expect(insertSpy).toHaveBeenCalledWith({
        id: undefined,
        tool: 'header',
        data: { text: 'Hello' },
        index: 0,
        needToFocus: undefined,
        replace: undefined,
        origin: 'api',
        inferParent: true,
      });

      holder.remove();
    });

    it('does not demote a restricted tool when no block is current and the LAST block sits in a table cell', () => {
      // Regression: with nothing focused, currentBlockIndex is -1. Passing that to
      // getBlockByIndex hits the repository's legacy "-1 = LAST block" shorthand, so
      // the guard inspected the last block of the document. When the document ends
      // with a table, that block is a cell child — and every restricted tool inserted
      // with no explicit index was silently demoted to a paragraph.
      const cellBlocks = document.createElement('div');

      cellBlocks.setAttribute('data-blok-table-cell-blocks', '');

      const holder = document.createElement('div');

      cellBlocks.appendChild(holder);
      document.body.appendChild(cellBlocks);

      const lastBlockInCell: BlockStub = {
        id: 'cell-child',
        holder,
        name: 'paragraph',
        stretched: false,
        data: {},
      };

      const { blocksApi, blockManager } = createBlocksApi();

      blockManager.getBlockByIndex.mockReturnValue(lastBlockInCell);
      blockManager.currentBlockIndex = -1;

      const insertSpy = vi.spyOn(blockManager, 'insert').mockReturnValue({
        id: 'new-block',
      });

      blocksApi.insert('header', { text: 'Hello' });

      expect(insertSpy).toHaveBeenCalledWith(
        expect.objectContaining({ tool: 'header' })
      );

      cellBlocks.remove();
    });
  });
});


