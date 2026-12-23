import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import { Paragraph } from '../../../../../src/tools/paragraph';
import type { OutputData } from '../../../../../types';

interface TestEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  history: { undo: () => void };
  module: { blockSelection: { selectBlockByIndex: (index: number) => void; unSelectBlockByIndex: (index: number) => void } };
}

const settle = (): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, 60);
});

const editors: TestEditor[] = [];

const bootSelected = async (count: number): Promise<TestEditor> => {
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const editor = new Blok({
    holder,
    tools: { paragraph: Paragraph },
    data: { blocks: Array.from({ length: count }, (_, index) => ({ id: `p${index}`, type: 'paragraph', data: { text: `line ${index}` } })) },
  }) as unknown as TestEditor;

  editors.push(editor);
  await editor.isReady;
  await settle();
  const input = holder.querySelector<HTMLElement>('[contenteditable="true"]');

  input?.focus();
  window.getSelection()?.collapse(input, 0);
  Array.from({ length: count }).forEach((_, index) => editor.module.blockSelection.selectBlockByIndex(index));

  return editor;
};

const press = (shiftKey = false): void => {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', keyCode: 9, shiftKey, bubbles: true, cancelable: true }));
};

const nested = async (editor: TestEditor): Promise<number> =>
  (await editor.save()).blocks.filter(block => block.parent !== undefined).length;

describe('Tab over selected blocks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    editors.splice(0).forEach(editor => editor.destroy());
    document.body.innerHTML = '';
  });

  it('Tab and Shift+Tab are one undo step each', async () => {
    const editor = await bootSelected(6);

    press();
    await settle();
    expect(await nested(editor)).toBe(5);

    // The first block stays at the root, where Shift+Tab does nothing.
    editor.module.blockSelection.unSelectBlockByIndex(0);
    press(true);
    await settle();
    expect(await nested(editor)).toBe(0);

    editor.history.undo();
    await settle();
    expect(await nested(editor)).toBe(5);

    editor.history.undo();
    await settle();
    expect(await nested(editor)).toBe(0);
  });
});
