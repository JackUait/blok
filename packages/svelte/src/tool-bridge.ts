import type { BlockPortalRegistry } from './block-portal-registry.svelte.js';
import { isPlainObject } from './copy-object.js';
import { BLOK_PORTAL_REGISTRY_CONFIG_KEY, BLOK_TOOL_NAME_CONFIG_KEY } from './keys.js';

/** The marks the tool factories put on their classes. */
interface SvelteToolClass {
  __isBlokSvelteBlock?: boolean;
  __isBlokSvelteInlineTool?: boolean;
  /** Builds a toolbox whose component titles live in `registry`, or undefined when no title is a component. */
  __buildPortalToolbox?: (registry: BlockPortalRegistry, toolName: string) => unknown;
}

const toolClassOf = (entry: unknown): SvelteToolClass | undefined => {
  const toolClass: unknown = typeof entry === 'function' ? entry : (entry as { class?: unknown } | null | undefined)?.class;

  return typeof toolClass === 'function' ? (toolClass as SvelteToolClass) : undefined;
};

/** Whether a `tools` entry is a class from one of the Svelte factories. */
export const isSvelteTool = (entry: unknown): boolean => {
  const toolClass = toolClassOf(entry);

  return toolClass?.__isBlokSvelteBlock === true || toolClass?.__isBlokSvelteInlineTool === true;
};

/** The `toolbox` setting of a `tools` entry. */
export const toolboxOf = (entry: unknown): unknown =>
  typeof entry === 'object' && entry !== null ? (entry as { toolbox?: unknown }).toolbox : undefined;

const nestedConfigOf = (entry: unknown): Record<string, unknown> => {
  const config: unknown = isPlainObject(entry) ? entry.config : undefined;

  return isPlainObject(config) ? config : {};
};

/** Copy `tools`, giving each Svelte tool the registry and its own name. */
export const injectRegistry = (
  tools: Record<string, unknown>,
  registry: BlockPortalRegistry,
  portalToolbox: (name: string, entry: unknown) => unknown
): Record<string, unknown> => {
  const result: Record<string, unknown> = {};

  for (const [name, entry] of Object.entries(tools)) {
    if (!isSvelteTool(entry)) {
      result[name] = entry;

      continue;
    }

    const base = typeof entry === 'function' ? { class: entry } : { ...(entry as Record<string, unknown>) };
    const toolbox = toolboxOf(entry) ?? portalToolbox(name, entry);

    result[name] = {
      ...base,
      ...(toolbox === undefined ? {} : { toolbox }),
      config: {
        ...nestedConfigOf(entry),
        [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: registry,
        [BLOK_TOOL_NAME_CONFIG_KEY]: name,
      },
    };
  }

  return result;
};

/** Build each tool's component-title toolbox once per editor, when it is first needed. */
export const createPortalToolboxes = (registry: BlockPortalRegistry): ((name: string, entry: unknown) => unknown) => {
  const built = new Map<string, unknown>();

  return (name, entry) => {
    if (!built.has(name)) {
      built.set(name, toolClassOf(entry)?.__buildPortalToolbox?.(registry, name));
    }

    return built.get(name);
  };
};
