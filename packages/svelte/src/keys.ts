/** `Symbol.for`, so two copies of the package in one app share a context. */
export const BLOK_INSTANCE = Symbol.for('blok.svelte.instance');
export const BLOK_DEFAULTS = Symbol.for('blok.svelte.defaults');
export const BLOK_BLOCK = Symbol.for('blok.svelte.block');

/**
 * Core builds the tools, outside any component, so they cannot read a context.
 * `useBlok` hands them the registry and their name through `config`.
 */
export const BLOK_PORTAL_REGISTRY_CONFIG_KEY = '__blokPortalRegistry';
export const BLOK_TOOL_NAME_CONFIG_KEY = '__blokToolName';
