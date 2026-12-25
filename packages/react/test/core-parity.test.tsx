/** What core does by itself with a real editor, and a React block must follow. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { useEffect, type ReactElement } from 'react';
import { BlokEditor, createReactBlock } from '../src';
import type { Blok, OutputData } from '@/types';
import { blockDoc, doc, ready, settle, toolsWith } from './helpers/real-editor';

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(async () => {
  await settle(20);
  vi.restoreAllMocks();
});

const mount = async (ui: (step: number) => { tools: Record<string, unknown>; data: OutputData }): Promise<{
  view: ReturnType<typeof render>;
  editor: Blok;
  show: (step: number) => Promise<void>;
}> => {
  const live: { editor: Blok | null } = { editor: null };
  const tree = (step: number): ReactElement => {
    const { tools, data } = ui(step);

    return <BlokEditor tools={toolsWith(tools)} data={data} onReady={(editor) => { live.editor = editor; }} />;
  };
  const view = render(tree(1));

  return {
    view,
    editor: await ready(() => live.editor),
    show: async (step) => {
      view.rerender(tree(step));
      await settle(50);
    },
  };
};

describe('tool options written beside class', () => {
  it('reach the component at mount and when they change, and win over config', async () => {
    const clicked = vi.fn();
    const Block = createReactBlock<Record<string, never>, { max: number; min: number; label: () => string }>({
      type: 'c',
      propSchema: {},
      component: ({ config }) => <b data-testid="c" onClick={() => { clicked(config.label?.()); }}>{`${config.min}-${config.max}`}</b>,
    });
    const data = blockDoc('c');
    const { view, show } = await mount((step) => ({
      tools: { c: { class: Block, config: { min: 1, max: 0 }, max: step * 5, label: () => `label ${step}` } },
      data,
    }));

    expect(view.getByTestId('c').textContent).toBe('1-5');
    await show(2);
    expect(view.getByTestId('c').textContent).toBe('1-10');
    act(() => view.getByTestId('c').click());
    expect(clicked.mock.calls).toEqual([['label 2']]);
  });

  it('hand core a function that stays live', async () => {
    const seen: Array<() => string> = [];

    class Plain {
      constructor({ config }: { config: { label: () => string } }) {
        seen.push(config.label);
      }

      public render(): HTMLElement {
        return document.createElement('div');
      }

      public save(): Record<string, never> {
        return {};
      }
    }
    const data = blockDoc('plain');
    const { show } = await mount((step) => ({ tools: { plain: { class: Plain, label: () => `label ${step}` } }, data }));

    await show(2);

    expect(seen[0]?.()).toBe('label 2');
  });
});

describe('childAttributes', () => {
  it('follow an insert, its undo, a delete and its undo', async () => {
    const Steps = createReactBlock({
      type: 'steps',
      propSchema: {},
      component: ({ BlockChildren }): ReactElement => <BlockChildren childAttributes={(_child, index) => ({ 'data-step': String(index) })} />,
    });
    const data = {
      blocks: [
        { id: 's', type: 'steps', data: {}, content: ['a', 'b'] },
        ...['a', 'b'].map((id) => ({ id, type: 'paragraph', parent: 's', data: { text: id } })),
      ],
    };
    const { view, editor } = await mount(() => ({ tools: { steps: Steps }, data }));
    const numbers = (): Array<string | null> => Array.from(view.container.querySelectorAll('[data-blok-nested-blocks] > *'))
      .map((holder) => holder.getAttribute('data-step'));
    const run = async (change: () => unknown): Promise<void> => {
      await act(async () => {
        await change();
      });
      await settle(50);
    };

    await settle(50);
    expect(numbers()).toEqual(['0', '1']);
    await run(() => editor.blocks.insertInsideParent('s', 1));
    expect.soft(numbers(), 'insert').toEqual(['0', '1', '2']);
    await run(() => editor.history.undo());
    expect.soft(numbers(), 'undo insert').toEqual(['0', '1']);
    await run(() => editor.blocks.delete(editor.blocks.getBlockIndex('a')));
    expect.soft(numbers(), 'delete').toEqual(['0']);
    await run(() => editor.history.undo());
    expect.soft(numbers(), 'undo delete').toEqual(['0', '1']);
  });
});

describe('composeBlockData', () => {
  it('leaves no component behind and reports no removal', async () => {
    const mounted = vi.fn();
    const onRemoved = vi.fn();
    const Drawn = (): null => {
      useEffect(() => {
        mounted();
      }, []);

      return null;
    };
    const Block = createReactBlock({ type: 'c', propSchema: { note: { default: 'n' } }, component: Drawn, onRemoved });
    const data = doc('x');
    const { editor } = await mount(() => ({ tools: { c: Block }, data }));
    const composed: unknown[] = [];

    await act(async () => {
      composed.push(await editor.blocks.composeBlockData('c'));
    });
    await settle(50);

    expect(composed).toEqual([{ note: 'n' }]);
    expect(mounted).not.toHaveBeenCalled();
    expect(onRemoved).not.toHaveBeenCalled();
  });
});

describe('a toolbox setting without a title', () => {
  type Entry = { titleEl?: HTMLElement; title?: string; icon?: string };
  const entriesOf = (editor: Blok): Entry[] | undefined =>
    (editor.tools.getBlockTools() as unknown as Array<{ name: string; toolbox?: Entry[] }>).find((tool) => tool.name === 'c')?.toolbox;
  const Single = createReactBlock({
    type: 'c',
    toolbox: { icon: '<svg id="own"></svg>', title: <em>Live title</em> },
    propSchema: {},
    component: () => <b />,
  });
  const data = doc('x');

  it('keeps the element title of the block, at mount and later', async () => {
    const { editor, show } = await mount((step) => ({ tools: { c: { class: Single, toolbox: { icon: `<svg id="${step}"></svg>` } } }, data }));

    expect(entriesOf(editor)?.[0]?.titleEl?.textContent).toBe('Live title');
    await show(2);
    expect(entriesOf(editor)?.[0]).toMatchObject({ icon: '<svg id="2"></svg>' });
    expect(entriesOf(editor)?.[0]?.titleEl?.textContent).toBe('Live title');
  });

  it('gives way to a title of its own', async () => {
    const { editor } = await mount(() => ({ tools: { c: { class: Single, toolbox: { title: 'Mine' } } }, data }));

    expect(entriesOf(editor)?.[0]).toMatchObject({ title: 'Mine', icon: '<svg id="own"></svg>' });
    expect(entriesOf(editor)?.[0]?.titleEl).toBeUndefined();
  });

  it('keeps each element title of a list of entries', async () => {
    const Many = createReactBlock({
      type: 'c',
      toolbox: [{ icon: '<svg></svg>', title: <em>One</em> }, { icon: '<svg></svg>', title: <em>Two</em> }],
      propSchema: {},
      component: () => <b />,
    });
    const { editor } = await mount(() => ({
      tools: { c: { class: Many, toolbox: [{ icon: '<svg id="1"></svg>' }, { title: 'Mine' }] } },
      data,
    }));

    expect(entriesOf(editor)?.map(({ title, titleEl }) => titleEl?.textContent ?? title)).toEqual(['One', 'Mine']);
  });
});
