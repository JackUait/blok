import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UseBlokHost, type UseBlokHostProps } from './fixtures/components.js';
import { cleanup, renderComponent, settle } from './fixtures/harness.svelte.js';
import { bloks, lastBlok, type MockBlok } from './fixtures/mock-blok.js';
import { BLOK_PORTAL_REGISTRY_CONFIG_KEY, BLOK_TOOL_NAME_CONFIG_KEY } from '../src/keys.js';
import { getRegistry } from '../src/registry-map.js';
import type { UseBlokConfig } from '../src/types.js';

vi.mock('@bloklabs/core', async () => import('./fixtures/mock-blok.js'));


const doc = (text: string, id = 'a'): NonNullable<UseBlokConfig['data']> => ({
  blocks: [{ id, type: 'paragraph', data: { text } }],
});

const start = async (props: UseBlokHostProps) => {
  const view = renderComponent(UseBlokHost, props);
  const blok = lastBlok();

  blok.resolveReady();
  await settle();

  return { view, blok };
};

/** What core holds for one callback of the newest editor. */
const wired = (key: string, blok: MockBlok = lastBlok()): ((...args: unknown[]) => unknown) => {
  const value = blok.config[key];

  if (typeof value !== 'function') {
    throw new Error(`${key} is not wired`);
  }

  return value as (...args: unknown[]) => unknown;
};

beforeEach(() => {
  vi.clearAllMocks();
  bloks.instances = [];
  bloks.records = [];
});

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

describe('useBlok lifecycle', () => {
  it('is null until ready, then the instance', async () => {
    const view = renderComponent(UseBlokHost, { config: {} });

    expect(view.app.current()).toBeNull();
    lastBlok().resolveReady();
    await settle();
    expect(view.app.current()).toBe(lastBlok());
  });

  it('creates one editor with a detached holder', () => {
    renderComponent(UseBlokHost, { config: { minHeight: 5 } });

    expect(bloks.instances).toHaveLength(1);
    expect(lastBlok().config.minHeight).toBe(5);
    expect(lastBlok().config.holder).toBeInstanceOf(HTMLDivElement);
  });

  it('hands core plain data from a $state document', async () => {
    const data = $state(doc('x'));
    const { view, blok } = await start({ config: { data } });

    expect(() => structuredClone(blok.config.data)).not.toThrow();
    view.set({ config: { data: { ...data, blocks: [...data.blocks, { id: 'b', type: 'paragraph', data: { text: 'y' } }] } } });
    await settle();
    expect(() => structuredClone(blok.render.mock.calls[0]?.[0])).not.toThrow();
  });

  it('destroys the editor once on unmount', async () => {
    const { view } = await start({ config: {} });

    await view.destroy();
    expect(bloks.records[0].destroyed).toBe(1);
  });

  it('drops an editor whose boot failed', async () => {
    const view = renderComponent(UseBlokHost, { config: {} });

    lastBlok().rejectReady();
    await settle();
    expect(view.app.current()).toBeNull();
    expect(bloks.records[0].destroyed).toBe(1);
  });

  it('never publishes an editor that became ready after unmount', async () => {
    const view = renderComponent(UseBlokHost, { config: {} });
    const { resolveReady } = lastBlok();

    await view.destroy();
    resolveReady();
    await settle();
    expect(view.app.current()).toBeNull();
  });
});

