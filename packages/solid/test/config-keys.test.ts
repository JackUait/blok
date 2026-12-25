import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlokEditor } from '../src/BlokEditor';
import { BLOK_CONFIG_KEYS } from '../src/config-keys';
import type { BlokEditorProps } from '../src/types';
import { cleanup, renderComponent, settle } from './fixtures/harness';
import { boot } from './fixtures/hosts';
import { bloks, lastBlok } from './fixtures/mock-blok';

vi.mock('@bloklabs/core', async () => import('./fixtures/mock-blok'));

class Service {
  public ping(): string {
    return 'pong';
  }
}

const isCallback = (key: string): boolean => /^on[A-Z]/.test(key) || key === 'resolveUser' || key === 'notifier';
/** A value of its own for each key. A class instance shows whether it was passed by reference. */
const config: Record<string, unknown> = Object.fromEntries(
  BLOK_CONFIG_KEYS.map((key) => [key, isCallback(key) ? vi.fn() : { service: new Service(), key }])
);
const plainKeys = BLOK_CONFIG_KEYS.filter((key) => !isCallback(key));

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
    ['createBlok', () => boot({ config })],
    ['BlokProvider', () => boot({ defaults: config })],
  ])('from %s', async (_from, render) => {
    await render();
    await settle();
    const built = lastBlok().config;

    expect(BLOK_CONFIG_KEYS.filter((key) => built[key] === undefined)).toEqual([]);
    for (const key of plainKeys) {
      expect((built[key] as { service?: unknown }).service, key).toBe((config[key] as { service: unknown }).service);
    }
  });
});
