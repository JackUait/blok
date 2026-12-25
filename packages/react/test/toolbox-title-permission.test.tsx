import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { type ReactElement } from 'react';
import { BlokEditor, createReactBlock } from '../src';
import type { Blok } from '@/types';
import { Paragraph } from '../../../src/tools/paragraph';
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

describe('a tools entry kept outside render', () => {
  const editors: { live: Blok | null } = { live: null };
  const ui = (entry: Record<string, unknown>): ReactElement => (
    <BlokEditor tools={toolsWith({ x: entry })} data={doc('x')} onReady={(editor) => { editors.live = editor; }} />
  );

  it.each([
    ['a plain entry', (entry: Record<string, unknown>) => entry],
    ['a frozen entry', (entry: Record<string, unknown>) => Object.freeze(entry)],
  ])('hides and shows the tool and never changes %s', async (_name, seal) => {
    class Goods extends Paragraph {
      public static get toolbox(): { icon: string; title: string } {
        return { icon: '<svg></svg>', title: 'Goods' };
      }
    }
    // No options: there is no function to wrap here.
    const entry = seal({ class: Goods });

    editors.live = null;
    const view = render(ui(entry));
    const editor = await ready(() => editors.live);
    const title = (): string | undefined => editor.tools.getBlockTools().find((tool) => tool.name === 'x')?.toolbox?.[0]?.title;

    expect(title()).toBe('Goods');
    view.rerender(ui({ ...entry, toolbox: false }));
    await settle(50);
    expect(title()).toBeUndefined();
    expect(Object.keys(entry)).toEqual(['class']);

    view.rerender(ui(entry));
    await settle(50);
    expect(title()).toBe('Goods');
    expect(Object.keys(entry)).toEqual(['class']);
    expect(editors.live === editor).toBe(true);
  });
});
