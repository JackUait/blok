/**
 * Core builds the tools, outside any component, so they cannot read a context.
 * `createBlok` hands them the registry and their name through `config`.
 */
export const BLOK_REGISTRY_CONFIG_KEY = '__blokRegistry';
export const BLOK_TOOL_NAME_CONFIG_KEY = '__blokToolName';

/** Statics that tell `createBlok` which tools are made by this package. */
export const SOLID_BLOCK_MARK = '__isBlokSolidBlock';
export const SOLID_INLINE_TOOL_MARK = '__isBlokSolidInlineTool';

/** The options of a tool, without the two config keys above. */
export const publicConfigOf = (config: Record<string, unknown>): Record<string, unknown> => {
  const { [BLOK_REGISTRY_CONFIG_KEY]: _registry, [BLOK_TOOL_NAME_CONFIG_KEY]: _name, ...rest } = config;

  return rest;
};
