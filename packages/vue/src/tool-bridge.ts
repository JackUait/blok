import { shallowRef, type ShallowRef } from 'vue';
import type { Blok, ToolboxConfig } from '@/types';
import {
  BLOK_PORTAL_REGISTRY_CONFIG_KEY,
  BLOK_TOOL_NAME_CONFIG_KEY,
  type BlockPortalRegistry,
} from './block-portal-registry';
import { bindFunctions, mergeLatest, trackOptions, type ToolOptions } from './live-tool-config';
import { isPlainObject } from './snapshot';

/** What the tool factories put on their classes. */
interface VueToolClass {
  __isBlokVueBlock?: boolean;
  __isBlokVueInlineTool?: boolean;
  /** Builds a toolbox whose Vue titles live in `registry`. Undefined when no title needs Vue. */
  __buildPortalToolbox?: (registry: BlockPortalRegistry, toolName: string) => ToolboxConfig | undefined;
}

/**
 * The settings core reads itself. Any other key of a `tools` entry is an option
 * of the tool. Same list as `BLOK_SETTINGS_KEYS` in core's `modules/tools.ts`.
 */
const CORE_SETTINGS: ReadonlySet<string> = new Set([
  'class',
  'inlineToolbar',
  'tunes',
  'shortcut',
  'toolbox',
  'config',
  'isInternal',
]);

const toolClassOf = (entry: unknown): VueToolClass | undefined => {
  const toolClass: unknown = isPlainObject(entry) ? entry.class : entry;

  return typeof toolClass === 'function' ? (toolClass as VueToolClass) : undefined;
};

const isVueTool = (entry: unknown): boolean => {
  const toolClass = toolClassOf(entry);

  return toolClass?.__isBlokVueBlock === true || toolClass?.__isBlokVueInlineTool === true;
};

const toolboxOf = (entry: unknown): unknown => (isPlainObject(entry) ? entry.toolbox : undefined);

const configOf = (entry: unknown): ToolOptions =>
  isPlainObject(entry) && isPlainObject(entry.config) ? entry.config : {};

const flatOptionsOf = (entry: unknown): ToolOptions =>
  isPlainObject(entry)
    ? Object.fromEntries(Object.entries(entry).filter(([key]) => !CORE_SETTINGS.has(key)))
    : {};

/** A tool's options as core merges them: `config`, then the keys beside `class`. */
const optionsOf = (entry: unknown): ToolOptions => ({ ...configOf(entry), ...flatOptionsOf(entry) });

const entriesOf = (tools: unknown): [string, unknown][] => (isPlainObject(tools) ? Object.entries(tools) : []);

/** Reads the parts of `tools` that {@link LiveTools.update} pushes, so a watcher tracks them. */
export const trackTools = (tools: unknown): void => {
  for (const [, entry] of entriesOf(tools)) {
    trackOptions(optionsOf(entry));
    trackOptions(toolboxOf(entry));
  }
};

/** One tool of a running editor. */
interface LiveTool {
  boundOptions: ToolOptions;
  boundToolbox: unknown;
  /** The host's `toolbox` setting the editor has now. */
  toolbox: unknown;
  /** What a Vue tool's components read. Undefined for any other tool. */
  config: ShallowRef<ToolOptions> | undefined;
}

/** The `tools` of one editor, kept in step with the host. */
export interface LiveTools {
  /** The `tools` to construct the editor with. */
  readonly forCore: unknown;
  /**
   * Takes the host's newest `tools`.
   * @param tools - the `tools` now
   * @param editor - the editor once it is ready, else null
   */
  update(tools: unknown, editor: Blok | null): void;
}

export const createLiveTools = (tools: unknown, registry: BlockPortalRegistry): LiveTools => {
  const live = new Map<string, LiveTool>();
  const latest: { tools: unknown } = { tools };
  const portalToolboxes = new Map<string, ToolboxConfig | undefined>();

  const latestEntry = (name: string): unknown => (isPlainObject(latest.tools) ? latest.tools[name] : undefined);

  /** Built once: a `toolbox: false` that is lifted gets the same title elements back. */
  const portalToolbox = (name: string, entry: unknown): ToolboxConfig | undefined => {
    if (!portalToolboxes.has(name)) {
      portalToolboxes.set(name, toolClassOf(entry)?.__buildPortalToolbox?.(registry, name));
    }

    return portalToolboxes.get(name);
  };

  /** The setting core gets. Core reads the class for the rest, which has no Vue title. */
  const withPortalTitle = (setting: unknown, name: string, entry: unknown): ToolboxConfig | false | undefined => {
    const own = setting as ToolboxConfig | false | undefined;

    if (own === undefined) {
      return portalToolbox(name, entry);
    }

    if (own === false || Array.isArray(own) || own.title !== undefined || own.titleEl !== undefined) {
      return own;
    }

    const portal = portalToolbox(name, entry);

    return portal === undefined || Array.isArray(portal) ? own : { ...portal, ...own };
  };

  const connect = (name: string, entry: unknown): unknown => {
    const isVue = isVueTool(entry);

    if (!isVue && !isPlainObject(entry)) {
      live.set(name, { boundOptions: {}, boundToolbox: undefined, toolbox: undefined, config: undefined });

      return entry;
    }

    const readOptions = (): unknown => optionsOf(latestEntry(name));
    const config = bindFunctions(configOf(entry), readOptions, !isVue) as ToolOptions;
    const flat = bindFunctions(flatOptionsOf(entry), readOptions, !isVue) as ToolOptions;
    const boundOptions = { ...config, ...flat };
    const boundToolbox = bindFunctions(toolboxOf(entry), () => toolboxOf(latestEntry(name)));
    const publicConfig = isVue ? shallowRef(boundOptions) : undefined;

    live.set(name, { boundOptions, boundToolbox, toolbox: boundToolbox, config: publicConfig });

    if (publicConfig !== undefined) {
      registry.toolConfigs.set(name, publicConfig);
    }

    const toolbox = withPortalTitle(boundToolbox, name, entry);

    return {
      ...(isPlainObject(entry) ? entry : { class: entry }),
      ...flat,
      ...(toolbox === undefined ? {} : { toolbox }),
      ...(isVue
        ? { config: { ...config, [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: registry, [BLOK_TOOL_NAME_CONFIG_KEY]: name } }
        : {}),
      ...(!isVue && isPlainObject(entry) && isPlainObject(entry.config) ? { config } : {}),
    };
  };

  const forCore = isPlainObject(tools)
    ? Object.fromEntries(entriesOf(tools).map(([name, entry]) => [name, connect(name, entry)]))
    : tools;

  return {
    forCore,
    update: (next, editor) => {
      latest.tools = next;

      for (const [name, entry] of entriesOf(next)) {
        const tool = live.get(name);

        // A new tool needs a new editor.
        if (tool === undefined) {
          continue;
        }

        if (tool.config !== undefined) {
          tool.config.value = mergeLatest(optionsOf(entry), tool.boundOptions, tool.config.value) as ToolOptions;
        }

        if (editor === null) {
          continue;
        }

        const toolbox = mergeLatest(toolboxOf(entry), tool.boundToolbox, tool.toolbox);

        if (!Object.is(toolbox, tool.toolbox)) {
          tool.toolbox = toolbox;
          editor.tools.update(name, { toolbox: withPortalTitle(toolbox, name, entry) });
        }
      }
    },
  };
};