describe('recreateKey', () => {
  it('hands the final save to a new editor through the host, before it is built', async () => {
    const host = $state<{ data: UseBlokConfig['data'] }>({ data: doc('A') });
    const config: UseBlokConfig = {
      get data() {
        return host.data;
      },
      onSave: (saved) => {
        host.data = saved;
      },
    };
    const { view, blok } = await start({ config, recreateKey: 1 });

    blok.beforeDestroy = () => wired('onSave', blok)(doc('typed'), {});
    view.set({ recreateKey: 2 });
    expect(lastBlok().config.data).toEqual(doc('typed'));
  });

  it('rebuilds the editor, and leaves one holder in the container', async () => {
    const { view } = await start({ config: {}, recreateKey: 1 });

    for (const key of [2, 3]) {
      view.set({ recreateKey: key });
      lastBlok().resolveReady();
      await settle();
    }

    expect(bloks.records.map((record) => record.destroyed)).toEqual([1, 1, 0]);
    expect(view.app.current()).toBe(lastBlok());
    expect(view.target.querySelector('.target')?.children).toHaveLength(1);
  });

  it('does not rebuild when only the config changes', async () => {
    const { view } = await start({ config: { theme: 'light' }, recreateKey: 1 });

    view.set({ config: { theme: 'dark' }, recreateKey: 1 });
    expect(bloks.instances).toHaveLength(1);
  });

  it('ignores a late ready from the old editor', async () => {
    const view = renderComponent(UseBlokHost, { config: {}, recreateKey: 1 });
    const { resolveReady } = lastBlok();

    view.set({ recreateKey: 2 });
    resolveReady();
    await settle();
    expect(view.app.current()).toBeNull();

    lastBlok().resolveReady();
    await settle();
    expect(view.app.current()).toBe(lastBlok());
  });

  it('survives a key change together with every live key', async () => {
    const { view } = await start({ config: { theme: 'light' }, recreateKey: 1 });

    expect(() =>
      view.set({
        recreateKey: 2,
        config: {
          theme: 'dark',
          contrast: 'high',
          width: 'full',
          readOnly: true,
          placeholder: 'p',
          hideToolbar: true,
          toolbarPosition: 'right',
          inlineToolbar: ['bold'],
          autofocus: true,
          i18n: { locale: 'ru' },
          style: { tokens: { '--blok-x': '1' } },
          data: doc('new'),
          onSubmit: () => undefined,
        },
      })
    ).not.toThrow();
    lastBlok().resolveReady();
    await settle();
    expect(lastBlok().theme.set).toHaveBeenCalledWith('dark');
  });

  it('gives the new editor the tokens and locale it was built with, without a second push', async () => {
    const config: UseBlokConfig = { style: { tokens: { '--blok-x': '1' } }, i18n: { locale: 'ru' } };
    const { view } = await start({ config, recreateKey: 1 });

    view.set({ recreateKey: 2 });
    lastBlok().resolveReady();
    await settle();

    expect(lastBlok().config.style).toEqual(config.style);
    expect(lastBlok().tokens.set).not.toHaveBeenCalled();
    expect(lastBlok().i18n.update).not.toHaveBeenCalled();
  });

  it('gives the last save of the old document to the old onSave', async () => {
    const saves: string[] = [];
    const configFor = (id: string): UseBlokConfig => ({ data: doc(id), onSave: () => saves.push(id) });
    const { view, blok } = await start({ config: configFor('A'), recreateKey: 'A' });

    blok.beforeDestroy = () => wired('onSave', blok)(doc('A typed'), {});
    view.set({ config: configFor('B'), recreateKey: 'B' });

    expect(saves).toEqual(['A']);
  });

  it('gives a save that lands after the switch to the old onSave too', async () => {
    const saves: string[] = [];
    const configFor = (id: string): UseBlokConfig => ({ data: doc(id), onSave: () => saves.push(id) });
    const { view, blok } = await start({ config: configFor('A'), recreateKey: 'A' });
    const oldSave = wired('onSave', blok);

    view.set({ config: configFor('B'), recreateKey: 'B' });
    oldSave(doc('A typed'), {});

    expect(saves).toEqual(['A']);
  });

  it('renders the same document into a new editor that started empty', async () => {
    const { view, blok } = await start({ config: { data: doc('x'), onSave: () => undefined }, recreateKey: 1 });

    wired('onSave', blok)(doc('typed'), {});
    view.set({ config: { onSave: () => undefined }, recreateKey: 2 });
    lastBlok().resolveReady();
    await settle();
    view.set({ config: { data: doc('typed'), onSave: () => undefined } });
    await settle();

    expect(lastBlok().render).toHaveBeenCalledTimes(1);
  });
});

