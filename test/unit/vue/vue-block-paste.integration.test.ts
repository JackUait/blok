import { afterEach, describe, expect, it, vi } from 'vitest';
import { h } from 'vue';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { BlokEditor, createVueBlock } from '../../../packages/vue/src';
import { Paragraph } from '../../../src/tools/paragraph';
import { loadPasteEngine } from '../helpers/paste-engine';
import type { Blok, OutputData } from '@/types';

const TIMEOUT = 60_000;
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 15_000 });

const createQuestion = (withPaste: boolean): ReturnType<typeof createVueBlock<{ text: string }>> => createVueBlock<{ text: string }>({
  type: 'question',
  propSchema: { text: { default: '' } },
  statics: { pasteConfig: { tags: ['SUMMARY'] } },
  setup: ({ data }) => () => h('b', { 'data-testid': 'question' }, data.value.text),
  ...(withPaste
    ? {
      onPaste: ({ data, commit, readOnly }, event): void => {
        const pasted = event.detail;

        if ('data' in pasted && pasted.data instanceof HTMLElement && !readOnly) {
          commit({ text: `${data.text}${pasted.data.textContent}` });
        }
      },
    }
    : {}),
});

describe('pasting into a Vue block with the real core', () => {
  enableAutoUnmount(afterEach);

  it('fills the block from a tag its pasteConfig claims', async () => {
    const editors: Blok[] = [];
    const wrapper = mount(BlokEditor, {
      attachTo: document.body,
      props: {
        tools: { paragraph: { class: Paragraph }, question: { class: createQuestion(true) } },
        data: { blocks: [{ id: 'p', type: 'paragraph', data: { text: '' } }] },
        onReady: (editor: unknown) => { editors.push(editor as Blok); },
      },
    });

    await until(() => expect(editors).toHaveLength(1));
    const [editor] = editors;
    const line = wrapper.element.querySelector('[data-blok-id="p"] [data-blok-tool="paragraph"]');

    if (!(line instanceof HTMLElement)) {
      throw new Error('no line to paste into');
    }

    const clipboard: Record<string, string> = { 'text/html': '<summary>Why?</summary>', 'text/plain': 'Why?' };

    // jsdom does not reflect the property to the attribute; a browser does.
    line.setAttribute('contenteditable', 'true');
    line.focus();
    editor.caret.setToBlock('p', 'end');
    await loadPasteEngine();
    line.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
      clipboardData: { getData: (type: string): string => clipboard[type] ?? '', types: Object.keys(clipboard) },
    }));

    await until(() => expect(wrapper.element.querySelector('[data-testid="question"]')?.textContent).toBe('Why?'));
    const saved: OutputData = await editor.save();

    expect(saved.blocks.map(({ type, data }) => [type, data])).toEqual([['question', { text: 'Why?' }]]);
  }, TIMEOUT);

  // Core skips the pasteConfig of a tool without the method, so its presence has a meaning.
  it('has no paste handler when the spec has none', () => {
    expect('onPaste' in createQuestion(false).prototype).toBe(false);
  });
});
