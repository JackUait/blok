import { createRawSnippet, flushSync } from 'svelte';
import { createAttachmentKey } from 'svelte/attachments';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BindHost, BlokEditor, LegacyHost, NoteHost, ProvidedEditor } from './fixtures/components.js';
import { cleanup, renderComponent, settle } from './fixtures/harness.svelte.js';
import { bloks, lastBlok, type MockBlok } from './fixtures/mock-blok.js';
import type { OutputData } from '@/types';
import type { BlokEditorExports, BlokEditorProps } from '../src/types.js';

vi.mock('@bloklabs/core', async () => import('./fixtures/mock-blok.js'));

const doc = (text: string): OutputData => ({ blocks: [{ id: 'a', type: 'paragraph', data: { text } }] });
const textOf = (data: OutputData | undefined): unknown => (data?.blocks[0]?.data as { text?: unknown } | undefined)?.text;
/** What core does when it saves. No flush: core never runs one, and inside a teardown it changes the order. */
const emitSave = (blok: MockBlok, data: OutputData): void => {
  (blok.config.onSave as (saved: OutputData, api: unknown) => void)(data, {});
};
const save = (blok: MockBlok, data: OutputData): void => {
  emitSave(blok, data);
  flushSync();
};

const start = async (props: BlokEditorProps & Record<string | symbol, unknown> = {}) => {
  const view = renderComponent(BlokEditor, props);
  const blok = lastBlok();

  blok.resolveReady();
  await settle();
  const container = view.target.firstElementChild;

  if (!(container instanceof HTMLDivElement)) {
    throw new Error('no container');
  }

  return { view, blok, container };
};

const startBind = async (props: Parameters<typeof renderBind>[0]) => {
  const view = renderBind(props);

  lastBlok().resolveReady();
  await settle();

  return { view, blok: lastBlok() };
};

const renderBind = (props: {
  variant: 'one' | 'deep' | 'map' | 'one-way';
  swap?: 'recreate' | 'key' | 'none';
  onSave?: (id: string, data: OutputData) => void;
  onReady?: (same: boolean) => void;
}) => renderComponent(BindHost, { docs: { A: doc('A'), B: doc('B') }, ...props });

beforeEach(() => {
  vi.clearAllMocks();
  bloks.instances = [];
  bloks.records = [];
});

afterEach(async () => {
  await cleanup();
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
    });

    expect(blok.config).toMatchObject({ minHeight: 7, readOnly: true, documentId: 'd1', tabSync: false });
    expect(container.getAttributeNames().sort()).toEqual(['aria-label', 'class', 'data-blok-testid', 'id']);
    expect(blok.config).not.toHaveProperty('id');
  });

  it('puts the holder in the container', async () => {
    const { blok, container } = await start();

    expect(container.firstElementChild).toBe(blok.config.holder);
  });

  it('runs an attachment on the container', async () => {
    const seen: Element[] = [];
    const { container } = await start({ [createAttachmentKey()]: (node: Element) => void seen.push(node) });

    expect(seen).toEqual([container]);
  });

  it('drops children: the div belongs to Blok', async () => {
    const children = createRawSnippet(() => ({ render: () => '<b>nope</b>' }));
    const { container } = await start({ children });

    expect(container.querySelector('b')).toBeNull();
    expect(container.hasAttribute('children')).toBe(false);
  });

  it('keeps absent keys out of the config', async () => {
    const { blok } = await start();

    expect(blok.config).not.toHaveProperty('tabSync');
    expect(blok.config).not.toHaveProperty('theme');
  });

  it('folds locale into i18n, and it wins', async () => {
    const { view, blok } = await start({ locale: 'en', i18n: { locale: 'fr', messages: { a: 'b' } } });

    expect(blok.config.i18n).toEqual({ locale: 'en', messages: { a: 'b' } });
    view.set({ locale: 'ru' });
    expect(blok.i18n.update).toHaveBeenLastCalledWith({ locale: 'ru', messages: { a: 'b' } });
  });

  it('keeps the messages of provideBlok under its own locale', async () => {
    const view = renderComponent(ProvidedEditor, { defaults: { i18n: { locale: 'fr', messages: { a: 'b' } } }, locale: 'en' });
    const blok = lastBlok();

    blok.resolveReady();
    await settle();
    expect(blok.config.i18n).toEqual({ locale: 'en', messages: { a: 'b' } });
    view.set({ locale: 'ru' });
    expect(blok.i18n.update).toHaveBeenLastCalledWith({ locale: 'ru', messages: { a: 'b' } });
  });

  it('syncs a live prop without a new editor, and rebuilds on recreateKey', async () => {
    const { view, blok } = await start({ theme: 'light', recreateKey: 1 });

    view.set({ theme: 'dark' });
    expect(blok.theme.set).toHaveBeenLastCalledWith('dark');
    expect(bloks.instances).toHaveLength(1);
    view.set({ recreateKey: 2 });
    expect(bloks.instances).toHaveLength(2);
  });
});

