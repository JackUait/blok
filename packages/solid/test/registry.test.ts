import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { API, BlockAPI, Blok } from '@/types';
import { createChildDecorationLedger } from '@bloklabs/core/adapters';
import { BlockEntry, createBlockRegistry, type BlockEntryOptions, type BlockScope } from '../src/block-registry';
import { blockContext, editorContext } from '../src/contexts';
import { solid } from '../src/solid-runtime';
import { Fragile, Probe, ThrowOnDestroy } from './fixtures/components';
import { el } from './fixtures/element';
import { cleanup, hostEffect, isSolid2, provideTheme, renderView, settle } from './fixtures/harness';
import { appScope } from './fixtures/tool-options';

const nobody = (): Blok | null => null;

const makeHost = (): HTMLElement => document.body.appendChild(document.createElement('div'));

const entry = (hostEl: HTMLElement, props: Record<string, unknown> = {}, extra: Partial<BlockEntryOptions> = {}): BlockEntry =>
  new BlockEntry({ hostEl, component: Probe, props, ...extra });

const probeText = (host: HTMLElement): string | null | undefined => host.querySelector('.probe')?.textContent;

describe('BlockRegistry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await cleanup();
    vi.restoreAllMocks();
  });

  it('holds entries until a scope is attached, then draws them with its contexts', () => {
    const registry = createBlockRegistry();
    const host = makeHost();

    registry.register('a', entry(host, { label: 'x' }));
    expect(host.innerHTML).toBe('');

    registry.attach(appScope('dark'), nobody);
    expect(probeText(host)).toBe('dark:x:0:null');
  });

  it('draws the newest props after changes that came before the first draw', () => {
    const registry = createBlockRegistry();
    const host = makeHost();

    registry.register('a', entry(host, { label: 'x' }));
    registry.setProps('a', { label: 'y' });
    registry.attach(appScope('dark'), nobody);

    expect(probeText(host)).toBe('dark:y:0:null');
  });

  it('puts the DOM in the host before register returns', () => {
    const registry = createBlockRegistry();
    const host = makeHost();

    registry.attach(appScope(), nobody);
    registry.register('a', entry(host, { label: 'x' }));

    expect(probeText(host)).toBe('default:x:0:null');
  });

  it('does so in an effect of the host too, where a tool is built by core', () => {
    const registry = createBlockRegistry();
    const go = solid.cell(false);
    const seen: (string | null | undefined)[] = [];

    renderView(() =>
      provideTheme('dark', () => {
        registry.attach(solid.scope(), nobody);
        hostEffect(() => go.get(), (on) => {
          if (on) {
            const host = makeHost();

            registry.register('a', entry(host, { label: 'x' }));
            seen.push(probeText(host));
          }
        });

        return null;
      })
    );
    go.set(true);
    solid.settle();

    expect(seen).toEqual(['dark:x:0:null']);
  });

  it('an effect that registers a block does not run again for what the block reads', () => {
    const registry = createBlockRegistry();
    const runs = vi.fn();
    const item = entry(makeHost(), { label: 'x' });

    registry.attach(appScope(), nobody);
    renderView(() => {
      hostEffect(() => 1, () => {
        runs();
        registry.register('a', item);
      });

      return null;
    });
    registry.setProps('a', { label: 'y' });
    solid.settle();

    expect(runs).toHaveBeenCalledTimes(1);
    expect(probeText(item.hostEl)).toBe('default:y:0:null');
  });

  it('updates in place on setProps, at once, and keeps local state', async () => {
    const registry = createBlockRegistry();
    const host = makeHost();

    registry.attach(appScope('dark'), nobody);
    registry.register('a', entry(host, { label: 'x' }));
    const button = host.querySelector<HTMLButtonElement>('.probe');

    button?.click();
    await settle();
    registry.setProps('a', { label: 'y' });

    expect(host.querySelector('.probe')).toBe(button);
    expect(button?.textContent).toBe('dark:y:1:null');
  });

  it('draws the change of a prop that others do not read, and leaves the others alone', () => {
    const registry = createBlockRegistry();
    const reads = vi.fn();
    const Block = (props: { data: string; readOnly: boolean }): unknown => [
      el('p', {}, () => () => {
        reads();

        return props.data;
      }),
      el('i', {}, () => () => String(props.readOnly)),
    ];
    const host = makeHost();

    registry.attach(appScope(), nobody);
    registry.register('a', new BlockEntry({ hostEl: host, component: Block, props: { data: 'x', readOnly: false } }));
    reads.mockClear();
    registry.setProps('a', { readOnly: true });

    expect(host.textContent).toBe('xtrue');
    expect(reads).not.toHaveBeenCalled();
  });

  it('gives props back by reference', () => {
    const registry = createBlockRegistry();
    const data = Object.freeze({ nested: { a: 1 } });
    const item = entry(makeHost(), { data });

    registry.attach(appScope(), nobody);
    registry.register('a', item);

    expect(item.props.data).toBe(data);
  });

  it('a newer patch wins over an older patchLater', async () => {
    const registry = createBlockRegistry();
    const host = makeHost();
    const item = entry(host, { label: 'x' });

    registry.attach(appScope(), nobody);
    registry.register('a', item);
    item.patchLater({ label: 'typed' });
    item.patch({ label: 'undone' });
    expect(probeText(host)).toBe('default:undone:0:null');
    await settle();

    expect(probeText(host)).toBe('default:undone:0:null');
  });

  it('patchLater draws', async () => {
    const registry = createBlockRegistry();
    const host = makeHost();
    const item = entry(host, { label: 'x' });

    registry.attach(appScope(), nobody);
    registry.register('a', item);
    item.patchLater({ label: 'typed' });
    await settle();

    expect(probeText(host)).toBe('default:typed:0:null');
  });

  it('runs cleanups and empties the host on unregister', () => {
    const registry = createBlockRegistry();
    const host = makeHost();
    const onGone = vi.fn();

    registry.attach(appScope(), nobody);
    registry.register('a', entry(host, { onGone }));
    registry.unregister('a');

    expect(onGone).toHaveBeenCalledTimes(1);
    expect(host.childNodes).toHaveLength(0);
    expect(registry.size).toBe(0);
    expect(() => registry.unregister('a')).not.toThrow();
  });

  it('replaces an entry under the same id, and the old owner cannot evict the new one', () => {
    const registry = createBlockRegistry();
    const oldHost = makeHost();
    const newHost = makeHost();
    const onGone = vi.fn();

    registry.attach(appScope(), nobody);
    registry.register('a', entry(oldHost, { label: 'old', onGone }));
    registry.register('a', entry(newHost, { label: 'new' }));
    expect(onGone).toHaveBeenCalledTimes(1);

    registry.unregister('a', oldHost);
    expect(newHost.querySelector('.probe')).not.toBeNull();

    registry.unregister('a', newHost);
    expect(newHost.querySelector('.probe')).toBeNull();
  });

  it('ends every entry on detach and draws them again on the next attach', () => {
    const registry = createBlockRegistry();
    const host = makeHost();
    const detach = registry.attach(appScope('dark'), nobody);

    registry.register('a', entry(host, { label: 'x' }));
    detach();
    expect(host.childNodes).toHaveLength(0);
    registry.setProps('a', { label: 'y' });

    registry.attach(appScope('light'), nobody);
    expect(probeText(host)).toBe('light:y:0:null');
  });

  it('draws in a host that core emptied', () => {
    const registry = createBlockRegistry();
    const host = makeHost();
    const detach = registry.attach(appScope('dark'), nobody);

    registry.register('a', entry(host));
    host.textContent = '';
    detach();
    registry.attach(appScope('light'), nobody);

    expect(probeText(host)).toBe('light::0:null');
  });

  it('a late detach from an old scope does not end the new one', () => {
    const registry = createBlockRegistry();
    const host = makeHost();
    const detachOld = registry.attach(appScope(), nobody);

    registry.register('a', entry(host));
    registry.attach(appScope('light'), nobody);
    detachOld();

    expect(probeText(host)).toContain('light:');
  });

  it('pushes tool config to drawn and later entries of that tool only', () => {
    const registry = createBlockRegistry();
    const [one, two, other] = [makeHost(), makeHost(), makeHost()];

    registry.attach(appScope(), nobody);
    registry.register('1', entry(one, { config: { v: 1 } }, { toolName: 'card' }));
    registry.register('3', entry(other, { config: { v: 1 } }, { toolName: 'other' }));
    registry.setToolConfig('card', { v: 2 });
    registry.register('2', entry(two, { config: { v: 1 } }, { toolName: 'card' }));

    expect(probeText(one)).toContain('{"v":2}');
    expect(probeText(two)).toContain('{"v":2}');
    expect(probeText(other)).toContain('{"v":1}');
  });

  it('swaps in the view while read-only, without the props that write', () => {
    const registry = createBlockRegistry();
    const host = makeHost();
    const keys = (tag: string) => (props: WeakKey): unknown => el(tag, {}, () => Object.keys(props).join());

    registry.attach(appScope(), nobody);
    registry.register(
      'a',
      new BlockEntry({
        hostEl: host,
        component: keys('p'),
        viewComponent: keys('em'),
        props: { data: 1, commit: 2, readOnly: false },
      })
    );
    expect(host.innerHTML).toBe('<p>data,commit,readOnly</p>');
    registry.setProps('a', { readOnly: true });
    expect(host.innerHTML).toBe('<em>data</em>');
    registry.setProps('a', { readOnly: false });

    expect(host.innerHTML).toBe('<p>data,commit,readOnly</p>');
  });

  describe('contexts of a block', () => {
    const scopeOf = (id: string): BlockScope => ({
      block: { id } as BlockAPI,
      api: {} as API,
      lastSlot: { current: null },
      ledger: createChildDecorationLedger(),
      childWatch: createBlockRegistry().childWatch,
    });
    const Who = (): unknown => el('p', {}, () => `${editorContext.use()?.() === null}:${blockContext.use()?.block.id ?? 'none'}`);

    it('gives the editor and the block', () => {
      const registry = createBlockRegistry();
      const host = makeHost();
      const editor = { id: 'ed' } as unknown as Blok;
      const seen: unknown[] = [];

      registry.attach(appScope(), () => editor);
      registry.register(
        'a',
        new BlockEntry({
          hostEl: host,
          component: () => {
            seen.push(editorContext.use()?.(), blockContext.use()?.block.id);

            return null;
          },
          props: {},
          scope: scopeOf('b1'),
        })
      );

      expect(seen).toEqual([editor, 'b1']);
    });

    it('hides the block around a nested editor from what is not a block', () => {
      const outer = createBlockRegistry();
      const inner = createBlockRegistry();
      const host = makeHost();

      outer.attach(appScope(), nobody);
      outer.register(
        'a',
        new BlockEntry({
          hostEl: makeHost(),
          component: () => {
            inner.attach(solid.scope(), nobody);

            return null;
          },
          props: {},
          scope: scopeOf('b1'),
        })
      );
      inner.register('title', new BlockEntry({ hostEl: host, component: Who, props: {} }));

      expect(host.textContent).toBe('true:none');
    });
  });

  describe('onMounted', () => {
    it('comes once, after the component and its effects, and not again on a second attach', async () => {
      const registry = createBlockRegistry();
      const host = makeHost();
      const log: string[] = [];
      const Block = (): unknown => {
        solid.effect(() => 1, () => {
          log.push('children placed');
        });

        return el('p');
      };
      const onMounted = (): void => {
        log.push(host.querySelector('p') === null ? 'mounted too early' : 'mounted');
      };
      const detach = registry.attach(appScope(), nobody);

      registry.register('a', new BlockEntry({ hostEl: host, component: Block, props: {}, onMounted }));
      await settle();
      expect(log).toEqual(['children placed', 'mounted']);

      detach();
      registry.attach(appScope(), nobody);
      await settle();
      expect(log).toEqual(['children placed', 'mounted', 'children placed']);
    });

    it('has the same order when an effect of the host built the block', async () => {
      const registry = createBlockRegistry();
      const go = solid.cell(false);
      const log: string[] = [];
      const Block = (): unknown => {
        solid.effect(() => 1, () => {
          log.push('children placed');
        });

        return null;
      };

      renderView(() => {
        registry.attach(solid.scope(), nobody);
        hostEffect(() => go.get(), (on) => {
          if (on) {
            registry.register(
              'a',
              new BlockEntry({ hostEl: makeHost(), component: Block, props: {}, onMounted: () => log.push('mounted') })
            );
          }
        });

        return null;
      });
      go.set(true);
      await settle();

      expect(log).toEqual(['children placed', 'mounted']);
    });

    it('may change the props of its block, add a block, and remove its own', async () => {
      const registry = createBlockRegistry();
      const [host, child, gone] = [makeHost(), makeHost(), makeHost()];
      const onGone = vi.fn();

      registry.attach(appScope(), nobody);
      registry.register(
        'a',
        entry(host, { label: 'x' }, {
          onMounted: () => {
            registry.setProps('a', { label: 'y' });
            registry.register('b', entry(child, { label: 'child' }));
          },
        })
      );
      registry.register('c', entry(gone, { onGone }, { onMounted: () => registry.unregister('c') }));
      await settle();

      expect(probeText(host)).toBe('default:y:0:null');
      expect(probeText(child)).toBe('default:child:0:null');
      expect(gone.childNodes).toHaveLength(0);
      expect(onGone).toHaveBeenCalledTimes(1);
    });
  });

  describe('a block that throws', () => {
    const fragile = (hostEl: HTMLElement, bad: boolean): BlockEntry =>
      new BlockEntry({ hostEl, component: Fragile, props: { bad } });

    it('does not break register or its neighbors, and is drawn again once its props are fixed', async () => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const registry = createBlockRegistry();
      const [host, healthy] = [makeHost(), makeHost()];

      registry.attach(appScope(), nobody);
      expect(() => registry.register('a', fragile(host, true))).not.toThrow();
      registry.register('b', entry(healthy));

      expect(errors).toHaveBeenCalledExactlyOnceWith('[Blok] A block component threw.', new Error('bad data'));
      expect(host.textContent).toBe('');
      expect(healthy.querySelector('.probe')).not.toBeNull();

      registry.setProps('a', { bad: false });

      expect(host.querySelector('.fragile')?.textContent).toBe('fine');
      expect(errors).toHaveBeenCalledTimes(1);
    });

    it('recovers when a drawn block breaks on an update', async () => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const registry = createBlockRegistry();
      const host = makeHost();

      registry.attach(appScope(), nobody);
      registry.register('a', fragile(host, false));
      registry.setProps('a', { bad: true });
      await settle();
      expect(host.textContent).toBe('');
      expect(errors).toHaveBeenCalledTimes(1);

      registry.setProps('a', { bad: false });
      await settle();
      expect(host.querySelector('.fragile')?.textContent).toBe('fine');
    });

    it('stays empty while its props are still bad', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const registry = createBlockRegistry();
      const host = makeHost();
      const item = new BlockEntry({ hostEl: host, component: Fragile, props: { bad: true, n: 1 } });

      registry.attach(appScope(), nobody);
      registry.register('a', item);
      registry.setProps('a', { n: 2 });
      await settle();
      expect(host.textContent).toBe('');

      registry.setProps('a', { bad: false });
      await settle();
      expect(host.textContent).toBe('fine');
    });

    it('reports a component that throws in its cleanup, and still ends the others', async () => {
      const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const registry = createBlockRegistry();
      const [host, healthy] = [makeHost(), makeHost()];
      const detach = registry.attach(appScope(), nobody);

      registry.register('a', new BlockEntry({ hostEl: host, component: ThrowOnDestroy, props: {} }));
      registry.register('b', entry(healthy));
      expect(detach).not.toThrow();
      await settle();

      expect(errors).toHaveBeenCalledTimes(1);
      expect(host.textContent).toBe('');
      expect(healthy.querySelector('.probe')).toBeNull();
    });
  });

  it('stamps the text direction of its block again when the data changes', async () => {
    const registry = createBlockRegistry();
    const holder = document.body.appendChild(document.createElement('div'));
    const content = holder.appendChild(document.createElement('div'));
    const host = content.appendChild(document.createElement('div'));
    const Block = (props: { data: string }): unknown => el('div', { contenteditable: 'true' }, () => () => props.data);

    holder.setAttribute('data-blok-element', '');
    content.setAttribute('data-blok-element-content', '');
    registry.attach(appScope(), nobody);
    registry.register(
      'a',
      new BlockEntry({
        hostEl: host,
        component: Block,
        props: { data: 'hello', readOnly: false },
        scope: {
          block: { id: 'a' } as BlockAPI,
          api: {} as API,
          lastSlot: { current: null },
          ledger: createChildDecorationLedger(),
          childWatch: registry.childWatch,
        },
      })
    );
    await settle();
    const before = holder.outerHTML;

    registry.setProps('a', { data: 'שלום' });
    await settle();

    expect(before).not.toContain('rtl');
    expect(holder.outerHTML).toContain('rtl');
  });

  it.runIf(isSolid2)('draws a change past a fetch the host starts in the same handler', async () => {
    const { createSignal, createMemo, Loading } = await import('solid-js');
    const registry = createBlockRegistry();
    const host = makeHost();
    const item = entry(host, { label: 'x' });
    const [id, setId] = createSignal(0);

    registry.attach(appScope(), nobody);
    registry.register('a', item);
    renderView(() =>
      solid.component(Loading, {
        get children() {
          return createMemo(() => (id() === 0 ? 'first' : new Promise<string>(() => undefined)));
        },
      })
    );
    setId(1);
    item.patchLater({ label: 'typed' });
    await settle();

    expect(probeText(host)).toBe('default:typed:0:null');
  });
});
