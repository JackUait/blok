import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { BlokConfig, OutputBlockData, OutputData, ToolConstructable } from '../../../types';
import type { BlokModules } from '../../../src/types-internal/blok-modules';
import { CriticalError } from '../../../src/components/errors/critical';
import { BOOT_SHEET_WAIT_MS, TOOL_SHEETS } from '../../../src/components/utils/lazy-styles';
import type * as LazyStyles from '../../../src/components/utils/lazy-styles';

const mockRegistry = vi.hoisted(() => ({
  dom: {
    get: vi.fn(),
    isElement: vi.fn(),
  },
  utils: {
    isObject: vi.fn(),
    isString: vi.fn(),
    isEmpty: vi.fn(),
    setLogLevel: vi.fn(),
    log: vi.fn(),
  },
  modules: {
    i18nSetDictionary: vi.fn(),
    i18nPrepare: vi.fn(() => Promise.resolve()),
    toolsPrepare: vi.fn(),
    uiPrepare: vi.fn(),
    uiCheckEmptiness: vi.fn(),
    blockManagerPrepare: vi.fn(),
    pastePrepare: vi.fn(),
    blockSelectionPrepare: vi.fn(),
    rectangleSelectionPrepare: vi.fn(),
    crossBlockSelectionPrepare: vi.fn(),
    readOnlyPrepare: vi.fn(),
    rendererPrepare: vi.fn(),
    rendererRender: vi.fn((_blocks: OutputBlockData[]) => Promise.resolve()),
    modificationsObserverPrepare: vi.fn(),
    modificationsObserverEnable: vi.fn(),
    caretPrepare: vi.fn(),
    caretSetToBlock: vi.fn(),
  },
}));

const mockLoadSheet = vi.hoisted(() => vi.fn((_name: string) => Promise.resolve()));

vi.mock('../../../src/components/utils/lazy-styles', async (importOriginal) => ({
  ...(await importOriginal<typeof LazyStyles>()),
  loadSheet: mockLoadSheet,
  loadSheets: (names: string[]) => Promise.all(names.map((name) => mockLoadSheet(name))),
}));

vi.mock('../../../src/components/dom', () => ({
  __esModule: true,
  Dom: {
    get: mockRegistry.dom.get,
    isElement: mockRegistry.dom.isElement,
  },
}));

vi.mock('../../../src/components/utils', () => ({
  __esModule: true,
  isObject: mockRegistry.utils.isObject,
  isString: mockRegistry.utils.isString,
  isEmpty: mockRegistry.utils.isEmpty,
  setLogLevel: mockRegistry.utils.setLogLevel,
  log: mockRegistry.utils.log,
  LogLevels: {
    VERBOSE: 'VERBOSE',
    INFO: 'INFO',
  },
}));

// I18n is now an instance-based module registered in modules list, not a static class

