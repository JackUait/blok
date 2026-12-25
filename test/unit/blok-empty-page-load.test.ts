import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../src/blok';
import { Paragraph } from '../../src/tools/paragraph';
import type { API, BlokConfig, OutputData } from '../../types';

type ReadyEditor = Pick<API['saver'], 'save'> & Pick<API['blocks'], 'render'>;

const editors: Blok[] = [];

const boot = async (config: Partial<BlokConfig>): Promise<ReadyEditor> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const editor = new Blok({ holder, tools: { paragraph: Paragraph }, ...config });

  editors.push(editor);

  return await editor.isReady as unknown as ReadyEditor;
};

const cover = { type: 'gallery', id: 'dusk' } as const;

describe('loading a page that has no blocks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    editors.splice(0).forEach((editor) => editor.destroy());
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('keeps the cover from the data option in the next save', async () => {
    const editor = await boot({ data: { title: 'T', cover, blocks: [] } });

    expect(await editor.save()).toMatchObject({ title: 'T', cover });
  });

  it('keeps the document id that persistence.load() returned', async () => {
    const page: OutputData = { id: 'doc-1', title: 'T', cover, blocks: [] };
    const editor = await boot({
      persistence: { load: async () => page, save: async () => undefined },
    });

    expect(await editor.save()).toMatchObject({ id: 'doc-1', title: 'T', cover });
  });

  it('mints an id when persistence.load() returned none', async () => {
    const editor = await boot({
      persistence: { load: async () => ({ title: 'T', blocks: [] }), save: async () => undefined },
    });

    expect((await editor.save()).id).toEqual(expect.stringMatching(/.+/));
  });
});
