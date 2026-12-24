import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { useEffect, type ReactElement, type ReactNode } from 'react';
import { BlokContent, BlokEditor, createReactBlock, useBlocks, useBlok } from '../src';
import type { Blok } from '@/types';
import { blockDoc, doc, ready, settle, TOOLS, toolsWith } from './helpers/real-editor';

vi.setConfig({ testTimeout: 30000 });
afterEach(async () => {
  await settle(20);
  vi.restoreAllMocks();
});

describe('a React block that threw', () => {
  it('draws again once its data is fixed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const live: { editor: Blok | null } = { editor: null };
    const Block = createReactBlock<{ n: number }>({
      type: 'c',
      propSchema: { n: { default: 0 } },
      component: ({ data }) => {
        if (data.n === 1) {
          throw new Error('bad data');
        }

        return <b data-testid="c">{data.n}</b>;
      },
    });
    const view = render(<BlokEditor tools={toolsWith({ c: Block })} data={blockDoc('c', { n: 0 })} onReady={(editor) => { live.editor = editor; }} />);
    const editor = await ready(() => live.editor);

    await act(async () => { await editor.blocks.update('c1', { n: 1 }); });
    await settle(50);
    expect(view.queryByTestId('c')).toBeNull();

    await act(async () => { await editor.blocks.update('c1', { n: 2 }); });
    await settle(50);
    expect(view.queryByTestId('c')?.textContent).toBe('2');
  });
});

describe('readOnly with a React block on the page', () => {
  it('logs no React error when the prop flips', async () => {
    const live: { editor: Blok | null } = { editor: null };
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Block = createReactBlock({ type: 'c', propSchema: {}, component: ({ readOnly }) => <b data-testid="c">{String(readOnly)}</b> });
    const ui = (readOnly: boolean): ReactElement => (
      <BlokEditor readOnly={readOnly} tools={toolsWith({ c: Block })} data={blockDoc('c')} onReady={(editor) => { live.editor = editor; }} />
    );
    const view = render(ui(false));

    await ready(() => live.editor);
    errors.mockClear();
    view.rerender(ui(true));
    await settle(200);

    expect(view.getByTestId('c').textContent).toBe('true');
    expect(errors.mock.calls.map((call) => String(call[0]))).toEqual([]);
  });

  it('updates the DOM inside a readOnly.set the host calls itself', async () => {
    const live: { editor: Blok | null } = { editor: null };
    const Block = createReactBlock({ type: 'c', propSchema: {}, component: ({ readOnly }) => <b data-testid="c">{String(readOnly)}</b> });
    const view = render(<BlokEditor tools={toolsWith({ c: Block })} data={blockDoc('c')} onReady={(editor) => { live.editor = editor; }} />);
    const editor = await ready(() => live.editor);

    await editor.readOnly.set(true);

    expect(view.getByTestId('c').textContent).toBe('true');
  });
});

describe('useBlocks during its first commit', () => {
  it('sees a block that a child inserts from its mount effect', async () => {
    const live: { editor: Blok | null } = { editor: null };
    const Seeder = ({ editor }: { editor: Blok }): ReactNode => {
      useEffect(() => {
        editor.blocks.insert('paragraph', { text: 'seed' });
      }, [editor]);

      return null;
    };
    const Panel = ({ editor }: { editor: Blok }): ReactElement => {
      const blocks = useBlocks(editor);

      return <><p data-testid="count">{blocks.getChildren(null).length}</p><Seeder editor={editor} /></>;
    };
    const App = (): ReactElement => {
      const editor = useBlok({ tools: TOOLS, data: doc('a') });

      live.editor = editor;

      return <><BlokContent editor={editor} />{editor === null ? null : <Panel editor={editor} />}</>;
    };
    const view = render(<App />);

    await ready(() => live.editor);

    expect(view.getByTestId('count').textContent).toBe('2');
  });

  it('adds no render when nothing changed before it subscribed', async () => {
    const live: { editor: Blok | null } = { editor: null };
    const draws = { count: 0 };
    const Panel = ({ editor }: { editor: Blok }): ReactElement => {
      useBlocks(editor);
      draws.count += 1;

      return <p />;
    };
    const App = ({ open }: { open: boolean }): ReactElement => {
      const editor = useBlok({ tools: TOOLS, data: doc('a') });

      live.editor = editor;

      return <><BlokContent editor={editor} />{editor === null || !open ? null : <Panel editor={editor} />}</>;
    };
    const view = render(<App open={false} />);

    await ready(() => live.editor);
    view.rerender(<App open />);
    await settle(50);

    expect(draws.count).toBe(1);
  });
});
