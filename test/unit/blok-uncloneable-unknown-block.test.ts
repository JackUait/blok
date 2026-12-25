import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../src/blok';
import { Paragraph } from '../../src/tools/paragraph';
import type { API, OutputData } from '../../types';

class Money {
  constructor(public amount: number) {}
}

const VALUES: Array<[string, () => unknown]> = [
  ['a function', () => (): void => undefined],
  ['a symbol', () => Symbol('odd')],
  ['a DOM element', () => document.createElement('div')],
  ['a class instance', () => new Money(3)],
  ['a WeakMap', () => new WeakMap()],
  ['a promise', () => Promise.resolve(1)],
];

const PLACES: Array<[string, (value: unknown) => Record<string, unknown>]> = [
  ['at the top', (value) => ({ keep: 'me', odd: value })],
  ['deep', (value) => ({ keep: 'me', list: [{ odd: value }] })],
  ['in a mixed list', (value) => ({ keep: 'me', list: ['one', value] })],
  ['in a list of block ids', (value) => ({ keep: 'me', blocks: [value] })],
];

describe('an unknown block with data that cannot be cloned', () => {
  const state: { editor: Blok | null } = { editor: null };
  let holder: HTMLDivElement;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(() => {
    state.editor?.destroy();
    state.editor = null;
    holder.remove();
    vi.restoreAllMocks();
  });

  /** The source class does not type the API it gets once it is ready. */
  const apiOf = (editor: Blok): API => editor as unknown as API;
  const save = (editor: Blok): Promise<OutputData | undefined> => apiOf(editor).saver.save();

  const documentWith = (data: Record<string, unknown>): OutputData => ({
    blocks: [
      { id: 'first', type: 'paragraph', data: { text: 'Before' } },
      { id: 'odd', type: 'nobody-knows', data },
      { id: 'last', type: 'paragraph', data: { text: 'After' } },
    ],
  });

  describe.each(VALUES)('%s', (_name, valueOf) => {
    it.each(PLACES)('%s does not stop the start or the save', async (_place, dataWith) => {
      const editor = new Blok({ holder, tools: { paragraph: Paragraph }, data: documentWith(dataWith(valueOf())) });

      state.editor = editor;
      await editor.isReady;

      expect(holder.textContent).toContain('Before');
      expect(holder.textContent).toContain('After');

      const saved = await save(editor);

      expect(saved?.blocks.map(({ id, type }) => [id, type])).toEqual([
        ['first', 'paragraph'],
        ['odd', 'nobody-knows'],
        ['last', 'paragraph'],
      ]);
      expect(saved?.blocks[1].data).toMatchObject({ keep: 'me' });
    }, 60_000);
  });

  it('comes back after a delete and an undo, without the function', async () => {
    const editor = new Blok({
      holder,
      tools: { paragraph: Paragraph },
      data: documentWith({ keep: 'me', odd: (): void => undefined, nested: { also: 'me', odd: (): void => undefined } }),
    });

    state.editor = editor;
    await editor.isReady;
    await apiOf(editor).blocks.delete(1);
    expect((await save(editor))?.blocks.map(({ id }) => id)).toEqual(['first', 'last']);

    apiOf(editor).history.undo();

    await vi.waitFor(async () => {
      const saved = await save(editor);

      expect(saved?.blocks.map(({ id }) => id)).toEqual(['first', 'odd', 'last']);
      expect(saved?.blocks[1].data).toEqual({ keep: 'me', nested: { also: 'me' } });
    }, { timeout: 5_000 });
  }, 60_000);

  it('does not stop blocks.render()', async () => {
    const editor = new Blok({ holder, tools: { paragraph: Paragraph } });

    state.editor = editor;
    await editor.isReady;
    await apiOf(editor).blocks.render(documentWith({ keep: 'me', odd: (): void => undefined }));

    expect((await save(editor))?.blocks.map(({ id }) => id)).toEqual(['first', 'odd', 'last']);
  }, 60_000);
});
