import type { BlockRegistry } from './block-registry';
import { isPlainObject } from './copy-object';
import { BLOK_REGISTRY_CONFIG_KEY, BLOK_TOOL_NAME_CONFIG_KEY, SOLID_BLOCK_MARK, SOLID_INLINE_TOOL_MARK } from './keys';

/** The marks the tool factories put on their classes. */
interface SolidToolClass {
  [SOLID_BLOCK_MARK]?: boolean;
  [SOLID_INLINE_TOOL_MARK]?: boolean;
  /** Builds a toolbox whose component titles live in `registry`, or undefined when no title is a component. */
  __buildPortalToolbox?: (registry: BlockRegistry, toolName: string) => unknown;
}

const toolClassOf = (entry: unknown): SolidToolClass | undefined => {
  const toolClass: unknown = typeof entry === 'function' ? entry : (entry as { class?: unknown } | null | undefined)?.class;

  return typeof toolClass === 'function' ? (toolClass as SolidToolClass) : undefined;
};

/** Whether a `tools` entry is a class from one of the Solid factories. */
export const isSolidTool = (entry: unknown): boolean => {
  const toolClass = toolClassOf(entry);

  return toolClass?.[SOLID_BLOCK_MARK] === true || toolClass?.[SOLID_INLINE_TOOL_MARK] === true;
};

/** The `toolbox` setting of a `tools` entry. */
export const toolboxOf = (entry: unknown): unknown =>
  typeof entry === 'object' && entry !== null ? (entry as { toolbox?: unknown }).toolbox : undefined;

const nestedConfigOf = (entry: unknown): Record<string, unknown> => {
  const config: unknown = isPlainObject(entry) ? entry.config : undefined;

  return isPlainObject(config) ? config : {};
};

/** Copy `tools`, giving each Solid tool the registry and its own name. */
export const injectRegistry = (
  tools: Record<string, unknown>,
  registry: BlockRegistry,
  resolveToolbox: ResolveToolbox
): Record<string, unknown> => {
  const result: Record<string, unknown> = {};

  for (const [name, entry] of Object.entries(tools)) {
    if (!isSolidTool(entry)) {
      result[name] = entry;

      continue;
    }

    const base = typeof entry === 'function' ? { class: entry } : { ...(entry as Record<string, unknown>) };
    const toolbox = resolveToolbox(name, entry, toolboxOf(entry));

    result[name] = {
      ...base,
      ...(toolbox === undefined ? {} : { toolbox }),
      config: {
        ...nestedConfigOf(entry),
        [BLOK_REGISTRY_CONFIG_KEY]: registry,
        [BLOK_TOOL_NAME_CONFIG_KEY]: name,
      },
    };
  }

  return result;
};

/** The toolbox core gets for a tool, from the host's own setting. Core reads the class for the rest, which has no component title. */
export type ResolveToolbox = (name: string, entry: unknown, setting: unknown) => unknown;

/** Builds each tool's component-title toolbox once per editor, when it is first needed. */
export const createPortalToolboxes = (registry: BlockRegistry): ResolveToolbox => {
  const built = new Map<string, unknown>();
  const portalToolbox = (name: string, entry: unknown): unknown => {
    if (!built.has(name)) {
      built.set(name, toolClassOf(entry)?.__buildPortalToolbox?.(registry, name));
    }

    return built.get(name);
  };

  return (name, entry, setting) => {
    if (setting === undefined) {
      return portalToolbox(name, entry);
    }
    if (!isPlainObject(setting) || setting.title !== undefined || setting.titleEl !== undefined) {
      return setting;
    }
    const portal = portalToolbox(name, entry);

    return isPlainObject(portal) ? { ...portal, ...setting } : setting;
  };
};