describe('live keys', () => {
  it('syncs readOnly in both forms, and reads undefined as false', async () => {
    const { view, blok } = await start({ config: { readOnly: true } });

    expect(blok.readOnly.set).toHaveBeenLastCalledWith(true);
    view.set({ config: {} });
    expect(blok.readOnly.set).toHaveBeenLastCalledWith(false);
    view.set({ config: { readOnly: { hideControls: true } } });
    expect(blok.readOnly.set).toHaveBeenLastCalledWith(true, { hideControls: true });
    // Core keeps the last `hideControls` it was given.
    view.set({ config: { readOnly: true } });
    expect(blok.readOnly.set).toHaveBeenLastCalledWith(true, { hideControls: false });
    expect(bloks.instances).toHaveLength(1);
  });

  it.each([
    ['theme', 'light', 'dark'],
    ['contrast', 'normal', 'high'],
    ['width', 'narrow', 'full'],
    ['placeholder', 'one', false],
  ] as const)('syncs %s, and leaves it alone while unset', async (key, first, second) => {
    const { view, blok } = await start({ config: {} });

    expect(blok[key].set).not.toHaveBeenCalled();
    view.set({ config: { [key]: first } });
    expect(blok[key].set).toHaveBeenLastCalledWith(first);
    view.set({ config: { [key]: second } });
    expect(blok[key].set).toHaveBeenLastCalledWith(second);
    expect(blok[key].set).toHaveBeenCalledTimes(2);
  });

  it('applies values once ready, not before', async () => {
    renderComponent(UseBlokHost, { config: { theme: 'dark' } });
    const blok = lastBlok();

    expect(blok.theme.set).not.toHaveBeenCalled();
    blok.resolveReady();
    await settle();
    expect(blok.theme.set).toHaveBeenCalledTimes(1);
  });

  it('runs only the setter whose key changed', async () => {
    const { view, blok } = await start({ config: { theme: 'light', width: 'full' } });

    view.set({ config: { theme: 'dark', width: 'full' } });
    expect(blok.width.set).toHaveBeenCalledTimes(1);
  });

  it('syncs hideToolbar, shows the toolbar again when the key goes, and stays quiet while unset', async () => {
    const { view, blok } = await start({ config: {} });

    expect(blok.toolbar.setHidden).not.toHaveBeenCalled();
    view.set({ config: { hideToolbar: true } });
    expect(blok.toolbar.setHidden).toHaveBeenLastCalledWith(true);
    view.set({ config: {} });
    expect(blok.toolbar.setHidden).toHaveBeenLastCalledWith(false);
  });

  it('syncs toolbarPosition', async () => {
    const { view, blok } = await start({ config: {} });

    expect(blok.toolbar.setPosition).not.toHaveBeenCalled();
    view.set({ config: { toolbarPosition: 'right' } });
    expect(blok.toolbar.setPosition).toHaveBeenCalledWith('right');
  });

  it('syncs inlineToolbar by content', async () => {
    const { view, blok } = await start({ config: { inlineToolbar: ['bold'] } });

    view.set({ config: { inlineToolbar: ['bold'] } });
    expect(blok.tools.setInlineToolbar).not.toHaveBeenCalled();
    view.set({ config: { inlineToolbar: ['italic'] } });
    expect(blok.tools.setInlineToolbar).toHaveBeenCalledWith(['italic']);
  });

  it('focuses when autofocus is on', async () => {
    const { view, blok } = await start({ config: { autofocus: false } });

    expect(blok.focus).not.toHaveBeenCalled();
    view.set({ config: { autofocus: true } });
    expect(blok.focus).toHaveBeenCalledTimes(1);
  });

  it('pushes changed tokens only, also after an edit in place', async () => {
    const tokens = $state<Record<string, string>>({ '--blok-x': '1' });
    const { view, blok } = await start({ config: { style: { tokens } } });

    expect(blok.tokens.set).not.toHaveBeenCalled();
    tokens['--blok-x'] = '2';
    await settle();
    expect(blok.tokens.set).toHaveBeenLastCalledWith({ '--blok-x': '2' });
    view.set({ config: { style: { tokens: {} } } });
    expect(blok.tokens.set).toHaveBeenLastCalledWith({});
    expect(blok.tokens.set).toHaveBeenCalledTimes(2);
  });

  it('pushes i18n changes, also for the first edit in place and for nested messages', async () => {
    const i18n = $state<NonNullable<UseBlokConfig['i18n']>>({ locale: 'en', messages: { a: 'one' } });
    const { blok } = await start({ config: { i18n } });

    expect(blok.i18n.update).not.toHaveBeenCalled();
    i18n.locale = 'fr';
    await settle();
    expect(blok.i18n.update).toHaveBeenLastCalledWith({ locale: 'fr', messages: { a: 'one' } });
    (i18n.messages as Record<string, string>).a = 'two';
    await settle();
    expect(blok.i18n.update).toHaveBeenLastCalledWith({ locale: 'fr', messages: { a: 'two' } });
  });

  it('clears the direction when the host drops it', async () => {
    const { view, blok } = await start({ config: { i18n: { direction: 'rtl' } } });

    view.set({ config: {} });
    expect(blok.i18n.update).toHaveBeenCalledWith({ direction: null });
  });

  it('applies a locale that changed while the editor was booting', async () => {
    const view = renderComponent(UseBlokHost, { config: { i18n: { locale: 'en' } } });

    view.set({ config: { i18n: { locale: 'ru' } } });
    lastBlok().resolveReady();
    await settle();
    expect(lastBlok().i18n.update).toHaveBeenCalledWith({ locale: 'ru' });
  });
});

