import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BLOK_REGISTRY_CONFIG_KEY, BLOK_TOOL_NAME_CONFIG_KEY, SOLID_BLOCK_MARK } from '../src/keys';
import { getRegistry } from '../src/registry-map';
import { solid } from '../src/solid-runtime';
import type { CreateBlokConfig } from '../src/types';
import { cleanup, settle } from './fixtures/harness';
import { boot, doc, emitSave, start, wired } from './fixtures/hosts';
import { makeStore } from './fixtures/make-store';
import { bloks, lastBlok, type MockBlok } from './fixtures/mock-blok';

vi.mock('@bloklabs/core', async () => import('./fixtures/mock-blok'));

beforeEach(() => {
  vi.clearAllMocks();
  bloks.instances = [];
  bloks.records = [];
});

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

describe('the lifecycle', () => {
  it('is null until ready, then the instance', async () => {
    const view = await boot({ config: {} });

    expect(view.current()).toBeNull();
    lastBlok().resolveReady();
    await settle();
    expect(view.current()).toBe(lastBlok());
  });

  it('creates one editor with a detached holder', async () => {
    await boot({ config: { minHeight: 5 } });

    expect(bloks.instances).toHaveLength(1);
    expect(lastBlok().config.minHeight).toBe(5);
    expect(lastBlok().config.holder).toBeInstanceOf(HTMLDivElement);
  });

  it('hands core plain data from a store document', async () => {
    const { store: data } = makeStore(doc('x'));
    const { view, blok } = await start({ config: { data } });

    expect(() => structuredClone(blok.config.data)).not.toThrow();
    view.set({ config: { data: { blocks: [...data.blocks, { id: 'b', type: 'paragraph', data: { text: 'y' } }] } } });
    await settle();
    expect(() => structuredClone(blok.render.mock.calls[0]?.[0])).not.toThrow();
  });

  it('destroys the editor once on unmount', async () => {
    const { view } = await start({ config: {} });

    view.destroy();
    await settle();
    expect(bloks.records[0].destroyed).toBe(1);
  });

  it('drops an editor whose boot failed', async () => {
    const view = await boot({ config: {} });

    lastBlok().rejectReady();
    await settle();
    expect(view.current()).toBeNull();
    expect(bloks.records[0].destroyed).toBe(1);
  });

  it('never publishes an editor that became ready after unmount', async () => {
    const view = await boot({ config: {} });
    const { resolveReady } = lastBlok();

    view.destroy();
    await settle();
    resolveReady();
    await settle();
    expect(view.current()).toBeNull();
  });
});

