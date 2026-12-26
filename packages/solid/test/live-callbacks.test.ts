import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { API, OutputData } from '@/types';
import { createFixedCallbacks, createHandlers } from '../src/live-callbacks';
import type { CreateBlokConfig } from '../src/types';

const api = {} as API;
const saved: OutputData = { blocks: [] };

/** A host whose config can be replaced. */
const makeHost = (first: CreateBlokConfig): { config: CreateBlokConfig; read: <K extends keyof CreateBlokConfig>(key: K) => CreateBlokConfig[K] } => {
  const host = { config: first, read: <K extends keyof CreateBlokConfig>(key: K) => host.config[key] };

  return host;
};

beforeEach(() => vi.clearAllMocks());

describe('the callbacks of an editor', () => {
  it('tells onSave which editor made the save', () => {
    const onSave = vi.fn();
    const handlers = createHandlers(makeHost({ onSave }).read, { recreateKey: 'A' });

    handlers.onSave(saved, api);

    expect(onSave.mock.calls).toEqual([[saved, api, { recreateKey: 'A' }]]);
  });

  it('gives core the answer of the newest handler', () => {
    const host = makeHost({ onEnter: () => false, onBeforePaste: () => 'first' });
    const handlers = createHandlers(host.read, { recreateKey: undefined });
    const fixed = createFixedCallbacks(host.read, host.config);

    host.config = { onEnter: () => true, onBeforePaste: () => 'second' };
    expect(Reflect.apply(handlers.onEnter, undefined, [])).toBe(true);
    expect(fixed.onBeforePaste?.('<p>x</p>')).toBe('second');

    host.config = {};
    expect(fixed.onBeforePaste?.('<p>x</p>')).toBe('<p>x</p>');
  });

  it('wires resolveUser, notifier and pageTitle only when the editor is built with them', () => {
    const bare = createFixedCallbacks(makeHost({}).read, {});
    const full: CreateBlokConfig = { resolveUser: vi.fn(), notifier: vi.fn(), pageTitle: true };
    const wired = createFixedCallbacks(makeHost(full).read, full);

    expect(Object.keys(bare)).not.toEqual(expect.arrayContaining(['resolveUser']));
    expect([bare.notifier, bare.pageTitle]).toEqual([undefined, undefined]);
    expect([wired.resolveUser, wired.notifier].map((callback) => typeof callback)).toEqual(['function', 'function']);
    expect(wired.pageTitle).toBeTypeOf('object');
  });
});
