import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { BlockEntry, createBlockPortalRegistry } from '../src/block-portal-registry.svelte.js';
import Probe from './fixtures/Probe.svelte';
import Fragile from './fixtures/Fragile.svelte';
import { asBlock } from './fixtures/component.js';
import { ThrowOnDestroy } from './fixtures/components.js';
import { settle } from './fixtures/harness.svelte.js';

const probe = asBlock(Probe);
const context = (theme = 'dark'): Map<unknown, unknown> => new Map<unknown, unknown>([['theme', theme]]);

const makeHost = (): HTMLElement => {
  const el = document.createElement('div');

  document.body.appendChild(el);

  return el;
};

const entry = (hostEl: HTMLElement, props: Record<string, unknown> = {}, extra: { toolName?: string; onMounted?: () => void } = {}): BlockEntry =>
  new BlockEntry({ hostEl, component: probe, props, ...extra });

describe('BlockPortalRegistry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('holds entries until a context is attached, then mounts them with it', () => {
    const registry = createBlockPortalRegistry();
    const host = makeHost();

    registry.register('a', entry(host, { label: 'x' }));
    expect(host.innerHTML).toBe('');

    registry.attach(context());
    expect(host.querySelector('.probe')?.textContent).toBe('dark:x:0:null');
  });

  it('puts the DOM in the host before register returns', () => {
    const registry = createBlockPortalRegistry();
    const host = makeHost();

    registry.attach(context());
    registry.register('a', entry(host, { label: 'x' }));

    expect(host.querySelector('.probe')).not.toBeNull();
  });

  it('updates in place on setProps, keeping local state', () => {
    const registry = createBlockPortalRegistry();
    const host = makeHost();

    registry.attach(context());
    registry.register('a', entry(host, { label: 'x' }));
    const button = host.querySelector<HTMLButtonElement>('.probe');

    button?.click();
    registry.setProps('a', { label: 'y' });
    flushSync();

    expect(host.querySelector('.probe')).toBe(button);
    expect(button?.textContent).toBe('dark:y:1:null');
  });

  it('does not wrap props in a $state proxy', () => {
    const registry = createBlockPortalRegistry();
    const data = Object.freeze({ nested: { a: 1 } });
    const item = entry(makeHost(), { data });

    registry.attach(context());
    registry.register('a', item);

    expect(item.props.data).toBe(data);
  });

  it('unmounts on unregister', () => {
    const registry = createBlockPortalRegistry();
    const host = makeHost();
    const onGone = vi.fn();

    registry.attach(context());
    registry.register('a', entry(host, { onGone }));
    flushSync();
    registry.unregister('a');

    expect(onGone).toHaveBeenCalledTimes(1);
    expect(host.querySelector('.probe')).toBeNull();
    expect(registry.size).toBe(0);
    expect(() => registry.unregister('a')).not.toThrow();
  });

  it('replaces an entry under the same id, and the old owner cannot evict the new one', () => {
    const registry = createBlockPortalRegistry();
    const oldHost = makeHost();
    const newHost = makeHost();
    const onGone = vi.fn();

    registry.attach(context());
    registry.register('a', entry(oldHost, { label: 'old', onGone }));
    flushSync();
    registry.register('a', entry(newHost, { label: 'new' }));
    expect(onGone).toHaveBeenCalledTimes(1);

    registry.unregister('a', oldHost);
    expect(newHost.querySelector('.probe')).not.toBeNull();

    registry.unregister('a', newHost);
    expect(newHost.querySelector('.probe')).toBeNull();
  });

  it('unmounts every entry on detach and mounts them again on the next attach', () => {
    const registry = createBlockPortalRegistry();
    const host = makeHost();
    const detach = registry.attach(context());

    registry.register('a', entry(host));
    detach();
    expect(host.querySelector('.probe')).toBeNull();

    registry.attach(context('light'));
    expect(host.querySelector('.probe')?.textContent).toContain('light:');
  });

  it('a late detach from an old context does not unmount the new one', () => {
    const registry = createBlockPortalRegistry();
    const host = makeHost();
    const detachOld = registry.attach(context());

    registry.register('a', entry(host));
    registry.attach(context('light'));
    detachOld();

    expect(host.querySelector('.probe')?.textContent).toContain('light:');
  });

  it('pushes tool config to mounted and later entries of that tool only', () => {
    const registry = createBlockPortalRegistry();
    const [one, two, other] = [makeHost(), makeHost(), makeHost()];

    registry.attach(context());
    registry.register('1', entry(one, { config: { v: 1 } }, { toolName: 'card' }));
    registry.register('3', entry(other, { config: { v: 1 } }, { toolName: 'other' }));
    registry.setToolConfig('card', { v: 2 });
    registry.register('2', entry(two, { config: { v: 1 } }, { toolName: 'card' }));
    flushSync();

    expect(one.textContent).toContain('{"v":2}');
    expect(two.textContent).toContain('{"v":2}');
    expect(other.textContent).toContain('{"v":1}');
  });

  it('calls onMounted once, after the component is in the host', async () => {
    const registry = createBlockPortalRegistry();
    const host = makeHost();
    const seen: boolean[] = [];

    registry.attach(context());
    registry.register('a', entry(host, {}, { onMounted: () => seen.push(host.querySelector('.probe') !== null) }));
    await Promise.resolve();
    flushSync();

    expect(seen).toEqual([true]);
  });

  it('keeps one broken block from breaking register, and shows it again once its props are fixed', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const registry = createBlockPortalRegistry();
    const host = makeHost();
    const healthy = makeHost();

    registry.attach(context());
    expect(() =>
      registry.register('a', new BlockEntry({ hostEl: host, component: asBlock(Fragile), props: { bad: true } }))
    ).not.toThrow();
    registry.register('b', entry(healthy));
    flushSync();

    expect(errors).toHaveBeenCalledTimes(1);
    expect(host.querySelector('.fragile')).toBeNull();
    expect(healthy.querySelector('.probe')).not.toBeNull();

    registry.setProps('a', { bad: false });
    flushSync();
    await Promise.resolve();

    expect(host.querySelector('.fragile')?.textContent).toBe('fine');
  });

  it('recovers when a mounted block breaks on an update', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const registry = createBlockPortalRegistry();
    const host = makeHost();

    registry.attach(context());
    registry.register('a', new BlockEntry({ hostEl: host, component: asBlock(Fragile), props: { bad: false } }));
    registry.setProps('a', { bad: true });
    flushSync();
    expect(host.querySelector('.fragile')).toBeNull();

    registry.setProps('a', { bad: false });
    flushSync();
    await Promise.resolve();
    expect(host.querySelector('.fragile')?.textContent).toBe('fine');
  });

  it('reports a component that throws in its cleanup, and still removes the others', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const registry = createBlockPortalRegistry();
    const [host, healthy] = [makeHost(), makeHost()];
    const detach = registry.attach(context());

    registry.register('a', new BlockEntry({ hostEl: host, component: asBlock(ThrowOnDestroy), props: {} }));
    registry.register('b', entry(healthy));
    flushSync();
    expect(detach).not.toThrow();
    await settle();
    expect(errors).toHaveBeenCalledTimes(1);
    expect(host.textContent).toBe('');
    expect(healthy.querySelector('.probe')).toBeNull();
  });
});
