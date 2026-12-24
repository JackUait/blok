import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { createBlocksApiForEditor } from '../../../../src/components/utils/blocks-api';
import { Paragraph } from '../../../../src/tools/paragraph';
import type { Blok as BlokType } from '../../../../types';

const boot = async (): Promise<BlokType> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const editor = new Blok({
    holder,
    tools: { paragraph: Paragraph },
    data: { blocks: [{ id: 'a', type: 'paragraph', data: { text: 'a' } }] },
  });

  return await editor.isReady as unknown as BlokType;
};

describe('insertMarkdown when the editor is destroyed while the converter loads', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it.each([
    ['at the end', undefined],
    ['under a parent', { parentId: 'a' }],
    ['after a block', { position: { after: 'a' } }],
  ])('resolves to [] for an insert %s', async (_name, options) => {
    const editor = await boot();
    const pending = createBlocksApiForEditor(editor).insertMarkdown('# Title', options);

    editor.destroy();

    await expect(pending).resolves.toEqual([]);
  }, 30_000);
});
