import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { BlockFactory } from '../../../../../src/components/modules/blockManager/factory';
import { BlockEventBinder } from '../../../../../src/components/modules/blockManager/event-binder';
import type { BlockFactoryDependencies } from '../../../../../src/components/modules/blockManager/factory';
import { API } from '../../../../../src/components/modules/api';
import { BlockToolAdapter } from '../../../../../src/components/tools/block';
import { ToolsCollection } from '../../../../../src/components/tools/collection';
import { EventsDispatcher } from '../../../../../src/components/utils/events';
import type { BlokEventMap } from '../../../../../src/components/events';
import { Block } from '../../../../../src/components/block';
import type { ComposeBlockOptions } from '../../../../../src/components/modules/blockManager/types';
import type { API as APIInterface, BlockAPI, BlockToolData, SanitizerConfig, ConversionConfig } from '@/types';
import type { BlockTool, BlockToolConstructable, BlockToolConstructorOptions } from '@/types/tools/block-tool';
import type { BlockTuneData } from '@/types/block-tunes/block-tune-data';

/**
 * Create a minimal BlockAPI mock for test return values
 */
const createMockBlockAPI = () => ({
  id: 'mock-block-id',
  name: 'mock-block',
  config: {},
  holder: document.createElement('div'),
  isEmpty: true,
  selected: false,
  focusable: false,
  stretched: false,
  call: vi.fn(),
  save: vi.fn().mockResolvedValue(undefined),
  validate: vi.fn().mockResolvedValue(true),
  dispatchChange: vi.fn(),
  getActiveToolboxEntry: vi.fn().mockResolvedValue(undefined),
});

/**
 * Create a mock API methods object (the interface)
 */
