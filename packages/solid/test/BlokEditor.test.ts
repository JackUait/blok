import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Blok, OutputData } from '@/types';
import { BlokEditor } from '../src/BlokEditor';
import { BlokProvider } from '../src/provider';
import type { Accessor } from '../src/runtime-contract';
import { solid } from '../src/solid-runtime';
import type { BlokEditorHandle, BlokEditorProps, BlokProviderProps } from '../src/types';
import { cleanup, renderComponent, renderView, settle } from './fixtures/harness';
import { doc, emitSave } from './fixtures/hosts';
import { makeStore } from './fixtures/make-store';
import { bloks, lastBlok } from './fixtures/mock-blok';

vi.mock('@bloklabs/core', async () => import('./fixtures/mock-blok'));

type Props = BlokEditorProps & Record<string, unknown>;

const boot = async (props: Props) => {
  const handles: BlokEditorHandle[] = [];
  const view = renderComponent<Props>(BlokEditor, { ref: (handle: BlokEditorHandle) => void handles.push(handle), ...props });

  await settle();

  return { view, handle: handles[0], handles };
};

/** Core's own element of the newest editor. */
const lastHolder = (): HTMLElement => lastBlok().config.holder as HTMLElement;

const start = async (props: Props = {}) => {
  const booted = await boot(props);
  const blok = lastBlok();

  blok.resolveReady();
  await settle();
  const container = booted.view.target.firstElementChild;

  if (!(container instanceof HTMLDivElement)) {
    throw new Error('no container');
  }

  return { ...booted, blok, container };
};

beforeEach(() => {
  vi.clearAllMocks();
  bloks.instances = [];
  bloks.records = [];
});

