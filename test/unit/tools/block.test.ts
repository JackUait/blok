import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type {
  BlockAPI,
  BlockToolData,
  ToolSettings,
  BlockToolConstructable,
  InlineToolConstructable,
  API,
  ToolboxConfigEntry,
  SanitizerConfig,
  Blocks,
  Caret,
  Tools,
  Events,
  Listeners,
  Notifier,
  Sanitizer,
  Saver,
  Selection,
  Styles,
  Toolbar,
  InlineToolbar,
  Tooltip,
  I18n,
  ReadOnly,
  Ui,
} from '@/types';
import { ToolType } from '@/types/tools/adapters/tool-type';
import { BlockToolAdapter } from '../../../src/components/tools/block';
import { InlineToolAdapter } from '../../../src/components/tools/inline';
import { ToolsCollection } from '../../../src/components/tools/collection';
import { InternalBlockToolSettings } from '../../../src/components/tools/base';
import { getConvertibleToolsForBlock } from '../../../src/components/utils/blocks';

type BlockToolAdapterOptions = ConstructorParameters<typeof BlockToolAdapter>[0];

interface ToolConstructorArgs {
  data: BlockToolData;
  block: BlockAPI;
  readOnly: boolean;
  api: API;
  config?: ToolSettings;
}

/**
 * Type guard to check if a constructable is a BlockToolConstructable
 */
const isBlockToolConstructable = (constructable: BlockToolAdapterOptions['constructable']): constructable is BlockToolConstructable => {
  return 'sanitize' in constructable || 'toolbox' in constructable || 'conversionConfig' in constructable;
};

/**
 * Creates a mock BlockTool constructable class for testing.
 * The class implements required instance methods (render, save) to satisfy BlockToolConstructable.
 */
const createConstructable = (overrides: Record<string, unknown> = {}): BlockToolConstructable => {
  class MockBlockTool {
    public static sanitize: SanitizerConfig = {
      rule1: {
        div: true,
      },
    };

    public static toolbox = {
      icon: 'Tool icon',
      title: 'Tool title',
    };

    public static enableLineBreaks = true;

    public static pasteConfig = {
      tags: [ 'div' ],
    };

    public static conversionConfig = {
      import: 'import',
      export: 'export',
    };

    public static isReadOnlySupported = true;

    public static shortcut = 'CTRL+N';

    // Instance properties (set by constructor)
    public data: BlockToolData;
    public block: BlockAPI;
    public readonly: boolean;
    public api: API;
    public config: ToolSettings;

    constructor({ data, block, readOnly, api, config }: ToolConstructorArgs) {
      this.data = data;
      this.block = block;
      this.readonly = readOnly;
      this.api = api;
      this.config = config ?? {};
    }

    // Required BlockTool instance methods
    public render(): HTMLElement {
      return document.createElement('div');
    }

    public save(_blockContent: HTMLElement): BlockToolData {
      return this.data;
    }

    // Optional lifecycle methods
    public static prepare?(data: { toolName: string; config: ToolSettings }): void | Promise<void>;
    public static reset?(): void | Promise<void>;
  }

  Object.assign(MockBlockTool, overrides);

  return MockBlockTool;
};

/**
 * Creates a partial mock of the API interface for testing.
 * We use empty objects typed as mocks for each API property.
*/
const createMockAPI = (): Partial<API> => ({
  blocks: {} as Blocks,
  caret: {} as Caret,
  tools: {} as Tools,
  events: {} as Events,
  listeners: {} as Listeners,
  notifier: {} as Notifier,
  sanitizer: {} as Sanitizer,
  saver: {} as Saver,
  selection: {} as Selection,
  styles: {} as Styles,
  toolbar: {} as Toolbar,
  inlineToolbar: {} as InlineToolbar,
  tooltip: {} as Tooltip,
  i18n: {} as I18n,
  readOnly: {} as ReadOnly,
  ui: {} as Ui,
});