describe('recreateKey', () => {
  it('hands the final save to a new editor through the host, before it is built', async () => {
    const host = solid.cell<CreateBlokConfig['data']>(doc('A'));
    const config: CreateBlokConfig = {
      get data() {
        return host.get();
      },
      onSave: (saved) => {
        host.set(saved);
      },
    };
    const { view, blok } = await start({ config, recreateKey: 1 });

    blok.beforeDestroy = () => wired('onSave', blok)(doc('typed'), {});
    view.set({ recreateKey: 2 });
    await settle();
    expect(lastBlok().config.data).toEqual(doc('typed'));
  });

  it('rebuilds the editor, and leaves one holder in the container', async () => {
    const { view } = await start({ config: {}, recreateKey: 1 });

    for (const key of [2, 3]) {
      view.set({ recreateKey: key });
      await settle();
      lastBlok().resolveReady();
      await settle();
    }

    expect(bloks.records.map((record) => record.destroyed)).toEqual([1, 1, 0]);
    expect(view.current()).toBe(lastBlok());
    expect(view.target.querySelector('.target')?.children).toHaveLength(1);
  });

  it('does not rebuild when only the config changes', async () => {
    const { view } = await start({ config: { theme: 'light' }, recreateKey: 1 });

    view.set({ config: { theme: 'dark' }, recreateKey: 1 });
    await settle();
    expect(bloks.instances).toHaveLength(1);
  });

  it('ignores a late ready from the old editor', async () => {
    const view = await boot({ config: {}, recreateKey: 1 });
    const { resolveReady } = lastBlok();

    view.set({ recreateKey: 2 });
    await settle();
    resolveReady();
    await settle();
    expect(view.current()).toBeNull();

    lastBlok().resolveReady();
    await settle();
    expect(view.current()).toBe(lastBlok());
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
    await settle();
    lastBlok().resolveReady();
    await settle();
    expect(lastBlok().config.theme).toBe('dark');
  });

  it('gives the new editor the tokens and locale it was built with, without a second push', async () => {
    const config: CreateBlokConfig = { style: { tokens: { '--blok-x': '1' } }, i18n: { locale: 'ru' } };
    const { view } = await start({ config, recreateKey: 1 });

    view.set({ recreateKey: 2 });
    await settle();
    lastBlok().resolveReady();
    await settle();

    expect(lastBlok().config.style).toEqual(config.style);
    expect(lastBlok().tokens.set).not.toHaveBeenCalled();
    expect(lastBlok().i18n.update).not.toHaveBeenCalled();
  });

  it('gives the last save of the old document to the old onSave', async () => {
    const saves: string[] = [];
    const configFor = (id: string): CreateBlokConfig => ({ data: doc(id), onSave: () => saves.push(id) });
    const { view, blok } = await start({ config: configFor('A'), recreateKey: 'A' });

    blok.beforeDestroy = () => wired('onSave', blok)(doc('A typed'), {});
    view.set({ config: configFor('B'), recreateKey: 'B' });
    await settle();

    expect(saves).toEqual(['A']);
  });

  it('gives a save that lands after the switch to the old onSave too', async () => {
    const saves: string[] = [];
    const configFor = (id: string): CreateBlokConfig => ({ data: doc(id), onSave: () => saves.push(id) });
    const { view, blok } = await start({ config: configFor('A'), recreateKey: 'A' });
    const oldSave = wired('onSave', blok);

    view.set({ config: configFor('B'), recreateKey: 'B' });
    await settle();
    oldSave(doc('A typed'), {});

    expect(saves).toEqual(['A']);
  });

  it('renders the same document into a new editor that started empty', async () => {
    const { view, blok } = await start({ config: { data: doc('x'), onSave: () => undefined }, recreateKey: 1 });

    wired('onSave', blok)(doc('typed'), {});
    view.set({ config: { onSave: () => undefined }, recreateKey: 2 });
    await settle();
    lastBlok().resolveReady();
    await settle();
    view.set({ config: { data: doc('typed'), onSave: () => undefined } });
    await settle();

    expect(lastBlok().render).toHaveBeenCalledTimes(1);
  });
});

describe('one batch', () => {
  it('changes key, data and onSave: the old editor hears nothing of the next document', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const collaboration = { doc: 'a' } as CreateBlokConfig['collaboration'];
    const saves: Array<[string, unknown, unknown]> = [];
    const onSave = (id: string): CreateBlokConfig['onSave'] => (data, _api, info) => saves.push([id, data, info]);
    const { view, blok } = await start({ config: { data: doc('A'), collaboration, onSave: onSave('A') }, recreateKey: 'A' });
    const spies = [blok.readOnly.set, blok.theme.set, blok.handlers.set, blok.render, warn];

    blok.beforeDestroy = () => emitSave(blok, doc('A typed'));
    view.set({ config: { data: doc('B'), readOnly: true, theme: 'dark', onSave: onSave('B') }, recreateKey: 'B' });
    await settle();

    expect(spies.map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0, 0, 0]);
    expect(saves).toEqual([['A', doc('A typed'), { recreateKey: 'A' }]]);
    expect(lastBlok().config).toMatchObject({ data: doc('B'), readOnly: true, theme: 'dark' });
  });

  it('gives the last callbacks of the old editor to the config it had', async () => {
    const calls: string[] = [];
    const configFor = (id: string): CreateBlokConfig => ({
      onSave: () => calls.push(`save ${id}`),
      onChange: () => calls.push(`change ${id}`),
      pageTitle: { onChange: () => calls.push(`title ${id}`) },
      tools: { a: { class: vi.fn() as never, load: () => calls.push(`load ${id}`) } },
    });
    const { view, blok } = await start({ config: configFor('a'), recreateKey: 'a' });
    const { config } = blok;
    const run = (): void => {
      Reflect.apply(config.onSave as () => void, undefined, []);
      Reflect.apply(config.onChange as () => void, undefined, []);
      (config.pageTitle as { onChange: () => void }).onChange();
      (config.tools as { a: { load: () => void } }).a.load();
    };

    blok.beforeDestroy = run;
    view.set({ config: configFor('b'), recreateKey: 'b' });
    await settle();
    run();

    expect(calls).toEqual(['save a', 'change a', 'title a', 'load a', 'save a', 'change a', 'title a', 'load a']);
  });

  it('builds one editor when the key goes there and back at once', async () => {
    const view = await boot({ config: {}, recreateKey: 'A' });

    view.set({ recreateKey: 'B' });
    view.set({ recreateKey: 'A' });
    view.set({ recreateKey: 'C' });
    await settle();

    expect(bloks.records.map((record) => record.destroyed)).toEqual([1, 0]);
  });

  it('keeps the editor while the key is the same value, NaN too', async () => {
    const { view } = await start({ recreateKey: Number.NaN });

    view.set({ recreateKey: Number.NaN, config: { theme: 'dark' } });
    await settle();

    expect(bloks.instances).toHaveLength(1);
  });
});