const createMockAPIMethods = (): APIInterface => ({
  blocks: {
    isSyncingFromYjs: false,
    isPointerDragActive: false,
    isApplyingRemoteChange: false,
    isRenderingDocument: false,
    clear: vi.fn().mockResolvedValue(undefined),
    render: vi.fn().mockResolvedValue(undefined),
    renderFromHTML: vi.fn().mockResolvedValue(undefined),
    importMarkdown: vi.fn().mockResolvedValue({ blocks: [] }),
    exportMarkdown: vi.fn().mockResolvedValue(''),
    delete: vi.fn().mockResolvedValue(undefined),
    move: vi.fn(),
    getBlockByIndex: vi.fn(),
    getById: vi.fn(),
    getCurrentBlockIndex: vi.fn(() => 0),
    getBlockIndex: vi.fn(),
    getBlockByElement: vi.fn(),
    getChildren: vi.fn(() => []),
    getBlocksCount: vi.fn(() => 0),
    insert: vi.fn(),
    insertAt: vi.fn(),
    create: vi.fn(),
    moveTo: vi.fn(),
    insertMany: vi.fn(() => []),
    composeBlockData: vi.fn().mockResolvedValue({}),
    update: vi.fn().mockResolvedValue(createMockBlockAPI()),
    convert: vi.fn().mockResolvedValue(createMockBlockAPI()),
    stopBlockMutationWatching: vi.fn(),
    startBlockMutationWatching: vi.fn(),
    splitBlock: vi.fn().mockReturnValue(createMockBlockAPI()),
    setBlockParent: vi.fn(),
    insertInsideParent: vi.fn().mockReturnValue(createMockBlockAPI()),
  },
  caret: {
    setToFirstBlock: vi.fn(() => false),
    setToLastBlock: vi.fn(() => false),
    setToPreviousBlock: vi.fn(() => false),
    setToNextBlock: vi.fn(() => false),
    setToBlock: vi.fn(() => false),
    focus: vi.fn(() => false),
    updateLastCaretAfterPosition: vi.fn(),
  },
  tools: {
    getBlockTools: vi.fn(() => []),
    getToolsConfig: vi.fn(() => ({ tools: undefined })),
    update: vi.fn(),
    setInlineToolbar: vi.fn(),
    isInstalled: vi.fn(() => false),
  },
  handlers: {
    set: vi.fn(),
  },
  uploader: {
    uploadByFile: vi.fn(async (file: File) => ({ url: `blob:${file.name}` })),
    uploadByUrl: vi.fn(async (url: string) => ({ url })),
    isConfigured: vi.fn(() => false),
  },
  events: {
    on: vi.fn(),
    off: vi.fn(),
    emit: vi.fn(),
  },
  listeners: {
    on: vi.fn(),
    off: vi.fn(),
    offById: vi.fn(),
  },
  notifier: {
    show: vi.fn(),
  },
  media: {
    reportFailure: vi.fn(),
    clearFailure: vi.fn(),
    confirmLeave: vi.fn(),
  },
  sanitizer: {
    clean: vi.fn(() => ''),
  },
  saver: {
    save: vi.fn().mockResolvedValue({ blocks: [] }),
    flush: vi.fn().mockResolvedValue(undefined),
  },
  selection: {
    findParentTag: vi.fn(),
    expandToTag: vi.fn(),
    setFakeBackground: vi.fn(),
    removeFakeBackground: vi.fn(),
    clearFakeBackground: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
  },
  marks: {
    has: vi.fn(),
    find: vi.fn(),
    read: vi.fn(),
    apply: vi.fn(),
    remove: vi.fn(),
    toggle: vi.fn(),
  },
  styles: {
    block: 'blok-block',
    inlineToolButton: 'blok-inline-tool-button',
    inlineToolButtonActive: 'blok-inline-tool-button--active',
    input: 'blok-input',
    loader: 'blok-loader',
    button: 'blok-button',
    settingsButton: 'blok-settings-button',
    settingsButtonActive: 'blok-settings-button--active',
    settingsButtonFocused: 'blok-settings-button--focused',
    settingsButtonFocusedAnimated: 'blok-settings-button--focused-animated',
  },
  toolbar: {
    close: vi.fn(),
    open: vi.fn(),
    toggleBlockSettings: vi.fn(),
    toggleToolbox: vi.fn(),
    setHidden: vi.fn(),
    setPosition: vi.fn(),
  },
  inlineToolbar: {
    close: vi.fn(),
    open: vi.fn(),
  },
  tooltip: {
    show: vi.fn(),
    hide: vi.fn(),
    onHover: vi.fn(),
  },
  i18n: {
    t: vi.fn((key: string) => key),
    has: vi.fn(() => false),
    getEnglishTranslation: vi.fn(() => ''),
    getLocale: vi.fn(() => 'en'),
  },
  readOnly: {
    toggle: vi.fn().mockResolvedValue(false),
    set: vi.fn().mockResolvedValue(false),
    isEnabled: false,
    togglesInPlace: true as const,
  },
  history: {
    undo: vi.fn(),
    redo: vi.fn(),
    canUndo: vi.fn(() => false),
    canRedo: vi.fn(() => false),
    clear: vi.fn(),
    track: vi.fn(() => ({ get: vi.fn(), set: vi.fn() })),
    latestStep: vi.fn(() => undefined),
    undoStep: vi.fn(() => false),
    beginDraft: vi.fn<APIInterface['history']['beginDraft']>(),
    discardDraft: vi.fn<APIInterface['history']['discardDraft']>(),
  },
  ui: {
    isMobile: false,
    nodes: {
      wrapper: document.createElement('div'),
      redactor: document.createElement('div'),
    },
  },
  theme: {} as APIInterface['theme'],
  contrast: {} as APIInterface['contrast'],
  viewState: {} as APIInterface['viewState'],
  agent: {
    tools: () => Promise.resolve([]),
    guidance: () => Promise.resolve(''),
    mcpConfig: () => Promise.resolve({ manifest: { formatVersion: 1, blocks: [] }, overrides: {}, warnings: [] }),
    begin: () => {
      throw new Error('Agent turns are not used by this fixture.');
    },
    state: { status: 'idle' },
    subscribe: () => () => undefined,
    ask: () => {
      throw new Error('The assistant is not used by this fixture.');
    },
    openAssistant: () => undefined,
  },
  rectangleSelection: {} as APIInterface['rectangleSelection'],
  config: {},
});

/**
 * Create a mock API class instance
 * Uses Object.create to extend API prototype and define properties
 */