describe('onReady', () => {
  it('fires once per editor, when bind:this is set', async () => {
    const onReady = vi.fn();
    const { view } = await startBind({ variant: 'one', swap: 'recreate', onReady });

    expect(onReady.mock.calls).toEqual([[true]]);
    view.app.setDoc(doc('new'));
    await settle();
    expect(onReady).toHaveBeenCalledTimes(1);

    view.app.bump();
    flushSync();
    lastBlok().resolveReady();
    await settle();
    expect(onReady).toHaveBeenCalledTimes(2);
  });

  it('does not run again when the handler changes', async () => {
    const [first, second] = [vi.fn(), vi.fn()];
    const { view, blok } = await start({ onReady: first });

    view.set({ onReady: second });
    expect(first).toHaveBeenCalledWith(blok);
    expect(second).not.toHaveBeenCalled();
  });
});

describe('rendered events', () => {
  it('subscribes only when a handler is there, calls the current one, and leaves', async () => {
    const [first, second] = [vi.fn(), vi.fn()];
    const { view, blok } = await start();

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
    await expect(view.destroy()).resolves.toBeUndefined();
  });
});

describe('the handle', () => {
  it('is safe before the editor is ready', async () => {
    const { app } = renderComponent(BlokEditor, {});

    expect(app.instance()).toBeNull();
    expect(app.focus()).toBe(false);
    await expect(app.save()).resolves.toBeNull();
    await expect(app.confirmLeave()).resolves.toBe(true);
    await expect(app.render(doc('x'))).resolves.toBeUndefined();
    await expect(app.clear()).resolves.toBeUndefined();
    await expect(app.setReadOnly(true)).resolves.toBe(false);
  });

  it('calls the editor once ready', async () => {
    const { view, blok } = await start();

    expect(view.app.instance()).toBe(blok);
    expect(view.app.focus(true)).toBe(true);
    expect(blok.focus).toHaveBeenLastCalledWith(true);
    await expect(view.app.save()).resolves.toEqual({ blocks: [] });
    await expect(view.app.confirmLeave()).resolves.toBe(false);
    await expect(view.app.setReadOnly()).resolves.toBe(true);
    await expect(view.app.setReadOnly(false)).resolves.toBe(false);
  });

  it('render takes a $state document', async () => {
    const { view, blok } = await start();
    const next = $state(doc('x'));

    await view.app.render(next);
    expect(() => structuredClone(blok.render.mock.calls[0]?.[0])).not.toThrow();
  });

  it.each([
    ['render', (app: BlokEditorExports) => app.render(doc('imperative'))],
    ['clear', (app: BlokEditorExports) => app.clear()],
  ] as const)('after %s, the earlier document can be set again', async (_name, act) => {
    const { view, blok } = await start({ data: doc('one') });

    save(blok, doc('typed'));
    await act(view.app);
    blok.render.mockClear();
    view.set({ data: doc('typed') });
    await settle();
    expect(blok.render).toHaveBeenCalledTimes(1);
  });

  it('a failed render does not move the baseline', async () => {
    const { view, blok } = await start({ data: doc('one') });

    blok.render.mockRejectedValueOnce(new Error('bad'));
    await expect(view.app.render(doc('two'))).rejects.toThrow('bad');
    blok.render.mockClear();
    view.set({ data: doc('one') });
    await settle();
    expect(blok.render).not.toHaveBeenCalled();
  });
});