describe('live keys', () => {
  it('syncs readOnly in both forms, and reads undefined as false', async () => {
    const { view, blok } = await start({ config: { readOnly: true } });

    expect(blok.readOnly.set).not.toHaveBeenCalled();
    view.set({ config: {} });
    await settle();
    expect(blok.readOnly.set).toHaveBeenLastCalledWith(false);
    view.set({ config: { readOnly: { hideControls: true } } });
    await settle();
    expect(blok.readOnly.set).toHaveBeenLastCalledWith(true, { hideControls: true });
    // Core keeps the last `hideControls` it was given.
    view.set({ config: { readOnly: true } });
    await settle();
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
    await settle();
    expect(blok[key].set).toHaveBeenLastCalledWith(first);
    view.set({ config: { [key]: second } });
    await settle();
    expect(blok[key].set).toHaveBeenLastCalledWith(second);
    expect(blok[key].set).toHaveBeenCalledTimes(2);
  });

  it('hands the placeholder back to core when it is taken away', async () => {
    const { view, blok } = await start({ config: { placeholder: 'one' } });

    view.set({ config: {} });
    await settle();
    expect(blok.placeholder.set.mock.calls).toEqual([[undefined]]);
  });

  it('applies a value that changed during the boot once ready, and pushes no built value again', async () => {
    const view = await boot({ config: { theme: 'light', contrast: 'high', readOnly: true, hideToolbar: true, placeholder: 'p', autofocus: true } });
    const blok = lastBlok();

    view.set({ config: { theme: 'dark', contrast: 'high', readOnly: true, hideToolbar: true, placeholder: 'p', autofocus: true } });
    await settle();
    expect(blok.theme.set).not.toHaveBeenCalled();
    blok.resolveReady();
    await settle();
    expect(blok.theme.set.mock.calls).toEqual([['dark']]);
    expect([blok.contrast.set, blok.readOnly.set, blok.toolbar.setHidden, blok.placeholder.set, blok.focus].map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0, 0, 0]);
  });

  it('sets the width once ready: core takes none when it is built', async () => {
    const { blok } = await start({ config: { width: 'full' } });

    expect(blok.width.set.mock.calls).toEqual([['full']]);
  });

  it('a setter that throws stops neither the next one nor the page', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { view, blok } = await start({ config: {} });

    blok.theme.set.mockImplementationOnce(() => {
      throw new Error('theme broke');
    });
    view.set({ config: { theme: 'dark', width: 'full', data: doc('x') } });
    await settle();
    expect(blok.width.set).toHaveBeenCalledWith('full');
    expect(blok.render).toHaveBeenCalledWith(doc('x'));
    expect(error.mock.calls).toEqual([['[Blok] Applying `theme` failed.', new Error('theme broke')]]);
  });

  it('runs only the setter whose key changed', async () => {
    const { view, blok } = await start({ config: { theme: 'light', width: 'full' } });

    view.set({ config: { theme: 'dark', width: 'full' } });
    await settle();
    expect(blok.width.set).toHaveBeenCalledTimes(1);
  });

  it('syncs hideToolbar, shows the toolbar again when the key goes, and stays quiet while unset', async () => {
    const { view, blok } = await start({ config: {} });

    expect(blok.toolbar.setHidden).not.toHaveBeenCalled();
    view.set({ config: { hideToolbar: true } });
    await settle();
    expect(blok.toolbar.setHidden).toHaveBeenLastCalledWith(true);
    view.set({ config: {} });
    await settle();
    expect(blok.toolbar.setHidden).toHaveBeenLastCalledWith(false);
  });

  it('syncs toolbarPosition', async () => {
    const { view, blok } = await start({ config: {} });

    expect(blok.toolbar.setPosition).not.toHaveBeenCalled();
    view.set({ config: { toolbarPosition: 'right' } });
    await settle();
    expect(blok.toolbar.setPosition).toHaveBeenCalledWith('right');
  });

  it('syncs inlineToolbar by content', async () => {
    const { view, blok } = await start({ config: { inlineToolbar: ['bold'] } });

    view.set({ config: { inlineToolbar: ['bold'] } });
    await settle();
    expect(blok.tools.setInlineToolbar).not.toHaveBeenCalled();
    view.set({ config: { inlineToolbar: ['italic'] } });
    await settle();
    expect(blok.tools.setInlineToolbar).toHaveBeenCalledWith(['italic']);
  });

  it('focuses when autofocus is on', async () => {
    const { view, blok } = await start({ config: { autofocus: false } });

    expect(blok.focus).not.toHaveBeenCalled();
    view.set({ config: { autofocus: true } });
    await settle();
    expect(blok.focus).toHaveBeenCalledTimes(1);
  });

  it('pushes changed tokens only, also after an edit in place', async () => {
    const { store: tokens, edit } = makeStore<Record<string, string>>({ '--blok-x': '1' });
    const { view, blok } = await start({ config: { style: { tokens } } });

    expect(blok.tokens.set).not.toHaveBeenCalled();
    edit((draft) => void Object.assign(draft, { '--blok-x': '2' }));
    await settle();
    expect(blok.tokens.set).toHaveBeenLastCalledWith({ '--blok-x': '2' });
    view.set({ config: { style: { tokens: {} } } });
    await settle();
    expect(blok.tokens.set).toHaveBeenLastCalledWith({});
    expect(blok.tokens.set).toHaveBeenCalledTimes(2);
  });

  it('pushes i18n changes, also for the first edit in place and for nested messages', async () => {
    const { store: i18n, edit } = makeStore<{ locale: string; messages: Record<string, string> }>({ locale: 'en', messages: { a: 'one' } });
    const { blok } = await start({ config: { i18n } });

    expect(blok.i18n.update).not.toHaveBeenCalled();
    edit((draft) => void Object.assign(draft, { locale: 'fr' }));
    await settle();
    expect(blok.i18n.update).toHaveBeenLastCalledWith({ locale: 'fr', messages: { a: 'one' } });
    edit((draft) => void Object.assign(draft.messages, { a: 'two' }));
    await settle();
    expect(blok.i18n.update).toHaveBeenLastCalledWith({ locale: 'fr', messages: { a: 'two' } });
  });

  it('clears the direction when the host drops it', async () => {
    const { view, blok } = await start({ config: { i18n: { direction: 'rtl' } } });

    view.set({ config: {} });
    await settle();
    expect(blok.i18n.update).toHaveBeenCalledWith({ direction: null });
  });

  it('applies a locale that changed while the editor was booting', async () => {
    const view = await boot({ config: { i18n: { locale: 'en' } } });

    view.set({ config: { i18n: { locale: 'ru' } } });
    await settle();
    lastBlok().resolveReady();
    await settle();
    expect(lastBlok().i18n.update).toHaveBeenCalledWith({ locale: 'ru' });
  });
});

