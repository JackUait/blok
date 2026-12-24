import { flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OutputData } from '@/types';
import type { BlokEditorProps } from '../src/types.js';
import { blockTextAsHtml } from '../../../test/unit/helpers/saved-as-html';
import { Paragraph } from '../../../src/tools/paragraph';
import { BindHost, BlokEditor, RecreateHost } from './fixtures/components.js';
import { cleanup, renderComponent } from './fixtures/harness.svelte.js';

/** The adapter against the real core, no mocks. */
const tools: BlokEditorProps['tools'] = { paragraph: Paragraph };
const doc = (text: string): OutputData => ({ blocks: [{ id: 'aaaaaaaaaa', type: 'paragraph', data: { text } }] });

/** Core saves rich text, whatever shape it was given. */
const textOf = (data: OutputData | undefined): string => {
  const block = data?.blocks[0];

  return block === undefined ? '' : String(blockTextAsHtml(block));
};

const start = async (props: BlokEditorProps) => {
  const view = renderComponent(BlokEditor, { tools, ...props });

  await vi.waitFor(() => expect(view.app.instance()).not.toBeNull(), { timeout: 10_000 });
  const editor = view.app.instance();

  if (editor === null) {
    throw new Error('not ready');
  }

  return { view, editor };
};

const texts = async (view: { app: { save(): Promise<OutputData | null> } }): Promise<unknown[]> =>
  ((await view.app.save())?.blocks ?? []).map((block) => blockTextAsHtml(block));

afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

describe('useBlocks with the real core', () => {
  it('follows the editor through a recreate', async () => {
    const view = renderComponent(RecreateHost, { recreateKey: 1 });

    await vi.waitFor(() => expect(view.app.count()).toBe(1), { timeout: 10_000 });
    expect(() => view.set({ recreateKey: 2 })).not.toThrow();
    expect(view.app.count()).toBe(0);
    await vi.waitFor(() => expect(view.app.count()).toBe(1), { timeout: 10_000 });
    expect(view.target.querySelectorAll('[data-blok-interface="blok"]')).toHaveLength(1);
    await expect(view.destroy()).resolves.toBeUndefined();
  }, 30_000);
});

describe('BlokEditor with the real core', () => {
  it('draws the document in the page and follows new data', async () => {
    const { view } = await start({ data: doc('one') });

    expect(view.target.textContent).toContain('one');
    view.set({ data: doc('two') });
    await vi.waitFor(() => expect(view.target.textContent).toContain('two'));
    expect(await texts(view)).toEqual(['two']);
  }, 20_000);

  it('applies live keys on the running editor', async () => {
    const { view, editor } = await start({ data: doc('one'), readOnly: false, theme: 'light' });

    view.set({ readOnly: true, theme: 'dark', width: 'full' });
    await vi.waitFor(() => expect(editor.readOnly.isEnabled).toBe(true));
    expect(editor.theme.get()).toBe('dark');
    expect(editor.width.get()).toBe('full');
    expect(view.app.instance()).toBe(editor);
  }, 20_000);

  it('gives an API edit to bind:data and onSave, without a second render', async () => {
    const onSave = vi.fn();
    const view = renderComponent(BindHost, { tools, docs: { A: doc('A'), B: doc('B') }, variant: 'one', onSave });

    await vi.waitFor(() => expect(view.app.editor()?.instance()).not.toBeNull(), { timeout: 10_000 });
    const editor = view.app.editor()?.instance();

    if (editor === null || editor === undefined) {
      throw new Error('not ready');
    }
    const render = vi.spyOn(editor, 'render');

    await editor.blocks.update('aaaaaaaaaa', { text: 'typed' });
    await vi.waitFor(() => expect(textOf(view.app.read().doc)).toBe('typed'), { timeout: 5_000 });
    flushSync();
    expect(onSave).toHaveBeenCalled();
    expect(render).not.toHaveBeenCalled();
  }, 20_000);

  it('keeps an edit made right before the unmount', async () => {
    const view = renderComponent(BindHost, { tools, docs: { A: doc('A'), B: doc('B') }, variant: 'one' });

    await vi.waitFor(() => expect(view.app.editor()?.instance()).not.toBeNull(), { timeout: 10_000 });
    await view.app.editor()?.instance()?.blocks.update('aaaaaaaaaa', { text: 'last words' });
    // Core hears about an edit through a mutation observer.
    await new Promise((resolve) => setTimeout(resolve, 0));
    view.app.show(false);
    flushSync();
    await vi.waitFor(() => expect(textOf(view.app.read().doc)).toBe('last words'), { timeout: 5_000 });
  }, 20_000);

  it('switches documents through recreateKey without mixing them', async () => {
    const saves: Array<[string, unknown]> = [];
    const view = renderComponent(BindHost, {
      tools, docs: { A: doc('A'), B: doc('B') },
      variant: 'map',
      swap: 'recreate',
      onSave: (id: string, data: OutputData) => saves.push([id, textOf(data)]),
    });

    await vi.waitFor(() => expect(view.app.editor()?.instance()).not.toBeNull(), { timeout: 10_000 });
    await view.app.editor()?.instance()?.blocks.update('aaaaaaaaaa', { text: 'A typed' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    view.app.switchTo('B');
    flushSync();
    await vi.waitFor(() => expect(view.target.textContent).toContain('B'), { timeout: 10_000 });
    await vi.waitFor(() => expect(saves.length).toBeGreaterThan(0), { timeout: 5_000 });

    expect(saves.every(([id, text]) => id === 'A' && text === 'A typed')).toBe(true);
    expect(view.app.read().docs.B).toEqual(doc('B'));
  }, 30_000);

  it('tells onSave which document a slow last save is of', async () => {
    class SlowParagraph extends Paragraph {
      public override save(element: HTMLDivElement): ReturnType<Paragraph['save']> {
        const saved = super.save(element);

        return new Promise((resolve) => setTimeout(() => resolve(saved), 60)) as unknown as ReturnType<Paragraph['save']>;
      }
    }
    const saves: Array<[string, unknown]> = [];
    const view = renderComponent(BindHost, {
      tools: { paragraph: SlowParagraph }, docs: { A: doc('A'), B: doc('B') },
      variant: 'map',
      swap: 'recreate',
      idFromSave: true,
      onSave: (id: string, data: OutputData) => saves.push([id, textOf(data)]),
    });

    await vi.waitFor(() => expect(view.app.editor()?.instance()).not.toBeNull(), { timeout: 10_000 });
    await view.app.editor()?.instance()?.blocks.update('aaaaaaaaaa', { text: 'A typed' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    view.app.switchTo('B');
    flushSync();
    await vi.waitFor(() => expect(saves.map(([, text]) => text)).toContain('A typed'), { timeout: 10_000 });

    expect(saves.filter(([, text]) => text === 'A typed').map(([id]) => id)).toEqual(['A']);
    expect(view.app.read().docs.B).toEqual(doc('B'));
  }, 30_000);

  it('unmounts cleanly in the middle of the boot', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const view = renderComponent(BlokEditor, { tools, data: doc('one') });

    await view.destroy();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(error).not.toHaveBeenCalled();
  }, 20_000);
});