describe('callbacks', () => {
  it('calls the current handler for every callback key', async () => {
    const keys = ['onChange', 'onSave', 'onEnter', 'onSubmit', 'onAfterRender', 'onThemeChange', 'onContrastChange', 'onError', 'onImageFailure', 'onBeforeRender', 'onBeforePaste', 'onReady', 'resolveUser', 'notifier'];
    const handlers = (tag: string): UseBlokConfig => Object.fromEntries(keys.map((key) => [key, () => `${key}:${tag}`]));
    const { view, blok } = await start({ config: handlers('one') });
    const before = keys.map((key) => blok.config[key]);

    view.set({ config: handlers('two') });

    expect(keys.map((key) => blok.config[key])).toEqual(before);
    for (const key of ['onEnter', 'onImageFailure', 'onBeforeRender', 'onBeforePaste', 'resolveUser']) {
      expect(wired(key, blok)('arg')).toBe(`${key}:two`);
    }
  });

  it.each(['onThemeChange', 'onContrastChange', 'onError', 'onChange', 'onReady'] as const)(
    'forwards the arguments of %s to the current handler',
    async (key) => {
      const [first, second] = [vi.fn(), vi.fn()];
      const { view, blok } = await start({ config: { [key]: first } });

      view.set({ config: { [key]: second } });
      wired(key, blok)('a', 'b');
      expect(first).not.toHaveBeenCalled();
      expect(second).toHaveBeenCalledWith('a', 'b');
    }
  );

  it('calls a theme listener added after mount', async () => {
    const { view, blok } = await start({ config: {} });
    const onThemeChange = vi.fn();

    view.set({ config: { onThemeChange } });
    wired('onThemeChange', blok)('dark');
    expect(onThemeChange).toHaveBeenCalledWith('dark');
  });

  it('keeps the hooks harmless when the host drops them', async () => {
    const { view, blok } = await start({
      config: { onBeforeRender: () => [], onBeforePaste: () => null, onImageFailure: () => true },
    });

    view.set({ config: {} });
    expect(wired('onBeforeRender', blok)('blocks')).toBe('blocks');
    expect(wired('onBeforePaste', blok)('<p>x</p>')).toBe('<p>x</p>');
    expect(wired('onImageFailure', blok)({})).toBeUndefined();
  });

  it('leaves the presence-sensitive callbacks out when the host sets none', async () => {
    const { blok } = await start({ config: {} });

    for (const key of ['onChange', 'onSave', 'onEnter', 'onSubmit', 'onBeforeRender', 'onAfterRender', 'resolveUser', 'notifier']) {
      expect(blok.config[key]).toBeUndefined();
    }
  });

  it('arms and clears a handler on the same editor', async () => {
    const onSubmit = vi.fn();
    const { view, blok } = await start({ config: {} });

    view.set({ config: { onSubmit } });
    expect(blok.handlers.set).toHaveBeenCalledTimes(1);
    const armed = (blok.handlers.set.mock.calls[0]?.[0] as { onSubmit: (data: unknown) => void }).onSubmit;

    armed('doc');
    expect(onSubmit).toHaveBeenCalledWith('doc');

    view.set({ config: { onSubmit: vi.fn() } });
    expect(blok.handlers.set).toHaveBeenCalledTimes(1);

    view.set({ config: {} });
    expect(blok.handlers.set).toHaveBeenLastCalledWith({ onSubmit: undefined });
  });

  it('installs a handler that appeared while the editor was booting', async () => {
    const view = renderComponent(UseBlokHost, { config: {} });

    view.set({ config: { onSubmit: vi.fn() } });
    lastBlok().resolveReady();
    await settle();
    expect(lastBlok().handlers.set).toHaveBeenCalledWith({ onSubmit: expect.any(Function) as unknown });
  });

  it('calls the current pageTitle callbacks, and survives pageTitle going null', async () => {
    const [first, second] = [vi.fn(), vi.fn()];
    const { view, blok } = await start({ config: { pageTitle: true } });
    const title = blok.config.pageTitle as { onChange: (text: string) => void; onIconChange: () => void; onCoverChange: () => void };

    view.set({ config: { pageTitle: { onChange: first } } });
    title.onChange('x');
    expect(first).toHaveBeenCalledWith('x');

    view.set({ config: { pageTitle: { onIconChange: second, onCoverChange: second } } });
    title.onIconChange();
    title.onCoverChange();
    expect(second).toHaveBeenCalledTimes(2);

    view.set({ config: { pageTitle: null as unknown as undefined } });
    expect(() => title.onChange('y')).not.toThrow();
  });

  it('does not switch the page title on when it is off', async () => {
    const { blok } = await start({ config: { pageTitle: false } });

    expect(blok.config.pageTitle).toBe(false);
  });
});

