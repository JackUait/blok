import {
  InjectionToken,
  makeEnvironmentProviders,
  type EnvironmentProviders,
} from '@angular/core';
import type { BlokAngularConfig } from './types';

/**
 * DI token holding app-wide Blok defaults (shared tools registry, default theme,
 * i18n). Merged under per-instance inputs by `BlokEditorComponent`.
 */
export const BLOK_DEFAULT_CONFIG = new InjectionToken<Partial<BlokAngularConfig>>(
  'BLOK_DEFAULT_CONFIG'
);

/**
 * Standalone provider registering app-wide Blok defaults.
 *
 * @example
 * ```ts
 * bootstrapApplication(AppComponent, {
 *   providers: [provideBlok({ theme: 'dark', tools: sharedTools })],
 * });
 * ```
 */
export function provideBlok(defaults: Partial<BlokAngularConfig>): EnvironmentProviders {
  return makeEnvironmentProviders([{ provide: BLOK_DEFAULT_CONFIG, useValue: defaults }]);
}

/**
 * Merges app-wide defaults under a per-instance config. A defined value wins
 * over the default; `undefined` does not erase it. `tools` and `migrations`
 * are merged key by key.
 * @param defaults - defaults from `provideBlok()`
 * @param config - the per-instance config
 */
export function mergeBlokDefaults(
  defaults: Partial<BlokAngularConfig>,
  config: Partial<BlokAngularConfig>
): Partial<BlokAngularConfig> {
  const defined: Partial<BlokAngularConfig> = Object.fromEntries(
    Object.entries(config).filter(([, value]) => value !== undefined)
  );

  return {
    ...defaults,
    ...defined,
    ...(defaults.tools === undefined && config.tools === undefined
      ? {}
      : { tools: { ...defaults.tools, ...config.tools } }),
    ...(defaults.migrations === undefined && config.migrations === undefined
      ? {}
      : { migrations: { ...defaults.migrations, ...config.migrations } }),
  };
}