describe('bind:data', () => {
  it.each(['one', 'deep'] as const)('writes saves to the parent (%s), without a render', async (variant) => {
    const { view, blok } = await startBind({ variant });

    save(blok, doc('typed'));
    await settle();
    const read = view.app.read();

    expect(textOf(variant === 'one' ? read.doc : read.deep)).toBe('typed');
    expect(blok.render).not.toHaveBeenCalled();
  });

  it('arms onSave without a handler', async () => {
    const { blok } = await start();

    expect(blok.config.onSave).toBeTypeOf('function');
  });

  it('starts from an undefined document', async () => {
    const { view, blok } = await start({ data: undefined });

    expect(blok.config).not.toHaveProperty('data');
    view.set({ data: doc('loaded') });
    await settle();
    expect(blok.render).toHaveBeenCalledWith(doc('loaded'));
  });

  it('renders an edit in place of a deep $state document', async () => {
    const { view, blok } = await startBind({ variant: 'deep' });

    view.app.editDeep((target) => {
      target.blocks.push({ id: 'b', type: 'paragraph', data: { text: 'more' } });
    });
    flushSync();
    await settle();
    expect(blok.render).toHaveBeenCalledTimes(1);
  });

  it('leaves the parent alone for one-way data', async () => {
    const { view, blok } = await startBind({ variant: 'one-way' });

    save(blok, doc('typed'));
    await settle();
    expect(textOf(view.app.read().doc)).toBe('A');
    expect(blok.render).not.toHaveBeenCalled();

    view.app.setDoc(doc('outside'));
    await settle();
    expect(blok.render).toHaveBeenCalledWith(doc('outside'));
  });

  it('keeps the new document when core saves the old one before rendering it', async () => {
    const onSave = vi.fn();
    const { view, blok } = await startBind({ variant: 'one', onSave });

    blok.render.mockImplementationOnce(async () => {
      save(blok, doc('A typed'));
      await Promise.resolve();
    });
    view.app.setDoc(doc('outside'));
    await settle();
    expect(textOf(view.app.read().doc)).toBe('outside');
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(blok.render).toHaveBeenCalledTimes(1);
  });

  it('tells core when its onSave is only its own', async () => {
    const isOwn = (blok: MockBlok): unknown => Reflect.get(Object(blok.config.onSave), Symbol.for('blok.adapter-save'));

    expect(isOwn((await start()).blok)).toBe(true);
    expect(isOwn((await start({ onSave: () => undefined })).blok)).toBe(false);
  });

  it('uses the onSave of provideBlok when it has none of its own', async () => {
    const onSave = vi.fn();
    const { blok } = await start({ onSave });

    save(blok, doc('typed'));
    expect(onSave).toHaveBeenCalledWith(doc('typed'), {}, { recreateKey: undefined });
  });
});

