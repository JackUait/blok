import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../src/blok';
import { Bookmark, File, Paragraph } from '../../src/tools';
import type { BlokConfig } from '../../types';
import type { Tools } from '../../types/api';

const SERVER = 'https://blok.example.com';

describe('starting an editor with `server`', () => {
  let holder: HTMLDivElement;
  let editor: Blok | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(() => {
    editor?.destroy();
    editor = undefined;
    holder.remove();
    vi.restoreAllMocks();
  });

  const start = async (config: BlokConfig): Promise<Blok> => {
    const instance = new Blok({ holder, server: SERVER, ...config });

    await instance.isReady;
    editor = instance;

    return instance;
  };

  it.each([
    ['no ticket', {}],
    ['a ticket', { ticket: '/api/blok-ticket' }],
  ])('is ready when only a paragraph is registered, with %s', async (_name, extra) => {
    const instance = await start({ ...extra, tools: { paragraph: Paragraph } });

    const { tools } = instance as unknown as { tools: Tools };

    expect(tools.getBlockTools().map((tool) => tool.name)).not.toContain('bookmark');
  }, 60_000);

  it('is ready with a bookmark and a file registered, and both get their server endpoints', async () => {
    const seen: Record<string, unknown> = {};

    class SeenBookmark extends Bookmark {
      constructor(options: ConstructorParameters<typeof Bookmark>[0]) {
        super(options);
        seen.bookmark = options.config;
      }
    }

    class SeenFile extends File {
      constructor(options: ConstructorParameters<typeof File>[0]) {
        super(options);
        seen.file = options.config;
      }
    }

    await start({
      tools: { paragraph: Paragraph, bookmark: SeenBookmark, file: SeenFile },
      data: {
        blocks: [
          { id: 'b', type: 'bookmark', data: { url: 'https://example.org/post' } },
          { id: 'f', type: 'file', data: { url: 'https://example.org/a.txt', fileName: 'a.txt' } },
        ],
      },
    });

    expect(seen.bookmark).toMatchObject({ endpoint: `${SERVER}/unfurl` });
    expect(seen.file).toMatchObject({ previewEndpoint: { url: `${SERVER}/file-bytes` } });
  }, 60_000);
});
