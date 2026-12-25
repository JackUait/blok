/** `childAttributes` with the real editor, where core reorders the children on its own. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { BlokEditor, createReactBlock } from '../src';
import type { Blok } from '@/types';
import { ready, settle, toolsWith } from './helpers/real-editor';

vi.setConfig({ testTimeout: 30000 });
afterEach(async () => {
  await settle(20);
  vi.restoreAllMocks();
});

const Steps = createReactBlock({
  type: 'steps',
  propSchema: {},
  component: ({ BlockChildren }): ReactElement => <BlockChildren childAttributes={(_child, index) => ({ 'data-step': String(index) })} />,
});
const tools = toolsWith({ steps: Steps });
const data = {
  blocks: [
    { id: 's', type: 'steps', data: {}, content: ['a', 'b', 'c'] },
    ...['a', 'b', 'c'].map((id) => ({ id, type: 'paragraph', parent: 's', data: { text: id } })),
  ],
};

describe('childAttributes of a React container in the real editor', () => {
  it('follow a new order, its undo and its redo', async () => {
    const live: { editor: Blok | null } = { editor: null };
    const view = render(<BlokEditor tools={tools} data={data} onReady={(editor) => { live.editor = editor; }} />);
    const steps = (): string[] => Array.from(view.container.querySelectorAll('[data-step]'))
      .map((holder) => `${holder.getAttribute('data-blok-id')}${holder.getAttribute('data-step')}`);
    const run = async (change: (editor: Blok) => unknown): Promise<void> => {
      const { editor } = live;

      if (editor === null) {
        throw new Error('no editor');
      }
      await act(async () => {
        await change(editor);
      });
      await settle(50);
    };

    await ready(() => live.editor);
    await settle(50);
    expect(steps()).toEqual(['a0', 'b1', 'c2']);

    await run((editor) => editor.blocks.moveTo('c', { parentId: 's', position: 'start' }));
    expect.soft(steps(), 'move').toEqual(['c0', 'a1', 'b2']);
    await run((editor) => editor.history.undo());
    expect.soft(steps(), 'undo').toEqual(['a0', 'b1', 'c2']);
    await run((editor) => editor.history.redo());
    expect.soft(steps(), 'redo').toEqual(['c0', 'a1', 'b2']);
  });
});