describe('the final save', () => {
  it.each(['one', 'deep', 'map'] as const)('reaches the parent when the editor unmounts (%s)', async (variant) => {
    const onSave = vi.fn();
    const { view, blok } = await startBind({ variant, onSave });

    blok.beforeDestroy = () => emitSave(blok, doc('last'));
    view.app.show(false);
    flushSync();
    await Promise.resolve();
    const read = view.app.read();

    expect(textOf({ one: read.doc, deep: read.deep, map: read.docs.A }[variant])).toBe('last');
    expect(onSave).toHaveBeenCalledWith('A', doc('last'));
  });

  it('reaches the parent when it lands after the unmount', async () => {
    const { view, blok } = await startBind({ variant: 'one' });
    const late = blok.config.onSave as (data: OutputData, api: unknown) => void;

    view.app.show(false);
    flushSync();
    late(doc('last'), {});
    flushSync();
    expect(textOf(view.app.read().doc)).toBe('last');
  });

  it('goes into the editor that replaces it, when the document stays', async () => {
    const { view, blok } = await startBind({ variant: 'one', swap: 'recreate' });

    blok.beforeDestroy = () => emitSave(blok, doc('last'));
    view.app.bump();
    flushSync();
    expect(textOf(lastBlok().config.data as OutputData)).toBe('last');
    expect(textOf(view.app.read().doc)).toBe('last');
  });

  it('a late one is rendered into the editor that replaced it', async () => {
    const { view, blok } = await startBind({ variant: 'one', swap: 'recreate' });
    const late = blok.config.onSave as (data: OutputData, api: unknown) => void;

    view.app.bump();
    flushSync();
    lastBlok().resolveReady();
    await settle();
    late(doc('last'), {});
    await settle();
    expect(lastBlok().render).toHaveBeenCalledWith(doc('last'));
  });

  it.each([
    ['recreate', 'one'],
    ['recreate', 'map'],
    ['key', 'one'],
    ['key', 'map'],
  ] as const)('never overwrites the next document (%s, %s)', async (swap, variant) => {
    const onSave = vi.fn();
    const { view, blok } = await startBind({ variant, swap, onSave });

    blok.beforeDestroy = () => emitSave(blok, doc('A last'));
    view.app.switchTo('B');
    flushSync();
    lastBlok().resolveReady();
    await settle();
    const read = view.app.read();

    expect(textOf(lastBlok().config.data as OutputData)).toBe('B');
    expect(textOf(read.docs.B)).toBe('B');
    expect(textOf(variant === 'one' ? read.doc : read.docs.B)).toBe('B');
    expect(onSave).toHaveBeenCalledWith('A', doc('A last'));
    expect(lastBlok().render).not.toHaveBeenCalled();
  });

  it('keeps the last edit of the old document in a map of documents', async () => {
    const { view, blok } = await startBind({ variant: 'map', swap: 'recreate' });

    blok.beforeDestroy = () => emitSave(blok, doc('A last'));
    view.app.switchTo('B');
    flushSync();
    expect(textOf(view.app.read().docs.A)).toBe('A last');
  });

  it('a late one never overwrites the next document', async () => {
    const { view, blok } = await startBind({ variant: 'one', swap: 'recreate' });
    const late = blok.config.onSave as (data: OutputData, api: unknown) => void;

    view.app.switchTo('B');
    flushSync();
    late(doc('A last'), {});
    flushSync();
    expect(textOf(view.app.read().doc)).toBe('B');
  });

  it('never puts the last edit of one document into another on a quick way back', async () => {
    const { view, blok } = await startBind({ variant: 'one', swap: 'recreate' });
    const kept = doc('A typed');

    save(blok, kept);
    view.app.switchTo('B');
    flushSync();
    const second = lastBlok();

    second.resolveReady();
    await settle();
    second.beforeDestroy = () => emitSave(second, doc('B last'));
    view.app.switchTo('A');
    view.app.setDoc(kept);
    flushSync();
    expect(textOf(lastBlok().config.data as OutputData)).toBe('A typed');
    expect(textOf(view.app.read().doc)).toBe('A typed');
  });

  it('goes to onSave alone, without an error, when the bound object is gone', async () => {
    const uncaught = vi.fn();
    const onSave = vi.fn();
    const view = renderComponent(NoteHost, { first: { doc: doc('A') }, onSave });
    const blok = lastBlok();
    const late = blok.config.onSave as (data: OutputData, api: unknown) => void;

    blok.resolveReady();
    await settle();
    blok.beforeDestroy = () => emitSave(blok, doc('last'));
    process.on('uncaughtException', uncaught);
    view.app.close();
    flushSync();
    await settle();
    process.off('uncaughtException', uncaught);
    expect(uncaught).not.toHaveBeenCalled();

    expect(() => late(doc('later'), {})).not.toThrow();
    expect(onSave.mock.calls.map(([data]) => textOf(data as OutputData))).toEqual(['last', 'later']);
  });
});

describe('a legacy (non-runes) parent', () => {
  it('binds data, passes live props and hears saves', async () => {
    const view = renderComponent(LegacyHost, { doc: doc('A') });
    const blok = lastBlok();

    blok.resolveReady();
    await settle();
    save(blok, { blocks: [...doc('typed').blocks, { id: 'b', type: 'paragraph', data: { text: 'two' } }] });
    await settle();

    expect(view.target.querySelector('.count')?.textContent).toBe('2:1');
    expect(blok.render).not.toHaveBeenCalled();
    view.set({ theme: 'dark' });
    await settle();
    expect(blok.theme.set).toHaveBeenLastCalledWith('dark');
  });
});