afterEach(async () => {
  await cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('props', () => {
  it('sends config keys to the editor and the rest to the container', async () => {
    const { blok, container } = await start({
      id: 'ed',
      class: 'mine',
      'data-blok-testid': 'x',
      'aria-label': 'Notes',
      minHeight: 7,
      readOnly: true,
      documentId: 'd1',
      tabSync: false,
      pageTitle: true,
      style: { tokens: { '--blok-x': '1' } },
      recreateKey: 1,
      locale: 'en',
      onReady: () => undefined,
      onBlocksRendered: () => undefined,
      onBlockRendered: () => undefined,
    });

    expect(blok.config).toMatchObject({ minHeight: 7, readOnly: true, documentId: 'd1', tabSync: false });
    expect(container.getAttributeNames().sort()).toEqual(['aria-label', 'class', 'data-blok-testid', 'id']);
    expect(blok.config).not.toHaveProperty('id');
  });

  it('puts the holder in the container, and keeps it when an attribute changes', async () => {
    const { view, blok, container } = await start({ title: 'one' });

    view.set({ title: 'two' });
    expect(container.title).toBe('two');
    expect(Array.from(container.children)).toEqual([blok.config.holder]);
  });

  it('drops children: the div belongs to Blok', async () => {
    const { container } = await start({ children: 'nope' });

    expect(container.textContent).toBe('');
    expect(container.hasAttribute('children')).toBe(false);
  });

  it('keeps absent keys out of the config', async () => {
    const { blok } = await start();

    expect(blok.config).not.toHaveProperty('tabSync');
    expect(blok.config).not.toHaveProperty('theme');
  });

  it('arms onSave only when the host passes it', async () => {
    const { blok, view } = await start({ onSave: undefined, data: doc('x') });

    expect(blok.config.onSave).toBeUndefined();
    view.set({ onSave: vi.fn() });
    expect(blok.handlers.set).toHaveBeenCalledWith({ onSave: expect.any(Function) as unknown });
  });

  it('folds locale into i18n, and it wins', async () => {
    const { view, blok } = await start({ locale: 'en', i18n: { locale: 'fr', messages: { a: 'b' } } });

    expect(blok.config.i18n).toEqual({ locale: 'en', messages: { a: 'b' } });
    view.set({ locale: 'ru' });
    expect(blok.i18n.update).toHaveBeenLastCalledWith({ locale: 'ru', messages: { a: 'b' } });
  });

  it('keeps the messages of BlokProvider under its own locale', async () => {
    const locale = solid.cell('en');
    const provider = {
      defaults: { i18n: { locale: 'fr', messages: { a: 'b' } } },
      get children() {
        return solid.component(BlokEditor, {
          get locale() {
            return locale.get();
          },
        });
      },
    } as unknown as BlokProviderProps;

    renderView(() => solid.component(BlokProvider, provider));
    await settle();
    const blok = lastBlok();

    blok.resolveReady();
    await settle();
    expect(blok.config.i18n).toEqual({ locale: 'en', messages: { a: 'b' } });
    locale.set('ru');
    await settle();
    expect(blok.i18n.update).toHaveBeenLastCalledWith({ locale: 'ru', messages: { a: 'b' } });
  });

  it('syncs a live prop without a new editor, and rebuilds on recreateKey', async () => {
    const { view, blok } = await start({ theme: 'light', recreateKey: 1 });

    view.set({ theme: 'dark' });
    expect(blok.theme.set).toHaveBeenLastCalledWith('dark');
    expect(bloks.instances).toHaveLength(1);
    view.set({ recreateKey: 2 });
    await settle();
    expect(bloks.instances).toHaveLength(2);
  });
});

describe('onReady', () => {
  it('fires once per editor, when the ref is set', async () => {
    const seen: boolean[] = [];
    const box: { handle?: BlokEditorHandle } = {};
    const { view } = await start({
      recreateKey: 1,
      theme: 'light',
      ref: (handle: BlokEditorHandle) => {
        box.handle = handle;
      },
      onReady: (editor: Blok) => seen.push(box.handle?.instance() === editor && lastHolder().isConnected),
    });

    expect(seen).toEqual([true]);
    view.set({ theme: 'dark' });
    await settle();
    expect(seen).toHaveLength(1);

    view.set({ recreateKey: 2 });
    await settle();
    lastBlok().resolveReady();
    await settle();
    expect(seen).toEqual([true, true]);
  });

  it('does not run again when the handler changes', async () => {
    const [first, second] = [vi.fn(), vi.fn()];
    const { view, blok } = await start({ onReady: first });

    view.set({ onReady: second });
    await settle();
    expect(first.mock.calls).toEqual([[blok]]);
    expect(second).not.toHaveBeenCalled();
  });
});

describe('an onReady that throws', () => {
  it('is reported, and the editor stays and still leaves on unmount', async () => {
    const reported = vi.fn();

    vi.stubGlobal('reportError', reported);
    const { view, blok, container } = await start({
      onReady: () => {
        throw new Error('host broke');
      },
    });
    const holder = blok.config.holder as HTMLElement;

    expect(reported.mock.calls).toEqual([[new Error('host broke')]]);
    expect(container.contains(holder)).toBe(true);
    view.destroy();
    await settle();
    expect(holder.isConnected).toBe(false);
  });
});

describe('rendered events', () => {
  it('subscribes only when a handler is there, calls the current one, and leaves', async () => {
    const [first, second] = [vi.fn(), vi.fn()];
    const { view, blok } = await start({ onBlocksRendered: undefined, onBlockRendered: undefined });

    expect(blok.on).not.toHaveBeenCalled();
    view.set({ onBlocksRendered: first, onBlockRendered: first });
    view.set({ onBlocksRendered: second });
    blok.emit('blocks:rendered', { n: 1 });
    blok.emit('block:rendered', { n: 2 });
    expect(second).toHaveBeenCalledWith({ n: 1 });
    expect(first.mock.calls).toEqual([[{ n: 2 }]]);

    view.set({ onBlocksRendered: undefined });
    blok.emit('blocks:rendered', { n: 3 });
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('does not throw when the editor is destroyed first', async () => {
    const { view } = await start({ onBlocksRendered: vi.fn(), onBlockRendered: vi.fn(), recreateKey: 1 });

    expect(() => view.set({ recreateKey: 2 })).not.toThrow();
    await settle();
    expect(() => view.destroy()).not.toThrow();
  });
});

describe('the handle', () => {
  it('is there at once, once, and safe before the editor is ready', async () => {
    const { handle, handles } = await boot({ recreateKey: 1 });

    expect(handles).toHaveLength(1);
    expect(handle.instance()).toBeNull();
    expect(handle.focus()).toBe(false);
    await expect(handle.save()).resolves.toBeNull();
    await expect(handle.confirmLeave()).resolves.toBe(true);
    await expect(handle.render(doc('x'))).resolves.toBeUndefined();
    await expect(handle.clear()).resolves.toBeUndefined();
    await expect(handle.setReadOnly(true)).resolves.toBe(false);
  });

  it('goes into a signal of the host, and instance() is reactive', async () => {
    const signal = solid.cell<BlokEditorHandle | null>(null);
    const view = renderView(() => [
      solid.element('p', {
        get children() {
          return signal.get()?.instance() == null ? 'waiting' : 'ready';
        },
      }),
      solid.component(BlokEditor, { ref: (handle: BlokEditorHandle) => signal.set(handle) }),
    ]);

    await settle();
    expect(view.target.textContent).toBe('waiting');
    lastBlok().resolveReady();
    await settle();
    expect(view.target.textContent).toBe('ready');
  });

  it('calls the editor once ready', async () => {
    const { handle, blok } = await start();

    expect(handle.instance()).toBe(blok);
    expect(handle.focus(true)).toBe(true);
    expect(blok.focus).toHaveBeenLastCalledWith(true);
    await expect(handle.save()).resolves.toEqual({ blocks: [] });
    await expect(handle.confirmLeave()).resolves.toBe(false);
    await expect(handle.setReadOnly()).resolves.toBe(true);
    await expect(handle.setReadOnly(false)).resolves.toBe(false);
  });

  it('render takes a document from a store', async () => {
    const { handle, blok } = await start();

    await handle.render(makeStore(doc('x')).store);
    expect(() => structuredClone(blok.render.mock.calls[0]?.[0])).not.toThrow();
  });

  it.each([
    ['render', (handle: BlokEditorHandle) => handle.render(doc('imperative'))],
    ['clear', (handle: BlokEditorHandle) => handle.clear()],
  ] as const)('after %s, the earlier document can be set again', async (_name, act) => {
    const { view, handle, blok } = await start({ data: doc('one'), onSave: () => undefined });

    emitSave(blok, doc('typed'));
    await act(handle);
    blok.render.mockClear();
    view.set({ data: doc('typed') });
    await settle();
    expect(blok.render).toHaveBeenCalledTimes(1);
  });

  it('a failed render does not move the baseline', async () => {
    const { view, handle, blok } = await start({ data: doc('one') });

    blok.render.mockRejectedValueOnce(new Error('bad'));
    await expect(handle.render(doc('two'))).rejects.toThrow('bad');
    blok.render.mockClear();
    view.set({ data: doc('one') });
    await settle();
    expect(blok.render).not.toHaveBeenCalled();
  });
});

describe('data and onSave', () => {
  const editorOf = (data: Accessor<OutputData | undefined>, onSave: (saved: OutputData) => void) => {
    const view = renderView(() =>
      solid.component(BlokEditor, {
        get data() {
          return data();
        },
        onSave,
      })
    );

    return { view, ready: async () => {
      await settle();
      lastBlok().resolveReady();
      await settle();

      return lastBlok();
    } };
  };

  it('one signal for both: a save comes back without a render, an outside change is drawn', async () => {
    const data = solid.cell<OutputData | undefined>(undefined);
    const blok = await editorOf(() => data.get(), (saved) => data.set(saved)).ready();

    expect(blok.config).not.toHaveProperty('data');
    emitSave(blok, doc('typed'));
    await settle();
    expect(blok.render).not.toHaveBeenCalled();
    data.set(doc('outside'));
    await settle();
    expect(blok.render.mock.calls).toEqual([[doc('outside')]]);
  });

  it('gives the last save to the host when the editor unmounts', async () => {
    const data = solid.cell<OutputData | undefined>(doc('A'));
    const shown = solid.cell(true);
    const saves: OutputData[] = [];

    renderView(() =>
      solid.element('section', {
        get children() {
          return shown.get()
            ? solid.component(BlokEditor, {
                get data() {
                  return data.get();
                },
                onSave: (saved: OutputData) => {
                  saves.push(saved);
                  data.set(saved);
                },
              })
            : null;
        },
      })
    );
    await settle();
    const blok = lastBlok();

    blok.resolveReady();
    await settle();
    blok.beforeDestroy = () => emitSave(blok, doc('last'));
    shown.set(false);
    await settle();

    expect(bloks.records.map((record) => record.destroyed)).toEqual([1]);
    expect(saves).toEqual([doc('last')]);
    expect(solid.untrack(() => data.get())).toEqual(doc('last'));
  });
});
