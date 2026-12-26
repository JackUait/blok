import { afterEach, describe, expect, it } from 'vitest';
import type { BlokConfig, Blok as PublicBlok } from '../../types';
import { Blok } from '../../src/blok';
import { Paragraph } from '../../src/tools/paragraph';

const TIMEOUT = 60_000;
const DEFAULT_HINT = 'Write something or press / to select a tool';

const editors: PublicBlok[] = [];

/** The class in `src` gets its public API at runtime, so its own type lacks it. */
const create = (config: BlokConfig): PublicBlok => {
  const editor = new Blok(config) as unknown as PublicBlok;

  editors.push(editor);

  return editor;
};

const open = async (config: Partial<BlokConfig>): Promise<{ editor: PublicBlok; hints: () => (string | null)[] }> => {
  const holder = document.createElement('div');

  document.body.append(holder);
  const editor = create({
    holder,
    tools: { paragraph: { class: Paragraph } },
    data: { blocks: [{ id: 'p1', type: 'paragraph', data: { text: '' } }] },
    ...config,
  });

  await editor.isReady;

  return {
    editor,
    hints: () => [...holder.querySelectorAll('[data-blok-placeholder-active]')]
      .map((element) => element.getAttribute('data-blok-placeholder-active')),
  };
};

describe('placeholder.set(undefined)', () => {
  afterEach(() => {
    editors.splice(0).forEach((editor) => editor.destroy());
    document.body.innerHTML = '';
  });

  it('brings the default hint back in old blocks and new ones', async () => {
    const { editor, hints } = await open({ placeholder: 'Write here' });

    expect(hints()).toEqual(['Write here']);
    editor.placeholder.set(undefined);
    editor.blocks.insert('paragraph', { text: '' });

    expect(hints()).toEqual([DEFAULT_HINT, DEFAULT_HINT]);
    expect(editor.placeholder.get()).toBe(false);
  }, TIMEOUT);

  it('brings back the hint the tool was given in its own options', async () => {
    const { editor, hints } = await open({ tools: { paragraph: { class: Paragraph, placeholder: 'Of the tool' } } });

    editor.placeholder.set('Live');
    expect(hints()).toEqual(['Live']);
    editor.placeholder.set(undefined);

    expect(hints()).toEqual(['Of the tool']);
  }, TIMEOUT);

  it('works before the editor is ready', async () => {
    const holder = document.createElement('div');

    document.body.append(holder);
    const editor = create({ holder, placeholder: 'Write here', tools: { paragraph: { class: Paragraph } } });

    editor.placeholder.set(undefined);
    expect(editor.placeholder.get()).toBe(false);
    await editor.isReady;

    expect(holder.querySelector('[data-blok-placeholder-active]')?.getAttribute('data-blok-placeholder-active')).toBe(DEFAULT_HINT);
  }, TIMEOUT);

  it('brings back the Ask AI hint when the editor has an assistant', async () => {
    const { editor, hints } = await open({
      placeholder: 'Write here',
      agent: { assistant: { model: async () => ({ text: '' }) } },
    } as unknown as Partial<BlokConfig>);
    const plain = await open({ agent: { assistant: { model: async () => ({ text: '' }) } } } as unknown as Partial<BlokConfig>);

    editor.placeholder.set(undefined);

    expect(hints()).toEqual(plain.hints());
    expect(hints()).not.toEqual([DEFAULT_HINT]);
  }, TIMEOUT);
});

describe('placeholder.set(false)', () => {
  afterEach(() => {
    editors.splice(0).forEach((editor) => editor.destroy());
    document.body.innerHTML = '';
  });

  it('clears the hint in old blocks and new ones', async () => {
    const { editor, hints } = await open({ placeholder: 'Write here' });

    editor.placeholder.set(false);
    editor.blocks.insert('paragraph', { text: '' });

    expect(hints()).toEqual(['', '']);
  }, TIMEOUT);

  it('is not what `placeholder: false` in the config means: that keeps the default hint', async () => {
    const { editor, hints } = await open({ placeholder: false });

    editor.blocks.insert('paragraph', { text: '' });

    expect(hints()).toEqual([DEFAULT_HINT, DEFAULT_HINT]);
  }, TIMEOUT);
});
