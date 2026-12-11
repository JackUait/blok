import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Bookmark } from '../../../src/tools';
import { ALL_TOOLS, bootExact, holderOf, P, settle, snapshot, type Booted } from './helpers/exactness';

/**
 * A bookmark's preview is fetched after the link is entered. When that link
 * is undone before the fetch answers, the late preview must not write onto
 * the block undo left behind.
 */

const URL = 'https://example.com/article';
const UNFURL = { success: 1, link: URL, meta: { title: 'Stubbed Title', description: 'Desc', domain: 'example.com' } };

const unfurlResponse = (): Response => new Response(JSON.stringify(UNFURL), { status: 200, headers: { 'Content-Type': 'application/json' } });

const submitLink = (b: Booted, id: string, url: string): void => {
  const holder = holderOf(b.root, id);
  const input = holder.querySelector<HTMLInputElement>('input[type="url"]');
  const submit = holder.querySelector<HTMLElement>('[data-action="submit-url"]');

  if (input === null || submit === null) {
    throw new Error('no link field');
  }
  input.value = url;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  submit.click();
};

describe('bookmark preview after its link was undone', () => {
  let booted: Booted | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await booted?.destroy();
    booted = null;
    vi.restoreAllMocks();
  });

  it('writes nothing onto the undone block', async () => {
    const held: { resolve: (r: Response) => void } = { resolve: () => undefined };

    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(() => new Promise<Response>((resolve) => {
      held.resolve = resolve;
    }));
    const b = await bootExact([{ id: 'm', type: 'bookmark', data: { url: '' } }, P('out', 'outside')], {
      tools: { ...ALL_TOOLS, bookmark: { class: Bookmark, config: { endpoint: 'https://unfurl.test/__unfurl' } } },
    });

    booted = b;
    const before = await snapshot(b.editor, b.root);

    submitLink(b, 'm', URL);
    await settle();
    b.editor.module.yjsManager.stopCapturing();
    b.editor.history.undo();
    await settle();
    held.resolve(unfurlResponse());
    await settle();
    await settle();
    const now = await snapshot(b.editor, b.root);

    expect(now.model, 'model').toEqual(before.model);
    expect(now.saved, 'saved').toEqual(before.saved);
    expect(now.dom, 'dom').toEqual(before.dom);
  });
});