describe('data', () => {
  it('does not render the data the editor was built with', async () => {
    const { view, blok } = await start({ config: { data: doc('x') } });

    view.set({ config: { data: doc('x') } });
    await settle();
    expect(blok.render).not.toHaveBeenCalled();
  });

  it('renders new content, and data that arrives later', async () => {
    const { view, blok } = await start({ config: {} });

    view.set({ config: { data: doc('x') } });
    await settle();
    view.set({ config: { data: doc('y') } });
    await settle();
    expect(blok.render.mock.calls.map(([data]) => data)).toEqual([doc('x'), doc('y')]);
  });

  it('renders data that changed while the editor was booting', async () => {
    const view = renderComponent(UseBlokHost, { config: { data: doc('x') } });

    view.set({ config: { data: doc('y') } });
    lastBlok().resolveReady();
    await settle();
    expect(lastBlok().render).toHaveBeenCalledWith(doc('y'));
  });

  it('turns null into an empty document', async () => {
    const { view, blok } = await start({ config: { data: doc('x') } });

    view.set({ config: { data: null as unknown as undefined } });
    await settle();
    expect(blok.render).toHaveBeenCalledWith({ blocks: [] });
  });

  it('ignores its own output, also reshaped, stale, or with new edit stamps', async () => {
    const { view, blok } = await start({ config: { data: doc('x'), onSave: () => undefined } });
    const save = wired('onSave', blok);

    save(doc('one'), {});
    save(doc('two'), {});
    for (const data of [
      doc('two'),
      doc('one'),
      { time: 5, blocks: [{ type: 'paragraph', data: { text: 'one' } }] },
      { blocks: [{ id: 'a', type: 'paragraph', data: { text: 'two' }, lastEditedAt: 9 }] },
    ]) {
      view.set({ config: { data: data as UseBlokConfig['data'], onSave: () => undefined } });
      await settle();
    }
    expect(blok.render).not.toHaveBeenCalled();
  });

  it('keeps newer typing when a late echo is the first defined data', async () => {
    const { view, blok } = await start({ config: { onSave: () => undefined } });
    const save = wired('onSave', blok);

    save(doc('one'), {});
    save(doc('one two'), {});
    view.set({ config: { data: doc('one'), onSave: () => undefined } });
    await settle();
    expect(blok.render).not.toHaveBeenCalled();
  });

  it('renders an older save again once other content came in between', async () => {
    const { view, blok } = await start({ config: { data: doc('x'), onSave: () => undefined } });

    wired('onSave', blok)(doc('typed'), {});
    view.set({ config: { data: doc('other') } });
    await settle();
    view.set({ config: { data: doc('typed') } });
    await settle();
    expect(blok.render.mock.calls.map(([data]) => data)).toEqual([doc('other'), doc('typed')]);
  });

  it('ends on A when data goes A, B, A while B is still rendering', async () => {
    const { view, blok } = await start({ config: { data: doc('A') } });
    let finish = (): void => undefined;

    blok.render.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finish = resolve;
    }));
    view.set({ config: { data: doc('B') } });
    await settle();
    view.set({ config: { data: doc('A') } });
    await settle();
    finish();
    await settle();
    expect(blok.render.mock.calls.map(([data]) => data)).toEqual([doc('B'), doc('A')]);
  });

  it('renders changes in order, and the same pending content once', async () => {
    const { view, blok } = await start({ config: { data: doc('A') } });
    const order: string[] = [];

    blok.render.mockImplementation(async (data) => {
      const { text } = (data as ReturnType<typeof doc>).blocks[0].data as { text: string };

      order.push(`start ${text}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push(`end ${text}`);
    });
    for (const text of ['B', 'B', 'C']) {
      view.set({ config: { data: doc(text) } });
    }
    await vi.waitFor(() => expect(order).toHaveLength(4));
    expect(order).toEqual(['start B', 'end B', 'start C', 'end C']);
  });

  it('tries the same content again after a failed render', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { view, blok } = await start({ config: { data: doc('A') } });

    blok.render.mockRejectedValueOnce(new Error('bad'));
    view.set({ config: { data: doc('B') } });
    await settle();
    view.set({ config: { data: doc('B') } });
    await settle();
    expect(blok.render).toHaveBeenCalledTimes(2);
  });

  it('does not render into an editor destroyed while a render was queued', async () => {
    const { view, blok } = await start({ config: { data: doc('A') } });
    const { render } = blok;
    let finish = (): void => undefined;

    render.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finish = resolve;
    }));
    view.set({ config: { data: doc('B') } });
    await settle();
    view.set({ config: { data: doc('C') } });
    await view.destroy();
    finish();
    await settle();
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('renders an edit in place of a $state document', async () => {
    const data = $state(doc('x'));
    const { blok } = await start({ config: { data } });

    (data.blocks[0].data as { text: string }).text = 'y';
    await settle();
    expect(blok.render).toHaveBeenCalledWith(doc('y'));
  });

  it('renders a document edited in place and then assigned again', async () => {
    const data = doc('x');
    const { view, blok } = await start({ config: { data } });

    data.blocks.push({ id: 'b', type: 'paragraph', data: { text: 'y' } });
    view.set({ config: { data: { ...data } } });
    await settle();
    expect(blok.render).toHaveBeenCalledTimes(1);
  });

  it('warns once per editor and never renders under collaboration', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const collaboration = { doc: 'd1' } as UseBlokConfig['collaboration'];
    const { view, blok } = await start({ config: { data: doc('A'), collaboration }, recreateKey: 1 });

    view.set({ config: { data: doc('B'), collaboration } });
    view.set({ config: { data: doc('C') } });
    await settle();
    expect(blok.render).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain('/sync/d1/reset');

    view.set({ config: { data: doc('C'), collaboration }, recreateKey: 2 });
    lastBlok().resolveReady();
    await settle();
    view.set({ config: { data: doc('D'), collaboration } });
    await settle();
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe('tools', () => {
  const toolsOf = (blok: MockBlok) => blok.config.tools as Record<string, { config: Record<string, unknown>; toolbox?: unknown }>;
  const svelteTool = (statics: Record<string, unknown> = {}): never =>
    Object.assign(vi.fn(), { __isBlokSvelteBlock: true, ...statics }) as never;

  it('calls the current function of a tool config, also a nested one', async () => {
    const [first, second] = [vi.fn(() => 1), vi.fn(() => 2)];
    const tools = (load: () => number): UseBlokConfig => ({ tools: { a: { class: vi.fn() as never, load, deep: { load } } } });
    const { view, blok } = await start({ config: tools(first) });

    view.set({ config: tools(second) });
    const { load, deep } = toolsOf(blok).a as unknown as { load: () => number; deep: { load: () => number } };

    expect([load(), deep.load()]).toEqual([2, 2]);
    expect(first).not.toHaveBeenCalled();
  });

  it('gives a Svelte tool the registry and its name, and leaves other tools alone', async () => {
    const Plain = vi.fn();
    const Card = svelteTool();
    const { blok } = await start({ config: { tools: { plain: Plain as never, card: Card, set: { class: Card, x: 1 } } } });
    const registry = getRegistry(blok);

    expect(toolsOf(blok).plain).toBe(Plain);
    expect(toolsOf(blok).card).toEqual({
      class: Card,
      config: { [BLOK_PORTAL_REGISTRY_CONFIG_KEY]: registry, [BLOK_TOOL_NAME_CONFIG_KEY]: 'card' },
    });
    expect(toolsOf(blok).set).toMatchObject({ x: 1, config: { [BLOK_TOOL_NAME_CONFIG_KEY]: 'set' } });
  });

  it('pushes a changed config to the registry, by content, also after an edit in place', async () => {
    const Card = svelteTool();
    const tags = new Set(['a']);
    const config = $state({ x: 1, tags });
    const { view, blok } = await start({ config: { tools: { card: { class: Card, x: 1, tags } } } });
    const push = vi.spyOn(getRegistry(blok) ?? { setToolConfig: vi.fn() }, 'setToolConfig');

    view.set({ config: { tools: { card: { class: Card, x: 1, tags } } } });
    expect(push).not.toHaveBeenCalled();
    view.set({ config: { tools: { card: { class: Card, options: config } } } });
    config.x = 2;
    await settle();
    expect(push).toHaveBeenLastCalledWith('card', { options: { x: 2, tags: new Set(['a']) } });
    view.set({ config: { tools: { card: { class: Card, x: 2, tags: new Set(['b']) } } } });
    expect(push).toHaveBeenLastCalledWith('card', { x: 2, tags: new Set(['b']) });
    expect(bloks.instances).toHaveLength(1);
  });

  it('updates the toolbox of one tool when it changes', async () => {
    const tools = (toolbox: unknown): UseBlokConfig => ({ tools: { a: { class: vi.fn() as never, toolbox: toolbox as never }, b: vi.fn() as never } });
    const { view, blok } = await start({ config: tools({ title: 'A' }) });

    view.set({ config: tools({ title: 'A' }) });
    expect(blok.tools.update).not.toHaveBeenCalled();
    view.set({ config: tools({ title: 'B' }) });
    expect(blok.tools.update.mock.calls).toEqual([['a', { toolbox: { title: 'B' } }]]);
    view.set({ config: tools(undefined) });
    expect(blok.tools.update).toHaveBeenLastCalledWith('a', { toolbox: undefined });
  });

  it('keeps a component toolbox title when the host sets only another icon, not when it sets a title', async () => {
    const titleEl = document.createElement('span');
    const Card = svelteTool({ __buildPortalToolbox: () => ({ icon: '<svg></svg>', titleEl }) });
    const tools = (toolbox: unknown): UseBlokConfig => ({ tools: { card: { class: Card, toolbox: toolbox as never } } });
    const { view, blok } = await start({ config: tools({ icon: '<i></i>' }) });

    expect(toolsOf(blok).card.toolbox).toEqual({ icon: '<i></i>', titleEl });
    view.set({ config: tools({ icon: '<b></b>' }) });
    expect(blok.tools.update).toHaveBeenLastCalledWith('card', { toolbox: { icon: '<b></b>', titleEl } });
    view.set({ config: tools({ title: 'Own' }) });
    expect(blok.tools.update).toHaveBeenLastCalledWith('card', { toolbox: { title: 'Own' } });
  });

  it('brings a component toolbox title back when `toolbox: false` is lifted', async () => {
    const built = { titleElement: 'made for this editor' };
    const build = vi.fn(() => built);
    const Card = svelteTool({ __buildPortalToolbox: build });
    const { view, blok } = await start({ config: { tools: { card: { class: Card, toolbox: false }, other: Card } } });

    expect(toolsOf(blok).other.toolbox).toBe(built);
    expect(toolsOf(blok).card.toolbox).toBe(false);
    view.set({ config: { tools: { card: { class: Card }, other: Card } } });
    expect(blok.tools.update).toHaveBeenCalledWith('card', { toolbox: built });
    expect(build).toHaveBeenCalledWith(getRegistry(blok), 'card');
    expect(build).toHaveBeenCalledTimes(2);
  });
});

describe('defaults', () => {
  it('uses provideBlok values under the config, and merges tools and migrations', async () => {
    const [A, B] = [vi.fn(), vi.fn()];
    const migrate = vi.fn();
    const { blok } = await start({
      defaults: { theme: 'dark', minHeight: 1, tools: { a: A }, migrations: { x: migrate } },
      config: { minHeight: 2, tools: { b: B }, migrations: { y: migrate } },
    });

    expect(blok.config).toMatchObject({ theme: 'dark', minHeight: 2 });
    expect(Object.keys(blok.config.tools as Record<string, unknown>)).toEqual(['a', 'b']);
    expect(Object.keys(blok.config.migrations as Record<string, unknown>)).toEqual(['x', 'y']);
  });

  it('keeps a default readOnly on once ready', async () => {
    const { blok } = await start({ defaults: { readOnly: true }, config: {} });

    expect(blok.readOnly.set).toHaveBeenLastCalledWith(true);
  });

  it('follows defaults that change', async () => {
    const { view, blok } = await start({ defaults: { theme: 'light' }, config: {} });

    view.set({ defaults: { theme: 'dark' } });
    expect(blok.theme.set).toHaveBeenLastCalledWith('dark');
  });
});
