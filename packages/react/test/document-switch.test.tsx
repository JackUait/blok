/** A `deps` change swaps the document: the old editor dies in the same commit the new props land. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { useState, type ReactElement } from 'react';
import { BlokContent, BlokEditor, useBlocks, useBlok, type BlokEditorProps } from '../src';
import type { Blok, OutputData } from '@/types';
import { CrashBoundary, doc, ready, settle, TOOLS, toolsWith, typeInto } from './helpers/real-editor';

vi.setConfig({ testTimeout: 30000 });
afterEach(async () => {
  await settle(20);
  vi.restoreAllMocks();
});

const RESTYLED: Array<[string, Partial<BlokEditorProps>, Partial<BlokEditorProps>]> = [
  ['readOnly', { readOnly: false }, { readOnly: true }],
  ['hideToolbar', { hideToolbar: false }, { hideToolbar: true }],
  ['toolbarPosition', { toolbarPosition: 'left' }, { toolbarPosition: 'right' }],
  ['inlineToolbar', { inlineToolbar: true }, { inlineToolbar: false }],
  ['autofocus', { autofocus: false }, { autofocus: true }],
  ['placeholder', { placeholder: 'a' }, { placeholder: 'b' }],
  ['theme', { theme: 'light' }, { theme: 'dark' }],
  ['contrast', { contrast: 'normal' }, { contrast: 'high' }] as [string, Partial<BlokEditorProps>, Partial<BlokEditorProps>],
  ['width', { width: 'narrow' }, { width: 'full' }],
  ['locale', { locale: 'en' }, { locale: 'ru' }],
  ['style tokens', { style: { tokens: { '--blok-a': '1' } } }, { style: { tokens: { '--blok-a': '2' } } }],
];

describe('switching documents with deps', () => {
  it.each(RESTYLED)('survives a %s change in the same commit', async (_name, before, after) => {
    const live: { editor: Blok | null } = { editor: null };
    const ui = (id: string, props: Partial<BlokEditorProps>): ReactElement => (
      <CrashBoundary>
        <BlokEditor deps={[id]} tools={TOOLS} data={doc(id)} {...props} onReady={(editor) => { live.editor = editor; }} />
      </CrashBoundary>
    );
    const view = render(ui('one', before));
    const first = await ready(() => live.editor);

    view.rerender(ui('two', after));
    expect(view.queryByTestId('crash')).toBeNull();
    // Compared outside `expect`: a failure would print the whole editor.
    await waitFor(() => expect(live.editor === first).toBe(false), { timeout: 10000 });
    await settle(100);

    expect(view.queryByTestId('crash')).toBeNull();
    expect(view.container.textContent).toContain('two');
  });

  it('keeps a useBlocks consumer alive and on the new document', async () => {
    const live: { editor: Blok | null } = { editor: null };
    const Page = ({ id, texts }: { id: string; texts: string[] }): ReactElement => {
      const editor = useBlok({ tools: TOOLS, data: { blocks: texts.flatMap((text, index) => doc(text, `p${index}`).blocks) } }, [id]);
      const blocks = useBlocks(editor);

      live.editor = editor;

      return (
        <>
          <p data-testid="count">{blocks.getBlocksCount()}</p>
          <BlokContent editor={editor} />
        </>
      );
    };
    const view = render(<CrashBoundary><Page id="1" texts={['a']} /></CrashBoundary>);

    await ready(() => live.editor);
    expect(view.getByTestId('count').textContent).toBe('1');

    view.rerender(<CrashBoundary><Page id="2" texts={['b', 'c']} /></CrashBoundary>);
    await settle(500);

    expect(view.queryByTestId('crash')).toBeNull();
    expect(view.getByTestId('count').textContent).toBe('2');
  });

  it('keeps a host alive that reads blocks through an editor held in its own state', async () => {
    const live: { editor: Blok | null } = { editor: null };
    const Page = ({ id }: { id: string }): ReactElement => {
      const [editor, setEditor] = useState<Blok | null>(null);
      const blocks = useBlocks(editor);

      live.editor = editor;

      return (
        <>
          <p data-testid="count">{blocks.getBlocksCount()}</p>
          <BlokEditor deps={[id]} tools={TOOLS} data={doc(id)} onReady={setEditor} />
        </>
      );
    };
    const view = render(<CrashBoundary><Page id="one" /></CrashBoundary>);
    const first = await ready(() => live.editor);

    view.rerender(<CrashBoundary><Page id="two" /></CrashBoundary>);
    // The held editor is dead here, and any host render reads it again.
    view.rerender(<CrashBoundary><Page id="two" /></CrashBoundary>);
    await settle(500);

    expect(view.queryByTestId('crash')).toBeNull();
    expect(live.editor).not.toBe(first);
    expect(view.getByTestId('count').textContent).toBe('1');
  });

  it('keeps a host alive that listens with onBlocksRendered and onBlockRendered', async () => {
    const live: { editor: Blok | null } = { editor: null };
    const ui = (id: string): ReactElement => (
      <CrashBoundary>
        <BlokEditor deps={[id]} tools={TOOLS} data={doc(id)} onBlocksRendered={() => undefined} onBlockRendered={() => undefined} onReady={(editor) => { live.editor = editor; }} />
      </CrashBoundary>
    );
    const view = render(ui('one'));

    await ready(() => live.editor);
    view.rerender(ui('two'));
    await settle(500);

    expect(view.queryByTestId('crash')).toBeNull();
    expect(view.container.textContent).toContain('two');
  });

  it('sends the last edit of the old document to the onSave it was typed under', async () => {
    const live: { editor: Blok | null } = { editor: null };
    const saves: Array<{ to: string; body: string }> = [];
    const ui = (id: string): ReactElement => (
      <BlokEditor
        data-testid="editor"
        deps={[id]}
        tools={TOOLS}
        data={doc(`${id} body`)}
        onSave={(output) => { saves.push({ to: id, body: JSON.stringify(output.blocks) }); }}
        onReady={(editor) => { live.editor = editor; }}
      />
    );
    const view = render(ui('docA'));

    await ready(() => live.editor);
    typeInto(view.getByTestId('editor'), 'docA edited');
    await settle(50);
    view.rerender(ui('docB'));
    await settle(900);

    expect(saves).toHaveLength(1);
    expect(saves[0].body).toContain('docA edited');
    expect(saves[0].to).toBe('docA');
  });

  it('still saves the last edit when the next document has no onSave', async () => {
    const live: { editor: Blok | null } = { editor: null };
    const onSave = vi.fn();
    const ui = (id: string, save: ((output: OutputData) => void) | undefined): ReactElement => (
      <BlokEditor data-testid="editor" deps={[id]} tools={TOOLS} data={doc(id)} onSave={save} onReady={(editor) => { live.editor = editor; }} />
    );
    const view = render(ui('docA', onSave));

    await ready(() => live.editor);
    typeInto(view.getByTestId('editor'), 'docA edited');
    await settle(50);
    view.rerender(ui('docB', undefined));
    await settle(500);

    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('shows text typed just before the switch once the host hands it back', async () => {
    const host: { bump: () => void; data: OutputData; editor: Blok | null } = { bump: () => undefined, data: doc('old'), editor: null };
    const Page = (): ReactElement => {
      const [data, setData] = useState(host.data);
      const [key, setKey] = useState(1);

      host.bump = () => setKey(2);
      host.data = data;

      return <BlokEditor data-testid="editor" tools={toolsWith()} data={data} onSave={setData} deps={[key]} onReady={(editor) => { host.editor = editor; }} />;
    };
    const view = render(<Page />);

    await ready(() => host.editor);
    typeInto(view.getByTestId('editor'), 'old new');
    await settle(20);
    act(() => host.bump());
    await settle(1200);

    expect(JSON.stringify(host.data)).toContain('old new');
    expect(view.getByTestId('editor').textContent).toContain('old new');
  });

  it('keeps the next document on screen when one setter holds every document', async () => {
    const host: { open: () => void; data: OutputData; editor: Blok | null } = { open: () => undefined, data: doc('docA'), editor: null };
    const received: string[] = [];
    const Page = (): ReactElement => {
      const [data, setData] = useState(host.data);
      const [id, setId] = useState('A');

      host.data = data;
      host.open = () => {
        setId('B');
        setData(doc('docB'));
      };

      return (
        <BlokEditor
          data-testid="editor"
          tools={TOOLS}
          data={data}
          deps={[id]}
          onSave={(output) => {
            received.push(JSON.stringify(output.blocks));
            setData(output);
          }}
          onReady={(editor) => { host.editor = editor; }}
        />
      );
    };
    const view = render(<Page />);

    await ready(() => host.editor);
    typeInto(view.getByTestId('editor'), 'docA edited');
    await settle(20);
    act(() => host.open());
    await settle(1200);

    // The edit still reaches the host; only the screen must not go back to document A.
    expect(received.join()).toContain('docA edited');
    expect(view.getByTestId('editor').textContent).toContain('docB');

    typeInto(view.getByTestId('editor'), 'docB edited');
    await settle(900);

    expect(JSON.stringify(host.data)).toContain('docB edited');
    expect(view.getByTestId('editor').textContent).toContain('docB edited');
  });

  it('draws the old document in the new editor when the host asks for it later', async () => {
    const host: { set: (data: OutputData) => void; open: () => void; editor: Blok | null } = { set: () => undefined, open: () => undefined, editor: null };
    const saves: OutputData[] = [];
    const Page = (): ReactElement => {
      const [data, setData] = useState(doc('docA'));
      const [id, setId] = useState('A');

      host.set = setData;
      host.open = () => {
        setId('B');
        setData(doc('docB'));
      };

      return (
        <BlokEditor
          data-testid="editor"
          tools={TOOLS}
          data={data}
          deps={[id]}
          onSave={(output) => {
            saves.push(output);
            setData(output);
          }}
          onReady={(editor) => { host.editor = editor; }}
        />
      );
    };
    const view = render(<Page />);

    await ready(() => host.editor);
    typeInto(view.getByTestId('editor'), 'docA edited');
    await settle(20);
    act(() => host.open());
    await settle(1200);
    typeInto(view.getByTestId('editor'), 'docB edited');
    await settle(900);
    act(() => host.set(saves[0]));
    await settle(500);

    expect(view.getByTestId('editor').textContent).toContain('docA edited');
  });
});
