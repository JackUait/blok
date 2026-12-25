import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { BlokContent, BlokEditor } from '../../../packages/vue/src';
import { setHolder } from '../../../packages/vue/src/holder-map';
import { Paragraph } from '../../../src/tools/paragraph';
import type { Blok } from '@/types';

const setHash = (hash: string): void => window.history.replaceState(null, '', `${window.location.pathname}${hash}`);

const fakeEditor = (): { editor: Blok; scrollToBlock: ReturnType<typeof vi.fn> } => {
  const scrollToBlock = vi.fn();
  const editor = { blocks: { scrollToBlock } } as unknown as Blok;

  setHolder(editor, document.createElement('div'));

  return { editor, scrollToBlock };
};

describe('deep link to a block', () => {
  enableAutoUnmount(afterEach);
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    setHash('');
    vi.restoreAllMocks();
  });

  it('scrolls the real editor to the block in the URL', async () => {
    setHash('#target');
    // As in a browser, only connected elements have a layout.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, this.isConnected && this.getAttribute('data-blok-id') === 'target' ? 500 : 0, 10, 10);
    });
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);

    mount(BlokEditor, {
      attachTo: document.body,
      props: {
        tools: { paragraph: { class: Paragraph } },
        data: { blocks: [
          { id: 'first', type: 'paragraph', data: { text: 'a' } },
          { id: 'target', type: 'paragraph', data: { text: 'b' } },
        ] },
      },
    });

    await vi.waitFor(() => expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 500 })), { timeout: 15_000 });
  }, 60_000);

  it('decodes the hash, and survives one that is not valid', () => {
    setHash('#my%20block');
    const spaced = fakeEditor();

    mount(BlokContent, { attachTo: document.body, props: { editor: spaced.editor } });
    expect(spaced.scrollToBlock).toHaveBeenCalledWith('my block');

    setHash('#%ZZ');
    const broken = fakeEditor();

    mount(BlokContent, { attachTo: document.body, props: { editor: broken.editor } });
    expect(broken.scrollToBlock).toHaveBeenCalledWith('%ZZ');
  });

  it('does not scroll the reader again when the same editor is placed again', () => {
    setHash('#target');
    const { editor, scrollToBlock } = fakeEditor();

    mount(BlokContent, { attachTo: document.body, props: { editor } }).unmount();
    mount(BlokContent, { attachTo: document.body, props: { editor } });

    expect(scrollToBlock).toHaveBeenCalledTimes(1);
  });

  it('does not scroll without a hash', () => {
    const { editor, scrollToBlock } = fakeEditor();

    mount(BlokContent, { attachTo: document.body, props: { editor } });

    expect(scrollToBlock).not.toHaveBeenCalled();
  });
});
