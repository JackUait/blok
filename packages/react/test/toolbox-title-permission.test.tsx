import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { type ReactElement } from 'react';
import { BlokEditor, createReactBlock } from '../src';
import type { Blok } from '@/types';
import { doc, ready, settle, toolsWith } from './helpers/real-editor';

vi.setConfig({ testTimeout: 30000 });
afterEach(async () => {
  await settle(20);
});

describe('a React element toolbox title gated by toolbox: false', () => {
  it.each([
    ['taken away and given back', [false, true, false]],
    ['given after the editor started without it', [true, false]],
  ])('is there again when %s', async (_name, steps) => {
    const live: { editor: Blok | null } = { editor: null };
    const Block = createReactBlock({
      type: 'c',
      toolbox: { icon: '<svg></svg>', title: <em>Live title</em>, titleKey: 'c' },
      propSchema: {},
      component: () => <b />,
    });
    const ui = (hidden: boolean): ReactElement => (
      <BlokEditor tools={toolsWith({ c: { class: Block, ...(hidden ? { toolbox: false } : {}) } })} data={doc('x')} onReady={(editor) => { live.editor = editor; }} />
    );
    const view = render(ui(steps[0]));
    const editor = await ready(() => live.editor);

    for (const hidden of steps.slice(1)) {
      view.rerender(ui(hidden));
      await settle(50);
    }
    const tools = editor.tools.getBlockTools() as unknown as Array<{ name: string; toolbox?: Array<{ titleEl?: HTMLElement }> }>;

    expect(tools.find((tool) => tool.name === 'c')?.toolbox?.[0]?.titleEl?.textContent).toBe('Live title');
  });
});