describe('callbacks', () => {
  it('calls the current handler for every callback key', async () => {
    const keys = ['onChange', 'onSave', 'onEnter', 'onSubmit', 'onAfterRender', 'onThemeChange', 'onContrastChange', 'onError', 'onImageFailure', 'onBeforeRender', 'onBeforePaste', 'onReady', 'resolveUser', 'notifier'];
    const handlers = (tag: string): CreateBlokConfig => Object.fromEntries(keys.map((key) => [key, () => `${key}:${tag}`]));
    const { view, blok } = await start({ config: handlers('one') });
    const before = keys.map((key) => blok.config[key]);

    view.set({ config: handlers('two') });
    await settle();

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
      await settle();
      wired(key, blok)('a', 'b');
      expect(first).not.toHaveBeenCalled();
      expect(second).toHaveBeenCalledWith('a', 'b');
    }
  );

  it('calls a theme listener added after mount', async () => {
    const { view, blok } = await start({ config: {} });
    const onThemeChange = vi.fn();

    view.set({ config: { onThemeChange } });
    await settle();
    wired('onThemeChange', blok)('dark');
    expect(onThemeChange).toHaveBeenCalledWith('dark');
  });

  it('keeps the hooks harmless when the host drops them', async () => {
    const { view, blok } = await start({
      config: { onBeforeRender: () => [], onBeforePaste: () => null, onImageFailure: () => true },
    });

    view.set({ config: {} });
    await settle();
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
    await settle();
    expect(blok.handlers.set).toHaveBeenCalledTimes(1);
    const armed = (blok.handlers.set.mock.calls[0]?.[0] as { onSubmit: (data: unknown) => void }).onSubmit;

    armed('doc');
    expect(onSubmit).toHaveBeenCalledWith('doc');

    view.set({ config: { onSubmit: vi.fn() } });
    await settle();
    expect(blok.handlers.set).toHaveBeenCalledTimes(1);

    view.set({ config: {} });
    await settle();
    expect(blok.handlers.set).toHaveBeenLastCalledWith({ onSubmit: undefined });
  });

  it('installs a handler that appeared while the editor was booting', async () => {
    const view = await boot({ config: {} });

    view.set({ config: { onSubmit: vi.fn() } });
    await settle();
    lastBlok().resolveReady();
    await settle();
    expect(lastBlok().handlers.set).toHaveBeenCalledWith({ onSubmit: expect.any(Function) as unknown });
  });

  it('calls the current pageTitle callbacks, and survives pageTitle going null', async () => {
    const [first, second] = [vi.fn(), vi.fn()];
    const { view, blok } = await start({ config: { pageTitle: true } });
    const title = blok.config.pageTitle as { onChange: (text: string) => void; onIconChange: () => void; onCoverChange: () => void };

    view.set({ config: { pageTitle: { onChange: first } } });
    await settle();
    title.onChange('x');
    expect(first).toHaveBeenCalledWith('x');

    view.set({ config: { pageTitle: { onIconChange: second, onCoverChange: second } } });
    await settle();
    title.onIconChange();
    title.onCoverChange();
    expect(second).toHaveBeenCalledTimes(2);

    view.set({ config: { pageTitle: null as unknown as undefined } });
    await settle();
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
    const view = await boot({ config: { data: doc('x') } });

    view.set({ config: { data: doc('y') } });
    await settle();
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
      view.set({ config: { data: data as CreateBlokConfig['data'], onSave: () => undefined } });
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
      await settle();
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
    await settle();
    view.destroy();
    await settle();
    finish();
    await settle();
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('renders an edit in place of a store document', async () => {
    const { store: data, edit } = makeStore(doc('x'));
    const { blok } = await start({ config: { data } });

    edit((draft) => void Object.assign(draft.blocks[0], { data: { text: 'y' } }));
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
    const collaboration = { doc: 'd1' } as CreateBlokConfig['collaboration'];
    const { view, blok } = await start({ config: { data: doc('A'), collaboration }, recreateKey: 1 });

    view.set({ config: { data: doc('B'), collaboration } });
    await settle();
    view.set({ config: { data: doc('C') } });
    await settle();
    expect(blok.render).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain('/sync/d1/reset');

    view.set({ config: { data: doc('C'), collaboration }, recreateKey: 2 });
    await settle();
    lastBlok().resolveReady();
    await settle();
    view.set({ config: { data: doc('D'), collaboration } });
    await settle();
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

describe('tools', () => {
  const toolsOf = (blok: MockBlok) => blok.config.tools as Record<string, { config: Record<string, unknown>; toolbox?: unknown }>;
  const solidTool = (statics: Record<string, unknown> = {}): never =>
    Object.assign(vi.fn(), { [SOLID_BLOCK_MARK]: true, ...statics }) as never;

  it('calls the current function of a tool config, also a nested one', async () => {
    const [first, second] = [vi.fn(() => 1), vi.fn(() => 2)];
    const tools = (load: () => number): CreateBlokConfig => ({ tools: { a: { class: vi.fn() as never, load, deep: { load } } } });
    const { view, blok } = await start({ config: tools(first) });

    view.set({ config: tools(second) });
    await settle();
    const { load, deep } = toolsOf(blok).a as unknown as { load: () => number; deep: { load: () => number } };

    expect([load(), deep.load()]).toEqual([2, 2]);
    expect(first).not.toHaveBeenCalled();
  });

  it('gives a Solid tool the registry and its name, and leaves other tools alone', async () => {
    const Plain = vi.fn();
    const Card = solidTool();
    const { blok } = await start({ config: { tools: { plain: Plain as never, card: Card, set: { class: Card, x: 1 } } } });
    const registry = getRegistry(blok);

    expect(toolsOf(blok).plain).toBe(Plain);
    expect(toolsOf(blok).card).toEqual({
      class: Card,
      config: { [BLOK_REGISTRY_CONFIG_KEY]: registry, [BLOK_TOOL_NAME_CONFIG_KEY]: 'card' },
    });
    expect(toolsOf(blok).set).toMatchObject({ x: 1, config: { [BLOK_TOOL_NAME_CONFIG_KEY]: 'set' } });
  });

  it('pushes a changed config to the registry, by content, also after an edit in place', async () => {
    const Card = solidTool();
    const tags = new Set(['a']);
    const { store: config, edit } = makeStore({ x: 1, tags });
    const { view, blok } = await start({ config: { tools: { card: { class: Card, x: 1, tags } } } });
    const push = vi.spyOn(getRegistry(blok) ?? { setToolConfig: vi.fn() }, 'setToolConfig');

    view.set({ config: { tools: { card: { class: Card, x: 1, tags } } } });
    await settle();
    expect(push).not.toHaveBeenCalled();
    view.set({ config: { tools: { card: { class: Card, options: config } } } });
    await settle();
    edit((draft) => void Object.assign(draft, { x: 2 }));
    await settle();
    expect(push).toHaveBeenLastCalledWith('card', { options: { x: 2, tags: new Set(['a']) } });
    view.set({ config: { tools: { card: { class: Card, x: 2, tags: new Set(['b']) } } } });
    await settle();
    expect(push).toHaveBeenLastCalledWith('card', { x: 2, tags: new Set(['b']) });
    expect(bloks.instances).toHaveLength(1);
  });

  it('updates the toolbox of one tool when it changes', async () => {
    const tools = (toolbox: unknown): CreateBlokConfig => ({ tools: { a: { class: vi.fn() as never, toolbox: toolbox as never }, b: vi.fn() as never } });
    const { view, blok } = await start({ config: tools({ title: 'A' }) });

    view.set({ config: tools({ title: 'A' }) });
    await settle();
    expect(blok.tools.update).not.toHaveBeenCalled();
    view.set({ config: tools({ title: 'B' }) });
    await settle();
    expect(blok.tools.update.mock.calls).toEqual([['a', { toolbox: { title: 'B' } }]]);
    view.set({ config: tools(undefined) });
    await settle();
    expect(blok.tools.update).toHaveBeenLastCalledWith('a', { toolbox: undefined });
  });

  it('keeps a component toolbox title when the host sets only another icon, not when it sets a title', async () => {
    const titleEl = document.createElement('span');
    const Card = solidTool({ __buildPortalToolbox: () => ({ icon: '<svg></svg>', titleEl }) });
    const tools = (toolbox: unknown): CreateBlokConfig => ({ tools: { card: { class: Card, toolbox: toolbox as never } } });
    const { view, blok } = await start({ config: tools({ icon: '<i></i>' }) });

    expect(toolsOf(blok).card.toolbox).toEqual({ icon: '<i></i>', titleEl });
    view.set({ config: tools({ icon: '<b></b>' }) });
    await settle();
    expect(blok.tools.update).toHaveBeenLastCalledWith('card', { toolbox: { icon: '<b></b>', titleEl } });
    view.set({ config: tools({ title: 'Own' }) });
    await settle();
    expect(blok.tools.update).toHaveBeenLastCalledWith('card', { toolbox: { title: 'Own' } });
  });

  it('brings a component toolbox title back when `toolbox: false` is lifted', async () => {
    const built = { titleElement: 'made for this editor' };
    const build = vi.fn(() => built);
    const Card = solidTool({ __buildPortalToolbox: build });
    const { view, blok } = await start({ config: { tools: { card: { class: Card, toolbox: false }, other: Card } } });

    expect(toolsOf(blok).other.toolbox).toBe(built);
    expect(toolsOf(blok).card.toolbox).toBe(false);
    view.set({ config: { tools: { card: { class: Card }, other: Card } } });
    await settle();
    expect(blok.tools.update).toHaveBeenCalledWith('card', { toolbox: built });
    expect(build).toHaveBeenCalledWith(getRegistry(blok), 'card');
    expect(build).toHaveBeenCalledTimes(2);
  });
});

describe('defaults', () => {
  it('uses BlokProvider values under the config, and merges tools and migrations', async () => {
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

  it('builds with a default readOnly and leaves it on', async () => {
    const { blok } = await start({ defaults: { readOnly: true }, config: {} });

    expect(blok.config.readOnly).toBe(true);
    expect(blok.readOnly.set).not.toHaveBeenCalled();
  });

  it('follows defaults that change', async () => {
    const { view, blok } = await start({ defaults: { theme: 'light' }, config: {} });

    view.set({ defaults: { theme: 'dark' } });
    await settle();
    expect(blok.theme.set).toHaveBeenLastCalledWith('dark');
  });
});
