/** A block's text direction with the real editor, where React draws the block after core stamped it. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { BlokContent, BlokEditor, createReactBlock, useBlok } from '../src';
import type { Blok } from '@/types';
import { ready, settle, toolsWith } from './helpers/real-editor';

vi.setConfig({ testTimeout: 30000 });
afterEach(async () => {
  await settle(20);
  vi.restoreAllMocks();
});

const Note = createReactBlock<{ text: string }>({
  type: 'note',
  propSchema: { text: { default: '' } },
  component: ({ data, commit, readOnly }): ReactElement => (
    <>
      <div contentEditable={!readOnly} suppressContentEditableWarning>{data.text}</div>
      <button type="button" data-testid="swap" onClick={() => commit({ text: data.text === 'Hello' ? 'مرحبا' : 'Hello' })} />
    </>
  ),
});
const tools = toolsWith({ note: Note });

const mount = async (text: string, startReadOnly = false): Promise<{
  dir: () => string | null | undefined;
  update: (next: string) => Promise<void>;
  swap: () => Promise<void>;
  setReadOnly: (state: boolean) => Promise<void>;
}> => {
  const live: { editor: Blok | null } = { editor: null };
  const data = { blocks: [{ id: 'n', type: 'note', data: { text } }] };
  const tree = (readOnly: boolean): ReactElement => (
    <BlokEditor tools={tools} data={data} readOnly={readOnly} onReady={(editor) => { live.editor = editor; }} />
  );
  const view = render(tree(startReadOnly));

  await ready(() => live.editor);
  await settle(50);

  return {
    dir: () => view.container.querySelector('[data-blok-id="n"] [data-blok-element-content]')?.getAttribute('dir'),
    update: async (next) => {
      await act(async () => {
        await live.editor?.blocks.update('n', { text: next });
      });
      await settle(50);
    },
    swap: async () => {
      act(() => view.getByTestId('swap').click());
      await settle(50);
    },
    setReadOnly: async (state) => {
      view.rerender(tree(state));
      await settle(50);
    },
  };
};

describe('text direction of a React block in the real editor', () => {
  it('is set on the first draw', async () => {
    const { dir } = await mount('مرحبا');

    expect(dir()).toBe('rtl');
  });

  it('is set on the first draw in read-only', async () => {
    const { dir } = await mount('مرحبا', true);

    expect(dir()).toBe('rtl');
  });

  it('is set when the content is shown after the editor is ready', async () => {
    const live: { editor: Blok | null } = { editor: null };
    const data = { blocks: [{ id: 'n', type: 'note', data: { text: 'مرحبا' } }] };
    const Host = ({ shown }: { shown: boolean }): ReactElement | null => {
      const editor = useBlok({ tools, data, onReady: (instance) => { live.editor = instance ?? null; } });

      return shown ? <BlokContent editor={editor} /> : null;
    };
    const view = render(<Host shown={false} />);

    await ready(() => live.editor);
    view.rerender(<Host shown />);
    await settle(50);

    expect(view.container.querySelector('[data-blok-id="n"] [data-blok-element-content]')?.getAttribute('dir')).toBe('rtl');
  });

  it('follows a data update both ways', async () => {
    const { dir, update } = await mount('مرحبا');

    await update('Hello');
    expect(dir()).toBe('ltr');
    await update('مرحبا');
    expect(dir()).toBe('rtl');
  });

  it('follows a commit from the block both ways', async () => {
    const { dir, swap } = await mount('مرحبا');

    await swap();
    expect(dir()).toBe('ltr');
    await swap();
    expect(dir()).toBe('rtl');
  });

  it('stays through a read-only switch and back', async () => {
    const { dir, setReadOnly } = await mount('مرحبا');

    await setReadOnly(true);
    expect(dir()).toBe('rtl');
    await setReadOnly(false);
    expect(dir()).toBe('rtl');
  });

  it('leaves the other blocks alone when one block changes', async () => {
    const live: { editor: Blok | null } = { editor: null };
    const data = { blocks: ['a', 'b'].map((id) => ({ id, type: 'note', data: { text: 'مرحبا' } })) };
    const { container } = render(<BlokEditor tools={tools} data={data} onReady={(editor) => { live.editor = editor; }} />);
    const content = (id: string): Element | null => container.querySelector(`[data-blok-id="${id}"] [data-blok-element-content]`);

    await ready(() => live.editor);
    // Would come back if the change of `a` read the text of `b`.
    content('b')?.removeAttribute('dir');
    await act(async () => {
      await live.editor?.blocks.update('a', { text: 'Hello' });
    });
    await settle(50);

    expect(content('a')?.getAttribute('dir')).toBe('ltr');
    expect(content('b')?.getAttribute('dir')).toBeNull();
  });
});
