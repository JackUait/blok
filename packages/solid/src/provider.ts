import { defaultsContext } from './contexts';
import type { Accessor } from './runtime-contract';
import type { BlokProviderProps, CreateBlokConfig } from './types';

type Defaults = Partial<CreateBlokConfig>;

/** Shared registries add to the ones an editor passes; every other key is replaced. */
const MERGED_KEYS: readonly (keyof CreateBlokConfig)[] = ['tools', 'migrations'];

const EMPTY: Defaults = Object.freeze({});
const noDefaults = (): Defaults => EMPTY;

/** Defaults for every `createBlok` and `BlokEditor` below. They are live. */
export const BlokProvider = (props: BlokProviderProps): unknown =>
  defaultsContext.provide(
    () => props.defaults,
    () => props.children
  );

/** The defaults of the nearest `BlokProvider`, or `{}`. Call it in a component body. */
export const useBlokDefaults = (): Accessor<Defaults> => defaultsContext.use() ?? noDefaults;

/**
 * One config value with the defaults under it. An `undefined` value does not
 * hide a default.
 */
export const readBlokConfig = <K extends keyof CreateBlokConfig>(
  defaults: Defaults,
  config: CreateBlokConfig,
  key: K
): CreateBlokConfig[K] => {
  const own: unknown = config[key];
  const base: unknown = defaults[key];

  if (MERGED_KEYS.includes(key) && typeof own === 'object' && typeof base === 'object') {
    return { ...base, ...own } as CreateBlokConfig[K];
  }

  return (own === undefined ? base : own) as CreateBlokConfig[K];
};
