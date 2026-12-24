/** What the editor shows must follow `data`, whatever the editor saved or showed before. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { type ReactElement } from 'react';
import { BlokEditor, type BlokEditorProps } from '../src';
import type { Blok, OutputData } from '@/types';
import { doc, ready, settle, TOOLS, typeInto } from './helpers/real-editor';

vi.setConfig({ testTimeout: 30000 });
afterEach(async () => {
  await settle(20);
  vi.restoreAllMocks();
});

const copy = (data: OutputData | undefined): OutputData => JSON.parse(JSON.stringify(data)) as OutputData;

const setup = (): {
  live: { editor: Blok | null };
  saves: OutputData[];
  ui: (props: Partial<BlokEditorProps>) => ReactElement;
} => {
  const live: { editor: Blok | null } = { editor: null };
  const saves: OutputData[] = [];

  return {
    live,
    saves,
    ui: (props) => (
      <BlokEditor
        data-testid="editor"
        tools={TOOLS}
        onSave={(output) => { saves.push(output); }}
        onReady={(editor) => { live.editor = editor; }}
        {...props}
      />
    ),
  };
};

describe('controlled data', () => {
  it('goes back to the first document when data flips A, B, A before B is drawn', async () => {
    const { live, ui } = setup();
    const first = doc('AAA');
    const view = render(ui({ data: first }));

    await ready(() => live.editor);
    view.rerender(ui({ data: doc('BBB') }));
    view.rerender(ui({ data: first }));
    await settle(600);

    expect(view.getByTestId('editor').textContent).toContain('AAA');
    expect(view.getByTestId('editor').textContent).not.toContain('BBB');
  });

  it('keeps newer typing when the first defined data is a late echo', async () => {
    const { live, saves, ui } = setup();
    const view = render(ui({}));

    await ready(() => live.editor);
    const editor = view.getByTestId('editor');
    const id = editor.querySelector('[data-blok-id]')?.getAttribute('data-blok-id') ?? '';

    typeInto(editor, 'first', id);
    await settle(900);
    const early = saves.at(-1);

    typeInto(editor, 'first second', id);
    await settle(900);
    expect(JSON.stringify(saves.at(-1))).toContain('first second');

    view.rerender(ui({ data: copy(early) }));
    await settle(600);

    expect(editor.textContent).toContain('first second');
  });

  it('shows a document in a recreated editor that the old editor had saved', async () => {
    const { live, saves, ui } = setup();
    const view = render(ui({ deps: [1], data: doc('seed') }));

    await ready(() => live.editor);
    typeInto(view.getByTestId('editor'), 'typed text');
    await settle(900);
    const saved = copy(saves.at(-1));

    live.editor = null;
    view.rerender(ui({ deps: [2], data: undefined }));
    await ready(() => live.editor);
    expect(view.getByTestId('editor').textContent).not.toContain('typed text');

    view.rerender(ui({ deps: [2], data: saved }));
    await settle(500);

    expect(view.getByTestId('editor').textContent).toContain('typed text');
  });

  it('shows the same document again after a recreate through undefined data', async () => {
    const { live, ui } = setup();
    const view = render(ui({ deps: [1], data: doc('Hello') }));

    await ready(() => live.editor);
    live.editor = null;
    view.rerender(ui({ deps: [2], data: undefined }));
    await ready(() => live.editor);
    view.rerender(ui({ deps: [2], data: doc('Hello') }));
    await settle(500);

    expect(view.getByTestId('editor').textContent).toContain('Hello');
  });
});
