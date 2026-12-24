import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { USE_BLOK_CONFIG_KEYS } from '../src/config-keys.js';
import type { BlokEditorProps, UseBlokConfig } from '../src/types.js';
import { BlokEditor, UseBlokHost } from './fixtures/components.js';
import { cleanup, renderComponent } from './fixtures/harness.svelte.js';
import { bloks, lastBlok } from './fixtures/mock-blok.js';

vi.mock('@bloklabs/core', async () => import('./fixtures/mock-blok.js'));

class Service {
  public ping(): string {
    return 'pong';
  }
}

const isCallback = (key: string): boolean => /^on[A-Z]/.test(key) || key === 'resolveUser' || key === 'notifier';
/** A value of its own for each key. A class instance shows whether it was passed by reference. */
const config: Record<string, unknown> = Object.fromEntries(
  USE_BLOK_CONFIG_KEYS.map((key) => [key, isCallback(key) ? vi.fn() : { service: new Service(), key }])
);
const plainKeys = USE_BLOK_CONFIG_KEYS.filter((key) => !isCallback(key));

beforeEach(() => {
  vi.clearAllMocks();
  bloks.instances = [];
  bloks.records = [];
});

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

describe('every config key reaches core', () => {
  it.each([
    ['BlokEditor props', () => renderComponent(BlokEditor, config as BlokEditorProps)],
    ['useBlok', () => renderComponent(UseBlokHost, { config: config as UseBlokConfig })],
    ['provideBlok', () => renderComponent(UseBlokHost, { config: {}, defaults: config as UseBlokConfig })],
  ])('from %s', (_from, render) => {
    render();
    const built = lastBlok().config;

    expect(USE_BLOK_CONFIG_KEYS.filter((key) => built[key] === undefined)).toEqual([]);
    for (const key of plainKeys) {
      expect((built[key] as { service?: unknown }).service, key).toBe((config[key] as { service: unknown }).service);
    }
  });
});
