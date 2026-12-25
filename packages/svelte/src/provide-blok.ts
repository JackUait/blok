import { getContext, setContext } from 'svelte';
import { BLOK_DEFAULTS } from './keys.js';
import type { UseBlokConfig } from './types.js';

type Defaults = Partial<UseBlokConfig>;

/** Shared registries add to the ones an editor passes; every other key is replaced. */
const MERGED_KEYS: readonly (keyof UseBlokConfig)[] = ['tools', 'migrations'];

/**
 * Set defaults for every `useBlok` and `BlokEditor` below this component. Call
 * it during component init. Pass a function to keep the defaults live:
 * `provideBlok(() => ({ theme }))`.
 */
export function provideBlok(defaults: Defaults | (() => Defaults)): void {
  const read = typeof defaults === 'function' ? defaults : (): Defaults => defaults;

  setContext(BLOK_DEFAULTS, {
    get current(): Defaults {
      return read();
    },
  });
}

const NO_DEFAULTS: { readonly current: Defaults } = Object.freeze({ current: Object.freeze({}) });

/** The defaults of the nearest `provideBlok`, or `{}`. Call it during component init. */
export function useBlokDefaults(): { readonly current: Defaults } {
  return getContext<{ readonly current: Defaults } | undefined>(BLOK_DEFAULTS) ?? NO_DEFAULTS;
}

/**
 * One config value with the defaults under it. An `undefined` value does not
 * hide a default.
 */
export const readBlokConfig = <K extends keyof UseBlokConfig>(
  defaults: Defaults,
  config: UseBlokConfig,
  key: K
): UseBlokConfig[K] => {
  const own: unknown = config[key];
  const base: unknown = defaults[key];

  if (MERGED_KEYS.includes(key) && typeof own === 'object' && typeof base === 'object') {
    return { ...base, ...own } as UseBlokConfig[K];
  }

  return (own === undefined ? base : own) as UseBlokConfig[K];
};