const createBaseOptions = (): BlockToolAdapterOptions => {
  const constructable = createConstructable();
  const mockAPI = createMockAPI();

  return {
    name: 'blockTool',
    constructable: constructable,
    config: {
      config: {
        option1: 'option1',
        option2: 'option2',
      },
      inlineToolbar: ['link', 'bold'],
      tunes: ['anchor', 'favorites'],
      shortcut: 'CMD+SHIFT+B',
      toolbox: {
        title: 'User Block Tool',
        icon: 'User icon',
      },
    },
    api: mockAPI as API,
    isDefault: false,
    isInternal: false,
    defaultPlaceholder: 'Default placeholder',
  };
};

const mergeOptions = (overrides: Partial<BlockToolAdapterOptions> = {}): BlockToolAdapterOptions => {
  const baseOptions = createBaseOptions();
  const configOverrides = overrides.config;

  const mergedConfig = {
    ...baseOptions.config,
    ...configOverrides,
    config: configOverrides && 'config' in configOverrides
      ? {
        ...baseOptions.config.config,
        ...configOverrides.config,
      }
      : baseOptions.config.config,
  };

  return {
    ...baseOptions,
    ...overrides,
    config: mergedConfig,
  };
};

const createBlockTool = (overrides?: Partial<BlockToolAdapterOptions>): { tool: BlockToolAdapter; options: BlockToolAdapterOptions } => {
  const options = mergeOptions(overrides);
  const tool = new BlockToolAdapter(options);

  return { tool,
    options };
};

const createInlineTool = (sanitize: Record<string, unknown>): InlineToolAdapter => {
  const mockAPI = createMockAPI();

  return new InlineToolAdapter({
    name: `inline-${Math.random()}`,
    constructable: class {
      public static sanitize = sanitize as SanitizerConfig;
      public render(): HTMLElement {
        return document.createElement('span');
      }
      public static isInline = true;
    } as unknown as InlineToolConstructable,
    config: {
      config: {},
    },
    api: mockAPI as API,
    isDefault: false,
    isInternal: false,
  });
};

