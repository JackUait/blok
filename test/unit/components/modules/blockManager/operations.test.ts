import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import { BlockOperations } from '../../../../../src/components/modules/blockManager/operations';
import type { BlockOperationsDependencies, BlockDidMutated } from '../../../../../src/components/modules/blockManager/operations';
import { BlockRepository } from '../../../../../src/components/modules/blockManager/repository';
import { BlockFactory } from '../../../../../src/components/modules/blockManager/factory';
import { BlockHierarchy } from '../../../../../src/components/modules/blockManager/hierarchy';
import type { BlockYjsSync } from '../../../../../src/components/modules/blockManager/yjs-sync';
import type { BlocksStore } from '../../../../../src/components/modules/blockManager/types';
import { Blocks } from '../../../../../src/components/blocks';
import type { Block } from '../../../../../src/components/block';
import type { BlockToolAdapter } from '../../../../../src/components/tools/block';
import { ToolsCollection } from '../../../../../src/components/tools/collection';
import { ToolType } from '@/types/tools/adapters/tool-type';
import type { BlockTool } from '@/types/tools/block-tool';
import type { BlockToolConstructable } from '@/types/tools/block-tool';
import { EventsDispatcher } from '../../../../../src/components/utils/events';
import type { BlokEventMap } from '../../../../../src/components/events';
import type { API } from '../../../../../src/components/modules/api';
import type { YjsManager } from '../../../../../src/components/modules/yjs';
import type { Caret } from '../../../../../src/components/modules/caret';
import type { I18n } from '../../../../../src/components/modules/i18n';
import type { BlockMutationType, BlockToolData, PasteEvent } from '@/types';
import { BlockAddedMutationType } from '../../../../../types/events/block/BlockAdded';
import { BlockChangedMutationType } from '../../../../../types/events/block/BlockChanged';
import { BlockMovedMutationType } from '../../../../../types/events/block/BlockMoved';
import { BlockRemovedMutationType } from '../../../../../types/events/block/BlockRemoved';
import { validateHierarchy } from '../../../../../src/components/utils/hierarchy-invariant';
import { ToolNotFoundError } from '../../../../../src/components/errors/tool-not-found';
import type { OutputBlockData } from '@/types';

/**
 * Projects the BlockRepository state into the OutputBlockData shape that
 * `validateHierarchy` consumes, so tests can reuse the canonical invariant
 * checker instead of hand-rolling parent/content cross-checks.
 */
const projectRepositoryForInvariant = (repo: BlockRepository): OutputBlockData[] =>
  repo.blocks.map(b => ({
    id: b.id,
    type: b.name,
    data: {},
    ...(b.parentId !== null ? { parent: b.parentId } : {}),
    ...(b.contentIds.length > 0 ? { content: [...b.contentIds] } : {}),
  }));

/**
 * Create a mock Block for testing
 */
const isColumnName = (name: string | undefined): boolean => name === 'column' || name === 'column_list';

const createMockBlock = (options: {
  id?: string;
  name?: string;
  parentId?: string | null;
  contentIds?: string[];
  data?: BlockToolData;
  tunes?: Record<string, unknown>;
  mergeable?: boolean;
  isEmpty?: boolean;
  /** Mirrors BlockToolAdapter.supportsInPlaceSetData (tool prototype has setData). */
  supportsInPlaceSetData?: boolean;
  /** Stub for Block.setData — resolves true when the tool applied it in place. */
  setData?: (data: BlockToolData) => Promise<boolean>;
  /** Mirrors BlockToolAdapter.childTools (the per-container child allowlist). */
  childTools?: { allow?: string[]; deny?: string[] };
  /** Mirrors BlockToolAdapter.deletesChildren; column and column_list declare it. */
  deletesChildren?: boolean;
  /** Mirrors BlockToolAdapter.isLayout; column and column_list declare it. */
  isLayout?: boolean;
} = {}): Block => {
  const holder = document.createElement('div');
  holder.setAttribute('data-blok-element', '');
  const input = document.createElement('div');
  input.contentEditable = 'true';
  input.setAttribute('contenteditable', 'true'); // Set attribute for querySelector to work in JSDOM
  holder.appendChild(input);

  const blockData = options.data ?? {};
  const tunes = options.tunes ?? {};

  const block = {
    id: options.id ?? `block-${Math.random().toString(16).slice(2)}`,
    name: options.name ?? 'paragraph',
    holder,
    inputs: [input],
    parentId: options.parentId ?? null,
    contentIds: options.contentIds ?? [],
    mergeable: options.mergeable ?? false,
    mergeWith: vi.fn(),
    exportDataAsString: vi.fn().mockResolvedValue('<p>Test</p>'),
    isEmpty: options.isEmpty ?? false,
    data: Promise.resolve(blockData),
    preservedData: blockData,
    preservedTunes: tunes,
    save: vi.fn().mockResolvedValue({ data: blockData }),
    unwatchBlockMutations: vi.fn(),
    ready: Promise.resolve(),
    call: vi.fn(),
    refreshToolRootElement: vi.fn(),
    destroy: vi.fn(),
    setData: options.setData ?? vi.fn().mockResolvedValue(false),
    tool: {
      name: options.name ?? 'paragraph',
      sanitizeConfig: {},
      conversionConfig: {
        import: 'text',
        export: 'text',
      },
      settings: {},
      supportsInPlaceSetData: options.supportsInPlaceSetData ?? false,
      childTools: options.childTools,
      deletesChildren: options.deletesChildren ?? isColumnName(options.name),
      isLayout: options.isLayout ?? isColumnName(options.name),
    },
    tunes,
  } as unknown as Block;

  Object.defineProperty(block, 'preservedData', {
    get: () => blockData,
  });

  Object.defineProperty(block, 'preservedTunes', {
    get: () => tunes,
  });

  return block;
};

/**
 * Create a BlocksStore with mock blocks
 */
const createBlocksStore = (blocks: Block[]): BlocksStore => {
  const workingArea = document.createElement('div');
  const blocksStore = new Blocks(workingArea);

  for (const block of blocks) {
    blocksStore.push(block);
  }

  // Return proxied BlocksStore to match actual BlockManager setup
  return new Proxy(blocksStore, {
    set: Blocks.set,
    get: Blocks.get,
  }) as unknown as BlocksStore;
};

/**
 * Create mock dependencies for BlockOperations
 */
const createMockDependencies = (): BlockOperationsDependencies => {
  const eventsDispatcher = new EventsDispatcher<BlokEventMap>();

  return {
    config: {
      defaultBlock: 'paragraph',
      sanitizer: {},
    },
    YjsManager: {
      addBlock: vi.fn(),
      addBlockAt: vi.fn(),
      applyBlockPlacement: vi.fn(),
      removeBlock: vi.fn(),
      replaceBlockContent: vi.fn(() => true),
      moveBlock: vi.fn(),
      moveBlockTo: vi.fn(),
      updateBlockData: vi.fn(),
      updateBlockTune: vi.fn(),
      updateBlockIndent: vi.fn(),
      stopCapturing: vi.fn(),
      holdCapture: vi.fn(),
      releaseCapture: vi.fn(),
      continueUndoEntryThatCreated: vi.fn(),
      transact: vi.fn((fn: () => void) => fn()),
      transactMoves: vi.fn((fn: () => void) => fn()),
      toJSON: vi.fn(() => []),
      getBlockById: vi.fn(() => undefined),
      keptData: vi.fn(() => undefined),
      getBlockDataObject: vi.fn(() => undefined),
      onBlocksChanged: vi.fn(() => vi.fn()),
      fromJSON: vi.fn(),
    } as unknown as YjsManager,
    Caret: {
      extractFragmentFromCaretPosition: vi.fn(() => document.createDocumentFragment()),
      setToBlock: vi.fn(),
      positions: { START: 'start', END: 'end', DEFAULT: 'default' },
    } as unknown as Caret,
    I18n: {
      t: vi.fn((key: string) => key),
    } as unknown as I18n,
    eventsDispatcher,
  };
};

/**
 * Create a properly typed mock BlockToolAdapter for testing
 */
const createMockBlockToolAdapter = (
  name: string,
  childTools?: { allow?: string[]; deny?: string[] }
): BlockToolAdapter => {
  // Create a mock BlockTool constructable class
  const MockBlockTool = class implements BlockTool {
    render = vi.fn(() => {
      const div = document.createElement('div');
      div.contentEditable = 'true';
      div.setAttribute('contenteditable', 'true');
      return div;
    });

    save = vi.fn(() => ({}));

    rendered() {}

    sanitize = {};
  };

  // Build a partial adapter object then cast to BlockToolAdapter
  // Using a flexible type first to avoid property conflicts
  const partialAdapter = {
    constructable: MockBlockTool as BlockToolConstructable,
    create: vi.fn((_data, _block, _readOnly) => new MockBlockTool()),
    // Real BlockToolAdapter always exposes upgradeData() (no-op unless the Tool
    // declares a static upgradeData); BlockFactory.composeBlock calls it on every
    // insert, so the stub must provide a passthrough.
    upgradeData: vi.fn((data: BlockToolData) => data),
    sanitizeConfig: {},
    conversionConfig: {
      import: 'text',
      export: 'text',
    },
    settings: {},
    toolbox: undefined,
    tunes: new ToolsCollection(),
    inlineTools: new ToolsCollection(),
    api: {},
    config: {},
    isInternal: false,
    isDefault: false,
    prepare: vi.fn(),
    reset: vi.fn(),
    enabledInlineTools: true,
    enabledBlockTunes: undefined,
    pasteConfig: {},
    hasOnPasteHandler: false,
    isReadOnlySupported: false,
    isLineBreaksEnabled: false,
    baseSanitizeConfig: {},
    childTools,
  };

  // Cast to BlockToolAdapter with proper method signatures
  const adapter = {
    type: ToolType.Block,
    name,
    ...partialAdapter,
    isBlock(this: BlockToolAdapter): this is BlockToolAdapter {
      return this.type === ToolType.Block;
    },
    isInline(this: { type: ToolType }): this is { type: ToolType.Inline } {
      return this.type === ToolType.Inline;
    },
    isTune(this: { type: ToolType }): this is { type: ToolType.Tune } {
      return this.type === ToolType.Tune;
    },
  } as unknown as BlockToolAdapter;

  return adapter;
};

/**
 * Create mock BlockFactory
 */
const createMockBlockFactory = (): BlockFactory => {
  const mockAPI = {} as unknown as API;
  const mockEventsDispatcher = new EventsDispatcher<BlokEventMap>();
  const mockTools = new ToolsCollection<BlockToolAdapter>();

  // Add default tool
  const defaultAdapter = createMockBlockToolAdapter('paragraph');
  mockTools.set('paragraph', defaultAdapter);

  // Add toggle tool (needed for hierarchy-aware replace tests)
  const toggleAdapter = createMockBlockToolAdapter('toggle');
  mockTools.set('toggle', toggleAdapter);

  // Add header tool (a tool restricted inside table cells, used by the typed
  // child-insert tests)
  const headerAdapter = createMockBlockToolAdapter('header');
  mockTools.set('header', headerAdapter);

  // A container declaring a per-child allowlist, plus the tool it allows —
  // the generic counterpart of the table's cell restrictions.
  mockTools.set('segment-item', createMockBlockToolAdapter('segment-item'));
  mockTools.set('segments', createMockBlockToolAdapter('segments', { allow: ['segment-item'] }));

  const bindBlockEvents = vi.fn();

  return new BlockFactory({
    API: mockAPI,
    eventsDispatcher: mockEventsDispatcher,
    tools: mockTools,
    moduleInstances: {
      ReadOnly: { isEnabled: false },
    } as never,
  }, bindBlockEvents, vi.fn());
};

/**
 * Create mock BlockYjsSync
 */
const createMockYjsSync = (): BlockYjsSync => {
  const mockYjsSync = {
    isSyncingFromYjs: false,
    withAtomicOperation: vi.fn(<T>(fn: () => T): T => fn()),
    withAtomicOperationAsync: vi.fn(async (fn: () => Promise<void>): Promise<void> => {
      await fn();
    }),
    subscribe: vi.fn(() => vi.fn()),
    updateBlocksStore: vi.fn(),
    syncBlockDataToYjs: vi.fn(),
    isBlockDataChanged: vi.fn(() => false),
    noteLocalAddDuringSync: vi.fn(),
    hasLocalAddDuringSync: vi.fn(() => false),
  } as unknown as BlockYjsSync;

  return mockYjsSync;
};