const createMockAPI = (): API => {
  const apiMethods = createMockAPIMethods();

  // Create a mock that extends API.prototype with necessary properties
  // Property descriptors must be properly typed to avoid unsafe assignment
  const propertyDescriptors: PropertyDescriptorMap & {
    Blok: PropertyDescriptor;
    config: PropertyDescriptor;
    eventsDispatcher: PropertyDescriptor;
    listeners: PropertyDescriptor;
    nodes: PropertyDescriptor;
    readOnlyMutableListeners: PropertyDescriptor;
  } = {
    Blok: { value: {}, writable: false, enumerable: true, configurable: true },
    config: { value: {}, writable: false, enumerable: true, configurable: true },
    eventsDispatcher: { value: null, writable: false, enumerable: true, configurable: true },
    listeners: { value: null, writable: false, enumerable: true, configurable: true },
    nodes: { value: {}, writable: false, enumerable: true, configurable: true },
    readOnlyMutableListeners: { value: null, writable: false, enumerable: true, configurable: true },
  };

  const api = Object.create(API.prototype, propertyDescriptors) as API;

  // Override the methods getter to return our mock methods
  Object.defineProperty(api, 'methods', {
    get() { return apiMethods; },
    enumerable: true,
    configurable: true,
  });

  return api;
};

/**
 * Every option object handed to a mock Tool's constructor, newest last.
 * Lets a test assert what the Tool actually received (e.g. `origin`) without
 * reaching into Block internals.
 */
const constructedToolOptions: BlockToolConstructorOptions<BlockToolData, Record<string, unknown>>[] = [];

/**
 * Create a mock BlockToolConstructable class
 * Direct return without type assertion - the class implements BlockTool
 * and has the required constructor signature
 *
 * Uses explicit generic parameter to avoid 'any' type inference from defaults
 */
const createMockConstructable = (): BlockToolConstructable => {
  // Create a type-safe constructable that satisfies the BlockTool interface
  class MockBlockTool implements BlockTool {
    public data: BlockToolData;
    public block: BlockAPI;
    public readOnly: boolean;
    public api: APIInterface;
    public config?: Record<string, unknown>;

    constructor(options: BlockToolConstructorOptions<BlockToolData, Record<string, unknown>>) {
      // Explicitly type the assignments to avoid unsafe assignment from generic defaults
      this.data = options.data;
      this.block = options.block;
      this.readOnly = options.readOnly;
      this.api = options.api;
      this.config = options.config;
      constructedToolOptions.push(options);
    }

    render(): HTMLElement {
      return document.createElement('div');
    }

    save(_block: HTMLElement): BlockToolData {
      return this.data;
    }

    rendered?(): void {}
  }

  return MockBlockTool;
};

/**
 * Create a mock BlockToolAdapter
 */
const createMockToolAdapter = (options: {
  name?: string;
  sanitizeConfig?: SanitizerConfig;
  conversionConfig?: ConversionConfig;
  settings?: Record<string, unknown>;
} = {}): BlockToolAdapter => {
  const mockConstructable = createMockConstructable();
  const mockAPI = createMockAPI();

  const adapter = new BlockToolAdapter({
    name: options.name ?? 'paragraph',
    constructable: mockConstructable,
    api: mockAPI.methods,
    config: options.settings ?? {},
    isDefault: false,
    isInternal: true,
  });

  return adapter;
};

/**
 * Create a ToolsCollection with mock tools
 */
const createMockToolsCollection = (toolNames: string[] = ['paragraph']): ToolsCollection<BlockToolAdapter> => {
  const collection = new ToolsCollection<BlockToolAdapter>();

  for (const name of toolNames) {
    const adapter = createMockToolAdapter({ name });
    collection.set(name, adapter);
  }

  return collection;
};

/**
 * Create mock module instances with ReadOnly
 */
const createMockModuleInstances = () => ({
  ReadOnly: {
    isEnabled: false,
  },
});

/**
 * Create mock dependencies for BlockFactory
 */
const createMockDependencies = (): BlockFactoryDependencies => ({
  API: createMockAPI(),
  eventsDispatcher: new EventsDispatcher<BlokEventMap>(),
  tools: createMockToolsCollection(['paragraph', 'header', 'list']),
  moduleInstances: createMockModuleInstances() as never,
});

