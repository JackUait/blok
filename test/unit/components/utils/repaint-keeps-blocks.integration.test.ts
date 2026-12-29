import { afterEach, describe, expect, it } from 'vitest';

import { Blok } from '../../../../src/blok';
import { Image, Paragraph } from '../../../../src/tools';
import type { BlokConfig, OutputBlockData } from '../../../../types';

/** Has no `setReadOnly`, so a switch of the mode rebuilds the whole page. */
class RebuiltOnSwitch {
  public static readonly isReadOnlySupported = true;

  public render(): HTMLElement {
    return document.createElement('div');
  }

  public save(): Record<string, never> {
    return {};
  }
}

const editors: Blok[] = [];

const paragraph = (id: string, text: string): OutputBlockData => ({ id, type: 'paragraph', data: { text } });

const open = async (blocks: OutputBlockData[], tools: BlokConfig['tools'] = {}): Promise<Blok> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);

  const editor = new Blok({ holder, tools: { paragraph: Paragraph, image: Image, ...tools }, data: { blocks } });

  editors.push(editor);
  await editor.isReady;

  return editor;
};

const idsOnPage = (): Array<string | null> =>
  [...document.querySelectorAll('[data-blok-redactor] [data-blok-id]')].map((holder) => holder.getAttribute('data-blok-id'));

describe('rebuilding the page from its own blocks keeps every block', () => {
  afterEach(() => {
    editors.splice(0).forEach((editor) => editor.destroy());
    document.body.replaceChildren();
  });

  it.each([
    ['first', [paragraph('empty', ''), paragraph('a', 'A')]],
    ['between others', [paragraph('a', 'A'), paragraph('empty', ''), paragraph('b', 'B')]],
    ['last', [paragraph('a', 'A'), paragraph('empty', '')]],
    ['the only one', [paragraph('empty', '')]],
  ])('a language change keeps an empty paragraph that is %s', async (_place, blocks) => {
    const editor = await open(blocks);

    await editor.i18n.update({ locale: 'ru' });

    expect(idsOnPage()).toEqual(blocks.map(({ id }) => id));
  });

  it('a language change keeps an image that has no picture yet', async () => {
    const editor = await open([paragraph('a', 'A'), { id: 'image', type: 'image', data: {} }]);

    await editor.i18n.update({ locale: 'ru' });

    expect(idsOnPage()).toEqual(['a', 'image']);
  });

  it('undo after a language change brings deleted words back into the save', async () => {
    const editor = await open([paragraph('a', 'A'), paragraph('emptied', 'words'), paragraph('b', 'B')]);

    await editor.blocks.update('emptied', { text: '' });
    await editor.i18n.update({ locale: 'ru' });
    editor.history.undo();

    await expect.poll(async () => JSON.stringify((await editor.save()).blocks)).toContain('words');
  });

  it('a picture whose upload runs during a language change is saved', async () => {
    const waiting: Array<(result: { url: string }) => void> = [];
    const uploadByFile = (): Promise<{ url: string }> => new Promise((resolve) => {
      waiting.push(resolve);
    });
    const editor = await open(
      [paragraph('a', 'A'), { id: 'image', type: 'image', data: {} }],
      { image: { class: Image, config: { uploader: { uploadByFile } } } }
    );
    const input = document.querySelector('input[type="file"]');

    if (input === null) {
      throw new Error('the empty image has no file field');
    }

    Object.defineProperty(input, 'files', { value: [new File(['x'], 'x.png', { type: 'image/png' })] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await expect.poll(() => waiting.length).toBe(1);

    await editor.i18n.update({ locale: 'ru' });
    waiting.forEach((finish) => finish({ url: 'https://example.com/x.png' }));

    await expect.poll(async () => JSON.stringify((await editor.save()).blocks)).toContain('https://example.com/x.png');
  });

  it('a switch to read-only and back keeps an empty paragraph', async () => {
    const editor = await open([paragraph('empty', ''), { id: 'host', type: 'host', data: {} }], { host: RebuiltOnSwitch });

    await editor.readOnly.toggle(true);
    await editor.readOnly.toggle(false);

    expect(idsOnPage()).toEqual(['empty', 'host']);
  });

  it('still leaves an empty paragraph out of what the host saves', async () => {
    const editor = await open([paragraph('a', 'A'), paragraph('empty', '')]);

    await editor.i18n.update({ locale: 'ru' });

    expect((await editor.save()).blocks.map(({ id }) => id)).toEqual(['a']);
  });
});