describe('BlockOperations', () => {
  let repository: BlockRepository;
  let factory: BlockFactory;
  let hierarchy: BlockHierarchy;
  let yjsSync: BlockYjsSync;
  let operations: BlockOperations;
  let dependencies: BlockOperationsDependencies;
  let blocksStore: BlocksStore;
  let blockDidMutatedSpy: Mock<BlockDidMutated>;

  beforeEach(() => {
    vi.clearAllMocks();
    dependencies = createMockDependencies();

    // Setup blocks
    const blocks = [
      createMockBlock({ id: 'block-1', name: 'paragraph' }),
      createMockBlock({ id: 'block-2', name: 'paragraph' }),
      createMockBlock({ id: 'block-3', name: 'paragraph' }),
    ];
    blocksStore = createBlocksStore(blocks);

    // Setup repository
    repository = new BlockRepository();
    repository.initialize(blocksStore);

    // Setup factory
    factory = createMockBlockFactory();

    // Setup hierarchy
    hierarchy = new BlockHierarchy(repository, undefined, undefined, blocksStore);

    // Setup YjsSync
    yjsSync = createMockYjsSync();

    // Setup block mutation callback
    blockDidMutatedSpy = vi.fn(<Type extends BlockMutationType>(
      _mutationType: Type,
      block: Block,
      _detailData: unknown
    ) => block);

    // Create operations
    operations = new BlockOperations(
      dependencies,
      repository,
      factory,
      hierarchy,
      blockDidMutatedSpy,
      0
    );
    operations.setYjsSync(yjsSync);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('assertHierarchyInvariantInDev id index', () => {
    it('reports a store whose id index drifted from its array', () => {
      blocksStore.array.push(createMockBlock({ id: 'sneaked', name: 'paragraph' }));

      expect(() => {
        operations.assertHierarchyInvariantInDev('insert');
      }).toThrow(/BlockOperations\.insert:\n {2}- block sneaked is in the array 1 time\(s\) but indexed 0 time\(s\)/);
    });
  });

  describe('moveCurrentBlockUp/Down flat-indent group cohesion', () => {
    it('carries a flat-indented follower when moving the parent up (Notion Tab nesting)', () => {
      const above = createMockBlock({ id: 'above' });
      const parent = createMockBlock({ id: 'parent' });
      const follower = createMockBlock({ id: 'follower' });
      follower.holder.setAttribute('data-blok-depth', '1');

      const store = createBlocksStore([above, parent, follower]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const ops = new BlockOperations(dependencies, repo, factory, new BlockHierarchy(repo, undefined, undefined, store), blockDidMutatedSpy, 1);
      ops.setYjsSync(yjsSync);

      ops.moveCurrentBlockUp(store);

      expect(repo.blocks.map((block) => block.id)).toEqual(['parent', 'follower', 'above']);
    });

    it('carries a flat-indented follower when moving the parent down', () => {
      const parent = createMockBlock({ id: 'parent' });
      const follower = createMockBlock({ id: 'follower' });
      follower.holder.setAttribute('data-blok-depth', '1');
      const below = createMockBlock({ id: 'below' });

      const store = createBlocksStore([parent, follower, below]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const ops = new BlockOperations(dependencies, repo, factory, new BlockHierarchy(repo, undefined, undefined, store), blockDidMutatedSpy, 0);
      ops.setYjsSync(yjsSync);

      ops.moveCurrentBlockDown(store);

      expect(repo.blocks.map((block) => block.id)).toEqual(['below', 'parent', 'follower']);
    });
  });

  describe('moveCurrentBlockUp/Down stepping over a neighbour subtree (H14)', () => {
    it('moves a block DOWN over the whole subtree of the block below it', () => {
      // A has no followers; B owns the flat-indented child B1. Moving A down
      // must land it AFTER B1, not between B and B1.
      const a = createMockBlock({ id: 'a' });
      const b = createMockBlock({ id: 'b' });
      const b1 = createMockBlock({ id: 'b1' });
      b1.holder.setAttribute('data-blok-depth', '1');

      const store = createBlocksStore([a, b, b1]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const ops = new BlockOperations(dependencies, repo, factory, new BlockHierarchy(repo, undefined, undefined, store), blockDidMutatedSpy, 0);
      ops.setYjsSync(yjsSync);

      ops.moveCurrentBlockDown(store);

      expect(repo.blocks.map((block) => block.id)).toEqual(['b', 'b1', 'a']);
    });

    it('moves a block UP over the whole subtree of the block above it', () => {
      // B owns the flat-indented child B1; A sits below. Moving A up must land
      // it ABOVE B (the subtree root), not between B and B1.
      const b = createMockBlock({ id: 'b' });
      const b1 = createMockBlock({ id: 'b1' });
      b1.holder.setAttribute('data-blok-depth', '1');
      const a = createMockBlock({ id: 'a' });

      const store = createBlocksStore([b, b1, a]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const ops = new BlockOperations(dependencies, repo, factory, new BlockHierarchy(repo, undefined, undefined, store), blockDidMutatedSpy, 2);
      ops.setYjsSync(yjsSync);

      ops.moveCurrentBlockUp(store);

      expect(repo.blocks.map((block) => block.id)).toEqual(['a', 'b', 'b1']);
    });

    it('preserves the STRUCTURAL nesting of the subtree it steps over (down)', () => {
      // B owns the structural child B1 (parentId/contentIds, not flat depth).
      // Moving A down lifts B's whole subtree past A; B1 must stay nested under B,
      // not get flattened to the root by the per-block move auto-heal.
      const a = createMockBlock({ id: 'a' });
      const b = createMockBlock({ id: 'b', contentIds: ['b1'] });
      const b1 = createMockBlock({ id: 'b1', parentId: 'b' });

      const store = createBlocksStore([a, b, b1]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const ops = new BlockOperations(dependencies, repo, factory, new BlockHierarchy(repo, undefined, undefined, store), blockDidMutatedSpy, 0);
      ops.setYjsSync(yjsSync);

      ops.moveCurrentBlockDown(store);

      expect(repo.blocks.map((block) => block.id)).toEqual(['b', 'b1', 'a']);
      expect(b1.parentId).toBe('b');
      expect(b.contentIds).toEqual(['b1']);
    });

    it('preserves the STRUCTURAL nesting of the subtree it steps over (up)', () => {
      const b = createMockBlock({ id: 'b', contentIds: ['b1'] });
      const b1 = createMockBlock({ id: 'b1', parentId: 'b' });
      const a = createMockBlock({ id: 'a' });

      const store = createBlocksStore([b, b1, a]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const ops = new BlockOperations(dependencies, repo, factory, new BlockHierarchy(repo, undefined, undefined, store), blockDidMutatedSpy, 2);
      ops.setYjsSync(yjsSync);

      ops.moveCurrentBlockUp(store);

      expect(repo.blocks.map((block) => block.id)).toEqual(['a', 'b', 'b1']);
      expect(b1.parentId).toBe('b');
      expect(b.contentIds).toEqual(['b1']);
    });
  });

  describe('moveCurrentBlockUp/Down past a container whose children live in its holder', () => {
    /** a toggle `t` whose child `tc` holder sits inside t's holder, as rendered */
    const setup = (order: string[], currentIndex: number): {
      repo: BlockRepository;
      ops: BlockOperations;
      store: BlocksStore;
      blocks: Record<string, Block>;
    } => {
      const blocks: Record<string, Block> = {
        p: createMockBlock({ id: 'p' }),
        t: createMockBlock({ id: 't', name: 'toggle', contentIds: ['tc'] }),
        tc: createMockBlock({ id: 'tc', parentId: 't' }),
        b: createMockBlock({ id: 'b' }),
      };
      const store = createBlocksStore(order.map((id) => blocks[id]));

      blocks.t.holder.appendChild(blocks.tc.holder);

      const repo = new BlockRepository();

      repo.initialize(store);
      const ops = new BlockOperations(dependencies, repo, factory, new BlockHierarchy(repo, undefined, undefined, store), blockDidMutatedSpy, currentIndex);

      ops.setYjsSync(yjsSync);

      return { repo, ops, store, blocks };
    };

    it('moves a block down past the toggle without putting it inside the toggle', () => {
      const { repo, ops, store, blocks } = setup(['p', 't', 'tc', 'b'], 0);

      ops.moveCurrentBlockDown(store);

      expect(blocks.t.holder.contains(blocks.p.holder)).toBe(false);
      expect(repo.blocks.map((block) => block.id)).toEqual(['t', 'tc', 'p', 'b']);
    });

    it('moves the toggle up past a block without pulling that block inside it', () => {
      const { repo, ops, store, blocks } = setup(['p', 't', 'tc', 'b'], 1);

      ops.moveCurrentBlockUp(store);

      expect(blocks.t.holder.contains(blocks.p.holder)).toBe(false);
      expect(repo.blocks.map((block) => block.id)).toEqual(['t', 'tc', 'p', 'b']);
    });

    it('records the whole keyboard move as one move group', () => {
      const { ops, store } = setup(['p', 't', 'tc', 'b'], 0);

      ops.moveCurrentBlockDown(store);

      expect(dependencies.YjsManager.transactMoves).toHaveBeenCalledTimes(1);
    });
  });

  describe('moveCurrentBlock container boundary clamp (H15)', () => {
    it('does NOT move the last child of a callout past the container edge (down)', () => {
      const callout = createMockBlock({ id: 'callout', name: 'callout', contentIds: ['c1', 'c2'] });
      const c1 = createMockBlock({ id: 'c1', parentId: 'callout' });
      const c2 = createMockBlock({ id: 'c2', parentId: 'callout' });
      const after = createMockBlock({ id: 'after' });

      const store = createBlocksStore([callout, c1, c2, after]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const ops = new BlockOperations(dependencies, repo, factory, new BlockHierarchy(repo, undefined, undefined, store), blockDidMutatedSpy, 2);
      ops.setYjsSync(yjsSync);

      ops.moveCurrentBlockDown(store);

      expect(repo.blocks.map((block) => block.id)).toEqual(['callout', 'c1', 'c2', 'after']);
      expect(c2.parentId).toBe('callout');
      expect(dependencies.YjsManager.moveBlockTo).not.toHaveBeenCalled();
      expect(dependencies.I18n.t).toHaveBeenCalledWith('a11y.atBottom');
    });

    it('does NOT move the first child of a toggle above the container (up)', () => {
      const toggle = createMockBlock({ id: 'toggle', name: 'toggle', contentIds: ['c1', 'c2'] });
      const c1 = createMockBlock({ id: 'c1', parentId: 'toggle' });
      const c2 = createMockBlock({ id: 'c2', parentId: 'toggle' });

      const store = createBlocksStore([toggle, c1, c2]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const ops = new BlockOperations(dependencies, repo, factory, new BlockHierarchy(repo, undefined, undefined, store), blockDidMutatedSpy, 1);
      ops.setYjsSync(yjsSync);

      ops.moveCurrentBlockUp(store);

      expect(repo.blocks.map((block) => block.id)).toEqual(['toggle', 'c1', 'c2']);
      expect(c1.parentId).toBe('toggle');
      expect(dependencies.YjsManager.moveBlockTo).not.toHaveBeenCalled();
      expect(dependencies.I18n.t).toHaveBeenCalledWith('a11y.atTop');
    });

    it('reorders two children WITHIN a toggle container (down)', () => {
      const toggle = createMockBlock({ id: 'toggle', name: 'toggle', contentIds: ['c1', 'c2'] });
      const c1 = createMockBlock({ id: 'c1', parentId: 'toggle' });
      const c2 = createMockBlock({ id: 'c2', parentId: 'toggle' });

      const store = createBlocksStore([toggle, c1, c2]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const ops = new BlockOperations(dependencies, repo, factory, new BlockHierarchy(repo, undefined, undefined, store), blockDidMutatedSpy, 1);
      ops.setYjsSync(yjsSync);

      ops.moveCurrentBlockDown(store);

      expect(repo.blocks.map((block) => block.id)).toEqual(['toggle', 'c2', 'c1']);
      expect(c1.parentId).toBe('toggle');
      expect(c2.parentId).toBe('toggle');
    });

    it('carries a container and its children together when moving it down', () => {
      const toggle = createMockBlock({ id: 'toggle', name: 'toggle', contentIds: ['c1'] });
      const c1 = createMockBlock({ id: 'c1', parentId: 'toggle' });
      const after = createMockBlock({ id: 'after' });

      const store = createBlocksStore([toggle, c1, after]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const ops = new BlockOperations(dependencies, repo, factory, new BlockHierarchy(repo, undefined, undefined, store), blockDidMutatedSpy, 0);
      ops.setYjsSync(yjsSync);

      ops.moveCurrentBlockDown(store);

      expect(repo.blocks.map((block) => block.id)).toEqual(['after', 'toggle', 'c1']);
    });
  });

  describe('moveCurrentBlockUp/Down for a multi-block selection (H13)', () => {
    it('moves a contiguous selection down together as one group', () => {
      const x = createMockBlock({ id: 'x' });
      const a = createMockBlock({ id: 'a' });
      const b = createMockBlock({ id: 'b' });
      const y = createMockBlock({ id: 'y' });

      const store = createBlocksStore([x, a, b, y]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const ops = new BlockOperations(dependencies, repo, factory, new BlockHierarchy(repo, undefined, undefined, store), blockDidMutatedSpy, 1);
      ops.setYjsSync(yjsSync);

      ops.moveCurrentBlockDown(store, [a, b]);

      expect(repo.blocks.map((block) => block.id)).toEqual(['x', 'y', 'a', 'b']);
    });

    it('moves a contiguous selection up together as one group', () => {
      const x = createMockBlock({ id: 'x' });
      const a = createMockBlock({ id: 'a' });
      const b = createMockBlock({ id: 'b' });
      const y = createMockBlock({ id: 'y' });

      const store = createBlocksStore([x, a, b, y]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const ops = new BlockOperations(dependencies, repo, factory, new BlockHierarchy(repo, undefined, undefined, store), blockDidMutatedSpy, 1);
      ops.setYjsSync(yjsSync);

      ops.moveCurrentBlockUp(store, [a, b]);

      expect(repo.blocks.map((block) => block.id)).toEqual(['a', 'b', 'x', 'y']);
    });
  });

  describe('currentBlockIndexValue getter/setter', () => {
    it('returns the current block index', () => {
      expect(operations.currentBlockIndexValue).toBe(0);
    });

    it('sets the current block index', () => {
      operations.currentBlockIndexValue = 2;
      expect(operations.currentBlockIndexValue).toBe(2);
    });

    it('calls stopCapturing when index changes', () => {
      operations.currentBlockIndexValue = 1;
      expect(dependencies.YjsManager.stopCapturing).toHaveBeenCalledTimes(1);
      expect(operations.currentBlockIndexValue).toBe(1);
    });

    it('does not call stopCapturing when suppressStopCapturing is true', () => {
      const release = operations.holdStopCapturing();

      operations.currentBlockIndexValue = 1;
      expect(dependencies.YjsManager.stopCapturing).not.toHaveBeenCalled();
      release();
    });
  });

  describe('currentBlock getter', () => {
    it('returns the block at current index', () => {
      expect(operations.currentBlock?.id).toBe('block-1');
    });

    it('returns undefined when index is out of range', () => {
      operations.currentBlockIndexValue = 10;
      expect(operations.currentBlock).toBeUndefined();
    });
  });

  describe('nextBlock getter', () => {
    it('returns the next block when not at end', () => {
      expect(operations.nextBlock?.id).toBe('block-2');
    });

    it('returns null when at the last block', () => {
      operations.currentBlockIndexValue = 2;
      expect(operations.nextBlock).toBeNull();
    });

    it('returns null when blocks are empty', () => {
      const emptyRepo = new BlockRepository();
      emptyRepo.initialize(new Blocks(document.createElement('div')) as unknown as BlocksStore);
      const emptyOps = new BlockOperations(
        dependencies,
        emptyRepo,
        factory,
        hierarchy,
        blockDidMutatedSpy,
        -1
      );
      emptyOps.setYjsSync(yjsSync);

      expect(emptyOps.nextBlock).toBeNull();
    });
  });

  describe('previousBlock getter', () => {
    it('returns null when at the first block', () => {
      expect(operations.previousBlock).toBeNull();
    });

    it('returns the previous block when not at start', () => {
      operations.currentBlockIndexValue = 1;
      expect(operations.previousBlock?.id).toBe('block-1');
    });

    it('returns null when no blocks exist', () => {
      const emptyRepo = new BlockRepository();
      emptyRepo.initialize(new Blocks(document.createElement('div')) as unknown as BlocksStore);
      const emptyOps = new BlockOperations(
        dependencies,
        emptyRepo,
        factory,
        hierarchy,
        blockDidMutatedSpy,
        -1
      );
      emptyOps.setYjsSync(yjsSync);

      expect(emptyOps.previousBlock).toBeNull();
    });
  });

  describe('dev tree-order check', () => {
    it('logs its own failure and lets the operation finish', () => {
      Object.defineProperty(dependencies.YjsManager, 'isInMoveGroup', {
        get: () => {
          throw new Error('tree-order check broke');
        },
      });
      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      const newBlock = operations.insert({ tool: 'paragraph' }, blocksStore);

      expect(newBlock).toBeDefined();
      expect(errors.mock.calls.flat().map(String).join(' ')).toContain('tree-order check broke');
    });

    it('runs with no YjsManager at all', () => {
      const bare = new BlockOperations(
        { ...dependencies, YjsManager: undefined } as unknown as BlockOperationsDependencies,
        repository,
        factory,
        hierarchy,
        blockDidMutatedSpy,
        0
      );
      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      bare.assertHierarchyInvariantInDev('insert');

      expect(errors).not.toHaveBeenCalled();
    });
  });

  describe('insert', () => {
    it('inserts a new block using default tool', () => {
      const newBlock = operations.insert({}, blocksStore);

      expect(newBlock).toBeDefined();
      expect(dependencies.YjsManager.addBlockAt).toHaveBeenCalled();
    });

    it('inserts a block with specified tool', () => {
      const newBlock = operations.insert({ tool: 'paragraph' }, blocksStore);

      expect(newBlock).toBeDefined();
    });

    it('throws error when tool is not specified and no default tool', () => {
      dependencies.config.defaultBlock = undefined;

      expect(() => operations.insert({ tool: undefined }, blocksStore)).toThrow(
        'Could not insert Block. Tool name is not specified.'
      );
    });

    it('dispatches block-removed event when replacing', () => {
      operations.insert({ tool: 'paragraph', index: 0, replace: true }, blocksStore);

      expect(blockDidMutatedSpy).toHaveBeenCalledWith(
        BlockRemovedMutationType,
        expect.any(Object),
        { index: 0 }
      );
    });

    it('dispatches block-added event', () => {
      operations.insert({ tool: 'paragraph' }, blocksStore);

       
      const expectedDetail = expect.objectContaining({ index: expect.any(Number) });

      expect(blockDidMutatedSpy).toHaveBeenCalledWith(
        BlockAddedMutationType,
        expect.any(Object),
        expectedDetail
      );
      expect(blockDidMutatedSpy).toHaveBeenCalledTimes(1);
    });

    it('updates currentBlockIndex when needToFocus is true', () => {
      operations.insert({ tool: 'paragraph', needToFocus: true }, blocksStore);

      expect(operations.currentBlockIndexValue).toBe(1);
    });

    it('increments currentBlockIndex when inserting before current', () => {
      operations.currentBlockIndexValue = 2;
      operations.insert({ tool: 'paragraph', index: 1, needToFocus: false }, blocksStore);

      expect(operations.currentBlockIndexValue).toBe(3);
    });

    it('demotes restricted tools to paragraph when inserting inside a table cell', () => {
      // Create a table cell container in the DOM
      const tableCellContainer = document.createElement('div');
      tableCellContainer.setAttribute('data-blok-table-cell-blocks', '');
      document.body.appendChild(tableCellContainer);

      try {
        // Create a block and set up the store first (push appends holder to workingArea)
        const cellBlock = createMockBlock({ id: 'cell-block', name: 'paragraph' });
        blocksStore = createBlocksStore([cellBlock]);

        // Move the holder into the table cell container AFTER the store is created
        // (createBlocksStore's push() would otherwise move it to the workingArea)
        tableCellContainer.appendChild(cellBlock.holder);

        repository = new BlockRepository();
        repository.initialize(blocksStore);
        hierarchy = new BlockHierarchy(repository);
        operations = new BlockOperations(
          dependencies,
          repository,
          factory,
          hierarchy,
          blockDidMutatedSpy,
          0
        );
        operations.setYjsSync(yjsSync);

        // Insert a 'header' tool — should be demoted to 'paragraph'
        const newBlock = operations.insert({ tool: 'header' }, blocksStore);

        expect(newBlock).toBeDefined();
        expect(newBlock.name).toBe('paragraph');
      } finally {
        document.body.removeChild(tableCellContainer);
      }
    });

    it('allows non-restricted tools to insert inside a table cell', () => {
      // Create a table cell container in the DOM
      const tableCellContainer = document.createElement('div');
      tableCellContainer.setAttribute('data-blok-table-cell-blocks', '');
      document.body.appendChild(tableCellContainer);

      try {
        const cellBlock = createMockBlock({ id: 'cell-block', name: 'paragraph' });
        blocksStore = createBlocksStore([cellBlock]);
        // Move holder into the table cell container after createBlocksStore moves it to workingArea
        tableCellContainer.appendChild(cellBlock.holder);
        repository = new BlockRepository();
        repository.initialize(blocksStore);
        hierarchy = new BlockHierarchy(repository);
        operations = new BlockOperations(
          dependencies,
          repository,
          factory,
          hierarchy,
          blockDidMutatedSpy,
          0
        );
        operations.setYjsSync(yjsSync);

        // Insert a 'paragraph' tool — should remain paragraph (not restricted)
        const newBlock = operations.insert({ tool: 'paragraph' }, blocksStore);

        expect(newBlock).toBeDefined();
        expect(newBlock.name).toBe('paragraph');
      } finally {
        document.body.removeChild(tableCellContainer);
      }
    });

    it('does not demote restricted tools when inserting after a table block whose children are inside cells', () => {
      // Scenario: table block at index 0, child paragraph at index 1 inside a cell container.
      // Inserting a 'table' tool after the table (targetIndex = 0 + 1 = 1) should NOT demote,
      // because the new block is placed at the top level, not inside the table cell.
      const tableCellContainer = document.createElement('div');
      tableCellContainer.setAttribute('data-blok-table-cell-blocks', '');
      document.body.appendChild(tableCellContainer);

      try {
        const tableBlock = createMockBlock({ id: 'table-block', name: 'table', contentIds: ['cell-para'] });
        const cellParagraph = createMockBlock({ id: 'cell-para', name: 'paragraph', parentId: 'table-block' });

        blocksStore = createBlocksStore([tableBlock, cellParagraph]);

        // Move the child paragraph's holder into the table cell container
        // to simulate it being inside a table cell in the DOM
        tableCellContainer.appendChild(cellParagraph.holder);

        repository = new BlockRepository();
        repository.initialize(blocksStore);
        hierarchy = new BlockHierarchy(repository);

        // Register 'table' tool in the factory
        const tableAdapter = createMockBlockToolAdapter('table');
        (factory as unknown as { dependencies: { tools: ToolsCollection<BlockToolAdapter> } })
          .dependencies.tools.set('table', tableAdapter);

        operations = new BlockOperations(
          dependencies,
          repository,
          factory,
          hierarchy,
          blockDidMutatedSpy,
          0 // currentBlockIndex = 0 (the table block)
        );
        operations.setYjsSync(yjsSync);

        // Insert 'table' tool — targetIndex = 0 + 1 = 1.
        // The block at index 1 is the child paragraph inside a cell, but the
        // new block should be placed at the top level (after the table block).
        const newBlock = operations.insert({ tool: 'table' }, blocksStore);

        expect(newBlock).toBeDefined();
        expect(newBlock.name).toBe('table');
      } finally {
        document.body.removeChild(tableCellContainer);
      }
    });

    it('inherits the column parent when a non-replace insert lands after a block inside a column (duplicate-in-column)', () => {
      // column_list > column > paragraph. Duplicating the paragraph inserts a
      // copy at the paragraph's flat index + 1 with replace=false and no
      // follow-up reparent — the exact shape of a block-settings "Duplicate".
      // The copy must inherit the column as its parent, not strand at root.
      const columnList = createMockBlock({ id: 'cl1', name: 'column_list', contentIds: ['c1'] });
      const column = createMockBlock({ id: 'c1', name: 'column', parentId: 'cl1', contentIds: ['l1'] });
      const child = createMockBlock({ id: 'l1', name: 'paragraph', parentId: 'c1', data: { text: 'Original left' } });

      blocksStore = createBlocksStore([columnList, column, child]);
      repository = new BlockRepository();
      repository.initialize(blocksStore);
      hierarchy = new BlockHierarchy(repository);
      operations = new BlockOperations(
        dependencies,
        repository,
        factory,
        hierarchy,
        blockDidMutatedSpy,
        0
      );
      operations.setYjsSync(yjsSync);

      const childIndex = repository.getBlockIndex(child); // flat index of l1

      const copy = operations.insert(
        { tool: 'paragraph', data: { text: 'Original left' }, index: childIndex + 1, needToFocus: false },
        blocksStore
      );

      expect(copy.parentId).toBe('c1');
      expect(column.contentIds).toContain(copy.id);
    });

    it('allows restricted tools to insert outside table cells', () => {
      // Register 'header' tool in the factory so it can be composed
      const headerAdapter = createMockBlockToolAdapter('header');
      (factory as unknown as { dependencies: { tools: ToolsCollection<BlockToolAdapter> } })
        .dependencies.tools.set('header', headerAdapter);

      // No table cell container — blocks are in normal editor area
      const newBlock = operations.insert({ tool: 'header', index: 0 }, blocksStore);

      expect(newBlock).toBeDefined();
      expect(newBlock.name).toBe('header');
    });

    it('does not demote a restricted tool inserted at index 0 of a document whose LAST block is inside a table cell', () => {
      // Regression: index 0 has NO predecessor, but the guard asked the repository
      // for index -1 — which is the legacy "give me the LAST block" shorthand. The
      // last block of a document ending in a table is a cell child, so inserting a
      // header / table / column_list at the very TOP silently demoted it to a
      // paragraph. This is the model-level cause of a side-dropped table producing a
      // paragraph instead of a column_list.
      const tableCellContainer = document.createElement('div');

      tableCellContainer.setAttribute('data-blok-table-cell-blocks', '');
      document.body.appendChild(tableCellContainer);

      try {
        const topBlock = createMockBlock({ id: 'top', name: 'paragraph' });
        const tableBlock = createMockBlock({ id: 'table-block', name: 'table', contentIds: ['cell-para'] });
        const cellParagraph = createMockBlock({ id: 'cell-para', name: 'paragraph', parentId: 'table-block' });

        blocksStore = createBlocksStore([topBlock, tableBlock, cellParagraph]);

        // The document's LAST block lives inside a table cell in the DOM.
        tableCellContainer.appendChild(cellParagraph.holder);

        repository = new BlockRepository();
        repository.initialize(blocksStore);
        hierarchy = new BlockHierarchy(repository);

        const headerAdapter = createMockBlockToolAdapter('header');

        (factory as unknown as { dependencies: { tools: ToolsCollection<BlockToolAdapter> } })
          .dependencies.tools.set('header', headerAdapter);

        operations = new BlockOperations(
          dependencies,
          repository,
          factory,
          hierarchy,
          blockDidMutatedSpy,
          0
        );
        operations.setYjsSync(yjsSync);

        // Insert at the TOP of the document: nothing precedes index 0, so no table
        // cell context exists and the tool must survive intact.
        const newBlock = operations.insert({ tool: 'header', index: 0, needToFocus: false }, blocksStore);

        expect(newBlock.name).toBe('header');
      } finally {
        document.body.removeChild(tableCellContainer);
      }
    });
  });

  describe('insertDefaultBlockAtIndex', () => {
    it('inserts default block at specified index', () => {
      const block = operations.insertDefaultBlockAtIndex(1, false, false, blocksStore);

      expect(block).toBeDefined();
      expect(dependencies.YjsManager.addBlockAt).toHaveBeenCalled();
    });

    it('throws error when default tool is not defined', () => {
      dependencies.config.defaultBlock = undefined;

      expect(() => operations.insertDefaultBlockAtIndex(0, false, false, blocksStore)).toThrow(
        'Could not insert default Block. Default block tool is not defined in the configuration.'
      );
    });

    it('updates currentBlockIndex when needToFocus is true', () => {
      operations.insertDefaultBlockAtIndex(1, true, false, blocksStore);

      expect(operations.currentBlockIndexValue).toBe(1);
    });
  });

  describe('insertAtEnd', () => {
    it('inserts block at the end of blocks list', () => {
      operations.currentBlockIndexValue = 2;
      const block = operations.insertAtEnd(blocksStore);

      expect(block).toBeDefined();
      expect(repository.length).toBe(4);
    });

    /**
     * insertAtEnd means "append a block to the END OF THE DOCUMENT". Nested-block
     * tools keep their children at the TAIL of the same flat store, so the raw
     * predecessor of the append slot is a column child / table cell — and the
     * column-inheritance rescue in insert() then adopted the appended block INTO
     * the last column. The document-level "add a block below" gesture (bottom-zone
     * click, Caret.setToTheLastBlock) silently wrote inside the columns instead.
     */
    it('appends a TOP-LEVEL block when the flat tail is a column child', () => {
      const columnList = createMockBlock({ id: 'column_list', name: 'column_list', contentIds: ['column'] });
      const column = createMockBlock({ id: 'column', name: 'column', parentId: 'column_list', contentIds: ['column-child'] });
      const columnChild = createMockBlock({ id: 'column-child', name: 'paragraph', parentId: 'column' });

      blocksStore = createBlocksStore([columnList, column, columnChild]);
      repository = new BlockRepository();
      repository.initialize(blocksStore);
      hierarchy = new BlockHierarchy(repository);
      operations = new BlockOperations(
        dependencies,
        repository,
        factory,
        hierarchy,
        blockDidMutatedSpy,
        0
      );
      operations.setYjsSync(yjsSync);

      const block = operations.insertAtEnd(blocksStore);

      expect(block.parentId).toBeNull();
      expect(column.contentIds).toEqual(['column-child']);
    });
  });

  describe('removeBlock', () => {
    it('removes the specified block', async () => {
      const blockToRemove = repository.getBlockById('block-1');
      if (!blockToRemove) {
        throw new Error('Test setup failed: block-1 not found');
      }

      await operations.removeBlock(blockToRemove, false, false, blocksStore);

      expect(repository.blocks.length).toBe(2);
      expect(repository.getBlockById('block-1')).toBeUndefined();
    });

    it('throws error when block is not found', async () => {
      const unknownBlock = createMockBlock({ id: 'unknown' });

      await expect(operations.removeBlock(unknownBlock, false, false, blocksStore)).rejects.toThrow(
        "Can't find a Block to remove"
      );
    });

    it('dispatches block-removed event', async () => {
      const blockToRemove = repository.getBlockById('block-1');
      if (!blockToRemove) {
        throw new Error('Test setup failed: block-1 not found');
      }

      await operations.removeBlock(blockToRemove, false, false, blocksStore);

      expect(blockDidMutatedSpy).toHaveBeenCalledWith(
        BlockRemovedMutationType,
        blockToRemove,
        expect.any(Object)
      );
    });

    it('syncs to Yjs when skipYjsSync is false', async () => {
      const blockToRemove = repository.getBlockById('block-1');
      if (!blockToRemove) {
        throw new Error('Test setup failed: block-1 not found');
      }

      await operations.removeBlock(blockToRemove, false, false, blocksStore);

      expect(dependencies.YjsManager.removeBlock).toHaveBeenCalledWith('block-1');
    });

    it('does not sync to Yjs when skipYjsSync is true', async () => {
      const blockToRemove = repository.getBlockById('block-1');
      if (!blockToRemove) {
        throw new Error('Test setup failed: block-1 not found');
      }

      await operations.removeBlock(blockToRemove, false, true, blocksStore);

      expect(dependencies.YjsManager.removeBlock).not.toHaveBeenCalled();
    });

    it('decrements currentBlockIndex when removing block before current', async () => {
      operations.currentBlockIndexValue = 2;
      const blockToRemove = repository.getBlockById('block-1');
      if (!blockToRemove) {
        throw new Error('Test setup failed: block-1 not found');
      }

      await operations.removeBlock(blockToRemove, false, false, blocksStore);

      expect(operations.currentBlockIndexValue).toBe(1);
    });

    it('inserts default block when last block is removed and addLastBlock is true', async () => {
      const singleBlockStore = createBlocksStore([createMockBlock({ id: 'single' })]);
      repository.initialize(singleBlockStore);
      operations.currentBlockIndexValue = 0;

      const singleBlock = repository.getBlockById('single');
      if (!singleBlock) {
        throw new Error('Test setup failed: single block not found');
      }
      await operations.removeBlock(singleBlock, true, false, singleBlockStore);

      expect(repository.length).toBeGreaterThan(0);
    });

    /**
     * Notion parity: deleting a nested parent promotes its children EXACTLY one
     * level — to the removed block's own parent (the grandparent) — not to root.
     * Build A (toggle) -> B (toggle, child of A) -> C (paragraph, child of B).
     * Deleting B must leave C a child of A, not stranded at the document root.
     */
    it('promotes children of a nested parent to the grandparent (one level), not root', async () => {
      const a = createMockBlock({ id: 'a', name: 'toggle', contentIds: ['b'] });
      const b = createMockBlock({ id: 'b', name: 'toggle', parentId: 'a', contentIds: ['c'] });
      const c = createMockBlock({ id: 'c', name: 'paragraph', parentId: 'b' });

      const store = createBlocksStore([a, b, c]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const ops = new BlockOperations(dependencies, repo, factory, new BlockHierarchy(repo), blockDidMutatedSpy, 1);
      ops.setYjsSync(yjsSync);

      await ops.removeBlock(b, false, false, store);

      expect(c.parentId).toBe('a');
      expect(a.contentIds).toEqual(['c']);
      expect(repo.blocks.map((block) => block.id)).toEqual(['a', 'c']);
    });

    /**
     * Ordering + deeper nesting: A -> [B(child), C(child)]; C owns D. Deleting A
     * promotes B and C to root (A had no parent) preserving order, while D stays
     * nested under C (only DIRECT children move one level).
     */
    it('promotes only direct children one level and preserves order + sub-nesting', async () => {
      const a = createMockBlock({ id: 'a', name: 'toggle', contentIds: ['b', 'c'] });
      const b = createMockBlock({ id: 'b', name: 'paragraph', parentId: 'a' });
      const c = createMockBlock({ id: 'c', name: 'toggle', parentId: 'a', contentIds: ['d'] });
      const d = createMockBlock({ id: 'd', name: 'paragraph', parentId: 'c' });

      const store = createBlocksStore([a, b, c, d]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const ops = new BlockOperations(dependencies, repo, factory, new BlockHierarchy(repo), blockDidMutatedSpy, 0);
      ops.setYjsSync(yjsSync);

      await ops.removeBlock(a, false, false, store);

      expect(b.parentId).toBeNull();
      expect(c.parentId).toBeNull();
      expect(d.parentId).toBe('c');
      expect(c.contentIds).toEqual(['d']);
      expect(repo.blocks.map((block) => block.id)).toEqual(['b', 'c', 'd']);
    });

    /**
     * Regression: a self-managing container (table/database) nested inside a
     * toggle/callout/toggleable-header must NOT have its own cell/row children
     * DOM-lifted out when it is removed. The table tears down its own cell
     * subtree; lifting a cell block out before the table holder is removed
     * orphans the cell content at the toggle level (model parentId=null + a
     * stray holder) instead of letting it die with the table.
     *
     * The bug was an unbounded `closest('[data-blok-toggle-children]')` match:
     * a table cell block's holder has an ancestor toggle-children container
     * (the outer toggle), so the promote-lift fired on it even though its
     * IMMEDIATE container is the table cell, not the toggle body.
     */
    it('does not lift a nested table cell out when removing a table inside a toggle', async () => {
      const toggleBlock = createMockBlock({
        id: 'toggle-host',
        name: 'toggle',
        contentIds: ['table-host'],
      });
      const tableBlock = createMockBlock({
        id: 'table-host',
        name: 'table',
        parentId: 'toggle-host',
        contentIds: ['cell-para'],
      });
      const cellParagraph = createMockBlock({
        id: 'cell-para',
        name: 'paragraph',
        parentId: 'table-host',
      });

      const testStore = createBlocksStore([toggleBlock, tableBlock, cellParagraph]);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testHierarchy = new BlockHierarchy(testRepo);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        testHierarchy,
        blockDidMutatedSpy,
        0
      );
      testOps.setYjsSync(yjsSync);

      // Wire the DOM nesting AFTER the store is built (push() re-parents each
      // holder into its workingArea, which would otherwise flatten the tree):
      // toggle holder -> [data-blok-toggle-children] -> table holder ->
      // [data-blok-table-cell-blocks] -> cell paragraph holder.
      const toggleChildren = document.createElement('div');
      toggleChildren.setAttribute('data-blok-toggle-children', '');
      toggleBlock.holder.appendChild(toggleChildren);
      toggleChildren.appendChild(tableBlock.holder);

      const cellContainer = document.createElement('div');
      cellContainer.setAttribute('data-blok-table-cell-blocks', '');
      cellContainer.setAttribute('data-blok-nested-blocks', '');
      tableBlock.holder.appendChild(cellContainer);
      cellContainer.appendChild(cellParagraph.holder);

      document.body.appendChild(toggleBlock.holder);

      const tableToRemove = testRepo.getBlockById('table-host');
      if (!tableToRemove) {
        throw new Error('Test setup failed: table-host not found');
      }

      await testOps.removeBlock(tableToRemove, false, false, testStore);

      // The cell paragraph must stay nested in its table cell (so it dies with
      // the table), NOT lifted into the toggle body.
      expect(cellParagraph.holder.parentElement).toBe(cellContainer);
      expect(cellParagraph.holder.closest('[data-blok-toggle-children]')).toBeNull();

      document.body.removeChild(toggleBlock.holder);
    });

    /**
     * A `column` is pure layout — it only exists to host child blocks. Removing
     * its LAST child leaves an empty column with nothing to lay out, so the
     * column itself must be removed too (which, in the live editor, unwraps the
     * column_list when it collapses to a single column).
     */
    it('removes the parent column when its last child is removed', async () => {
      const columnList = createMockBlock({ id: 'cl1', name: 'column_list', contentIds: ['c1', 'c2'] });
      const column1 = createMockBlock({ id: 'c1', name: 'column', parentId: 'cl1', contentIds: ['p1'] });
      const para1 = createMockBlock({ id: 'p1', name: 'paragraph', parentId: 'c1', isEmpty: true });
      const column2 = createMockBlock({ id: 'c2', name: 'column', parentId: 'cl1', contentIds: ['p2'] });
      const para2 = createMockBlock({ id: 'p2', name: 'paragraph', parentId: 'c2' });

      const store = createBlocksStore([columnList, column1, para1, column2, para2]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const hier = new BlockHierarchy(repo);
      const ops = new BlockOperations(dependencies, repo, factory, hier, blockDidMutatedSpy, 0);
      ops.setYjsSync(yjsSync);

      const target = repo.getBlockById('p1');
      if (!target) {
        throw new Error('Test setup failed: p1 not found');
      }

      await ops.removeBlock(target, false, false, store);

      // The emptied child is gone AND its now-childless column is removed too.
      expect(repo.getBlockById('p1')).toBeUndefined();
      expect(repo.getBlockById('c1')).toBeUndefined();
      // The sibling column and the list survive (collapse-to-one unwrap is the
      // column's removed() hook, not exercised by the mock blocks here).
      expect(repo.getBlockById('c2')).toBeDefined();
      expect(columnList.contentIds).not.toContain('c1');
    });

    it('removes the emptied column from Yjs even when the caller skips Yjs for the named block', async () => {
      const columnList = createMockBlock({ id: 'cl1', name: 'column_list', contentIds: ['c1', 'c2'] });
      const column1 = createMockBlock({ id: 'c1', name: 'column', parentId: 'cl1', contentIds: ['p1'] });
      const para1 = createMockBlock({ id: 'p1', name: 'paragraph', parentId: 'c1' });
      const column2 = createMockBlock({ id: 'c2', name: 'column', parentId: 'cl1', contentIds: ['p2'] });
      const para2 = createMockBlock({ id: 'p2', name: 'paragraph', parentId: 'c2' });

      const store = createBlocksStore([columnList, column1, para1, column2, para2]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const hier = new BlockHierarchy(repo);
      const ops = new BlockOperations(dependencies, repo, factory, hier, blockDidMutatedSpy, 0);
      ops.setYjsSync(yjsSync);

      await ops.removeBlock(para1, false, true, store);

      expect(repo.getBlockById('c1')).toBeUndefined();
      expect(dependencies.YjsManager.removeBlock).toHaveBeenCalledWith('c1');
      expect(dependencies.YjsManager.removeBlock).not.toHaveBeenCalledWith('p1');
    });

    it('removes a columns wrapper\'s descendants from Yjs even when the caller skips Yjs for the wrapper', async () => {
      const columnList = createMockBlock({ id: 'cl1', name: 'column_list', contentIds: ['c1'] });
      const column1 = createMockBlock({ id: 'c1', name: 'column', parentId: 'cl1', contentIds: ['p1'] });
      const para1 = createMockBlock({ id: 'p1', name: 'paragraph', parentId: 'c1' });
      const tail = createMockBlock({ id: 'z', name: 'paragraph' });

      const store = createBlocksStore([columnList, column1, para1, tail]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const hier = new BlockHierarchy(repo);
      const ops = new BlockOperations(dependencies, repo, factory, hier, blockDidMutatedSpy, 0);
      ops.setYjsSync(yjsSync);

      await ops.removeBlock(columnList, false, true, store);

      expect(dependencies.YjsManager.removeBlock).toHaveBeenCalledWith('c1');
      expect(dependencies.YjsManager.removeBlock).toHaveBeenCalledWith('p1');
      expect(dependencies.YjsManager.removeBlock).not.toHaveBeenCalledWith('cl1');
    });

    it('deletes the whole subtree of a block whose tool declares deletesChildren', async () => {
      const tabs = createMockBlock({ id: 'tabs', name: 'tabs', contentIds: ['t1'], deletesChildren: true });
      const tab = createMockBlock({ id: 't1', name: 'tab', parentId: 'tabs', contentIds: ['p1'], deletesChildren: true, isLayout: true });
      const para = createMockBlock({ id: 'p1', name: 'paragraph', parentId: 't1' });
      const tail = createMockBlock({ id: 'z', name: 'paragraph' });

      const store = createBlocksStore([tabs, tab, para, tail]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const hier = new BlockHierarchy(repo);
      const ops = new BlockOperations(dependencies, repo, factory, hier, blockDidMutatedSpy, 0);
      ops.setYjsSync(yjsSync);

      await ops.removeBlock(tabs, false, false, store);

      expect(repo.getBlockById('t1')).toBeUndefined();
      expect(repo.getBlockById('p1')).toBeUndefined();
      expect(repo.blocks.map(block => block.id)).toEqual(['z']);
      expect(dependencies.YjsManager.removeBlock).toHaveBeenCalledWith('t1');
      expect(dependencies.YjsManager.removeBlock).toHaveBeenCalledWith('p1');
    });

    it('promotes a column-named block\'s children when its tool does not declare deletesChildren', async () => {
      const column = createMockBlock({ id: 'c1', name: 'column', contentIds: ['p1'], deletesChildren: false, isLayout: false });
      const para = createMockBlock({ id: 'p1', name: 'paragraph', parentId: 'c1' });

      const store = createBlocksStore([column, para]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const hier = new BlockHierarchy(repo);
      const ops = new BlockOperations(dependencies, repo, factory, hier, blockDidMutatedSpy, 0);
      ops.setYjsSync(yjsSync);

      await ops.removeBlock(column, false, false, store);

      expect(repo.getBlockById('p1')).toBeDefined();
      expect(para.parentId).toBeNull();
    });

    /**
     * A tab is layout AND deletes its children, yet it is a real content
     * container: it does not collapse when emptied. A toggle deleted inside it
     * hands its body to the tab, in the toggle's slot.
     */
    it('promotes a deleted toggle\'s children into a layout content container at the toggle\'s slot', async () => {
      const tab = createMockBlock({ id: 't1', name: 'tab', contentIds: ['a', 'toggle', 'b'], deletesChildren: true, isLayout: true });
      const before = createMockBlock({ id: 'a', name: 'paragraph', parentId: 't1' });
      const toggle = createMockBlock({ id: 'toggle', name: 'toggle', parentId: 't1', contentIds: ['x1', 'x2'] });
      const x1 = createMockBlock({ id: 'x1', name: 'paragraph', parentId: 'toggle' });
      const x2 = createMockBlock({ id: 'x2', name: 'paragraph', parentId: 'toggle' });
      const after = createMockBlock({ id: 'b', name: 'paragraph', parentId: 't1' });

      const store = createBlocksStore([tab, before, toggle, x1, x2, after]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const hier = new BlockHierarchy(repo);
      const ops = new BlockOperations(dependencies, repo, factory, hier, blockDidMutatedSpy, 0);
      ops.setYjsSync(yjsSync);

      await ops.removeBlock(toggle, false, false, store);

      expect(tab.contentIds).toEqual(['a', 'x1', 'x2', 'b']);
      expect(x1.parentId).toBe('t1');
      expect(x2.parentId).toBe('t1');
      expect(repo.getBlockById('t1')).toBeDefined();
    });

    it('keeps the parent column when a non-last child is removed', async () => {
      const columnList = createMockBlock({ id: 'cl1', name: 'column_list', contentIds: ['c1', 'c2'] });
      const column1 = createMockBlock({ id: 'c1', name: 'column', parentId: 'cl1', contentIds: ['p1', 'p1b'] });
      const para1 = createMockBlock({ id: 'p1', name: 'paragraph', parentId: 'c1', isEmpty: true });
      const para1b = createMockBlock({ id: 'p1b', name: 'paragraph', parentId: 'c1' });
      const column2 = createMockBlock({ id: 'c2', name: 'column', parentId: 'cl1', contentIds: ['p2'] });
      const para2 = createMockBlock({ id: 'p2', name: 'paragraph', parentId: 'c2' });

      const store = createBlocksStore([columnList, column1, para1, para1b, column2, para2]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const hier = new BlockHierarchy(repo);
      const ops = new BlockOperations(dependencies, repo, factory, hier, blockDidMutatedSpy, 0);
      ops.setYjsSync(yjsSync);

      const target = repo.getBlockById('p1');
      if (!target) {
        throw new Error('Test setup failed: p1 not found');
      }

      await ops.removeBlock(target, false, false, store);

      // The column still hosts its other child, so it must survive.
      expect(repo.getBlockById('p1')).toBeUndefined();
      expect(repo.getBlockById('c1')).toBeDefined();
      expect(repo.getBlockById('p1b')).toBeDefined();
    });

    /**
     * Regression: removing a CONTAINER block (callout/toggle/table/database)
     * whose parent is a pure-layout `column` must promote its children to ROOT,
     * not reparent them INTO the column. Reparenting into the column keeps the
     * column non-empty, so the collapse-when-childless check never fires and the
     * column_list never unwraps (7 failing e2e tests).
     */
    it('promotes a container\'s children to root (not into the column) when the container sits in a column', async () => {
      const columnList = createMockBlock({ id: 'cl1', name: 'column_list', contentIds: ['c1', 'c2'] });
      const column1 = createMockBlock({ id: 'c1', name: 'column', parentId: 'cl1', contentIds: ['callout'] });
      const callout = createMockBlock({ id: 'callout', name: 'callout', parentId: 'c1', contentIds: ['x1', 'x2'] });
      const x1 = createMockBlock({ id: 'x1', name: 'paragraph', parentId: 'callout' });
      const x2 = createMockBlock({ id: 'x2', name: 'paragraph', parentId: 'callout' });
      const column2 = createMockBlock({ id: 'c2', name: 'column', parentId: 'cl1', contentIds: ['p2'] });
      const para2 = createMockBlock({ id: 'p2', name: 'paragraph', parentId: 'c2' });

      const store = createBlocksStore([columnList, column1, callout, x1, x2, column2, para2]);
      const repo = new BlockRepository();
      repo.initialize(store);
      const hier = new BlockHierarchy(repo);
      const ops = new BlockOperations(dependencies, repo, factory, hier, blockDidMutatedSpy, 0);
      ops.setYjsSync(yjsSync);

      const target = repo.getBlockById('callout');
      if (!target) {
        throw new Error('Test setup failed: callout not found');
      }

      await ops.removeBlock(target, false, false, store);

      // Promoted children survive at ROOT, never parked in the column.
      expect(x1.parentId).toBeNull();
      expect(x2.parentId).toBeNull();
      expect(column1.contentIds).not.toContain('x1');
      expect(column1.contentIds).not.toContain('x2');
      // With no children left, the column (and hence its unwrap) can collapse.
      expect(column1.contentIds).toEqual([]);
    });
  });

  describe('update', () => {
    it('returns original block when no data or tunes provided', async () => {
      const block = repository.getBlockById('block-1');
      if (!block) {
        throw new Error('Test setup failed: block-1 not found');
      }

      const result = await operations.update(block, blocksStore);

      expect(result).toBe(block);
    });

    it('creates new block with updated data', async () => {
      const block = repository.getBlockById('block-1');
      if (!block) {
        throw new Error('Test setup failed: block-1 not found');
      }
      const newData = { text: 'Updated text' };

      const result = await operations.update(block, blocksStore, newData);

      expect(result).not.toBe(block);
      expect(dependencies.YjsManager.updateBlockData).toHaveBeenCalledWith('block-1', 'text', 'Updated text');
    });

    it('creates new block with updated tunes', async () => {
      const block = repository.getBlockById('block-1');
      if (!block) {
        throw new Error('Test setup failed: block-1 not found');
      }
      const newTunes = { alignment: 'center' };

      await operations.update(block, blocksStore, undefined, newTunes);

      expect(dependencies.YjsManager.updateBlockTune).toHaveBeenCalledWith('block-1', 'alignment', 'center');
    });

    it('dispatches block-changed event', async () => {
      const block = repository.getBlockById('block-1');
      if (!block) {
        throw new Error('Test setup failed: block-1 not found');
      }

      await operations.update(block, blocksStore, { text: 'New' });

      expect(blockDidMutatedSpy).toHaveBeenCalledWith(
        BlockChangedMutationType,
        expect.any(Object),
        expect.any(Object)
      );
    });

    /**
     * C2 regression. `api.blocks.update()` used to ALWAYS recompose the Block:
     * a brand-new Block (and therefore a brand-new tool instance) was rendered
     * and the old one destroyed. For an adapter-authored block that destroys the
     * mounted portal, so a host that calls update() per keystroke (renaming a
     * tab) ends up with a permanently empty holder. When the Tool can apply the
     * data itself, the Block must survive.
     */
    it('applies the update through the tool when the tool supports in-place setData', async () => {
      const setData = vi.fn().mockResolvedValue(true);
      const block = createMockBlock({
        id: 'V1StGXR8_A',
        name: 'paragraph',
        data: { title: 'old' },
        supportsInPlaceSetData: true,
        setData,
      });
      const store = createBlocksStore([block, ...blocksStore.array]);

      repository.initialize(store);

      const holderBefore = block.holder;
      const result = await operations.update(block, store, { title: 'new' });

      expect(setData).toHaveBeenCalledWith({ title: 'new' });
      expect(result).toBe(block);
      expect(repository.getBlockById('V1StGXR8_A')).toBe(block);
      expect(block.holder).toBe(holderBefore);
      expect(block.destroy).not.toHaveBeenCalled();
      expect(dependencies.YjsManager.updateBlockData).toHaveBeenCalledWith('V1StGXR8_A', 'title', 'new');
      expect(blockDidMutatedSpy).toHaveBeenCalledWith(
        BlockChangedMutationType,
        block,
        expect.any(Object)
      );
    });

    it('survives repeated in-place updates without ever recomposing', async () => {
      const setData = vi.fn().mockResolvedValue(true);
      const block = createMockBlock({
        id: 'V1StGXR8_B',
        name: 'paragraph',
        data: { title: '' },
        supportsInPlaceSetData: true,
        setData,
      });
      const store = createBlocksStore([block, ...blocksStore.array]);

      repository.initialize(store);

      for (const title of ['T', 'Ta', 'Tab']) {
        const result = await operations.update(block, store, { title });

        expect(result).toBe(block);
      }

      expect(setData).toHaveBeenCalledTimes(3);
      expect(repository.getBlockById('V1StGXR8_B')).toBe(block);
    });

    it('recomposes when the tool declines the in-place update', async () => {
      const setData = vi.fn().mockResolvedValue(false);
      const block = createMockBlock({
        id: 'V1StGXR8_C',
        name: 'paragraph',
        data: { text: 'old' },
        supportsInPlaceSetData: true,
        setData,
      });
      const store = createBlocksStore([block, ...blocksStore.array]);

      repository.initialize(store);

      const result = await operations.update(block, store, { text: 'new' });

      expect(setData).toHaveBeenCalled();
      expect(result).not.toBe(block);
      expect(repository.getBlockById('V1StGXR8_C')).toBe(result);
    });

    it('recomposes when tunes are updated even if the tool supports setData', async () => {
      const setData = vi.fn().mockResolvedValue(true);
      const block = createMockBlock({
        id: 'V1StGXR8_D',
        name: 'paragraph',
        data: { text: 'old' },
        supportsInPlaceSetData: true,
        setData,
      });
      const store = createBlocksStore([block, ...blocksStore.array]);

      repository.initialize(store);

      const result = await operations.update(block, store, undefined, { alignment: 'center' });

      expect(setData).not.toHaveBeenCalled();
      expect(result).not.toBe(block);
    });

    it('replaces block in blocksStore', async () => {
      // 'block-1' is not a valid nanoid, so use a block with a valid nanoid id
      // to verify that update() preserves the original id in the new block.
      const validNanoid = 'V1StGXR8_Z';
      const mockBlock = createMockBlock({ id: validNanoid, name: 'paragraph' });

      // Add to the shared blocksStore and reinitialize repository so operations can find it
      const newBlocksStore = createBlocksStore([
        mockBlock,
        ...blocksStore.array,
      ]);
      repository.initialize(newBlocksStore);

      const oldId = mockBlock.id;
      const newBlock = await operations.update(mockBlock, newBlocksStore, { text: 'New' });

      expect(newBlock.id).toBe(oldId);
      expect(repository.getBlockById(oldId)).toBe(newBlock);
    });

    /**
     * Layer 16 regression (wrong-block-dropped family).
     *
     * If `block` has been removed from the store between the caller obtaining
     * its reference and `update()` executing (e.g., a Yjs remote delete while
     * `await block.data` resolves), `getBlockIndex(block)` returns -1 and
     * `blocksStore.replace(-1, newBlock)` throws `Incorrect index`, aborting
     * the surrounding batch mid-flight and leaving the flat array inconsistent
     * with the DOM — the soil that grows wrong-block-dropped.
     *
     * Abort cleanly when the source is stale: return the original block and
     * fire no mutation or Yjs side effects.
     */
    it('aborts cleanly when source block is stale (not in store)', async () => {
      const staleBlock = createMockBlock({ id: 'stale-id', name: 'paragraph' });

      const result = await operations.update(staleBlock, blocksStore, { text: 'New' });

      expect(result).toBe(staleBlock);
      expect(blockDidMutatedSpy).not.toHaveBeenCalledWith(
        BlockChangedMutationType,
        expect.any(Object),
        expect.any(Object)
      );
      expect(dependencies.YjsManager.updateBlockData).not.toHaveBeenCalled();
      expect(dependencies.YjsManager.updateBlockTune).not.toHaveBeenCalled();
    });

    /**
     * Same Layer 16 guard for the in-place path: `await block.setData()` runs
     * TOOL code, so the block can be removed (remote delete, undo) while it
     * resolves. A block that is gone must emit no mutation and write nothing
     * to Yjs.
     */
    it('aborts cleanly when the block is removed while the tool applies the data', async () => {
      const block = createMockBlock({
        id: 'V1StGXR8_E',
        name: 'paragraph',
        data: { text: 'old' },
        supportsInPlaceSetData: true,
      });
      const store = createBlocksStore([block, ...blocksStore.array]);

      repository.initialize(store);

      // Resolves true, but the block is evicted from the store first — the
      // remote-delete-during-await shape.
      Object.defineProperty(block, 'setData', {
        value: vi.fn().mockImplementation(async () => {
          store.remove(0);
          repository.initialize(store);

          return Promise.resolve(true);
        }),
      });

      const result = await operations.update(block, store, { text: 'new' });

      expect(result).toBe(block);
      expect(blockDidMutatedSpy).not.toHaveBeenCalledWith(
        BlockChangedMutationType,
        expect.any(Object),
        expect.any(Object)
      );
      expect(dependencies.YjsManager.updateBlockData).not.toHaveBeenCalled();
    });
  });

  describe('replace', () => {
    it('replaces block with new tool', () => {
      const block = repository.getBlockById('block-1');
      if (!block) {
        throw new Error('Test setup failed: block-1 not found');
      }

      const newBlock = operations.replace(block, 'paragraph', { text: 'New' }, blocksStore);

      expect(newBlock).toBeDefined();
      // Mutates the type + data on the SAME Yjs entry (keeps the id) rather than
      // remove+add — a remove+add of the same id is misread as a no-op move and
      // breaks undo of conversions.
      expect(dependencies.YjsManager.replaceBlockContent).toHaveBeenCalledWith(block.id, 'paragraph', { text: 'New' });
      expect(dependencies.YjsManager.removeBlock).not.toHaveBeenCalled();
      expect(dependencies.YjsManager.addBlock).not.toHaveBeenCalled();
    });

    it('BUG 3: preserves the original block id across replace/turn-into (id-keyed refs survive)', () => {
      const block = repository.getBlockById('block-1');
      if (!block) {
        throw new Error('Test setup failed: block-1 not found');
      }

      const originalId = block.id;
      const newBlock = operations.replace(block, 'paragraph', { text: 'New' }, blocksStore);

      expect(newBlock.id).toBe(originalId);
    });

    /**
     * Layer 16 regression (wrong-block-dropped family).
     *
     * If `block` has been removed between the caller obtaining its reference
     * and `replace()` executing (e.g., Yjs remote delete while
     * `await block.save()` resolves during `convert()`), `getBlockIndex`
     * returns -1, then `YjsManager.replaceBlockContent(id, ...)` and
     * `insert({ index: -1, replace: true })` corrupt downstream state.
     *
     * Abort cleanly when the source is stale: return the original block and
     * fire no Yjs side effects.
     */
    it('aborts cleanly when source block is stale (not in store)', () => {
      const staleBlock = createMockBlock({ id: 'stale-id', name: 'paragraph' });

      const result = operations.replace(staleBlock, 'paragraph', { text: 'New' }, blocksStore);

      expect(result).toBe(staleBlock);
      expect(dependencies.YjsManager.replaceBlockContent).not.toHaveBeenCalled();
    });

    it('replaces block content atomically for a single undo entry', () => {
      const block = repository.getBlockById('block-1');
      if (!block) {
        throw new Error('Test setup failed: block-1 not found');
      }

      const newBlock = operations.replace(block, 'paragraph', { text: 'New' }, blocksStore);

      // The whole conversion is one Yjs call (which transacts internally), so it
      // undoes/redoes as a single step.
      expect(dependencies.YjsManager.replaceBlockContent).toHaveBeenCalledTimes(1);
      expect(newBlock).toBeDefined();
    });

    it('writes to Yjs only through replaceBlockContent (DOM insert is skipYjsSync)', () => {
      const block = repository.getBlockById('block-1');
      if (!block) {
        throw new Error('Test setup failed: block-1 not found');
      }

      const newBlock = operations.replace(block, 'paragraph', { text: 'New' }, blocksStore);

      // The DOM re-render uses skipYjsSync, so the atomic replaceBlockContent is
      // the ONLY Yjs write — no secondary updateBlockData/addBlock sync that
      // would split the conversion into extra undo entries.
      expect(dependencies.YjsManager.replaceBlockContent).toHaveBeenCalledTimes(1);
      expect(dependencies.YjsManager.updateBlockData).not.toHaveBeenCalled();
      expect(newBlock).toBeDefined();
    });

    it('keeps children nested under the converted block when replacing with any tool (structural turn-into)', () => {
      // Set up a toggle block with 2 child blocks
      const child1 = createMockBlock({ id: 'child-1', name: 'paragraph', parentId: 'toggle-1' });
      const child2 = createMockBlock({ id: 'child-2', name: 'paragraph', parentId: 'toggle-1' });
      const toggleBlock = createMockBlock({ id: 'toggle-1', name: 'toggle', contentIds: ['child-1', 'child-2'] });

      const testBlocks = [toggleBlock, child1, child2];
      const testStore = createBlocksStore(testBlocks);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testHierarchy = new BlockHierarchy(testRepo);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        testHierarchy,
        blockDidMutatedSpy,
        0
      );
      testOps.setYjsSync(yjsSync);

      // Replace the toggle with a plain paragraph — nesting is structural and
      // tool-agnostic, so the children stay nested under the converted block.
      const newBlock = testOps.replace(toggleBlock, 'paragraph', { text: '' }, testStore);

      expect(newBlock.contentIds).toEqual(['child-1', 'child-2']);
      expect(child1.parentId).toBe(newBlock.id);
      expect(child2.parentId).toBe(newBlock.id);
    });

    it('preserves children created during the replacement render lifecycle', () => {
      const sourceBlock = createMockBlock({ id: 'lifecycle-parent', name: 'paragraph' });
      const testStore = createBlocksStore([sourceBlock]);
      const testRepo = new BlockRepository();
      const lifecycleAdapter = createMockBlockToolAdapter('lifecycle-container');
      let lifecycleChild: Block | undefined;

      testRepo.initialize(testStore);

      const testHierarchy = new BlockHierarchy(testRepo, undefined, undefined, testStore);
      const lifecycleOperations = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        testHierarchy,
        blockDidMutatedSpy,
        0
      );

      lifecycleOperations.setYjsSync(yjsSync);

      class LifecycleContainerTool implements BlockTool {
        public render(): HTMLElement {
          return document.createElement('div');
        }

        public save(): BlockToolData {
          return {};
        }

        public rendered(): void {
          if (lifecycleChild !== undefined) {
            return;
          }

          lifecycleChild = lifecycleOperations.insertInsideParent(sourceBlock.id, 1, testStore);
        }
      }

      lifecycleAdapter.create = vi.fn(() => new LifecycleContainerTool());
      (factory as unknown as { dependencies: { tools: ToolsCollection<BlockToolAdapter> } })
        .dependencies.tools.set('lifecycle-container', lifecycleAdapter);

      const newBlock = lifecycleOperations.replace(
        sourceBlock,
        'lifecycle-container',
        {},
        testStore
      );

      if (lifecycleChild === undefined) {
        throw new Error('Test setup failed: replacement lifecycle did not insert a child');
      }

      expect(newBlock.contentIds).toContain(lifecycleChild.id);
      expect(lifecycleChild.parentId).toBe(newBlock.id);
      expect(validateHierarchy(projectRepositoryForInvariant(testRepo))).toEqual([]);
    });

    it('keeps a nested block\'s children nested under it after converting (structural)', () => {
      // outerToggle > innerToggle > grandchild. Converting innerToggle to a plain
      // paragraph keeps grandchild nested under the converted block, and the
      // converted block itself stays a child of outerToggle.
      const grandchild = createMockBlock({ id: 'grandchild', name: 'paragraph', parentId: 'inner' });
      const innerToggle = createMockBlock({ id: 'inner', name: 'toggle', parentId: 'outer', contentIds: ['grandchild'] });
      const outerToggle = createMockBlock({ id: 'outer', name: 'toggle', contentIds: ['inner'] });

      const testStore = createBlocksStore([outerToggle, innerToggle, grandchild]);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testHierarchy = new BlockHierarchy(testRepo, undefined, undefined, testStore);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        testHierarchy,
        blockDidMutatedSpy,
        0
      );
      testOps.setYjsSync(yjsSync);

      const newBlock = testOps.replace(innerToggle, 'paragraph', { text: '' }, testStore);

      // The converted block stays inside the surrounding container (outer).
      expect(newBlock.parentId).toBe('outer');
      // Grandchild stays nested under the converted block.
      expect(grandchild.parentId).toBe(newBlock.id);
      expect(newBlock.contentIds).toEqual(['grandchild']);
    });

    it('keeps children when replacing toggle with another hosting tool (toggle→toggle)', () => {
      const child1 = createMockBlock({ id: 'child-1', name: 'paragraph', parentId: 'toggle-1' });
      const toggleBlock = createMockBlock({ id: 'toggle-1', name: 'toggle', contentIds: ['child-1'] });

      const testStore = createBlocksStore([toggleBlock, child1]);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testHierarchy = new BlockHierarchy(testRepo);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        testHierarchy,
        blockDidMutatedSpy,
        0
      );
      testOps.setYjsSync(yjsSync);

      // Replace the toggle with another toggle (a hosting tool) — children stay
      const newBlock = testOps.replace(toggleBlock, 'toggle', { text: '' }, testStore);

      // Children should remain attached to the new toggle block
      expect(newBlock.contentIds).toHaveLength(1);
      expect(child1.parentId).toBe(newBlock.id);
    });

    it('keeps children nested when replacing toggle header with regular header', () => {
      // Register header tool in the factory
      const headerAdapter = createMockBlockToolAdapter('header');

      (factory as unknown as { dependencies: { tools: ToolsCollection<BlockToolAdapter> } })
        .dependencies.tools.set('header', headerAdapter);

      // Set up a toggle header block with 2 child blocks
      const child1 = createMockBlock({ id: 'child-1', name: 'paragraph', parentId: 'toggle-header-1' });
      const child2 = createMockBlock({ id: 'child-2', name: 'paragraph', parentId: 'toggle-header-1' });
      const toggleHeader = createMockBlock({
        id: 'toggle-header-1',
        name: 'header',
        contentIds: ['child-1', 'child-2'],
        data: { text: 'My heading', level: 2, isToggleable: true },
      });

      const testStore = createBlocksStore([toggleHeader, child1, child2]);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testHierarchy = new BlockHierarchy(testRepo);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        testHierarchy,
        blockDidMutatedSpy,
        0
      );
      testOps.setYjsSync(yjsSync);

      // Replace toggle header with a regular (non-toggleable) header — nesting is
      // structural, so the children stay nested under the converted header.
      const newBlock = testOps.replace(toggleHeader, 'header', { text: '', level: 2 }, testStore);

      expect(newBlock.contentIds).toEqual(['child-1', 'child-2']);
      expect(child1.parentId).toBe(newBlock.id);
      expect(child2.parentId).toBe(newBlock.id);
    });

    it('keeps children when replacing regular header with toggle header', () => {
      // Register header tool in the factory
      const headerAdapter = createMockBlockToolAdapter('header');

      (factory as unknown as { dependencies: { tools: ToolsCollection<BlockToolAdapter> } })
        .dependencies.tools.set('header', headerAdapter);

      // Set up a toggle header block with a child
      const child1 = createMockBlock({ id: 'child-1', name: 'paragraph', parentId: 'header-1' });
      const headerBlock = createMockBlock({
        id: 'header-1',
        name: 'header',
        contentIds: ['child-1'],
        data: { text: 'My heading', level: 2, isToggleable: true },
      });

      const testStore = createBlocksStore([headerBlock, child1]);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testHierarchy = new BlockHierarchy(testRepo);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        testHierarchy,
        blockDidMutatedSpy,
        0
      );
      testOps.setYjsSync(yjsSync);

      // Replace header with a toggle header — children should stay
      const newBlock = testOps.replace(headerBlock, 'header', { text: 'My heading', level: 2, isToggleable: true }, testStore);

      // Children should remain attached to the new toggle header
      expect(newBlock.contentIds).toHaveLength(1);
      expect(child1.parentId).toBe(newBlock.id);
    });

    /**
     * Angle 2 (callout paste-ejection family, gap after Layer 18).
     *
     * `replace()` used to mutate `newBlock.parentId` and `parentBlock.contentIds`
     * directly. The invariant still held, but the DOM side effects (mounting
     * the block's holder into the parent's toggle-children container, hiding
     * it when the parent is collapsed) were skipped. Result:
     * a block replaced inside a callout/toggle would render at the wrong DOM
     * position (sibling of the callout, not child of it) until the next full
     * render pass.
     *
     * These tests lock the DOM behaviour and the invariant together.
     */
    it('mounts the replaced child\'s holder into the container', () => {
      const container = createMockBlock({ id: 'callout-1', name: 'callout', contentIds: ['child-1'] });
      const childContainer = document.createElement('div');

      childContainer.setAttribute('data-blok-toggle-children', '');
      container.holder.appendChild(childContainer);

      const child = createMockBlock({ id: 'child-1', name: 'paragraph', parentId: 'callout-1' });

      childContainer.appendChild(child.holder);

      const testStore = createBlocksStore([container, child]);
      const testRepo = new BlockRepository();

      testRepo.initialize(testStore);
      const testHierarchy = new BlockHierarchy(testRepo, undefined, undefined, testStore);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        testHierarchy,
        blockDidMutatedSpy,
        1
      );

      testOps.setYjsSync(yjsSync);

      const newBlock = testOps.replace(child, 'paragraph', { text: 'converted' }, testStore);

      expect(newBlock.parentId).toBe('callout-1');
      expect(container.contentIds).toEqual([newBlock.id]);
      expect(newBlock.holder.parentElement).toBe(childContainer);
      expect(validateHierarchy(projectRepositoryForInvariant(testRepo))).toEqual([]);
    });

    it('routes reparentChildren through setBlockParent so DOM side effects run for surviving children', () => {
      const oldToggle = createMockBlock({ id: 'toggle-1', name: 'toggle', contentIds: ['child-1'] });
      const oldChildContainer = document.createElement('div');

      oldChildContainer.setAttribute('data-blok-toggle-children', '');
      oldToggle.holder.appendChild(oldChildContainer);

      const child = createMockBlock({ id: 'child-1', name: 'paragraph', parentId: 'toggle-1' });

      oldChildContainer.appendChild(child.holder);

      const testStore = createBlocksStore([oldToggle, child]);
      const testRepo = new BlockRepository();

      testRepo.initialize(testStore);
      const testHierarchy = new BlockHierarchy(testRepo);

      // Spy on setBlockParent — production code must call it for each surviving
      // child when reparenting from the old container to the new one.
      const setBlockParentSpy = vi.spyOn(testHierarchy, 'setBlockParent');

      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        testHierarchy,
        blockDidMutatedSpy,
        0
      );

      testOps.setYjsSync(yjsSync);

      const newToggle = testOps.replace(oldToggle, 'toggle', { text: '' }, testStore);

      // Production fix: reparentChildren must go through setBlockParent rather
      // than mutating childBlock.parentId directly.
      const childCalls = setBlockParentSpy.mock.calls.filter(([block]) => block === child);

      expect(childCalls.length).toBeGreaterThanOrEqual(1);
      expect(childCalls.at(-1)?.[1]).toBe(newToggle.id);
      expect(child.parentId).toBe(newToggle.id);
      expect(newToggle.contentIds).toContain('child-1');
      expect(validateHierarchy(projectRepositoryForInvariant(testRepo))).toEqual([]);
    });

    it('hides the replaced child when the container is collapsed', () => {
      const container = createMockBlock({ id: 'toggle-1', name: 'toggle', contentIds: ['child-1', 'child-2'] });
      const childContainer = document.createElement('div');

      childContainer.setAttribute('data-blok-toggle-children', '');
      container.holder.appendChild(childContainer);

      const childA = createMockBlock({ id: 'child-1', name: 'paragraph', parentId: 'toggle-1' });
      const childB = createMockBlock({ id: 'child-2', name: 'paragraph', parentId: 'toggle-1' });

      // Collapsed toggle: existing children are marked hidden in the DOM.
      childA.holder.classList.add('hidden');
      childB.holder.classList.add('hidden');
      childContainer.appendChild(childA.holder);
      childContainer.appendChild(childB.holder);

      const testStore = createBlocksStore([container, childA, childB]);
      const testRepo = new BlockRepository();

      testRepo.initialize(testStore);
      const testHierarchy = new BlockHierarchy(testRepo, undefined, undefined, testStore);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        testHierarchy,
        blockDidMutatedSpy,
        1
      );

      testOps.setYjsSync(yjsSync);

      const newChildA = testOps.replace(childA, 'paragraph', { text: 'converted' }, testStore);

      expect(newChildA.parentId).toBe('toggle-1');
      expect(newChildA.holder.classList.contains('hidden')).toBe(true);
      expect(validateHierarchy(projectRepositoryForInvariant(testRepo))).toEqual([]);
    });
  });

  describe('mergeBlocks', () => {
    /**
     * Layer 17 regression (wrong-block-dropped family).
     *
     * `mergeBlocks` awaits `blockToMerge.data` then `targetBlock.data`. During
     * those awaits, either block can be destroyed by a Yjs remote delete,
     * undo/redo, or a tool-conversion callback. The original code held closure
     * references and used them after the awaits, which drove:
     *   - `YjsManager.transact` + `updateBlockData(targetBlock.id, ...)` with a
     *     dead target id → merged data silently applied to nothing
     *   - `removeBlock(blockToMerge)` → throws `Can't find a Block to remove`
     *     inside a `void ... .then(...)` chain → unhandled rejection
     *   - `currentBlockIndexValue = getBlockIndex(targetBlock)` → -1 when
     *     targetBlock is gone, corrupting caret state
     *
     * Abort cleanly when either block is stale (not in store) — no Yjs side
     * effects, no block removal, no currentBlockIndex mutation.
     */
    it('aborts cleanly when targetBlock is stale (not in store)', async () => {
      const staleTarget = createMockBlock({
        id: 'stale-target',
        name: 'paragraph',
        mergeable: true,
        data: { text: 'target content' },
      });
      // Replace blocks store's block-2 with a fresh mergeable one carrying real data
      const freshSource = createMockBlock({
        id: 'block-2',
        name: 'paragraph',
        data: { text: 'source content' },
      });
      // Put it in the store by reinitializing with the same ids
      const testStore = createBlocksStore([
        createMockBlock({ id: 'block-1', name: 'paragraph' }),
        freshSource,
        createMockBlock({ id: 'block-3', name: 'paragraph' }),
      ]);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        new BlockHierarchy(testRepo),
        blockDidMutatedSpy,
        0
      );
      testOps.setYjsSync(yjsSync);

      await testOps.mergeBlocks(staleTarget, freshSource, testStore);

      expect(dependencies.YjsManager.transact).not.toHaveBeenCalled();
      expect(dependencies.YjsManager.updateBlockData).not.toHaveBeenCalled();
      expect(dependencies.YjsManager.removeBlock).not.toHaveBeenCalled();
    });

    it('aborts cleanly when blockToMerge is stale (not in store)', async () => {
      const freshTarget = createMockBlock({
        id: 'block-1',
        name: 'paragraph',
        mergeable: true,
        data: { text: 'target content' },
      });
      const staleSource = createMockBlock({
        id: 'stale-source',
        name: 'paragraph',
        data: { text: 'source content' },
      });
      const testStore = createBlocksStore([
        freshTarget,
        createMockBlock({ id: 'block-2', name: 'paragraph' }),
        createMockBlock({ id: 'block-3', name: 'paragraph' }),
      ]);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        new BlockHierarchy(testRepo),
        blockDidMutatedSpy,
        0
      );
      testOps.setYjsSync(yjsSync);

      await testOps.mergeBlocks(freshTarget, staleSource, testStore);

      expect(dependencies.YjsManager.transact).not.toHaveBeenCalled();
      expect(dependencies.YjsManager.updateBlockData).not.toHaveBeenCalled();
      expect(dependencies.YjsManager.removeBlock).not.toHaveBeenCalled();
    });

    /**
     * Defense-in-depth against the "Enter-then-Backspace-inside-a-nested-container"
     * bug family. Blocks live in logical containers identified by `parentId`
     * (table cells, toggles, callouts, headers-as-toggles, database rows). A
     * cross-parent merge silently mangles the hierarchy: the source block's
     * data ends up appended to a target in a different container, and the
     * source is then deleted — losing content and breaking invariants.
     *
     * Any future keyboardNavigation/caret bug that forgets a boundary check
     * must fail safe at this layer instead of corrupting data.
     */
    it('refuses to merge blocks with different parentId (cross-container guard)', async () => {
      const targetInCellA = createMockBlock({
        id: 'target-in-cell-a',
        name: 'paragraph',
        mergeable: true,
        parentId: 'cell-a',
        data: { text: 'A' },
      });
      const sourceInCellB = createMockBlock({
        id: 'source-in-cell-b',
        name: 'paragraph',
        mergeable: true,
        parentId: 'cell-b',
        data: { text: 'B' },
      });
      const testStore = createBlocksStore([targetInCellA, sourceInCellB]);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        new BlockHierarchy(testRepo),
        blockDidMutatedSpy,
        0
      );
      testOps.setYjsSync(yjsSync);

      await testOps.mergeBlocks(targetInCellA, sourceInCellB, testStore);

      expect(dependencies.YjsManager.transact).not.toHaveBeenCalled();
      expect(dependencies.YjsManager.updateBlockData).not.toHaveBeenCalled();
      expect(dependencies.YjsManager.removeBlock).not.toHaveBeenCalled();
    });

    it('refuses to merge a nested child block into a root-level block', async () => {
      const rootTarget = createMockBlock({
        id: 'root-target',
        name: 'paragraph',
        mergeable: true,
        parentId: null,
        data: { text: 'root' },
      });
      const nestedSource = createMockBlock({
        id: 'nested-source',
        name: 'paragraph',
        mergeable: true,
        parentId: 'toggle-1',
        data: { text: 'child' },
      });
      const testStore = createBlocksStore([rootTarget, nestedSource]);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        new BlockHierarchy(testRepo),
        blockDidMutatedSpy,
        0
      );
      testOps.setYjsSync(yjsSync);

      await testOps.mergeBlocks(rootTarget, nestedSource, testStore);

      expect(dependencies.YjsManager.transact).not.toHaveBeenCalled();
    });

    it('merges across parents when the caller asks for it', async () => {
      const nestedTarget = createMockBlock({
        id: 'nested-target',
        name: 'paragraph',
        mergeable: true,
        parentId: 'column-2',
        data: { text: 'text' },
      });
      const calloutSource = createMockBlock({
        id: 'callout-source',
        name: 'paragraph',
        mergeable: true,
        parentId: 'callout-1',
        data: { text: 'tail' },
      });
      const testStore = createBlocksStore([nestedTarget, calloutSource]);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        new BlockHierarchy(testRepo),
        blockDidMutatedSpy,
        0
      );
      testOps.setYjsSync(yjsSync);

      await testOps.mergeBlocks(nestedTarget, calloutSource, testStore, { acrossParents: true });

      expect(dependencies.YjsManager.removeBlock).toHaveBeenCalledWith('callout-source');
      expect(dependencies.YjsManager.transact).toHaveBeenCalled();
    });

    /**
     * End-to-end hierarchy-invariant lock for the "Enter-then-Backspace-inside-
     * a-nested-container" bug family. The scenario:
     *
     *   1. A callout (parent) hosts two sibling paragraphs via contentIds.
     *   2. The user presses Backspace at the start of the second child; this
     *      calls `mergeBlocks(firstChild, secondChild)`.
     *   3. After the merge, the parent's contentIds must lose the source id
     *      and the survivor must still belong to the same parent — i.e. the
     *      `validateHierarchy` invariant must hold.
     *
     * A future bug that either (a) forgets the parentId guard or (b) forgets
     * to update contentIds during removal would produce a violation reported
     * by `validateHierarchy`, failing this test before the bug ships.
     */
    it('preserves hierarchy invariant after a within-container merge', async () => {
      const container = createMockBlock({
        id: 'callout-1',
        name: 'callout',
        contentIds: ['child-1', 'child-2'],
      });
      const childContainer = document.createElement('div');
      childContainer.setAttribute('data-blok-toggle-children', '');
      container.holder.appendChild(childContainer);

      const firstChild = createMockBlock({
        id: 'child-1',
        name: 'paragraph',
        mergeable: true,
        parentId: 'callout-1',
        data: { text: 'First' },
      });
      (firstChild.mergeWith as Mock).mockResolvedValue(undefined);
      childContainer.appendChild(firstChild.holder);

      const secondChild = createMockBlock({
        id: 'child-2',
        name: 'paragraph',
        mergeable: true,
        parentId: 'callout-1',
        data: { text: 'Second' },
      });
      childContainer.appendChild(secondChild.holder);

      const testStore = createBlocksStore([container, firstChild, secondChild]);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        new BlockHierarchy(testRepo),
        blockDidMutatedSpy,
        1
      );
      testOps.setYjsSync(yjsSync);

      // Baseline: the constructed hierarchy is valid before we touch it.
      expect(validateHierarchy(projectRepositoryForInvariant(testRepo))).toEqual([]);

      await testOps.mergeBlocks(firstChild, secondChild, testStore);

      // Post-merge invariant: no orphaned children, no dangling contentIds.
      expect(validateHierarchy(projectRepositoryForInvariant(testRepo))).toEqual([]);

      // The source child left the parent's contentIds; the survivor stayed.
      expect(container.contentIds).toEqual(['child-1']);
      expect(firstChild.parentId).toBe('callout-1');
    });

    /**
     * Cross-container defense lock. A mis-targeted merge across container
     * boundaries must abort AND leave the hierarchy untouched. Combined with
     * the positive test above, these two cases pin every observable side
     * effect of the guard.
     */
    it('leaves hierarchy invariant intact when a cross-container merge is refused', async () => {
      const leftContainer = createMockBlock({
        id: 'cell-a',
        name: 'paragraph',
        contentIds: ['child-a'],
      });
      const childA = createMockBlock({
        id: 'child-a',
        name: 'paragraph',
        mergeable: true,
        parentId: 'cell-a',
        data: { text: 'A' },
      });
      const rightContainer = createMockBlock({
        id: 'cell-b',
        name: 'paragraph',
        contentIds: ['child-b'],
      });
      const childB = createMockBlock({
        id: 'child-b',
        name: 'paragraph',
        mergeable: true,
        parentId: 'cell-b',
        data: { text: 'B' },
      });

      const testStore = createBlocksStore([leftContainer, childA, rightContainer, childB]);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        new BlockHierarchy(testRepo),
        blockDidMutatedSpy,
        1
      );
      testOps.setYjsSync(yjsSync);

      expect(validateHierarchy(projectRepositoryForInvariant(testRepo))).toEqual([]);

      await testOps.mergeBlocks(childA, childB, testStore);

      // Nothing merged, nothing moved, hierarchy still valid.
      expect(validateHierarchy(projectRepositoryForInvariant(testRepo))).toEqual([]);
      expect(leftContainer.contentIds).toEqual(['child-a']);
      expect(rightContainer.contentIds).toEqual(['child-b']);
      expect(dependencies.YjsManager.transact).not.toHaveBeenCalled();
    });

    /**
     * Data-loss regression (Notion parity bug #1): Backspace-merging a block that
     * owns Tab-indented children must NOT drop those children.
     *
     * The scenario: a survivor paragraph A and a paragraph B are root siblings; B
     * has its own nested child C (parentId=B). Pressing Backspace at the start of B
     * merges B into A. Before the fix, `mergeBlocks` copied only B's text into A and
     * then `removeBlock(B)` → `promoteChildrenToRoot` re-parented C to ROOT
     * (parentId=null), silently severing C from the merged content. Notion re-parents
     * the merged block's children onto the survivor.
     *
     * After the fix, C must belong to A (A.contentIds includes C, C.parentId === A),
     * and the hierarchy invariant must hold.
     */
    it('re-parents the merged block\'s nested children onto the survivor (no data loss)', async () => {
      const survivor = createMockBlock({
        id: 'survivor',
        name: 'paragraph',
        mergeable: true,
        data: { text: 'A' },
      });
      (survivor.mergeWith as Mock).mockResolvedValue(undefined);
      const merged = createMockBlock({
        id: 'merged',
        name: 'paragraph',
        mergeable: true,
        contentIds: ['kid'],
        data: { text: 'B' },
      });
      const kid = createMockBlock({
        id: 'kid',
        name: 'paragraph',
        parentId: 'merged',
        data: { text: 'C' },
      });

      const testStore = createBlocksStore([survivor, merged, kid]);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testHierarchy = new BlockHierarchy(testRepo);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        testHierarchy,
        blockDidMutatedSpy,
        1
      );
      testOps.setYjsSync(yjsSync);
      testOps.setParentWriter((block, parentId) => testHierarchy.setBlockParent(block, parentId));

      // Baseline: the constructed hierarchy is valid before we touch it.
      expect(validateHierarchy(projectRepositoryForInvariant(testRepo))).toEqual([]);

      await testOps.mergeBlocks(survivor, merged, testStore);

      // The merged block's child survived and now belongs to the survivor —
      // NOT promoted to root (parentId=null), which would be data loss.
      expect(kid.parentId).toBe('survivor');
      expect(survivor.contentIds).toContain('kid');
      // No orphans, no dangling contentIds.
      expect(validateHierarchy(projectRepositoryForInvariant(testRepo))).toEqual([]);
    });

    it('re-homes the merged block\'s children through the Yjs-writing reparent, in the merge\'s transaction', async () => {
      const survivor = createMockBlock({ id: 'survivor', name: 'paragraph', mergeable: true, data: { text: 'A' } });
      (survivor.mergeWith as Mock).mockResolvedValue(undefined);
      const merged = createMockBlock({ id: 'merged', name: 'paragraph', mergeable: true, contentIds: ['kid'], data: { text: 'B' } });
      const kid = createMockBlock({ id: 'kid', name: 'paragraph', parentId: 'merged', data: { text: 'C' } });

      const testStore = createBlocksStore([survivor, merged, kid]);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testHierarchy = new BlockHierarchy(testRepo);
      const testOps = new BlockOperations(dependencies, testRepo, factory, testHierarchy, blockDidMutatedSpy, 1);
      testOps.setYjsSync(yjsSync);

      const state = { depth: 0 };
      const reparents: Array<{ id: string; parentId: string | null; depth: number }> = [];

      vi.mocked(dependencies.YjsManager.transact).mockImplementation((fn: () => void) => {
        state.depth++;
        try {
          fn();
        } finally {
          state.depth--;
        }
      });
      testOps.setParentWriter((block, parentId) => {
        reparents.push({ id: block.id, parentId, depth: state.depth });
        testHierarchy.setBlockParent(block, parentId);
      });

      await testOps.mergeBlocks(survivor, merged, testStore);

      expect(reparents).toEqual([{ id: 'kid', parentId: 'survivor', depth: 1 }]);
      expect(dependencies.YjsManager.transact).toHaveBeenCalledTimes(1);
    });

    it('still merges blocks that share the same parentId (within-container merge)', async () => {
      const targetInCell = createMockBlock({
        id: 'target-same-cell',
        name: 'paragraph',
        mergeable: true,
        parentId: 'cell-1',
        data: { text: 'first' },
      });
      // The tool's merge decides the merged data; the block's next read sees it.
      (targetInCell.mergeWith as Mock).mockImplementation((data: { text: string }) => {
        Object.assign(targetInCell, { data: Promise.resolve({ text: `first${data.text}` }) });

        return Promise.resolve();
      });
      const sourceInCell = createMockBlock({
        id: 'source-same-cell',
        name: 'paragraph',
        mergeable: true,
        parentId: 'cell-1',
        data: { text: 'second' },
      });
      const testStore = createBlocksStore([targetInCell, sourceInCell]);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        new BlockHierarchy(testRepo),
        blockDidMutatedSpy,
        0
      );
      testOps.setYjsSync(yjsSync);

      await testOps.mergeBlocks(targetInCell, sourceInCell, testStore);

      expect(dependencies.YjsManager.transact).toHaveBeenCalled();
      // The target's merged data, not the source's, goes to Yjs
      expect(dependencies.YjsManager.updateBlockData).toHaveBeenCalledWith(
        'target-same-cell',
        'text',
        'firstsecond'
      );
      // Source block is removed from Yjs as part of the same transaction
      expect(dependencies.YjsManager.removeBlock).toHaveBeenCalledWith('source-same-cell');
      // Target block receives the merge at the DOM/tool layer
      expect(targetInCell.mergeWith).toHaveBeenCalledWith({ text: 'second' });
    });
  });

  describe('move', () => {
    it('moves block to new index', () => {
      operations.move(2, 0, false, blocksStore);

      expect(repository.blocks[0].id).toBe('block-2');
    });

    it('does nothing when indices are NaN', () => {
      const initialLength = repository.length;

      operations.move(NaN, NaN, false, blocksStore);

      expect(repository.length).toBe(initialLength);
    });

    it('does nothing when indices are out of range', () => {
      const initialLength = repository.length;

      operations.move(100, 0, false, blocksStore);

      expect(repository.length).toBe(initialLength);
    });

    it('updates currentBlockIndex to toIndex', () => {
      operations.currentBlockIndexValue = 0;
      operations.move(2, 0, false, blocksStore);

      expect(operations.currentBlockIndexValue).toBe(2);
    });

    it('suppresses stopCapturing during move', () => {
      operations.currentBlockIndexValue = 0;
      operations.move(1, 0, false, blocksStore);

      expect(dependencies.YjsManager.stopCapturing).not.toHaveBeenCalled();
    });

    it('syncs move to Yjs', () => {
      operations.currentBlockIndexValue = 0;
      operations.move(1, 0, false, blocksStore);

      expect(dependencies.YjsManager.moveBlockTo).toHaveBeenCalled();
      expect(repository.blocks[0].id).toBe('block-2');
    });

    it('dispatches block-moved event', () => {
      operations.currentBlockIndexValue = 0;
      operations.move(1, 0, false, blocksStore);

      expect(blockDidMutatedSpy).toHaveBeenCalledWith(
        BlockMovedMutationType,
        expect.any(Object),
        expect.objectContaining({
          fromIndex: 0,
          toIndex: 1,
        })
      );
    });

    /**
     * Defense-in-depth for the "callout/table/toggle ejection" bug family.
     *
     * `move()` is a flat-array reorder. Without an auto-heal, moving a block
     * across container boundaries (drag from one cell into another, keyboard
     * moveUp/Down past a callout boundary) leaves `parentId` stale: the block
     * sits visually inside the new container but still claims the old one,
     * which silently corrupts `validateHierarchy`. Locking these tests here
     * prevents any future regression in the move pipeline from re-introducing
     * the same family of bugs the cross-parent merge guard already blocks.
     */
    it('auto-reparents a moved block when it crosses container boundaries', () => {
      const containerA = createMockBlock({ id: 'cell-a', name: 'callout', contentIds: ['child-a'] });
      const childA = createMockBlock({ id: 'child-a', parentId: 'cell-a' });
      const containerB = createMockBlock({ id: 'cell-b', name: 'callout', contentIds: ['child-b'] });
      const childB = createMockBlock({ id: 'child-b', parentId: 'cell-b' });

      const testStore = createBlocksStore([containerA, childA, containerB, childB]);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testHierarchy = new BlockHierarchy(testRepo, undefined, undefined, testStore);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        testHierarchy,
        blockDidMutatedSpy,
        0
      );
      testOps.setYjsSync(yjsSync);

      // Sanity: initial hierarchy is clean
      expect(validateHierarchy(projectRepositoryForInvariant(testRepo))).toEqual([]);

      // Move child-a (index 1) into the slot occupied by child-b (index 3)
      testOps.move(3, 1, false, testStore);

      // child-a's parentId must follow the new flat-array neighborhood
      expect(childA.parentId).toBe('cell-b');
      // cell-a should no longer claim child-a
      expect(containerA.contentIds).not.toContain('child-a');
      // cell-b should now claim child-a
      expect(containerB.contentIds).toContain('child-a');
      // Hierarchy invariant must hold after the auto-heal
      expect(validateHierarchy(projectRepositoryForInvariant(testRepo))).toEqual([]);
    });

    it('does not reparent when the move stays inside the same container', () => {
      const container = createMockBlock({ id: 'cell-1', name: 'callout', contentIds: ['child-1', 'child-2'] });
      const child1 = createMockBlock({ id: 'child-1', parentId: 'cell-1' });
      const child2 = createMockBlock({ id: 'child-2', parentId: 'cell-1' });

      const testStore = createBlocksStore([container, child1, child2]);
      const testRepo = new BlockRepository();
      testRepo.initialize(testStore);
      const testHierarchy = new BlockHierarchy(testRepo, undefined, undefined, testStore);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        testHierarchy,
        blockDidMutatedSpy,
        0
      );
      testOps.setYjsSync(yjsSync);

      testOps.move(2, 1, false, testStore);

      expect(child1.parentId).toBe('cell-1');
      expect(child2.parentId).toBe('cell-1');
      expect(container.contentIds).toEqual(expect.arrayContaining(['child-1', 'child-2']));
      expect(validateHierarchy(projectRepositoryForInvariant(testRepo))).toEqual([]);
    });
  });

  describe('split', () => {
    it('throws error when no current block', () => {
      operations.currentBlockIndexValue = -1;

      expect(() => operations.split(blocksStore)).toThrow('Cannot split: no current block');
    });

    it('extracts fragment from caret position', () => {
      const fragment = document.createDocumentFragment();
      fragment.appendChild(document.createTextNode('split content'));

      (dependencies.Caret.extractFragmentFromCaretPosition as ReturnType<typeof vi.fn>).mockReturnValue(fragment);

      operations.currentBlockIndexValue = 0;
      const newBlock = operations.split(blocksStore);

      expect(dependencies.Caret.extractFragmentFromCaretPosition).toHaveBeenCalled();
      expect(newBlock).toBeDefined();
    });

    it('uses atomic Yjs transaction', () => {
      operations.currentBlockIndexValue = 0;
      const fragment = document.createDocumentFragment();

      (dependencies.Caret.extractFragmentFromCaretPosition as ReturnType<typeof vi.fn>).mockReturnValue(fragment);

      const newBlock = operations.split(blocksStore);

      expect(dependencies.YjsManager.transact).toHaveBeenCalled();
      expect(newBlock).toBeDefined();
    });

    it('inserts new block with skipYjsSync', () => {
      operations.currentBlockIndexValue = 0;
      const fragment = document.createDocumentFragment();

      (dependencies.Caret.extractFragmentFromCaretPosition as ReturnType<typeof vi.fn>).mockReturnValue(fragment);

      const newBlock = operations.split(blocksStore);

      expect(yjsSync.withAtomicOperation).toHaveBeenCalled();
      expect(newBlock).toBeDefined();
    });

    it('defers currentBlockIndex update so blockDidMutated sees original block as current', () => {
      operations.currentBlockIndexValue = 1; // block-2

      const fragment = document.createDocumentFragment();
      fragment.appendChild(document.createTextNode('split content'));
      (dependencies.Caret.extractFragmentFromCaretPosition as ReturnType<typeof vi.fn>).mockReturnValue(fragment);

      // Capture currentBlockIndexValue at the moment BlockAddedMutationType fires
      let indexDuringMutation: number | undefined;

      blockDidMutatedSpy.mockImplementation(<Type extends BlockMutationType>(
        mutationType: Type,
        block: Block,
        _detailData: unknown
      ) => {
        if (mutationType === BlockAddedMutationType) {
          indexDuringMutation = operations.currentBlockIndexValue;
        }

        return block;
      });

      operations.split(blocksStore);

      // During mutation, currentBlockIndex should still point at the ORIGINAL block (index 1)
      expect(indexDuringMutation).toBe(1);
      // After split completes, currentBlockIndex should point at the NEW block (index 2)
      expect(operations.currentBlockIndexValue).toBe(2);
    });

    it('writes the tail to Yjs as the split block\'s next sibling under its parent', () => {
      // Setup parent-child relationship: block-2 is a child of block-1
      const childBlock = repository.getBlockById('block-2');
      if (!childBlock) {
        throw new Error('Test setup failed: block-2 not found');
      }

      hierarchy.setBlockParent(childBlock, 'block-1');

      const fragment = document.createDocumentFragment();
      fragment.appendChild(document.createTextNode('split content'));
      (dependencies.Caret.extractFragmentFromCaretPosition as ReturnType<typeof vi.fn>).mockReturnValue(fragment);

      operations.currentBlockIndexValue = 1; // block-2
      const newBlock = operations.split(blocksStore);

      // The parentId must reach the tail's own YMap entry, or redo loses it.
      expect(dependencies.YjsManager.addBlock).not.toHaveBeenCalled();
      expect(dependencies.YjsManager.addBlockAt).toHaveBeenCalledWith(
        expect.objectContaining({ id: newBlock.id }),
        { parentId: 'block-1', afterId: 'block-2' }
      );
    });

    it('creates the new block with the source block\'s FULL data, not just text', () => {
      // Regression guard for the heading undo-caret bug: the new block must
      // inherit ALL of the source block's tool data (e.g. a header's `level`),
      // with only `text` overridden by the extracted content. Writing partial
      // `{ text }` left other keys missing in Yjs, so a deferred
      // didMutated→syncBlockDataToYjs wrote them in a SEPARATE transaction — a
      // spurious undo entry that desynced caret restoration. If anyone reverts
      // split() to `data: { text: extractedText }`, this test must fail.
      (dependencies.YjsManager.getBlockDataObject as ReturnType<typeof vi.fn>).mockReturnValue({
        text: 'HelloWorld',
        level: 2,
      });

      const fragment = document.createDocumentFragment();
      fragment.appendChild(document.createTextNode('World'));
      (dependencies.Caret.extractFragmentFromCaretPosition as ReturnType<typeof vi.fn>).mockReturnValue(fragment);

      operations.currentBlockIndexValue = 0;
      operations.split(blocksStore);

      const addBlockCalls = (dependencies.YjsManager.addBlockAt as ReturnType<typeof vi.fn>).mock.calls;
      const newBlockArg = addBlockCalls
        .map((call: unknown[]) => call[0] as { data?: Record<string, unknown> })
        .find(arg => arg?.data !== undefined && 'level' in (arg.data ?? {}));

      // The new block inherits `level` from the source...
      expect(newBlockArg?.data?.level).toBe(2);
      // ...while `text` is the extracted tail, not the source's original text.
      expect(newBlockArg?.data?.text).toBe('World');
    });

    it('U093: gives a tail of another tool only the extracted text', () => {
      (dependencies.YjsManager.getBlockDataObject as ReturnType<typeof vi.fn>).mockReturnValue({
        text: 'HelloWorld',
        level: 2,
      });

      const fragment = document.createDocumentFragment();
      fragment.appendChild(document.createTextNode('World'));
      (dependencies.Caret.extractFragmentFromCaretPosition as ReturnType<typeof vi.fn>).mockReturnValue(fragment);

      operations.currentBlockIndexValue = 0;
      const newBlock = operations.split(blocksStore, 'paragraph');

      expect(dependencies.YjsManager.addBlockAt).toHaveBeenCalledWith(
        expect.objectContaining({ id: newBlock.id, type: 'paragraph', data: { text: 'World' } }),
        expect.anything()
      );
      expect(newBlock.name).toBe('paragraph');
    });
  });

  describe('splitBlockWithData', () => {
    it('throws error when block not found', () => {
      expect(() => {
        operations.splitBlockWithData('unknown', {}, 'paragraph', {}, 0, blocksStore);
      }).toThrow('Block with id "unknown" not found');
    });

    it('splits block with provided data', () => {
      operations.currentBlockIndexValue = 0;
      const newBlock = operations.splitBlockWithData(
        'block-1',
        { text: 'Remaining' },
        'paragraph',
        { text: 'Extracted' },
        1,
        blocksStore
      );

      expect(newBlock).toBeDefined();
    });

    it('uses Yjs transaction', () => {
      operations.currentBlockIndexValue = 0;
      const newBlock = operations.splitBlockWithData('block-1', {}, 'paragraph', {}, 1, blocksStore);

      expect(dependencies.YjsManager.transact).toHaveBeenCalled();
      expect(newBlock).toBeDefined();
    });

    it('updates current block content element when text is provided', () => {
      operations.currentBlockIndexValue = 0;
      const block = repository.getBlockById('block-1');
      if (!block) {
        throw new Error('Test setup failed: block-1 not found');
      }

      operations.splitBlockWithData('block-1', { text: 'New content' }, 'paragraph', {}, 1, blocksStore);

      const contentEl = block.holder.querySelector('[contenteditable="true"]');
      expect(contentEl?.innerHTML).toBe('New content');
    });

    it('updates currentBlockIndex to focus new block', () => {
      operations.currentBlockIndexValue = 0;
      operations.splitBlockWithData('block-1', {}, 'paragraph', {}, 1, blocksStore);

      expect(operations.currentBlockIndexValue).toBe(1);
    });

    it('writes truncated text to the real content element, never a mutation-free decoration (list marker ghost)', () => {
      // Regression: a list item's holder has a bullet/number MARKER span before
      // the content div. The marker is a mutation-free decoration and is meant to
      // stay non-editable, but if anything flips it contenteditable="true" (e.g. a
      // read-only toggle running a greedy [contenteditable] loop), the split must
      // STILL write the item text into the real content element — not the marker.
      // Otherwise the text is duplicated into the bullet, rendering a large ghost.
      operations.currentBlockIndexValue = 0;
      const block = repository.getBlockById('block-1');

      if (!block) {
        throw new Error('Test setup failed: block-1 not found');
      }

      const marker = document.createElement('span');

      marker.setAttribute('contenteditable', 'true');
      marker.setAttribute('data-blok-mutation-free', 'true');
      marker.setAttribute('data-list-marker', 'true');
      marker.textContent = '•';
      block.holder.insertBefore(marker, block.holder.firstChild);

      operations.splitBlockWithData('block-1', { text: 'Clean JSON output' }, 'paragraph', {}, 1, blocksStore);

      const content = block.holder.querySelector('[contenteditable="true"]:not([data-blok-mutation-free])');

      // The bullet marker must be left untouched (no ghost duplicate of the text).
      expect(marker.innerHTML).toBe('•');
      // The real content element must carry the truncated text.
      expect(content?.innerHTML).toBe('Clean JSON output');
    });

    it('defers currentBlockIndex update so blockDidMutated sees original block as current', () => {
      operations.currentBlockIndexValue = 0; // block-1

      // Capture currentBlockIndexValue at the moment BlockAddedMutationType fires
      let indexDuringMutation: number | undefined;

      blockDidMutatedSpy.mockImplementation(<Type extends BlockMutationType>(
        mutationType: Type,
        block: Block,
        _detailData: unknown
      ) => {
        if (mutationType === BlockAddedMutationType) {
          indexDuringMutation = operations.currentBlockIndexValue;
        }

        return block;
      });

      operations.splitBlockWithData(
        'block-1',
        { text: 'Remaining' },
        'paragraph',
        { text: 'Extracted' },
        1,
        blocksStore
      );

      // During mutation, currentBlockIndex should still point at the ORIGINAL block (index 0)
      expect(indexDuringMutation).toBe(0);
      // After split completes, currentBlockIndex should point at the NEW block (index 1)
      expect(operations.currentBlockIndexValue).toBe(1);
    });

    it('inherits parentId from the current block when splitting', () => {
      // Setup parent-child relationship
      const parentBlock = repository.getBlockById('block-1');
      const childBlock = repository.getBlockById('block-2');
      if (!parentBlock || !childBlock) {
        throw new Error('Test setup failed: blocks not found');
      }

      // Make block-2 a child of block-1
      hierarchy.setBlockParent(childBlock, 'block-1');

      operations.currentBlockIndexValue = 1; // block-2
      const newBlock = operations.splitBlockWithData(
        'block-2',
        { text: 'Remaining' },
        'paragraph',
        { text: 'Extracted' },
        2,
        blocksStore
      );

      // The new block should inherit the same parentId as block-2
      expect(newBlock.parentId).toBe('block-1');
      // The parent should have the new block in its contentIds
      expect(parentBlock.contentIds).toContain(newBlock.id);
    });

    it('writes the tail to Yjs as the split block\'s next sibling under its parent', () => {
      // Setup parent-child relationship: block-2 is a child of block-1
      const childBlock = repository.getBlockById('block-2');
      if (!childBlock) {
        throw new Error('Test setup failed: block-2 not found');
      }

      hierarchy.setBlockParent(childBlock, 'block-1');

      operations.currentBlockIndexValue = 1; // block-2
      const newBlock = operations.splitBlockWithData(
        'block-2',
        { text: 'Remaining' },
        'paragraph',
        { text: 'Extracted' },
        2,
        blocksStore
      );

      // The parentId must reach the tail's own YMap entry, or redo loses it.
      expect(dependencies.YjsManager.addBlock).not.toHaveBeenCalled();
      expect(dependencies.YjsManager.addBlockAt).toHaveBeenCalledWith(
        expect.objectContaining({ id: newBlock.id, type: 'paragraph' }),
        { parentId: 'block-1', afterId: 'block-2' }
      );
    });

    it('keeps the index path for an index other than the slot right after the block', () => {
      operations.currentBlockIndexValue = 0;
      const newBlock = operations.splitBlockWithData(
        'block-1',
        { text: 'Remaining' },
        'paragraph',
        { text: 'Extracted' },
        3,
        blocksStore
      );

      expect(repository.getBlockIndex(newBlock)).toBe(3);
      expect(dependencies.YjsManager.addBlockAt).not.toHaveBeenCalled();
      expect(dependencies.YjsManager.addBlock).toHaveBeenCalledWith(expect.objectContaining({ id: newBlock.id }), 3);
    });
  });

  /**
   * Per-container child-tool restrictions. Before this, the ONLY such mechanism
   * was the Table tool's `restrictedTools` config, whose enforcement is hard-wired
   * to "is this inside a table cell?" — so no other container could declare what
   * may be its child, and a container tool had to defend itself by filtering
   * `child.name` in render, styling around a foreign child, and migrating strays.
   * `ownsChildren` clamps MOVES only, never inserts.
   */
  describe('childTools (per-container child allowlist)', () => {
    /**
     * A `segments` container plus, optionally, one existing `segment-item` child.
     * contentIds/parentId are wired both ways so the hierarchy invariant holds.
     */
    const withSegmentsContainer = (childIds: string[] = []): { container: Block; children: Block[] } => {
      const container = createMockBlock({
        id: 'segments-1',
        name: 'segments',
        contentIds: [...childIds],
        childTools: { allow: ['segment-item'] },
      });

      blocksStore.push(container);

      const children = childIds.map((childId) => {
        const child = createMockBlock({
          id: childId,
          name: 'segment-item',
          parentId: container.id,
        });

        blocksStore.push(child);

        return child;
      });

      repository.initialize(blocksStore);

      return { container,
        children };
    };

    it('demotes a disallowed child insert to the container\u2019s allowed tool', () => {
      const { container } = withSegmentsContainer();
      const index = repository.getBlockIndex(container) + 1;

      const child = operations.insertInsideParent(container.id, index, blocksStore, {}, 'header');

      expect(child.name).toBe('segment-item');
    });

    it('leaves an allowed child insert alone', () => {
      const { container } = withSegmentsContainer();
      const index = repository.getBlockIndex(container) + 1;

      const child = operations.insertInsideParent(container.id, index, blocksStore, {}, 'segment-item');

      expect(child.name).toBe('segment-item');
    });

    it('demotes the default block created beside an existing child', () => {
      // Enter at the end of a segment-item creates a sibling with the editor's
      // DEFAULT tool. Without the restriction that lands a stray paragraph among
      // the segments \u2014 the foreign child the container then has to filter out.
      const { children } = withSegmentsContainer(['segment-a']);

      const inserted = operations.insert(
        { index: repository.getBlockIndex(children[0]) + 1 },
        blocksStore
      );

      expect(inserted.name).toBe('segment-item');
    });

    it('leaves a root-level insert alone when it is explicitly top-level', () => {
      const { children } = withSegmentsContainer(['segment-a']);

      const inserted = operations.insert(
        {
          index: repository.getBlockIndex(children[0]) + 1,
          forceTopLevel: true,
        },
        blocksStore
      );

      expect(inserted.name).toBe('paragraph');
    });

    it('refuses to move a disallowed block into the container', () => {
      const { children } = withSegmentsContainer(['segment-a']);

      const outsider = repository.getBlockById('block-1') as Block;
      const fromIndex = repository.getBlockIndex(outsider);
      const toIndex = repository.getBlockIndex(children[0]);

      operations.move(toIndex, fromIndex, false, blocksStore);

      expect(repository.getBlockIndex(outsider)).toBe(fromIndex);
    });
  });

  describe('insertInsideParent', () => {
    it('throws error when parent block is not found', () => {
      expect(() => {
        operations.insertInsideParent('unknown-parent', 1, blocksStore);
      }).toThrow('Parent block with id "unknown-parent" not found');
    });

    it('inserts a new paragraph block at the given index', () => {
      const initialCount = repository.length;

      operations.insertInsideParent('block-1', 1, blocksStore);

      expect(repository.length).toBe(initialCount + 1);
    });

    it('calls YjsManager.transact for atomic operation', () => {
      const newBlock = operations.insertInsideParent('block-1', 1, blocksStore);

      expect(dependencies.YjsManager.transact).toHaveBeenCalled();

      // The transacted operation must still produce a valid block
      expect(newBlock).toBeDefined();
      expect(newBlock.parentId).toBe('block-1');
    });

    it('writes the new block to Yjs at its placement under the parent', () => {
      const newBlock = operations.insertInsideParent('block-1', 1, blocksStore);

      expect(dependencies.YjsManager.addBlock).not.toHaveBeenCalled();
      expect(dependencies.YjsManager.addBlockAt).toHaveBeenCalledWith(
        expect.objectContaining({ id: newBlock.id }),
        { parentId: 'block-1', afterId: null }
      );
    });

    it('sets parentId on the newly created block', () => {
      const newBlock = operations.insertInsideParent('block-1', 1, blocksStore);

      expect(newBlock.parentId).toBe('block-1');
    });

    it('adds new block id to parent contentIds', () => {
      const parentBlock = repository.getBlockById('block-1');
      if (!parentBlock) {
        throw new Error('Test setup failed: block-1 not found');
      }

      const newBlock = operations.insertInsideParent('block-1', 1, blocksStore);

      expect(parentBlock.contentIds).toContain(newBlock.id);
    });

    it('does NOT call YjsManager.stopCapturing (atomic - no undo split)', () => {
      operations.insertInsideParent('block-1', 1, blocksStore);

      expect(dependencies.YjsManager.stopCapturing).not.toHaveBeenCalled();
    });

    it('wraps operation in withAtomicOperation', () => {
      const initialCount = repository.length;

      operations.insertInsideParent('block-1', 1, blocksStore);

      expect(yjsSync.withAtomicOperation).toHaveBeenCalled();

      // The atomic wrapper must still allow the block to be created
      expect(repository.length).toBe(initialCount + 1);
    });

    it('returns the newly created block', () => {
      const newBlock = operations.insertInsideParent('block-1', 1, blocksStore);

      expect(newBlock).toBeDefined();
      expect(newBlock.id).toBeTruthy();
    });

    it('updates currentBlockIndex to the inserted block index', () => {
      operations.currentBlockIndexValue = 0;
      operations.insertInsideParent('block-1', 1, blocksStore);

      expect(operations.currentBlockIndexValue).toBe(1);
    });

    /**
     * The Yjs `addBlockAt` payload recorded for a given block id — the CRDT half
     * of the insert, which must agree with the composed DOM block.
     * @param blockId - id of the inserted block
     * @returns the payload, or undefined when the block was never written
     */
    const yjsPayloadFor = (blockId: string): { type?: string; data?: BlockToolData } | undefined => {
      const calls = (dependencies.YjsManager.addBlockAt as ReturnType<typeof vi.fn>).mock.calls;
      const match = calls.find((call: unknown[]) => (call[0] as { id?: string })?.id === blockId);

      return match?.[0] as { type?: string; data?: BlockToolData } | undefined;
    };

    it('creates the requested tool instead of the default block', () => {
      const newBlock = operations.insertInsideParent('block-1', 1, blocksStore, { level: 2,
        text: 'x' }, 'header');

      expect(newBlock.name).toBe('header');
      // The CRDT type must be resolved from the SAME name the DOM block was
      // composed from, otherwise the divergence only surfaces after a reload.
      expect(yjsPayloadFor(newBlock.id)?.type).toBe('header');
    });

    it('demotes a restricted requested tool inside a table cell but honours an unrestricted one', () => {
      const parentBlock = repository.getBlockById('block-1');

      if (parentBlock === undefined) {
        throw new Error('Test setup failed: block-1 not found');
      }

      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell-blocks', '');
      parentBlock.holder.replaceWith(cell);
      cell.appendChild(parentBlock.holder);

      const demoted = operations.insertInsideParent('block-1', 1, blocksStore, {}, 'header');

      expect(demoted.name).toBe('paragraph');
      expect(yjsPayloadFor(demoted.id)?.type).toBe('paragraph');

      const kept = operations.insertInsideParent('block-1', 1, blocksStore, {}, 'toggle');

      expect(kept.name).toBe('toggle');
      expect(yjsPayloadFor(kept.id)?.type).toBe('toggle');
    });

    it('does not seed a non-default tool with the paragraph { text: "" } blob', () => {
      const newBlock = operations.insertInsideParent('block-1', 1, blocksStore, undefined, 'header');

      expect(yjsPayloadFor(newBlock.id)?.data).toEqual({});
    });

    it('keeps the Yjs type and the composed block in agreement when only the insert-slot neighbour sits in a table cell', () => {
      // The parent is NOT in a cell, the block the new child lands after IS.
      // The parent alone picks the tool, for the CRDT and the DOM alike: a
      // split decision would only surface after a reload or a remote sync.
      const neighbour = repository.getBlockByIndex(1);
      const parent = repository.getBlockById('block-1');

      if (neighbour === undefined || parent === undefined) {
        throw new Error('Test setup failed: block-1 or block-2 not found');
      }

      // block-2 is block-1's last child, so index 2 is inside block-1's subtree.
      neighbour.parentId = 'block-1';
      parent.contentIds = ['block-2'];

      const cell = document.createElement('div');

      cell.setAttribute('data-blok-table-cell-blocks', '');
      neighbour.holder.replaceWith(cell);
      cell.appendChild(neighbour.holder);

      const newBlock = operations.insertInsideParent('block-1', 2, blocksStore, {}, 'header');

      expect(yjsPayloadFor(newBlock.id)?.type).toBe(newBlock.name);
      expect(newBlock.name).toBe('header');
    });

    it('rejects an unregistered requested tool BEFORE anything is written to Yjs', () => {
      expect(() => {
        operations.insertInsideParent('block-1', 1, blocksStore, {}, 'not-a-registered-tool');
      }).toThrow(ToolNotFoundError);

      // A Yjs write that lands before the DOM insert throws would leave a
      // phantom block in the CRDT with no counterpart in the document.
      expect(dependencies.YjsManager.addBlock).not.toHaveBeenCalled();
      expect(dependencies.YjsManager.addBlockAt).not.toHaveBeenCalled();
    });

    it('still seeds the default block with { text: "" } when no tool is requested', () => {
      const newBlock = operations.insertInsideParent('block-1', 1, blocksStore);

      expect(yjsPayloadFor(newBlock.id)?.data).toEqual({ text: '' });
    });
  });

  describe('convert', () => {
    it('throws error when block save fails', async () => {
      const block = createMockBlock({ id: 'convert-me' });
      (block.save as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);

      await expect(
        operations.convert(block, 'paragraph', blocksStore)
      ).rejects.toThrow('Could not convert Block. Failed to extract original Block data.');
    });

    it('throws error when target tool not found', async () => {
      const block = createMockBlock({ id: 'convert-me' });

      await expect(
        operations.convert(block, 'unknown-tool', blocksStore)
      ).rejects.toThrow('Could not convert Block. Tool «unknown-tool» not found.');
    });

    it('converts block using conversion config', async () => {
      // Use existing block from store instead of creating a new one
      const block = repository.getBlockById('block-1');
      if (!block) {
        throw new Error('Test setup failed: block-1 not found');
      }
      (block.exportDataAsString as ReturnType<typeof vi.fn>).mockResolvedValue('<p>Hello</p>');

      const result = await operations.convert(block, 'paragraph', blocksStore);

      expect(result).toBeDefined();
    });

    it('applies block data overrides', async () => {
      // Use existing block from store instead of creating a new one
      const block = repository.getBlockById('block-1');
      if (!block) {
        throw new Error('Test setup failed: block-1 not found');
      }
      (block.exportDataAsString as ReturnType<typeof vi.fn>).mockResolvedValue('<p>Hello</p>');

      const result = await operations.convert(block, 'paragraph', blocksStore, { level: 2 });

      expect(result).toBeDefined();
    });

    /**
     * Architectural invariant. `convert()` MUST wrap the tool-swap in
     * `yjsSync.withAtomicOperation({ extendThroughRAF: true })` so the
     * mutation-triggered first `save()` of the new block (which may emit
     * fields beyond what `conversionConfig.import` seeded — e.g. toggle's
     * `isOpen`, code's `language`, header's `level`) is suppressed through
     * the next animation frame. Without this, that first save lands as a
     * separate Yjs transaction → phantom second undo entry, and the user
     * needs two Cmd+Z presses to undo the conversion.
     *
     * Locking the exact option here so a future refactor cannot silently
     * remove `extendThroughRAF` and resurrect the bug class.
     */
    it('wraps replace() in withAtomicOperation with extendThroughRAF: true', async () => {
      const block = repository.getBlockById('block-1');
      if (!block) {
        throw new Error('Test setup failed: block-1 not found');
      }
      (block.exportDataAsString as ReturnType<typeof vi.fn>).mockResolvedValue('<p>Hello</p>');

      await operations.convert(block, 'paragraph', blocksStore);

      expect(yjsSync.withAtomicOperation).toHaveBeenCalledWith(
        expect.any(Function),
        { extendThroughRAF: true }
      );
    });

    /**
     * Architectural invariant. The tool-swap executes under
     * `suppressStopCapturing = true` so container tools whose `rendered()`
     * hooks call `insertInsideParent` (callout, future container tools) do
     * not force a new undo boundary mid-convert.
     */
    it('runs replace() under suppressStopCapturing', async () => {
      const block = repository.getBlockById('block-1');
      if (!block) {
        throw new Error('Test setup failed: block-1 not found');
      }
      (block.exportDataAsString as ReturnType<typeof vi.fn>).mockResolvedValue('<p>Hello</p>');

      let suppressDuringReplace: boolean | null = null;

      (yjsSync.withAtomicOperation as Mock).mockImplementationOnce(<T>(fn: () => T): T => {
        suppressDuringReplace = operations.suppressStopCapturing;

        return fn();
      });

      await operations.convert(block, 'paragraph', blocksStore);

      expect(suppressDuringReplace).toBe(true);
    });
  });

  describe('paste', () => {
    it('inserts block and calls onPaste callback', async () => {
      const pasteEvent: PasteEvent = {
        detail: {
          data: {
            text: 'Pasted content',
          },
        },
      } as unknown as PasteEvent;

      const result = await operations.paste('paragraph', pasteEvent, false, blocksStore);

      expect(result).toBeDefined();
    });

    it('syncs final state to Yjs after paste', async () => {
      const pasteEvent: PasteEvent = {
        detail: {
          data: {
            text: 'Pasted',
          },
        },
      } as unknown as PasteEvent;

      const result = await operations.paste('paragraph', pasteEvent, false, blocksStore);

      expect(dependencies.YjsManager.addBlockAt).toHaveBeenCalled();
      expect(result).toBeDefined();
    });

    it('holds undo capture from before the insert until after the final doc add', async () => {
      const yjs = dependencies.YjsManager as unknown as Record<'holdCapture' | 'releaseCapture' | 'addBlockAt', Mock>;

      await operations.paste('paragraph', { detail: { data: { text: 'Pasted' } } } as unknown as PasteEvent, false, blocksStore);

      expect(yjs.holdCapture).toHaveBeenCalledTimes(1);
      expect(yjs.releaseCapture).toHaveBeenCalledTimes(1);
      expect(yjs.holdCapture.mock.invocationCallOrder[0]).toBeLessThan(yjs.addBlockAt.mock.invocationCallOrder[0]);
      expect(yjs.releaseCapture.mock.invocationCallOrder[0]).toBeGreaterThan(yjs.addBlockAt.mock.invocationCallOrder[0]);
    });

    it('releases the undo capture hold when the paste fails', async () => {
      const yjs = dependencies.YjsManager as unknown as Record<'holdCapture' | 'releaseCapture' | 'addBlockAt', Mock>;

      yjs.addBlockAt.mockImplementation(() => {
        throw new Error('doc write failed');
      });

      await expect(operations.paste('paragraph', { detail: { data: { text: 'Pasted' } } } as unknown as PasteEvent, false, blocksStore)).rejects.toThrow('doc write failed');
      expect(yjs.releaseCapture).toHaveBeenCalledTimes(1);
    });

    it('uses atomic operation during paste processing', async () => {
      const pasteEvent: PasteEvent = {} as PasteEvent;

      const result = await operations.paste('paragraph', pasteEvent, false, blocksStore);

      expect(yjsSync.withAtomicOperation).toHaveBeenCalled();
      expect(result).toBeDefined();
    });

    /**
     * Architectural invariant (mirrors convert()). `paste()` creates a fresh
     * block whose first `save()` pass may emit fields beyond what the paste
     * handler seeded. Without `extendThroughRAF: true` on the insert-time
     * atomic op, the RAF-scheduled `beginAtomicOperation` cleanup fires
     * before `await block.ready` + `onPaste` + the manual `addBlock()` Yjs
     * write land — meaning `isSyncingFromYjs` flips back to false mid-paste
     * and MutationObserver-triggered `syncBlockDataToYjs` calls on the
     * fresh block become a separate Yjs transaction, producing a phantom
     * post-paste undo entry.
     *
     * Locking the option here so future refactors cannot silently drop it.
     */
    it('wraps the insert-time atomic op in extendThroughRAF to suppress phantom first-save', async () => {
      const pasteEvent = { detail: { data: '<p>pasted</p>' } } as unknown as PasteEvent;

      await operations.paste('paragraph', pasteEvent, false, blocksStore);

      expect(yjsSync.withAtomicOperation).toHaveBeenCalledWith(
        expect.any(Function),
        { extendThroughRAF: true }
      );
    });

    /**
     * Architectural invariant (companion to the insert-time lock above).
     *
     * `paste()` calls the tool's `onPaste` hook inside a *second*
     * `withAtomicOperation` call — see `operations.ts:~1309`. Some tools
     * (database card drawer → async body editor, code tool →
     * async highlighter/mermaid/katex imports) perform async DOM mutation
     * from inside `onPaste`. If that RAF is dropped, the async work runs
     * after `isSyncingFromYjs` flips back to false and any
     * MutationObserver-triggered `syncBlockDataToYjs` lands as a separate
     * Yjs transaction, reintroducing the phantom-undo bug class for
     * async-onPaste tools.
     *
     * Lock: every single `withAtomicOperation` call issued during paste()
     * must carry `{ extendThroughRAF: true }`. If a future refactor adds
     * another wrap without the option, this test fails.
     */
    it('wraps every paste-time atomic op in extendThroughRAF (including the onPaste wrap)', async () => {
      const pasteEvent = { detail: { data: '<p>pasted</p>' } } as unknown as PasteEvent;

      await operations.paste('paragraph', pasteEvent, false, blocksStore);

      const mock = yjsSync.withAtomicOperation as Mock;

      expect(mock.mock.calls.length).toBeGreaterThanOrEqual(2);

      for (const call of mock.mock.calls) {
        expect(call[1]).toEqual({ extendThroughRAF: true });
      }
    });

    it('awaits block.ready before calling onPaste', async () => {
      const callOrder: string[] = [];
      let resolveReady: () => void;
      const readyPromise = new Promise<void>((resolve) => {
        resolveReady = resolve;
      });

      const mockBlock = createMockBlock();

      // Override ready to be a delayed promise
      Object.defineProperty(mockBlock, 'ready', {
        get: () => readyPromise,
      });

      // Track when onPaste is called
      (mockBlock.call as Mock).mockImplementation((methodName: string) => {
        callOrder.push(methodName);
      });

      // Override factory to return our mock block
      const originalInsert = operations.insert.bind(operations);

      vi.spyOn(operations, 'insert').mockImplementation((opts, store) => {
        originalInsert(opts, store);

        return mockBlock;
      });

      const pasteEvent: PasteEvent = {
        detail: { data: { text: 'test' } },
      } as unknown as PasteEvent;

      // Start paste (don't await yet)
      const pastePromise = operations.paste('paragraph', pasteEvent, false, blocksStore);

      // onPaste should not have been called yet (block.ready hasn't resolved)
      expect(mockBlock.call).not.toHaveBeenCalled();

      // Now resolve block.ready
      resolveReady!();
      await pastePromise;

      // onPaste should have been called after ready resolved
      expect(callOrder).toContain('onPaste');
    });

    it('suppresses Yjs sync for child blocks created during onPaste', async () => {
      // Track whether isSyncingFromYjs was true during atomic operation
      let syncingDuringAtomic = false;

      (yjsSync.withAtomicOperation as Mock).mockImplementation(<T>(fn: () => T): T => {
        // Simulate setting isSyncingFromYjs during atomic operation
        const origValue = yjsSync.isSyncingFromYjs;

        Object.defineProperty(yjsSync, 'isSyncingFromYjs', { value: true, configurable: true });
        syncingDuringAtomic = true;

        try {
          return fn();
        } finally {
          Object.defineProperty(yjsSync, 'isSyncingFromYjs', { value: origValue, configurable: true });
        }
      });

      const pasteEvent: PasteEvent = {
        detail: { data: { text: 'test' } },
      } as unknown as PasteEvent;

      await operations.paste('paragraph', pasteEvent, false, blocksStore);

      // withAtomicOperation should have been called (wrapping both insert and onPaste)
      expect(yjsSync.withAtomicOperation).toHaveBeenCalled();
      expect(syncingDuringAtomic).toBe(true);
    });

    it('defers currentBlockIndex update for non-replace paste so blockDidMutated sees original block', async () => {
      operations.currentBlockIndexValue = 0; // block-1

      let indexDuringMutation: number | undefined;

      blockDidMutatedSpy.mockImplementation(<Type extends BlockMutationType>(
        mutationType: Type,
        block: Block,
        _detailData: unknown
      ) => {
        if (mutationType === BlockAddedMutationType) {
          indexDuringMutation = operations.currentBlockIndexValue;
        }

        return block;
      });

      const pasteEvent = { detail: { data: '<p>pasted</p>' } } as unknown as PasteEvent;

      await operations.paste('paragraph', pasteEvent, false, blocksStore);

      // During the mutation event, index should point at the ORIGINAL block (0)
      expect(indexDuringMutation).toBe(0);
    });

    it('inherits parentId from predecessor block when pasting non-replace', async () => {
      // Setup: block-2 is a child of block-1 (simulating a table cell paragraph)
      const childBlock = repository.getBlockById('block-2');

      if (!childBlock) {
        throw new Error('block-2 not found');
      }
      hierarchy.setBlockParent(childBlock, 'block-1');

      operations.currentBlockIndexValue = 1; // block-2 (child of block-1)

      const pasteEvent = { detail: { data: '<p>pasted</p>' } } as unknown as PasteEvent;
      const newBlock = await operations.paste('paragraph', pasteEvent, false, blocksStore);

      // The pasted block should inherit block-2's parentId
      expect(newBlock.parentId).toBe('block-1');
    });

    it('inherits parentId from replaced block when pasting with replace=true (callout-child-paste defense)', async () => {
      // Setup: block-2 is a child of block-1 (e.g., an empty paragraph inside a callout).
      // Pasting a different block onto that empty paragraph triggers the replace=true
      // path in BasePasteHandler.processSingleBlock. The new block must inherit
      // block-1 as its parent, otherwise Saver re-derives content[] from live parentId
      // and the pasted block is ejected out of the callout at save time.
      const childBlock = repository.getBlockById('block-2');

      if (!childBlock) {
        throw new Error('block-2 not found');
      }
      hierarchy.setBlockParent(childBlock, 'block-1');

      operations.currentBlockIndexValue = 1; // block-2 (child of block-1)

      const pasteEvent = { detail: { data: '<p>pasted</p>' } } as unknown as PasteEvent;
      const newBlock = await operations.paste('paragraph', pasteEvent, true, blocksStore);

      // The new block must inherit block-1 as its parent.
      expect(newBlock.parentId).toBe('block-1');

      // Hierarchy must stay consistent: block-1's contentIds now reference the
      // new block in place of the replaced block-2.
      const parentBlock = repository.getBlockById('block-1');

      expect(parentBlock?.contentIds).toContain(newBlock.id);
    });

    it('transferParentLinkToNewBlock swaps old->new id in parent contentIds when pasting with replace', async () => {
      const childBlock = repository.getBlockById('block-2');

      if (!childBlock) {
        throw new Error('block-2 not found');
      }
      hierarchy.setBlockParent(childBlock, 'block-1');

      operations.currentBlockIndexValue = 1; // block-2 (child of block-1)

      const pasteEvent = { detail: { data: '<p>pasted</p>' } } as unknown as PasteEvent;
      const newBlock = await operations.paste('paragraph', pasteEvent, true, blocksStore);

      const parentBlock = repository.getBlockById('block-1');

      // block-2's id must be fully removed from the parent's contentIds and
      // replaced by the new block's id at the same position.
      expect(parentBlock?.contentIds).toContain(newBlock.id);
      expect(parentBlock?.contentIds).not.toContain('block-2');
    });

    it('transferParentLinkToNewBlock places the new block right after the replaced block\'s previous sibling', () => {
      const first = repository.getBlockById('block-2');
      const second = repository.getBlockById('block-3');

      if (first === undefined || second === undefined) {
        throw new Error('Test setup failed: block-2 or block-3 not found');
      }
      hierarchy.setBlockParent(first, 'block-1');
      hierarchy.setBlockParent(second, 'block-1');

      const replacement = createMockBlock({ id: 'replacement' });
      const placeBlock = vi.spyOn(hierarchy, 'placeBlock');
      const setBlockParent = vi.spyOn(hierarchy, 'setBlockParent');

      blocksStore.insert(2, replacement, true);
      operations.transferParentLinkToNewBlock('block-3', replacement, 'block-1');

      expect(setBlockParent).not.toHaveBeenCalled();
      expect(placeBlock).toHaveBeenCalledWith(replacement, { parentId: 'block-1', afterId: 'block-2' });
      expect(repository.getBlockById('block-1')?.contentIds).toEqual(['block-2', 'replacement']);
      expect(repository.blocks.map(block => block.id)).toEqual(['block-1', 'block-2', 'replacement']);
    });

    it('paste() into container title inherits container id as parent (title-vs-child defense)', async () => {
      // The caret is inside a container BLOCK's title input (e.g. the header
      // of a toggle/callout), NOT inside one of its children. In that case the
      // pasted block should become a CHILD of the container — its parent must
      // be the container's id, NOT the container's own parentId.
      //
      // This mirrors the `contextParentId` title-vs-child logic already
      // present in BasePasteHandler.insertPasteData and BlokDataHandler.
      const container = createMockBlock({ id: 'container-1', name: 'toggle' });
      const childContainer = document.createElement('div');

      childContainer.setAttribute('data-blok-toggle-children', '');
      // Important: do NOT place the container's input inside childContainer.
      // The input stays at the top of holder (the title), so currentInput is
      // NOT a descendant of [data-blok-toggle-children].
      container.holder.appendChild(childContainer);

      const testStore = createBlocksStore([container]);
      const testRepo = new BlockRepository();

      testRepo.initialize(testStore);
      const testHierarchy = new BlockHierarchy(testRepo, undefined, undefined, testStore);
      const testOps = new BlockOperations(
        dependencies,
        testRepo,
        factory,
        testHierarchy,
        blockDidMutatedSpy,
        0
      );

      testOps.setYjsSync(yjsSync);

      const pasteEvent = { detail: { data: '<p>pasted</p>' } } as unknown as PasteEvent;
      const newBlock = await testOps.paste('paragraph', pasteEvent, false, testStore);

      // The pasted block must become a child of the container block, not a
      // sibling. Its parent must be the container's id (null parentId on the
      // container must NOT leak through as the new block's parent).
      expect(newBlock.parentId).toBe('container-1');
    });
  });

  describe('moveCurrentBlockUp', () => {
    it('does nothing when already at top', () => {
      operations.currentBlockIndexValue = 0;

      operations.moveCurrentBlockUp(blocksStore);

      expect(dependencies.YjsManager.moveBlockTo).not.toHaveBeenCalled();
      expect(dependencies.I18n.t).toHaveBeenCalledWith('a11y.atTop');
    });

    it('moves block up when not at top', () => {
      operations.currentBlockIndexValue = 1;

      operations.moveCurrentBlockUp(blocksStore);

      expect(dependencies.YjsManager.moveBlockTo).toHaveBeenCalled();
      expect(dependencies.I18n.t).toHaveBeenCalledWith('a11y.movedUp', expect.any(Object));
    });

    it('refocuses current block after move', () => {
      operations.currentBlockIndexValue = 1;

      operations.moveCurrentBlockUp(blocksStore);

      expect(dependencies.Caret.setToBlock).toHaveBeenCalled();
      expect(operations.currentBlockIndexValue).toBe(0);
    });

    it('puts the caret back at its offset in the moved block, not at the end', () => {
      const block = repository.getBlockByIndex(1);
      const input = block?.holder.querySelector<HTMLElement>('[contenteditable="true"]');

      if (block === undefined || input === null || input === undefined) {
        throw new Error('expected block 2 and its input');
      }
      input.textContent = 'three';
      Object.assign(block, { currentInput: input });
      document.body.appendChild(block.holder);
      window.getSelection()?.collapse(input.firstChild, 2);
      operations.currentBlockIndexValue = 1;

      operations.moveCurrentBlockUp(blocksStore);

      expect(dependencies.Caret.setToBlock).toHaveBeenCalledWith(block, 'default', 2);
      block.holder.remove();
    });
  });

  describe('moveCurrentBlockDown', () => {
    it('does nothing when at bottom', () => {
      operations.currentBlockIndexValue = 2;

      operations.moveCurrentBlockDown(blocksStore);

      expect(dependencies.YjsManager.moveBlockTo).not.toHaveBeenCalled();
      expect(dependencies.I18n.t).toHaveBeenCalledWith('a11y.atBottom');
    });

    it('moves block down when not at bottom', () => {
      operations.currentBlockIndexValue = 0;

      operations.moveCurrentBlockDown(blocksStore);

      expect(dependencies.YjsManager.moveBlockTo).toHaveBeenCalled();
      expect(dependencies.I18n.t).toHaveBeenCalledWith('a11y.movedDown', expect.any(Object));
    });

    it('refocuses current block after move', () => {
      operations.currentBlockIndexValue = 0;

      operations.moveCurrentBlockDown(blocksStore);

      expect(dependencies.Caret.setToBlock).toHaveBeenCalled();
      expect(operations.currentBlockIndexValue).toBe(1);
    });
  });

  describe('suppressStopCapturing flag', () => {
    it('prevents stopCapturing during atomic operations', () => {
      const release = operations.holdStopCapturing();

      operations.currentBlockIndexValue = 1;

      expect(dependencies.YjsManager.stopCapturing).not.toHaveBeenCalled();
      release();
    });

    it('stays on until every nested hold is released', () => {
      const outer = operations.holdStopCapturing();
      const inner = operations.holdStopCapturing();

      inner();
      expect(operations.suppressStopCapturing).toBe(true);

      inner();
      expect(operations.suppressStopCapturing).toBe(true);

      outer();
      expect(operations.suppressStopCapturing).toBe(false);
    });
  });

  describe('current block follows the block, not a stored index', () => {
    const idsOf = (repo: BlockRepository): string[] => repo.blocks.map(block => block.id);

    it('keeps the current block when a remote insert lands above it', () => {
      // yjs-sync applies a remote insert straight to the store, with no index bump.
      operations.currentBlockIndexValue = 1;

      blocksStore.insert(0, createMockBlock({ id: 'remote' }));

      expect(operations.currentBlock?.id).toBe('block-2');
      expect(operations.currentBlockIndexValue).toBe(2);
    });

    it('keeps the current block when a remote remove happens above it', () => {
      operations.currentBlockIndexValue = 2;

      blocksStore.remove(0);

      expect(operations.currentBlock?.id).toBe('block-3');
      expect(operations.currentBlockIndexValue).toBe(1);
    });

    it('keeps the current block when a remote move carries a block over it', () => {
      operations.currentBlockIndexValue = 1;

      blocksStore.move(2, 0);

      expect(idsOf(repository)).toEqual(['block-2', 'block-3', 'block-1']);
      expect(operations.currentBlock?.id).toBe('block-2');
      expect(operations.currentBlockIndexValue).toBe(0);
    });

    it('keeps the current block when an unfocused insert replaces a block above it', () => {
      operations.currentBlockIndexValue = 1;

      operations.insert({ id: 'swap', tool: 'paragraph', index: 0, replace: true, needToFocus: false }, blocksStore);

      expect(idsOf(repository)).toEqual(['swap', 'block-2', 'block-3']);
      expect(operations.currentBlock?.id).toBe('block-2');
      expect(operations.currentBlockIndexValue).toBe(1);
    });

    it('moves to the replacing block when an unfocused insert replaces the current block', () => {
      operations.currentBlockIndexValue = 1;

      operations.insert({ id: 'swap', tool: 'paragraph', index: 1, replace: true, needToFocus: false }, blocksStore);

      expect(operations.currentBlock?.id).toBe('swap');
      expect(operations.currentBlockIndexValue).toBe(1);
    });

    it('keeps the current block when a columns layout above it is removed', async () => {
      const child = createMockBlock({ id: 'child', parentId: 'col' });
      const column = createMockBlock({ id: 'col', name: 'column', parentId: 'list', contentIds: ['child'] });
      const list = createMockBlock({ id: 'list', name: 'column_list', contentIds: ['col'] });
      const after = createMockBlock({ id: 'after' });
      const store = createBlocksStore([list, column, child, after]);
      const repo = new BlockRepository();

      repo.initialize(store);

      const ops = new BlockOperations(dependencies, repo, factory, new BlockHierarchy(repo), blockDidMutatedSpy, 3);

      ops.setYjsSync(yjsSync);

      await ops.removeBlock(list, false, false, store);

      expect(idsOf(repo)).toEqual(['after']);
      expect(ops.currentBlock?.id).toBe('after');
      expect(ops.currentBlockIndexValue).toBe(0);
    });

    it('moves to the previous block when the current block is removed', async () => {
      operations.currentBlockIndexValue = 1;

      const current = operations.currentBlock;

      if (current === undefined) {
        throw new Error('Test setup failed: no current block');
      }

      await operations.removeBlock(current, false, false, blocksStore);

      expect(operations.currentBlock?.id).toBe('block-1');
      expect(operations.currentBlockIndexValue).toBe(0);
    });

    it('moves to the new first block when the current first block is removed', async () => {
      const current = operations.currentBlock;

      if (current === undefined) {
        throw new Error('Test setup failed: no current block');
      }

      await operations.removeBlock(current, false, false, blocksStore);

      expect(operations.currentBlock?.id).toBe('block-2');
      expect(operations.currentBlockIndexValue).toBe(0);
    });

    it('still ends an undo step when a focused-away insert shifts the current block', () => {
      operations.currentBlockIndexValue = 1;
      vi.mocked(dependencies.YjsManager.stopCapturing).mockClear();

      operations.insert({ id: 'above', tool: 'paragraph', index: 0, needToFocus: false }, blocksStore);

      expect(operations.currentBlock?.id).toBe('block-2');
      expect(dependencies.YjsManager.stopCapturing).toHaveBeenCalled();
    });
  });
});