describe('BlockToolAdapter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('basic metadata', () => {
    it('returns Block tool type', () => {
      const { tool } = createBlockTool();

      expect(tool.type).toBe(ToolType.Block);
    });

    it('exposes tool name', () => {
      const { tool, options } = createBlockTool();

      expect(tool.name).toBe(options.name);
    });

    it('reflects default tool flag', () => {
      const { tool: regularTool } = createBlockTool();
      const { tool: defaultTool } = createBlockTool({ isDefault: true });

      expect(regularTool.isDefault).toBe(false);
      expect(defaultTool.isDefault).toBe(true);
    });

    it('reflects internal tool flag', () => {
      const { tool: externalTool } = createBlockTool();
      const { tool: internalTool } = createBlockTool({ isInternal: true });

      expect(externalTool.isInternal).toBe(false);
      expect(internalTool.isInternal).toBe(true);
    });
  });

  describe('settings', () => {
    it('returns user configuration', () => {
      const { tool, options } = createBlockTool();

      expect(tool.settings).toEqual(options.config.config);
    });

    it('adds default placeholder for default tools', () => {
      const { tool } = createBlockTool({ isDefault: true });

      expect(tool.settings).toHaveProperty('placeholder', 'Default placeholder');
    });
  });

  describe('sanitize configuration', () => {
    it('returns constructable sanitize config by default', () => {
      const { tool, options } = createBlockTool();

      if (isBlockToolConstructable(options.constructable)) {
        expect(tool.sanitizeConfig).toEqual(options.constructable.sanitize);
      } else {
        expect(tool.sanitizeConfig).toEqual({});
      }
    });

    it('merges inline tool sanitize config when provided', () => {
      const { tool, options } = createBlockTool();
      const inlineTool = createInlineTool({ b: true });

      tool.inlineTools = new ToolsCollection([ ['inlineTool', inlineTool] ]);

      if (isBlockToolConstructable(options.constructable)) {
        const baseKeys = Object.keys(options.constructable.sanitize ?? {});

        // Check that the result contains base keys merged with inline tool config
        const result = tool.sanitizeConfig;

        expect(result).toBeDefined();

        // The base keys should exist in the result
        baseKeys.forEach((key) => {
          expect(result).toHaveProperty(key);
        });
      }
    });

    it('falls back to inline tools config when constructable sanitize config is empty', () => {
      const { options } = createBlockTool();
      const inlineTool = createInlineTool({ strong: true });
      const inlineTool2 = createInlineTool({ em: true });

      const emptyConstructable = createConstructable();
      (emptyConstructable as unknown as Record<string, unknown>).sanitize = undefined;

      const tool = new BlockToolAdapter({
        ...options,
        constructable: emptyConstructable,
      });

      tool.inlineTools = new ToolsCollection([
        ['inlineTool', inlineTool],
        ['inlineTool2', inlineTool2],
      ]);

      expect(tool.sanitizeConfig).toEqual({
        ...inlineTool.sanitizeConfig,
        ...inlineTool2.sanitizeConfig,
      });
    });

    it('returns empty object when no sanitize configuration is provided', () => {
      const { options } = createBlockTool();

      const emptyConstructable = createConstructable();
      (emptyConstructable as unknown as Record<string, unknown>).sanitize = undefined;

      const tool = new BlockToolAdapter({
        ...options,
        constructable: emptyConstructable,
      });

      expect(tool.sanitizeConfig).toEqual({});
    });
  });

  describe('type helpers', () => {
    it('identifies block tool type correctly', () => {
      const { tool } = createBlockTool();

      expect(tool.isBlock()).toBe(true);
      expect(tool.isInline()).toBe(false);
      expect(tool.isTune()).toBe(false);
    });
  });

  describe('capabilities', () => {
    it('reports read-only support', () => {
      const { tool, options } = createBlockTool();

      if (isBlockToolConstructable(options.constructable)) {
        expect(tool.isReadOnlySupported).toBe(options.constructable.isReadOnlySupported);
      } else {
        expect(tool.isReadOnlySupported).toBe(false);
      }
    });

    it('reports line breaks support', () => {
      const { tool, options } = createBlockTool();

      if (isBlockToolConstructable(options.constructable)) {
        const constructable = options.constructable;
        const enableLineBreaks = (constructable as unknown as Record<string, unknown>)[InternalBlockToolSettings.IsEnabledLineBreaks] ?? false;
        expect(tool.isLineBreaksEnabled).toBe(enableLineBreaks);
      } else {
        expect(tool.isLineBreaksEnabled).toBe(false);
      }
    });

    it('reports the asset kind when the tool declares one', () => {
      const constructable = createConstructable({ assetKind: 'image' });
      const { tool } = createBlockTool({ constructable });

      expect(tool.assetKind).toBe('image');
    });

    it('reports undefined asset kind for non-media tools', () => {
      const { tool } = createBlockTool();

      expect(tool.assetKind).toBeUndefined();
    });

    it('reports the frame radius when the tool declares one', () => {
      const constructable = createConstructable({ frameRadius: 'var(--blok-radius-block)' });
      const { tool } = createBlockTool({ constructable });

      expect(tool.frameRadius).toBe('var(--blok-radius-block)');
    });

    it('reports no frame radius for a square tool', () => {
      const { tool } = createBlockTool();

      expect(tool.frameRadius).toBeUndefined();
    });

    it('reports the Enter-containment declaration when the tool declares one', () => {
      const constructable = createConstructable({ keepsChildrenOnEnter: true });
      const { tool } = createBlockTool({ constructable });

      expect(tool.keepsChildrenOnEnter).toBe(true);
    });

    it('reports false Enter-containment for a tool that declares nothing', () => {
      const { tool } = createBlockTool();

      expect(tool.keepsChildrenOnEnter).toBe(false);
    });

    it('reports a tool whose deletion deletes its children', () => {
      const constructable = createConstructable({ deletesChildren: true });
      const { tool } = createBlockTool({ constructable });

      expect(tool.deletesChildren).toBe(true);
    });

    it('keeps children on delete when the tool declares nothing', () => {
      const { tool } = createBlockTool();

      expect(tool.deletesChildren).toBe(false);
    });

    it('reports a pure layout tool', () => {
      const constructable = createConstructable({ isLayout: true });
      const { tool } = createBlockTool({ constructable });

      expect(tool.isLayout).toBe(true);
    });

    it('is not layout when the tool declares nothing', () => {
      const { tool } = createBlockTool();

      expect(tool.isLayout).toBe(false);
    });

    it.each(['column', 'column_list'])('keeps the old name-based layout rules for a host tool registered as %s', (name) => {
      const { tool } = createBlockTool({ name });

      expect(tool.isLayout).toBe(true);
      expect(tool.deletesChildren).toBe(true);
    });

    it('lets a host tool registered as column opt out explicitly', () => {
      const constructable = createConstructable({ isLayout: false, deletesChildren: false });
      const { tool } = createBlockTool({ name: 'column', constructable });

      expect(tool.isLayout).toBe(false);
      expect(tool.deletesChildren).toBe(false);
    });

    it('reports a tool that takes no children', () => {
      const constructable = createConstructable({ acceptsChildren: false });
      const { tool } = createBlockTool({ constructable });

      expect(tool.acceptsChildren).toBe(false);
    });

    it('accepts children when the tool declares nothing', () => {
      const { tool } = createBlockTool();

      expect(tool.acceptsChildren).toBe(true);
    });

    it('reports a tool whose copy rebuilds its own children', () => {
      const { tool } = createBlockTool({ constructable: createConstructable({ copiesOwnChildren: true }) });

      expect(tool.copiesOwnChildren).toBe(true);
    });

    it('leaves copying the children to core when the tool declares nothing', () => {
      const { tool } = createBlockTool();

      expect(tool.copiesOwnChildren).toBe(false);
    });
  });

  describe('copy as link', () => {
    it('calls the static copyAsLink with the data and the tool config', () => {
      const copyAsLink = vi.fn(() => ({ url: 'https://x.test/p/1', text: 'One' }));
      const { tool } = createBlockTool({ constructable: createConstructable({ copyAsLink }) });

      expect(tool.copyAsLink({ pageId: '1' })).toEqual({ url: 'https://x.test/p/1', text: 'One' });
      expect(copyAsLink).toHaveBeenCalledWith({ pageId: '1' }, { option1: 'option1', option2: 'option2' });
    });

    it('returns undefined when the tool declares no copyAsLink', () => {
      const { tool } = createBlockTool();

      expect(tool.copyAsLink({ text: 'x' })).toBeUndefined();
    });

    it('passes a null link through', () => {
      const { tool } = createBlockTool({ constructable: createConstructable({ copyAsLink: () => null }) });

      expect(tool.copyAsLink({})).toBeNull();
    });

    it('returns null for an unsafe url, so no copy carries a script link', () => {
      const constructable = createConstructable({ copyAsLink: () => ({ url: 'javascript:alert(1)', text: 'x' }) });
      const { tool } = createBlockTool({ constructable });

      expect(tool.copyAsLink({})).toBeNull();
    });

    it('returns undefined when copyAsLink throws, so copies use ordinary block data', () => {
      const constructable = createConstructable({
        copyAsLink: () => {
          throw new Error('bad host href');
        },
      });
      const { tool } = createBlockTool({ constructable });

      expect(tool.copyAsLink({})).toBeUndefined();
    });
  });

  describe('block menu', () => {
    it('reads the menu class and width floor a tool declares', () => {
      const constructable = createConstructable({ blockMenu: { class: 'blok-x-menu', minWidth: '265px' } });
      const { tool } = createBlockTool({ constructable });

      expect(tool.blockMenu).toEqual({ titled: false, trash: false, lead: [], class: 'blok-x-menu', minWidth: '265px' });
    });

    it('leaves out a class or width that is not a string', () => {
      const constructable = createConstructable({ blockMenu: { class: 1, minWidth: null } });
      const { tool } = createBlockTool({ constructable });

      expect(tool.blockMenu).toEqual({ titled: false, trash: false, lead: [] });
    });

    it('reads a trash menu that shows no toast', () => {
      const constructable = createConstructable({ blockMenu: { trash: true, trashToast: false } });
      const { tool } = createBlockTool({ constructable });

      expect(tool.blockMenu).toEqual({ titled: false, trash: true, lead: [], trashToast: false });
    });

    it('reads the first-group rows a tool declares, names only', () => {
      const constructable = createConstructable({ blockMenu: { rows: [ 'x-replace', 3, 'x-caption' ], titleKey: 'toolNames.x' } });
      const { tool } = createBlockTool({ constructable });

      expect(tool.blockMenu.rows).toEqual([ 'x-replace', 'x-caption' ]);
      expect(tool.blockMenu.titleKey).toBe('toolNames.x');
    });
  });

  describe('pick insert', () => {
    it('says whether the tool asks the user for its data', () => {
      expect(createBlockTool().tool.picksInsert).toBe(false);
      expect(createBlockTool({ constructable: createConstructable({ pickInsert: vi.fn() }) }).tool.picksInsert).toBe(true);
    });

    it('calls the static pickInsert with the tool config, the context and the entry data', async () => {
      const pickInsert = vi.fn(() => Promise.resolve({ pageId: 'p1' }));
      const { tool } = createBlockTool({ constructable: createConstructable({ pickInsert }) });
      const context = { api: {} as API, anchor: document.createElement('div'), signal: new AbortController().signal };

      await expect(tool.pickInsert(context, { kind: 'x' })).resolves.toEqual({ pageId: 'p1' });
      expect(pickInsert).toHaveBeenCalledWith({ option1: 'option1', option2: 'option2' }, context, { kind: 'x' });
    });

    it('rejects when the answer is not block data, so nothing is inserted', async () => {
      const { tool } = createBlockTool({ constructable: createConstructable({ pickInsert: () => Promise.resolve('p1') }) });
      const context = { api: {} as API, anchor: document.createElement('div'), signal: new AbortController().signal };

      await expect(tool.pickInsert(context)).rejects.toThrow('pickInsert');
    });
  });

  describe('data upgrade hook', () => {
    it('runs the static upgradeData over incoming data when the tool declares one', () => {
      const constructable = createConstructable({
        upgradeData: (data: BlockToolData) => ({ ...data, migrated: true }),
      });
      const { tool } = createBlockTool({ constructable });

      expect(tool.upgradeData({ text: 'x' })).toEqual({ text: 'x', migrated: true });
    });

    it('returns the data unchanged when the tool declares no upgradeData', () => {
      const { tool } = createBlockTool();
      const data = { text: 'x' };

      expect(tool.upgradeData(data)).toBe(data);
    });

    it('falls back to the original data when the tool upgradeData throws', () => {
      const constructable = createConstructable({
        upgradeData: () => {
          throw new Error('bad migration');
        },
      });
      const { tool } = createBlockTool({ constructable });
      const data = { text: 'x' };

      expect(tool.upgradeData(data)).toBe(data);
    });
  });

  describe('configuration getters', () => {
    it('exposes conversion config', () => {
      const { tool, options } = createBlockTool();

      if (isBlockToolConstructable(options.constructable)) {
        expect(tool.conversionConfig).toEqual(options.constructable.conversionConfig);
      } else {
        expect(tool.conversionConfig).toBeUndefined();
      }
    });

    it('exposes paste config from constructable', () => {
      const { tool, options } = createBlockTool();

      if (isBlockToolConstructable(options.constructable)) {
        expect(tool.pasteConfig).toEqual(options.constructable.pasteConfig);
      } else {
        expect(tool.pasteConfig).toEqual({});
      }
    });

    it('returns constructable paste config when set to false', () => {
      const { options } = createBlockTool();

      const customConstructable = createConstructable({
        pasteConfig: false,
      });

      const tool = new BlockToolAdapter({
        ...options,
        constructable: customConstructable,
      });

      expect(tool.pasteConfig).toBe(false);
    });

    it('returns empty object when paste config is not provided', () => {
      const { options } = createBlockTool();

      const customConstructable = createConstructable();
      (customConstructable as unknown as Record<string, unknown>).pasteConfig = undefined;

      const tool = new BlockToolAdapter({
        ...options,
        constructable: customConstructable,
      });

      expect(tool.pasteConfig).toEqual({});
    });

    it('returns enabled inline tools or true by default', () => {
      const { tool, options } = createBlockTool();

      expect(tool.enabledInlineTools).toEqual(options.config.inlineToolbar);

      const { tool: fallbackTool } = createBlockTool({
        config: {
          inlineToolbar: undefined,
        },
      });

      // Defaults to true when not specified
      expect(fallbackTool.enabledInlineTools).toBe(true);
    });

    it('returns enabled block tunes from config', () => {
      const { tool, options } = createBlockTool();

      expect(tool.enabledBlockTunes).toEqual(options.config.tunes);
    });
  });

  describe('toolbox configuration', () => {
    it("lets the tool's filterToolbox drop entries by its config", () => {
      const { options } = createBlockTool();
      const filterToolbox = vi.fn((entries: Array<{ name?: string }>, config: { extra?: boolean }) =>
        config.extra === true ? entries : entries.filter(entry => entry.name !== 'extra'));
      const constructable = class {
        public static toolbox = [{ title: 'Base', name: 'base' }, { title: 'Extra', name: 'extra' }];
        public static filterToolbox = filterToolbox;
        public render(): HTMLElement {
          return document.createElement('div');
        }
        public save(): Record<string, never> {
          return {};
        }
      } as unknown as BlockToolAdapterOptions['constructable'];
      const build = (config: Record<string, unknown>): BlockToolAdapter => new BlockToolAdapter({
        ...options,
        constructable,
        config: { config },
      });

      expect(build({}).toolbox?.map(entry => entry.name)).toEqual(['base']);
      expect(build({ extra: true }).toolbox?.map(entry => entry.name)).toEqual(['base', 'extra']);
      expect(filterToolbox).toHaveBeenCalledWith(expect.any(Array), { extra: true });
    });

    it('keeps the entries that name the block when the toolbox hides them (RULES M3)', () => {
      const { options } = createBlockTool();
      const constructable = class {
        public static toolbox = [{ title: 'Base', name: 'base' }];
        public static filterToolbox = (): [] => [];
        public render(): HTMLElement {
          return document.createElement('div');
        }
        public save(): Record<string, never> {
          return {};
        }
      } as unknown as BlockToolAdapterOptions['constructable'];
      const hidden = new BlockToolAdapter({ ...options, constructable, config: { toolbox: false } });
      const filtered = new BlockToolAdapter({ ...options, constructable, config: {} });

      expect(hidden.toolbox).toBeUndefined();
      expect(filtered.toolbox).toEqual([]);
      expect(hidden.nameEntries?.map(entry => entry.name)).toEqual(['base']);
      expect(filtered.nameEntries?.map(entry => entry.name)).toEqual(['base']);
    });

    it('lists every heading level a host names itself, also those that only a search offers', () => {
      const { options } = createBlockTool();
      const constructable = class {
        public static toolbox = [
          { title: 'Heading 1', name: 'header-1', data: { level: 1 } },
          { title: 'Heading 5', name: 'header-5', data: { level: 5 }, searchOnly: true },
        ];
        public render(): HTMLElement {
          return document.createElement('div');
        }
        public save(): Record<string, never> {
          return {};
        }
      } as unknown as BlockToolAdapterOptions['constructable'];
      const searchOnly = (config: Record<string, unknown>): Array<boolean | undefined> | undefined =>
        new BlockToolAdapter({ ...options, constructable, config: { config } }).toolbox?.map((entry) => entry.searchOnly);

      expect(searchOnly({})).toEqual([undefined, true]);
      expect(searchOnly({ levels: [1, 5] })).toEqual([undefined, false]);
    });

    it('returns user defined toolbox config wrapped in array', () => {
      const { tool, options } = createBlockTool();

      expect(tool.toolbox).toEqual([ options.config.toolbox ]);
    });

    it('falls back to constructable toolbox config when user config is not provided', () => {
      const { options } = createBlockTool();

      const tool = new BlockToolAdapter({
        ...options,
        config: {
          ...options.config,
          toolbox: undefined,
        },
      });

      if (isBlockToolConstructable(options.constructable)) {
        expect(tool.toolbox).toEqual([ options.constructable.toolbox ]);
      } else {
        expect(tool.toolbox).toBeUndefined();
      }
    });

    it('merges constructable and user toolbox configs when both are objects', () => {
      const { options } = createBlockTool();

      const tool = new BlockToolAdapter({
        ...options,
        config: {
          ...options.config,
          toolbox: {
            title: 'Custom title',
          },
        },
      });

      const expected: ToolboxConfigEntry[] = [];

      if (isBlockToolConstructable(options.constructable)) {
        expected.push({
          ...(options.constructable.toolbox ?? {}),
          title: 'Custom title',
        });
      }

      expect(tool.toolbox).toEqual(expected);
    });

    it('replaces constructable toolbox array with user object', () => {
      const { options } = createBlockTool();
      const toolboxEntries = [
        { title: 'Toolbox entry 1' },
        { title: 'Toolbox entry 2' },
      ];
      // Get the icon from the base constructable's toolbox
      const toolboxIcon = isBlockToolConstructable(options.constructable) && options.constructable.toolbox
        ? (options.constructable.toolbox as unknown as Record<string, unknown>).icon
        : undefined;
      const baseIcon = (typeof toolboxIcon === 'string' ? toolboxIcon : '') ?? '';

      const userConfig = {
        title: 'User title',
        icon: baseIcon,
      };

      const customConstructable = createConstructable({
        toolbox: toolboxEntries,
      });

      const tool = new BlockToolAdapter({
        ...options,
        constructable: customConstructable,
        config: {
          ...options.config,
          toolbox: userConfig,
        },
      });

      expect(tool.toolbox).toEqual([ userConfig ]);
    });

    it('uses user provided toolbox array when constructable config is object', () => {
      const { options } = createBlockTool();
      const userConfig = [
        { title: 'Toolbox entry 1' },
        { title: 'Toolbox entry 2' },
      ];

      const tool = new BlockToolAdapter({
        ...options,
        config: {
          ...options.config,
          toolbox: userConfig,
        },
      });

      expect(tool.toolbox).toEqual(userConfig);
    });

    it('merges toolbox arrays by index', () => {
      const { options } = createBlockTool();
      const toolboxEntries = [
        { title: 'Toolbox entry 1' },
      ];
      const userConfig = [
        { icon: 'Icon 1' },
        { icon: 'Icon 2',
          title: 'Toolbox entry 2' },
      ];

      const customConstructable = createConstructable({
        toolbox: toolboxEntries,
      });

      const tool = new BlockToolAdapter({
        ...options,
        constructable: customConstructable,
        config: {
          ...options.config,
          toolbox: userConfig,
        },
      });

      expect(tool.toolbox).toEqual([
        {
          ...toolboxEntries[0],
          ...userConfig[0],
        },
        userConfig[1],
      ]);
    });

    it('returns undefined when user disables toolbox', () => {
      const { options } = createBlockTool();

      const tool = new BlockToolAdapter({
        ...options,
        config: {
          ...options.config,
          toolbox: false,
        },
      });

      expect(tool.toolbox).toBeUndefined();
    });

    /**
     * Regression lock: `toolbox: false` is the "render but never user-insert" contract.
     * It must exclude the tool from the convert menu too (which skips tools whose
     * toolbox getter is undefined), not only from the + / slash toolbox. Shortcuts
     * follow the same getter via Toolbox.toolsToBeDisplayed.
     */
    it('excludes a toolbox:false tool from the convert menu while it stays registered', async () => {
      const { options } = createBlockTool();

      const tool = new BlockToolAdapter({
        ...options,
        config: {
          ...options.config,
          toolbox: false,
        },
      });

      const block = {
        name: 'paragraph',
        save: async () => ({ data: { text: 'hi' } }),
      } as unknown as BlockAPI;

      const convertible = await getConvertibleToolsForBlock(block, [ tool ]);

      expect(convertible).toHaveLength(0);
      // Still a fully registered tool — existing blocks render through it
      expect(tool.isBlock()).toBe(true);
    });

    it('returns undefined when constructable toolbox config is false', () => {
      const { options } = createBlockTool();

      const customConstructable = createConstructable({
        toolbox: false,
      });

      const tool = new BlockToolAdapter({
        ...options,
        constructable: customConstructable,
      });

      expect(tool.toolbox).toBeUndefined();
    });

    it('returns undefined when constructable toolbox config is empty', () => {
      const { options } = createBlockTool();

      const customConstructable = createConstructable({
        toolbox: {},
      });

      const tool = new BlockToolAdapter({
        ...options,
        constructable: customConstructable,
      });

      expect(tool.toolbox).toBeUndefined();
    });
  });

  describe('lifecycle hooks', () => {
    it('calls constructable prepare when defined', async () => {
      const { tool, options } = createBlockTool();
      const prepare = vi.fn();

      (options.constructable as unknown as Record<string, unknown>).prepare = prepare;

      await tool.prepare();

      expect(prepare).toHaveBeenCalledWith({
        toolName: options.name,
        config: tool.settings,
      });
    });

    it('gracefully skips prepare when missing', () => {
      const { tool, options } = createBlockTool();

      (options.constructable as unknown as Record<string, unknown>).prepare = undefined;

      expect(tool.prepare()).toBeUndefined();
    });

    it('calls constructable reset when defined and returns the result', async () => {
      const { tool, options } = createBlockTool();
      const resetResult = { success: true };
      const reset = vi.fn(() => resetResult);

      (options.constructable as unknown as Record<string, unknown>).reset = reset;

      const result = await tool.reset();

      expect(reset).toHaveBeenCalledTimes(1);
      expect(result).toBe(resetResult);
    });

    it('gracefully skips reset when missing', () => {
      const { tool, options } = createBlockTool();

      (options.constructable as unknown as Record<string, unknown>).reset = undefined;

      expect(tool.reset()).toBeUndefined();
    });
  });

  describe('keyboard shortcut', () => {
    it('prefers user defined shortcut', () => {
      const { tool, options } = createBlockTool();

      expect(tool.shortcut).toBe(options.config.shortcut);
    });

    it('falls back to constructable shortcut', () => {
      const { options } = createBlockTool();

      const tool = new BlockToolAdapter({
        ...options,
        config: {
          ...options.config,
          shortcut: undefined,
        },
      });

      if (isBlockToolConstructable(options.constructable)) {
        expect(tool.shortcut).toBe(options.constructable.shortcut);
      } else {
        expect(tool.shortcut).toBeUndefined();
      }
    });
  });

  describe('instance creation', () => {
    it('creates tool instances with provided arguments', () => {
      const { tool, options } = createBlockTool();
      const data = { text: 'text' };
      const blockAPI = {
        method(): void {
          // noop
        },
      } as Partial<BlockAPI> as BlockAPI;

      const instance = tool.create(data, blockAPI, false);

      expect(instance).toBeInstanceOf(options.constructable);

      // Verify instance properties through type narrowing
      const instanceWithProps = instance as unknown as {
        data: BlockToolData;
        block: BlockAPI;
        readonly: boolean;
        api: API;
        config: ToolSettings;
      };

      expect(instanceWithProps.data).toEqual(data);
      expect(instanceWithProps.block).toEqual(blockAPI);
      expect(instanceWithProps.readonly).toBe(false);
      expect(instanceWithProps.api).toEqual(options.api);

      // Config should match the tool's settings
      expect(instanceWithProps.config).toEqual(options.config.config);
    });
  });
});