describe('BlockFactory', () => {
  let factory: BlockFactory;
  let dependencies: BlockFactoryDependencies;
  let bindBlockEventsFn: (block: Block) => void;

  beforeEach(() => {
    vi.clearAllMocks();
    constructedToolOptions.length = 0;
    dependencies = createMockDependencies();
    // Create a mock function compatible with the expected type
    const mockFn = vi.fn((_block: Block) => {});
    bindBlockEventsFn = mockFn;
    factory = new BlockFactory(dependencies, bindBlockEventsFn, vi.fn());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /**
   * C3: create-vs-restore signal on the tool contract. A container Tool that
   * seeds default children has to tell "the author just made me" from "I am
   * being re-materialised" (document load, undo/redo replay, paste, the
   * off-tree probe) — otherwise it fabricates phantom children while the real
   * ones are still in flight.
   */
  describe('block origin', () => {
    it('hands the caller-declared origin to the Tool constructor', () => {
      factory.composeBlock({
        tool: 'paragraph',
        origin: 'load',
      });

      expect(constructedToolOptions.at(-1)?.origin).toBe('load');
    });

    it.each(['user', 'api', 'convert', 'paste', 'replay', 'probe'] as const)(
      'hands through the «%s» origin verbatim',
      (origin) => {
        factory.composeBlock({
          tool: 'paragraph',
          origin,
        });

        expect(constructedToolOptions.at(-1)?.origin).toBe(origin);
      }
    );

    it('defaults an un-updated call site to «api», never to a user gesture', () => {
      factory.composeBlock({ tool: 'paragraph' });

      expect(constructedToolOptions.at(-1)?.origin).toBe('api');
    });
  });

  describe('composeBlock', () => {
    it('creates a Block with default options', () => {
      const options: ComposeBlockOptions = {
        tool: 'paragraph',
      };

      const block = factory.composeBlock(options);

      expect(block).toBeInstanceOf(Block);
      expect(block.name).toBe('paragraph');
    });

    it('creates a Block with provided data', () => {
      const data: BlockToolData = { text: 'Hello World' };
      const tunes: { [name: string]: BlockTuneData } = { alignment: 'center' };

      const block = factory.composeBlock({
        tool: 'paragraph',
        data,
        id: 'V1StGXR8_Z',
        tunes,
        bindEventsImmediately: true,
      });

      expect(block.id).toBe('V1StGXR8_Z');
    });

    it('creates a Block with parentId and contentIds', () => {
      const block = factory.composeBlock({
        tool: 'paragraph',
        parentId: 'parent-block-id',
        contentIds: ['child-1', 'child-2'],
      });

      expect(block.parentId).toBe('parent-block-id');
      expect(block.contentIds).toEqual(['child-1', 'child-2']);
    });

    it('throws error for unknown tool', () => {
      expect(() => {
        factory.composeBlock({ tool: 'unknown-tool' });
      }).toThrow('Could not compose Block. Tool «unknown-tool» not found.');
    });

    it('creates Block for valid tool name', () => {
      const block = factory.composeBlock({ tool: 'header' });

      expect(block.name).toBe('header');
    });

    it('binds block events immediately when bindEventsImmediately is true', () => {
      const block = factory.composeBlock({
        tool: 'paragraph',
        bindEventsImmediately: true,
      });

      expect(block.name).toBe('paragraph');
      expect(bindBlockEventsFn).toHaveBeenCalledTimes(1);
    });

    it('defers event binding via requestIdleCallback when bindEventsImmediately is false', () => {
      const block = factory.composeBlock({
        tool: 'paragraph',
        bindEventsImmediately: false,
      });

      expect(block.name).toBe('paragraph');
      expect(bindBlockEventsFn).not.toHaveBeenCalled();
      // requestIdleCallback should be called via polyfill
      expect(window.requestIdleCallback).toHaveBeenCalled();
    });

    it('does not bind events in read-only mode', () => {
      const readOnlyDependencies = createMockDependencies();
      (readOnlyDependencies.moduleInstances as { ReadOnly: { isEnabled: boolean } }).ReadOnly.isEnabled = true;
      const readOnlyFactory = new BlockFactory(readOnlyDependencies, bindBlockEventsFn, vi.fn());

      const block = readOnlyFactory.composeBlock({
        tool: 'paragraph',
        bindEventsImmediately: true,
      });

      expect(block.name).toBe('paragraph');
      expect(bindBlockEventsFn).not.toHaveBeenCalled();
    });

    it('passes correct parameters to Block constructor', () => {
      const data: BlockToolData = { text: 'Test content' };
      const tunes: { [name: string]: BlockTuneData } = { alignment: 'left' };

      const block = factory.composeBlock({
        tool: 'paragraph',
        data,
        id: 'AbCdEfGhIj',
        tunes,
        parentId: 'parent-id',
        contentIds: ['child-1'],
      });

      expect(block.id).toBe('AbCdEfGhIj');
    });

    it('creates Block with empty data when not provided', () => {
      const block = factory.composeBlock({ tool: 'paragraph' });

      // Block should be created without error
      expect(block).toBeInstanceOf(Block);
    });

    it('creates Block with empty tunes when not provided', () => {
      const block = factory.composeBlock({ tool: 'paragraph' });

      expect(block).toBeInstanceOf(Block);
    });

    it('coerces null data to an empty object before it reaches the tool', () => {
      const adapter = factory.getTool('paragraph');

      if (adapter === undefined) {
        throw new Error('paragraph tool is not registered in the test factory');
      }

      const createSpy = vi.spyOn(adapter, 'create');

      const block = factory.composeBlock({
        tool: 'paragraph',
        data: null as unknown as BlockToolData,
      });

      expect(block).toBeInstanceOf(Block);
      expect(createSpy.mock.calls[0][0]).toEqual({});
    });

    it('generates a fresh id when a null id arrives from a wire DTO', () => {
      const block = factory.composeBlock({
        tool: 'paragraph',
        id: null as unknown as string,
      });

      expect(typeof block.id).toBe('string');
      expect(block.id.length).toBeGreaterThan(0);
    });

    it('runs the tool upgradeData hook over stored data before the tool sees it', () => {
      const adapter = factory.getTool('paragraph');

      if (adapter === undefined) {
        throw new Error('paragraph tool is not registered in the test factory');
      }

      const upgradeSpy = vi.spyOn(adapter, 'upgradeData')
        .mockImplementation((data: BlockToolData) => ({ ...data, migrated: true }));
      const createSpy = vi.spyOn(adapter, 'create');

      factory.composeBlock({ tool: 'paragraph', data: { legacy: 'shape' } });

      expect(upgradeSpy).toHaveBeenCalledWith({ legacy: 'shape' });
      // The tool is constructed with the UPGRADED data, not the stored data.
      expect(createSpy.mock.calls[0][0]).toEqual({ legacy: 'shape', migrated: true });
    });

    it('applies a host-supplied config migration over stored data before construction', () => {
      const migratingDependencies = createMockDependencies();

      migratingDependencies.migrations = {
        paragraph: (data) => ({ ...data, host: true }),
      };
      const migratingFactory = new BlockFactory(migratingDependencies, bindBlockEventsFn, vi.fn());

      const adapter = migratingFactory.getTool('paragraph');

      if (adapter === undefined) {
        throw new Error('paragraph tool is not registered in the test factory');
      }

      const createSpy = vi.spyOn(adapter, 'create');

      migratingFactory.composeBlock({ tool: 'paragraph', data: { text: 'x' } });

      expect(createSpy.mock.calls[0][0]).toEqual({ text: 'x', host: true });
    });

    it('runs the config migration AFTER the tool upgradeData hook', () => {
      const migratingDependencies = createMockDependencies();

      migratingDependencies.migrations = {
        paragraph: (data) => ({ ...data, order: [...((data as { order?: string[] }).order ?? []), 'config'] }),
      };
      const migratingFactory = new BlockFactory(migratingDependencies, bindBlockEventsFn, vi.fn());

      const adapter = migratingFactory.getTool('paragraph');

      if (adapter === undefined) {
        throw new Error('paragraph tool is not registered in the test factory');
      }

      vi.spyOn(adapter, 'upgradeData')
        .mockImplementation((data: BlockToolData) => ({ ...data, order: ['upgrade'] }));
      const createSpy = vi.spyOn(adapter, 'create');

      migratingFactory.composeBlock({ tool: 'paragraph', data: {} });

      // upgradeData ran first, then the host config migration appended on top.
      expect(createSpy.mock.calls[0][0]).toEqual({ order: ['upgrade', 'config'] });
    });

    it('falls back to the pre-migration data when a config migration throws', () => {
      const migratingDependencies = createMockDependencies();

      migratingDependencies.migrations = {
        paragraph: () => { throw new Error('bad migration'); },
      };
      const migratingFactory = new BlockFactory(migratingDependencies, bindBlockEventsFn, vi.fn());

      const adapter = migratingFactory.getTool('paragraph');

      if (adapter === undefined) {
        throw new Error('paragraph tool is not registered in the test factory');
      }

      const createSpy = vi.spyOn(adapter, 'create');

      const block = migratingFactory.composeBlock({ tool: 'paragraph', data: { text: 'safe' } });

      expect(block).toBeInstanceOf(Block);
      expect(createSpy.mock.calls[0][0]).toEqual({ text: 'safe' });
    });
  });

  describe('hasTool', () => {
    it('returns true for existing tool', () => {
      expect(factory.hasTool('paragraph')).toBe(true);
      expect(factory.hasTool('header')).toBe(true);
      expect(factory.hasTool('list')).toBe(true);
    });

    it('returns false for non-existing tool', () => {
      expect(factory.hasTool('unknown-tool')).toBe(false);
      expect(factory.hasTool('')).toBe(false);
    });
  });

  describe('getTool', () => {
    it('returns tool adapter for existing tool', () => {
      const tool = factory.getTool('paragraph');

      expect(tool).toBeDefined();
      expect(tool?.name).toBe('paragraph');
    });

    it('returns undefined for non-existing tool', () => {
      const tool = factory.getTool('unknown-tool');

      expect(tool).toBeUndefined();
    });
  });

  describe('a change made before the idle bind', () => {
    const createWiredFactory = (): { factory: BlockFactory; onBlockMutated: ReturnType<typeof vi.fn>; listenersOn: ReturnType<typeof vi.fn> } => {
      const onBlockMutated = vi.fn();
      const listenersOn = vi.fn();
      const binder = new BlockEventBinder({
        blockEvents: { keydown: vi.fn(), keyup: vi.fn(), input: vi.fn(), handleCommandX: vi.fn() } as never,
        listeners: { on: listenersOn, clearAll: vi.fn() },
        eventsDispatcher: dependencies.eventsDispatcher,
        getBlockIndex: () => 0,
        onBlockMutated,
      });

      return {
        factory: new BlockFactory(dependencies, (block) => binder.bindBlockEvents(block), (block) => binder.bindBlockChanges(block)),
        onBlockMutated,
        listenersOn,
      };
    };

    const originalRequestIdleCallback = window.requestIdleCallback;

    afterEach(() => {
      window.requestIdleCallback = originalRequestIdleCallback;
    });

    it('reaches the block manager even if the idle callback has not run', () => {
      // The idle callback never runs: under load a browser can starve it.
      window.requestIdleCallback = vi.fn(() => 1);
      const { factory: wired, onBlockMutated, listenersOn } = createWiredFactory();

      const block = wired.composeBlock({ tool: 'paragraph', bindEventsImmediately: false });

      block.dispatchChange();

      expect(onBlockMutated).toHaveBeenCalledTimes(1);
      expect(onBlockMutated.mock.calls[0][1]).toBe(block);
      // DOM listeners stay deferred: binding them per block is the load cost.
      expect(listenersOn).not.toHaveBeenCalled();
    });
  });

  describe('requestIdleCallback behavior', () => {
    it('executes deferred callback eventually', async () => {
      const block = factory.composeBlock({
        tool: 'paragraph',
        bindEventsImmediately: false,
      });

      expect(block.name).toBe('paragraph');
      // Wait for the setTimeout in the polyfill to execute
      await new Promise(resolve => setTimeout(resolve, 10));

      expect(bindBlockEventsFn).toHaveBeenCalledTimes(1);
    });
  });
});
