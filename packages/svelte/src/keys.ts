/** `Symbol.for`, so two copies of the package in one app share a context. */
export const BLOK_INSTANCE = Symbol.for('blok.svelte.instance');
export const BLOK_DEFAULTS = Symbol.for('blok.svelte.defaults');
export const BLOK_BLOCK = Symbol.for('blok.svelte.block');
export const BLOK_INLINE_TOOL = Symbol.for('blok.svelte.inline-tool');
/** Marks an `onSave` that only writes `bind:data`. Core reads it (src/components/modules/readonly.ts). */
export const BLOK_ADAPTER_SAVE = Symbol.for('blok.adapter-save');

/**
 * Core builds the tools, outside any component, so they cannot read a context.
 * `useBlok` hands them the registry and their name through `config`.
 */
export const BLOK_PORTAL_REGISTRY_CONFIG_KEY = '__blokPortalRegistry';
export const BLOK_TOOL_NAME_CONFIG_KEY = '__blokToolName';

/** The options of a tool, without the two keys above. */
export const publicConfigOf = (config: Record<string, unknown>): Record<string, unknown> => {
  const { [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: _registry, [BLOK_TOOL_NAME_CONFIG_KEY]: _name, ...rest } = config;

  return rest;
};