vi.mock('../../../src/components/modules', () => {
  /**
   * Minimal I18n module stub used in Core tests.
   */
  class MockI18n {
    public state?: BlokModules;
    public prepare = mockRegistry.modules.i18nPrepare;
    public setDictionary = mockRegistry.modules.i18nSetDictionary;
    public t = vi.fn((key: string) => key);
    public has = vi.fn(() => false);
  }

  /**
   * Minimal Tools module stub used in Core tests.
   */
  class MockTools {
    public state?: BlokModules;
    public prepare = mockRegistry.modules.toolsPrepare;
  }

  /**
   * Minimal UI module stub used in Core tests.
   */
  class MockUI {
    public state?: BlokModules;
    public prepare = mockRegistry.modules.uiPrepare;
    public checkEmptiness = mockRegistry.modules.uiCheckEmptiness;
    public showLoading = (): void => {};
    public hideLoading = async (): Promise<void> => {};
  }

  /**
   * Minimal BlockManager module stub used in Core tests.
   */
  class MockBlockManager {
    public state?: BlokModules;
    public prepare = mockRegistry.modules.blockManagerPrepare;
    public blocks = [ { id: 'block-1' } ];
  }

  /**
   * Minimal Paste module stub used in Core tests.
   */
  class MockPaste {
    public state?: BlokModules;
    public prepare = mockRegistry.modules.pastePrepare;
    public warm = vi.fn();
  }

  /**
   * Minimal BlockSelection module stub used in Core tests.
   */
  class MockBlockSelection {
    public state?: BlokModules;
    public prepare = mockRegistry.modules.blockSelectionPrepare;
  }

  /**
   * Minimal RectangleSelection module stub used in Core tests.
   */
  class MockRectangleSelection {
    public state?: BlokModules;
    public prepare = mockRegistry.modules.rectangleSelectionPrepare;
  }

  /**
   * Minimal CrossBlockSelection module stub used in Core tests.
   */
  class MockCrossBlockSelection {
    public state?: BlokModules;
    public prepare = mockRegistry.modules.crossBlockSelectionPrepare;
  }

  /**
   * Minimal ReadOnly module stub used in Core tests.
   */
  class MockReadOnly {
    public state?: BlokModules;
    public prepare = mockRegistry.modules.readOnlyPrepare;
  }

  /**
   * Minimal Renderer module stub used in Core tests.
   */
  class MockRenderer {
    public state?: BlokModules;
    public prepare = mockRegistry.modules.rendererPrepare;
    public render = mockRegistry.modules.rendererRender;
  }

  /**
   * Minimal ModificationsObserver module stub used in Core tests.
   */
  class MockModificationsObserver {
    public state?: BlokModules;
    public prepare = mockRegistry.modules.modificationsObserverPrepare;
    public enable = mockRegistry.modules.modificationsObserverEnable;
  }

  /**
   * Minimal Caret module stub used in Core tests.
   */
  class MockCaret {
    public state?: BlokModules;
    public prepare = mockRegistry.modules.caretPrepare;
    public setToBlock = mockRegistry.modules.caretSetToBlock;

    /**
     * Provides the caret positions map required by Core.
     */
    public get positions(): { START: string } {
      return {
        START: 'start',
      };
    }
  }

  /**
   * Minimal YjsManager module stub used in Core tests.
   */
  class MockYjsManager {
    public state?: BlokModules;
    public loadPage = (): void => {};
  }

  return {
    __esModule: true,
    Modules: {
      YjsManager: MockYjsManager,
      I18n: MockI18n,
      Tools: MockTools,
      UI: MockUI,
      BlockManager: MockBlockManager,
      Paste: MockPaste,
      BlockSelection: MockBlockSelection,
      RectangleSelection: MockRectangleSelection,
      CrossBlockSelection: MockCrossBlockSelection,
      ReadOnly: MockReadOnly,
      Renderer: MockRenderer,
      ModificationsObserver: MockModificationsObserver,
      Caret: MockCaret,
    },
  };
});

const { dom, utils, modules: moduleMocks } = mockRegistry;
const { get: mockDomGet, isElement: mockDomIsElement } = dom;
const {
  isObject: mockIsObject,
  isString: mockIsString,
  isEmpty: mockIsEmpty,
  log: mockLog,
} = utils;
const {
  uiCheckEmptiness: mockUICheckEmptiness,
  pastePrepare: mockPastePrepare,
  readOnlyPrepare: mockReadOnlyPrepare,
  rendererRender: mockRendererRender,
  modificationsObserverEnable: mockModificationsObserverEnable,
  caretSetToBlock: mockCaretSetToBlock,
} = moduleMocks;

// Import Core after mocks are configured
import { Core } from '../../../src/components/core';

const createReadyCore = async (config?: BlokConfig | string): Promise<Core> => {
  const core = new Core(config);

  await core.isReady;

  return core;
};

