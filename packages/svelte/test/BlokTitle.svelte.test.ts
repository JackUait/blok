import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Blok } from '@/types';
import { BlokTitle } from './fixtures/components.js';
import { cleanup, renderComponent } from './fixtures/harness.svelte.js';
import { MockBlok } from './fixtures/mock-blok.js';

const makeEditor = (): { mock: MockBlok; editor: Blok } => {
  const mock = new MockBlok({});

  return { mock, editor: mock as unknown as Blok };
};

beforeEach(() => vi.clearAllMocks());
afterEach(async () => {
  await cleanup();
  vi.restoreAllMocks();
});

describe('BlokTitle', () => {
  it('is an empty div for a null editor, with its attributes', () => {
    const { target } = renderComponent(BlokTitle, { editor: null, class: 'title' });

    expect(target.innerHTML).toBe('<div class="title"></div>');
  });

  it('moves the title in, to a new editor, and back', async () => {
    const [one, two] = [makeEditor(), makeEditor()];
    const view = renderComponent(BlokTitle, { editor: one.editor });
    const host = view.target.firstElementChild;

    expect(one.mock.title.mount.mock.calls).toEqual([[host]]);
    view.set({ editor: two.editor });
    expect(one.mock.title.mount).toHaveBeenLastCalledWith(null);
    expect(two.mock.title.mount).toHaveBeenLastCalledWith(host);
    await view.destroy();
    expect(two.mock.title.mount).toHaveBeenLastCalledWith(null);
  });

  it('stays put when another prop changes', () => {
    const { mock, editor } = makeEditor();
    const view = renderComponent(BlokTitle, { editor, class: 'a' });

    view.set({ class: 'b' });
    expect(mock.title.mount).toHaveBeenCalledTimes(1);
  });

  it('survives an editor that was destroyed first', async () => {
    const { mock, editor } = makeEditor();
    const view = renderComponent(BlokTitle, { editor });

    mock.destroy();
    await expect(view.destroy()).resolves.toBeUndefined();
  });
});
