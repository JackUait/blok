/** `<Activity mode="hidden">` runs effect cleanups, so the editor is destroyed and built again on show. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { Activity, type ReactElement } from 'react';
import { BlokEditor, type BlokEditorProps } from '../src';
import type { Blok, OutputData } from '@/types';
import { doc, ready, settle, TOOLS, typeInto } from './helpers/real-editor';

vi.setConfig({ testTimeout: 30000 });
afterEach(async () => {
  await settle(20);
  vi.restoreAllMocks();
});

const setup = (props: Partial<BlokEditorProps> = {}): {
  live: { editor: Blok | null };
  ui: (mode: 'visible' | 'hidden', data?: OutputData) => ReactElement;
} => {
  const live: { editor: Blok | null } = { editor: null };

  return {
    live,
    ui: (mode, data = doc('seed')) => (
      <Activity mode={mode}>
        <BlokEditor data-testid="editor" tools={TOOLS} data={data} {...props} onReady={(editor) => { live.editor = editor; }} />
      </Activity>
    ),
  };
};

describe('hiding the editor in <Activity>', () => {
  it.each([
    ['without onSave', {}],
    ['with an onSave that does not feed data', { onSave: () => undefined }],
  ])('keeps typed text %s', async (_name, props) => {
    const { live, ui } = setup(props);
    const view = render(ui('visible'));

    await ready(() => live.editor);
    typeInto(view.getByTestId('editor'), 'typed');
    await settle(500);
    view.rerender(ui('hidden'));
    await settle(100);
    view.rerender(ui('visible'));
    await settle(500);
    expect(view.getByTestId('editor').textContent).toContain('typed');
  });

  it('takes the same seed in a new object for the same document after the restore', async () => {
    const { live, ui } = setup();
    const view = render(ui('visible'));

    await ready(() => live.editor);
    typeInto(view.getByTestId('editor'), 'typed');
    await settle(500);
    view.rerender(ui('hidden'));
    await settle(100);
    view.rerender(ui('visible'));
    await settle(500);
    view.rerender(ui('visible'));
    await settle(300);
    expect(view.getByTestId('editor').textContent).toContain('typed');
  });

  it('shows the new document when data changed while hidden', async () => {
    const { live, ui } = setup();
    const view = render(ui('visible'));

    await ready(() => live.editor);
    typeInto(view.getByTestId('editor'), 'typed');
    await settle(500);
    view.rerender(ui('hidden'));
    await settle(100);
    view.rerender(ui('hidden', doc('other')));
    await settle(100);
    view.rerender(ui('visible', doc('other')));
    await settle(500);

    expect(view.getByTestId('editor').textContent).toContain('other');
    expect(view.getByTestId('editor').textContent).not.toContain('typed');
  });

  it('shows the new document when one commit hides the editor and changes data', async () => {
    const { live, ui } = setup();
    const view = render(ui('visible'));

    await ready(() => live.editor);
    typeInto(view.getByTestId('editor'), 'typed');
    await settle(500);
    view.rerender(ui('hidden', doc('other')));
    await settle(100);
    view.rerender(ui('visible', doc('other')));
    await settle(500);

    expect(view.getByTestId('editor').textContent).toContain('other');
    expect(view.getByTestId('editor').textContent).not.toContain('typed');
  });

  it('keeps typed text when it is hidden again before the restored editor is ready', async () => {
    const { live, ui } = setup();
    const view = render(ui('visible'));

    const first = await ready(() => live.editor);

    typeInto(view.getByTestId('editor'), 'typed');
    await settle(500);
    view.rerender(ui('hidden'));
    await settle(100);
    view.rerender(ui('visible'));
    view.rerender(ui('hidden'));
    await settle(100);
    // Still the first one: the second editor never became ready.
    expect(live.editor === first).toBe(true);
    view.rerender(ui('visible'));
    await settle(500);

    expect(view.getByTestId('editor').textContent).toContain('typed');
  });
});
