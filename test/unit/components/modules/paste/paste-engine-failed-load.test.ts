import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { API, OutputData } from '../../../../../types';
import { htmlOf } from '../../../helpers/saved-as-html';

vi.mock('../../../../../src/components/modules/paste/engine', () => {
  throw new Error('offline');
});

import Blok from '../../../../../src/blok';
import { Paragraph } from '../../../../../src/tools/paragraph';

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  caret: API['caret'];
}

/** A file of its own: the paste code loads once per page. */
describe('a paste when the paste code cannot load', () => {
  let editor: TestEditor | undefined;
  let holder: HTMLDivElement | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(() => {
    editor?.destroy();
    editor = undefined;
    holder?.remove();
    vi.restoreAllMocks();
  });

  it('lands the plain text, with its line break and its signs', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const instance = new Blok({
      holder,
      tools: { paragraph: Paragraph },
      data: { blocks: [{ id: 't', type: 'paragraph', data: { text: 'X' } }] },
    }) as unknown as TestEditor;

    editor = instance;
    await instance.isReady;

    const target = Array.from(holder?.querySelectorAll<HTMLElement>('[data-blok-id="t"] *') ?? []).find(element => element.contentEditable === 'true');

    if (target === undefined) {
      throw new Error('no paste target');
    }
    target.setAttribute('contenteditable', 'true');
    target.focus();
    instance.caret.setToBlock('t', 'end');

    const data: Record<string, string> = { 'text/plain': ' a <b>\nc' };
    const clipboardData = { types: Object.keys(data), files: [], items: [], getData: (type: string): string => data[type] ?? '' };

    target.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData }));

    await vi.waitFor(async () => {
      expect(htmlOf((await instance.save()).blocks[0].data.text)).toBe('X a &lt;b&gt;<br>c');
    });
  });
});