describe('Core', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockDomIsElement.mockReturnValue(true);
    mockDomGet.mockImplementation((id: string) => ({ id }));

    mockIsObject.mockImplementation(
      (value: unknown): value is Record<string, unknown> =>
        typeof value === 'object' && value !== null && !Array.isArray(value)
    );
    mockIsString.mockImplementation((value: unknown): value is string => typeof value === 'string');
    mockIsEmpty.mockImplementation((value: unknown): boolean => {
      if (value == null) {
        return true;
      }

      if (Array.isArray(value)) {
        return value.length === 0;
      }

      if (typeof value === 'object') {
        return Object.keys(value).length === 0;
      }

      return false;
    });

    mockRendererRender.mockResolvedValue(undefined);
  });

  describe('configuration', () => {
    it('retains provided data and i18n configuration', async () => {
      const config: BlokConfig = {
        holder: 'holder',
        defaultBlock: 'header',
        data: {
          blocks: [
            {
              id: '1',
              type: 'quote',
              data: { text: 'Hello' },
            },
          ],
        },
        i18n: {
          direction: 'rtl',
          messages: {
            'toolNames.text': 'Paragraph',
          },
        },
      };

      const core = await createReadyCore(config);

      expect(core.configuration.defaultBlock).toBe('header');
      expect(core.configuration.data).toEqual(config.data);
      expect(core.configuration.i18n?.direction).toBe('rtl');
      expect(core.configuration.i18n?.messages).toEqual({ 'toolNames.text': 'Paragraph' });
    });

    it('does not synthesize an onChange handler when the host configured none', async () => {
      /**
       * The PRESENCE of `onChange`/`onSave` is the arming signal for the whole
       * change-observation pipeline (`ModificationsObserver.particularBlockChanged`
       * bails when neither is a function), and all three framework adapters go out
       * of their way to omit the key when their host passes no handler.
       *
       * Defaulting `onChange` to a no-op here would silently satisfy that gate for
       * EVERY editor, turning the gate into dead code and making the published
       * contract on `BlokConfig.onChange` a lie — which is exactly what pushes
       * hosts into passing an always-truthy dummy handler "to arm the pipeline".
       */
      const core = await createReadyCore({ holder: 'holder' });

      expect(core.configuration.onChange).toBeUndefined();
    });

    // `server` must be gone by the time anything downstream reads the config —
    // no module is allowed to learn the key exists.
    it('expands the server shorthand into the options that already exist', async () => {
      const core = await createReadyCore({
        holder: 'holder',
        server: 'https://blok.example.com/',
        tools: { bookmark: class {} as unknown as ToolConstructable },
      });
      const bookmark = core.configuration.tools?.bookmark;
      const bookmarkConfig = typeof bookmark === 'object' && bookmark !== null && 'config' in bookmark
        ? bookmark.config
        : undefined;

      expect(core.configuration.uploader?.uploadByFile).toBeTypeOf('function');
      expect(bookmarkConfig?.endpoint).toBe('https://blok.example.com/unfurl');
    });
  });

  describe('validate', () => {
    it('throws when holder element is missing', async () => {
      const core = await createReadyCore();

      mockDomGet.mockImplementation((id: string) => {
        if (id === 'missing') {
          return undefined;
        }

        return { id };
      });

      core.configuration = {
        holder: 'missing',
      };

      expect(() => core.validate()).toThrow('element with ID «missing» is missing. Pass correct holder\'s ID.');
    });

    it('throws when holder is not a DOM element', async () => {
      const core = await createReadyCore();

      mockDomIsElement.mockReturnValue(false);

      core.configuration = {
        holder: {} as unknown as HTMLElement,
      };

      expect(() => core.validate()).toThrow('«holder» value must be an Element node');
    });
  });

  describe('modules initialization', () => {
    it('constructs modules and provides state without self references', async () => {
      const core = await createReadyCore();
      const { moduleInstances } = core;

      expect(moduleInstances.Tools).toBeDefined();
      expect(moduleInstances.UI).toBeDefined();

      const toolsState = moduleInstances.Tools.state as Partial<BlokModules>;

      expect(toolsState.Tools).toBeUndefined();
      expect(toolsState.UI).toBe(moduleInstances.UI);
      expect(toolsState.BlockManager).toBe(moduleInstances.BlockManager);
    });
  });

  describe('start', () => {
    it('prepares all required modules', async () => {
      const core = await createReadyCore();

      // Verify observable outcome: modules are initialized and ready
      expect(core.moduleInstances.Tools).toBeDefined();
      expect(core.moduleInstances.UI).toBeDefined();
      expect(core.moduleInstances.BlockManager).toBeDefined();
      expect(core.moduleInstances.Paste).toBeDefined();
      expect(core.moduleInstances.BlockSelection).toBeDefined();
      expect(core.moduleInstances.RectangleSelection).toBeDefined();
      expect(core.moduleInstances.CrossBlockSelection).toBeDefined();
      expect(core.moduleInstances.ReadOnly).toBeDefined();
    });

    it('fetches the font sheet and the configured tools\' sheets before any module prepares', async () => {
      class Sheeted {
        public static get [TOOL_SHEETS](): string[] {
          return ['database'];
        }
      }
      class Inherited extends Sheeted {}
      const core = await createReadyCore({ holder: 'blok', tools: { a: Inherited, b: { class: Sheeted } } } as unknown as BlokConfig);
      const order: string[] = [];

      mockLoadSheet.mockClear();
      mockLoadSheet.mockImplementation((name) => {
        order.push(`load ${name}`);

        return Promise.resolve();
      });
      mockRegistry.modules.i18nPrepare.mockImplementationOnce(() => {
        order.push('i18n');

        return Promise.resolve();
      });

      await core.start();
      mockLoadSheet.mockImplementation(() => Promise.resolve());

      expect(order.slice(0, 3)).toEqual(['load fonts', 'load database', 'i18n']);
    });

    it.each([
      ['with an assistant, also fetches the Ask AI sheet before any module prepares', { assistant: { model: () => undefined } }, ['load fonts', 'load askai', 'i18n']],
      ['without an assistant, never fetches the Ask AI sheet', undefined, ['load fonts', 'i18n']],
    ])('%s', async (_title, agent, expected) => {
      const core = await createReadyCore({ holder: 'blok', ...(agent === undefined ? {} : { agent }) } as unknown as BlokConfig);
      const order: string[] = [];

      mockLoadSheet.mockClear();
      mockLoadSheet.mockImplementation((name) => {
        order.push(`load ${name}`);

        return Promise.resolve();
      });
      mockRegistry.modules.i18nPrepare.mockImplementationOnce(() => {
        order.push('i18n');

        return Promise.resolve();
      });

      await core.start();
      mockLoadSheet.mockImplementation(() => Promise.resolve());

      expect(order.slice(0, expected.length)).toEqual(expected);
    });

    it('becomes ready when a boot sheet stalls, after a short wait', async () => {
      vi.useFakeTimers();
      try {
        mockLoadSheet.mockImplementation(() => new Promise<void>(() => undefined));
        const core = new Core();
        const settled = { ready: false };

        void core.isReady.then(() => {
          settled.ready = true;
        });
        await vi.advanceTimersByTimeAsync(BOOT_SHEET_WAIT_MS - 1);
        expect(settled.ready).toBe(false);

        await vi.advanceTimersByTimeAsync(1);
        expect(settled.ready).toBe(true);
      } finally {
        mockLoadSheet.mockImplementation(() => Promise.resolve());
        vi.useRealTimers();
      }
    });

    it('warms the toolbox preview sheet and the paste code when the page is idle after ready', async () => {
      const idle: Array<() => void> = [];

      vi.stubGlobal('requestIdleCallback', (callback: () => void) => {
        idle.push(callback);

        return idle.length;
      });
      try {
        const core = await createReadyCore();
        const paste = core.moduleInstances.Paste as unknown as { warm: ReturnType<typeof vi.fn> };

        expect(mockLoadSheet).not.toHaveBeenCalledWith('block-preview');
        expect(paste.warm).not.toHaveBeenCalled();

        idle.forEach((callback) => callback());
        expect(mockLoadSheet).toHaveBeenCalledWith('block-preview');
        expect(paste.warm).toHaveBeenCalledTimes(1);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('finishes start only once the sheets are in, so no block renders before them', async () => {
      const core = await createReadyCore();
      const settled = { start: false };
      const release = { fonts: (): void => undefined };

      mockLoadSheet.mockImplementation((name) => (name === 'fonts'
        ? new Promise<void>((resolve) => {
          release.fonts = resolve;
        })
        : Promise.resolve()));

      const started = core.start().then(() => {
        settled.start = true;
      });

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(settled.start).toBe(false);

      release.fonts();
      await started;
      mockLoadSheet.mockImplementation(() => Promise.resolve());
      expect(settled.start).toBe(true);
    });

    it('logs warning when non-critical module fails to prepare', async () => {
      const core = await createReadyCore();
      const nonCriticalError = new Error('skip me');

      mockPastePrepare.mockImplementationOnce(() => {
        throw nonCriticalError;
      });

      await expect(core.start()).resolves.toBeUndefined();
      expect(mockLog).toHaveBeenCalledWith('Module Paste was skipped because of %o', 'warn', nonCriticalError);
    });

    it('rethrows when a module fails with CriticalError', async () => {
      const core = await createReadyCore();

      mockReadOnlyPrepare.mockImplementationOnce(() => {
        throw new CriticalError('read-only failure');
      });

      await expect(core.start()).rejects.toThrow('read-only failure');
    });
  });

  describe('persistence', () => {
    const SAVED = {
      blocks: [{ id: 'p1', type: 'paragraph', data: { text: 'saved' } }],
    };

    it('renders the persisted document instead of the default block', async () => {
      const load = vi.fn().mockResolvedValue(SAVED);
      const core = await createReadyCore({
        holder: 'holder',
        persistence: { load, save: async (): Promise<void> => {} },
      });

      expect(load).toHaveBeenCalledTimes(1);
      expect(core.configuration.data?.blocks).toEqual([expect.objectContaining({ data: { text: 'saved' } })]);
      expect(mockRendererRender).toHaveBeenCalledWith([expect.objectContaining({ data: { text: 'saved' } })]);
    });

    // Data the host passed is theirs and wins; loading over it would discard it.
    it('does not load when the host supplied data', async () => {
      const load = vi.fn().mockResolvedValue(SAVED);

      await createReadyCore({
        holder: 'holder',
        data: { blocks: [{ id: 'h1', type: 'paragraph', data: { text: 'host' } }] },
        persistence: { load, save: async (): Promise<void> => {} },
      });

      expect(load).not.toHaveBeenCalled();
    });

    // A failed load must NOT degrade to an empty document: one keystroke later
    // autosave would write that emptiness over the user's real document.
    it('fails the boot when the document cannot be loaded', async () => {
      const core = new Core({
        holder: 'holder',
        persistence: {
          load: async (): Promise<null> => {
            throw new Error('offline');
          },
          save: async (): Promise<void> => {},
        },
      });

      await expect(core.isReady).rejects.toThrow('offline');
    });

    it('falls back to the default block when nothing is saved yet', async () => {
      const core = await createReadyCore({
        holder: 'holder',
        persistence: { load: async (): Promise<null> => null, save: async (): Promise<void> => {} },
      });

      expect(core.configuration.data?.blocks).toHaveLength(1);
      expect(core.configuration.data?.blocks[0]?.type).toBe('paragraph');
    });

    // A store that versions its documents answers with an envelope around the
    // document. What renders is what is inside it.
    it('renders the document a versioned load wrapped', async () => {
      const load = vi.fn().mockResolvedValue({ data: SAVED, version: 'v1' });
      const core = await createReadyCore({
        holder: 'holder',
        persistence: { load, save: async (): Promise<void> => {} },
      });

      expect(core.configuration.data?.blocks).toEqual([expect.objectContaining({ data: { text: 'saved' } })]);
      expect(mockRendererRender).toHaveBeenCalledWith([expect.objectContaining({ data: { text: 'saved' } })]);
    });

    // `{ data: null }` is "nothing saved yet", not "an empty document that has
    // a version" — rendering the envelope would put a blank document on screen
    // and autosave would then write it over whatever the store really holds.
    it('treats a versioned envelope holding no document as nothing saved yet', async () => {
      const core = await createReadyCore({
        holder: 'holder',
        persistence: {
          load: async () => ({ data: null, version: 'v1' }),
          save: async (): Promise<void> => {},
        },
      });

      expect(core.configuration.data?.blocks).toHaveLength(1);
      expect(core.configuration.data?.blocks[0]?.type).toBe('paragraph');
    });

    /**
     * `config.data` got a clone, but the renderer was handed a SECOND
     * normalization over the same nested `data` objects the host resolved —
     * and normalization copies the block, never the `data` inside it. A store
     * that answers with frozen state (Redux/Immer) then crashes on the first
     * in-place write a tool makes, and a store that does not gets its cached
     * response mutated underneath it.
     */
    it('hands the renderer a clone, not the loaded document objects', async () => {
      const hostBlockData = { text: 'saved' };
      const hostDocument: OutputData = {
        blocks: [ {
          id: 'p1',
          type: 'paragraph',
          data: hostBlockData,
        } ],
      };

      // Frozen as statements, so the mock keeps `load`'s declared mutable type
      // while the objects the host hands over really are immutable.
      Object.freeze(hostBlockData);
      Object.freeze(hostDocument.blocks);
      Object.freeze(hostDocument);

      await createReadyCore({
        holder: 'holder',
        persistence: {
          load: async () => hostDocument,
          save: async (): Promise<void> => {},
        },
      });

      const rendered = mockRendererRender.mock.calls[0][0];

      expect(rendered[0].data).not.toBe(hostBlockData);
      expect(Object.isFrozen(rendered[0].data)).toBe(false);
    });
  });

  describe('collaboration config validation', () => {
    const withHolder = (extra: Record<string, unknown>): BlokConfig =>
      ({ holder: 'holder', ...extra });

    // The sync service owns the document round-trip, so pairing it with a
    // persistence endpoint would give the document two owners.
    it('refuses collaboration combined with persistence', async () => {
      const core = await createReadyCore();

      expect(() => {
        core.configuration = withHolder({
          collaboration: { doc: 'my-doc' },
          server: 'https://blok.example.com',
          persistence: { load: async (): Promise<null> => null, save: async (): Promise<void> => {} },
        });
      }).toThrow('collaboration and persistence cannot be combined: the sync service owns the document round-trip');
    });

    // The sync URL is derived from `server`, so collaboration cannot work without it.
    it('refuses collaboration without the server option', async () => {
      const core = await createReadyCore();

      expect(() => {
        core.configuration = withHolder({ collaboration: { doc: 'my-doc' } });
      }).toThrow('collaboration requires the server option');
    });

    it.each(['', 'a/b', 'a%2fb', 'a%2Fb', '.', '..'])(
      'refuses a doc that is not a single path segment: "%s"',
      async (doc) => {
        const core = await createReadyCore();

        expect(() => {
          core.configuration = withHolder({
            collaboration: { doc },
            server: 'https://blok.example.com',
          });
        }).toThrow('collaboration.doc must be a single path segment');
      }
    );

    // A silently-ignored `offline: 'yes'` would leave the host believing their
    // document survives a reload when it does not — refuse, like every other
    // key in this block.
    it.each([['yes'], [1], [null]])('refuses a non-boolean collaboration.offline: %s', async (offline) => {
      const core = await createReadyCore();

      expect(() => {
        core.configuration = withHolder({
          collaboration: { doc: 'my-doc', offline },
          server: 'https://blok.example.com',
        });
      }).toThrow('collaboration.offline must be a boolean');
    });

    // The local copy belongs to the browser, not to a person. Without a
    // partition the next person on a shared profile is handed the previous
    // one's document, so the scope is refused-not-defaulted — a default would
    // be one shared partition wearing a name.
    it.each([[undefined], [''], [42], [null]])(
      'refuses collaboration.offline true without a non-empty offlineScope: %s',
      async (offlineScope) => {
        const core = await createReadyCore();

        expect(() => {
          core.configuration = withHolder({
            collaboration: { doc: 'my-doc',
              offline: true,
              offlineScope },
            server: 'https://blok.example.com',
          });
        }).toThrow('collaboration.offlineScope must be a non-empty string when collaboration.offline is true');
      }
    );

    it('accepts collaboration.offline true with an offlineScope', async () => {
      const core = await createReadyCore();

      expect(() => {
        core.configuration = withHolder({
          collaboration: { doc: 'my-doc',
            offline: true,
            offlineScope: 'member-7' },
          server: 'https://blok.example.com',
        });
      }).not.toThrow();

      expect(core.configuration.collaboration).toEqual({ doc: 'my-doc',
        offline: true,
        offlineScope: 'member-7' });
    });

    // Nothing is cached without `offline`, so there is no partition to demand.
    it.each([[undefined], [false]])(
      'ignores offlineScope when offline is %s',
      async (offline) => {
        const core = await createReadyCore();

        expect(() => {
          core.configuration = withHolder({
            collaboration: { doc: 'my-doc',
              offline,
              offlineScope: '' },
            server: 'https://blok.example.com',
          });
        }).not.toThrow();
      }
    );

    // A JS consumer can drop `doc` entirely; that is still an invalid segment,
    // not a crash.
    it('refuses collaboration whose doc is missing entirely', async () => {
      const core = await createReadyCore();

      expect(() => {
        core.configuration = withHolder({
          collaboration: {},
          server: 'https://blok.example.com',
        });
      }).toThrow('collaboration.doc must be a single path segment');
    });

    // The refusal rides the same isReady rejection contract as every other
    // config error, not just a synchronous setter throw.
    it('rejects the boot when collaboration is misconfigured', async () => {
      const core = new Core(withHolder({
        collaboration: { doc: 'my-doc' },
        persistence: { load: async (): Promise<null> => null, save: async (): Promise<void> => {} },
      }));

      await expect(core.isReady).rejects.toThrow(
        'collaboration and persistence cannot be combined: the sync service owns the document round-trip'
      );
    });

    // The passing boundary of the matrix: server present, single-segment doc,
    // no persistence — accepted and retained unchanged.
    it('accepts collaboration with a server and a single-segment doc', async () => {
      const core = await createReadyCore();

      expect(() => {
        core.configuration = withHolder({
          collaboration: { doc: 'my-doc', user: { name: 'Ada', color: '#ff0000' } },
          server: 'https://blok.example.com',
        });
      }).not.toThrow();

      expect(core.configuration.collaboration).toEqual({
        doc: 'my-doc',
        user: { name: 'Ada', color: '#ff0000' },
      });
    });
  });

  describe('render', () => {
    it('invokes renderer with current blocks', async () => {
      const core = await createReadyCore();
      const render = (core as unknown as { render: () => Promise<void> }).render.bind(core);

      await render();

      expect(mockRendererRender).toHaveBeenLastCalledWith(core.configuration.data?.blocks);
    });

    it('throws when renderer module is missing', async () => {
      const core = await createReadyCore();
      const render = (core as unknown as { render: () => Promise<void> }).render.bind(core);

      // Simulate missing renderer module by accessing it through undefined
      const originalRenderer = core.moduleInstances.Renderer;
      (core.moduleInstances as Partial<BlokModules>).Renderer = undefined;

      expect(() => render()).toThrow('Renderer module is not initialized');

      // Restore for other tests
      (core.moduleInstances).Renderer = originalRenderer;
    });

    it('throws when blok data is missing', async () => {
      const core = await createReadyCore();
      const render = (core as unknown as { render: () => Promise<void> }).render.bind(core);

      (core.configuration).data = undefined;

      expect(() => render()).toThrow('Blok data is not initialized');
    });
  });

  describe('ready workflow', () => {
    it('checks UI, enables observer and moves caret on autofocus', async () => {
      const config: BlokConfig = {
        holder: 'holder',
        autofocus: true,
        data: {
          blocks: [
            {
              id: 'custom',
              type: 'paragraph',
              data: {},
            },
          ],
        },
      };

      const core = await createReadyCore(config);

      expect(mockUICheckEmptiness).toHaveBeenCalledTimes(1);
      expect(mockModificationsObserverEnable).toHaveBeenCalledTimes(1);
      expect(mockCaretSetToBlock).toHaveBeenCalledWith(
        core.moduleInstances.BlockManager.blocks[0],
        'start'
      );
    });
  });
});

