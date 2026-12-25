/** A slow last save lands after the host moved to the next document. `recreateKey` names the old one. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { StrictMode, type ReactElement } from 'react';
import { BlokContent, BlokEditor, useBlok, type BlokEditorProps, type SavedWithKey, type UseBlokConfig } from '../src';
import type { Blok, OutputData } from '@/types';
import { Paragraph } from '../../../src/tools/paragraph';
import { doc, ready, settle, typeInto } from './helpers/real-editor';

const SAVE_MS = 60;

const saveStarted = vi.fn();

/** Reads the text at once and answers late, like a block that uploads on save. */
class SlowParagraph extends Paragraph {
  public save(element: HTMLDivElement): ReturnType<Paragraph['save']> {
    saveStarted(element.textContent);
    const data = super.save(element);
    const late = new Promise((resolve) => {
      setTimeout(() => resolve(data), SAVE_MS);
    });

    // Core awaits save(); only the Paragraph signature is synchronous.
    return late as unknown as ReturnType<Paragraph['save']>;
  }
}

const TOOLS: UseBlokConfig['tools'] = { paragraph: { class: SlowParagraph } };

interface Landed {
  to: unknown;
  recreateKey: unknown;
}

/** The document the page is on. Handlers look it up when they run. */
const host: { id: string; editor: Blok | null; landed: Landed[] } = { id: 'docA', editor: null, landed: [] };

const isEdited = (data: OutputData): boolean => JSON.stringify(data).includes('docA edited');

/** Notes where a save of the edited document A lands. */
const note = (to: unknown, ...args: [SavedWithKey]): void => {
  const [{ data, ...rest }] = args;

  expect(args).toHaveLength(1);
  if (isEdited(data)) {
    host.landed.push({ to, ...rest });
  }
};

const editorFor = (id: string, props: Partial<BlokEditorProps> & { key?: string }): ReactElement => {
  const { key, ...rest } = props;

  return (
    <BlokEditor
      key={key}
      data-testid="editor"
      tools={TOOLS}
      data={doc(id)}
      onReady={(editor) => { host.editor = editor; }}
      {...rest}
    />
  );
};

/** Edits document A, opens B while the save is pending, and waits for the late save. */
const editThenOpenB = async (ui: (id: string) => ReactElement): Promise<void> => {
  const view = render(ui('docA'));
  const first = await ready(() => host.editor);

  typeInto(view.getByTestId('editor'), 'docA edited');
  await settle(20);
  host.id = 'docB';
  view.rerender(ui('docB'));
  await waitFor(() => expect(host.editor === first).toBe(false), { timeout: 10000 });
  await waitFor(() => expect(host.landed).toHaveLength(1), { timeout: 5000 });
};

vi.setConfig({ testTimeout: 30000 });

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(host, { id: 'docA', editor: null, landed: [] });
});

afterEach(async () => {
  await settle(20);
  vi.restoreAllMocks();
});

describe('a slow last save of the old document', () => {
  it('names the old deps to a handler that reads the current id', async () => {
    await editThenOpenB((id) => editorFor(id, { deps: [id], onSaveWithKey: (...args) => note(host.id, ...args) }));

    // The late lookup is what loses data; the key is what a host can use instead.
    expect(host.landed).toEqual([{ to: 'docB', recreateKey: ['docA'] }]);
  });

  it('names the old deps when `key` changes as well', async () => {
    await editThenOpenB((id) => editorFor(id, { key: id, deps: [id], onSaveWithKey: (...args) => note(host.id, ...args) }));

    expect(host.landed).toEqual([{ to: 'docB', recreateKey: ['docA'] }]);
  });

  it('names the old deps from useBlok', async () => {
    const Page = ({ id }: { id: string }): ReactElement => {
      const editor = useBlok({
        tools: TOOLS,
        data: doc(id),
        onReady: () => undefined,
        onSaveWithKey: (...args) => note(host.id, ...args),
      }, [id, 1]);

      host.editor = editor;

      return <BlokContent data-testid="editor" editor={editor} />;
    };

    await editThenOpenB((id) => <Page id={id} />);

    expect(host.landed).toEqual([{ to: 'docB', recreateKey: ['docA', 1] }]);
  });

  it('arrives after unmount', async () => {
    const view = render(editorFor('docA', { deps: ['docA'], onSaveWithKey: (...args) => note(host.id, ...args) }));

    await ready(() => host.editor);
    typeInto(view.getByTestId('editor'), 'docA edited');
    await settle(20);
    host.id = 'gone';
    view.unmount();
    await waitFor(() => expect(host.landed).toHaveLength(1), { timeout: 5000 });

    expect(host.landed).toEqual([{ to: 'gone', recreateKey: ['docA'] }]);
  });

  it.each([
    ['key', (id: string) => ({ key: id })],
    ['deps', (id: string) => ({ deps: [id] })],
  ])('reaches the old document through an inline onSave with %s', async (_name, identity) => {
    const landed: string[] = [];

    await editThenOpenB((id) => editorFor(id, {
      ...identity(id),
      onSave: (data) => {
        if (isEdited(data)) {
          landed.push(id);
          host.landed.push({ to: id, recreateKey: undefined });
        }
      },
    }));

    expect(landed).toEqual(['docA']);
  });
});

describe('an ordinary save', () => {
  it.each([
    ['the deps', ['docA'], ['docA']],
    ['undefined without deps', undefined, undefined],
  ])('has %s as its key', async (_name, deps, recreateKey) => {
    const view = render(<StrictMode>{editorFor('docA', { deps, onSaveWithKey: (...args) => note('docA', ...args) })}</StrictMode>);

    await ready(() => host.editor);
    typeInto(view.getByTestId('editor'), 'docA edited');
    await waitFor(() => expect(host.landed).toHaveLength(1), { timeout: 5000 });

    expect(host.landed).toEqual([{ to: 'docA', recreateKey }]);
  });

  it('calls onSave with exactly (data, api), then onSaveWithKey', async () => {
    const calls: Array<[string, unknown[]]> = [];
    const view = render(editorFor('docA', {
      deps: ['docA'],
      onSaveWithKey: (...args) => { calls.push(['onSaveWithKey', args]); },
      onSave: (...args) => { calls.push(['onSave', args]); },
    }));

    await ready(() => host.editor);
    typeInto(view.getByTestId('editor'), 'docA edited');
    await waitFor(() => expect(calls).toHaveLength(2), { timeout: 5000 });

    const [[first, saveArgs], [second, keyArgs]] = calls;

    expect([first, second]).toEqual(['onSave', 'onSaveWithKey']);
    // Compared outside `expect`: a failure would print the whole API.
    expect(saveArgs.length).toBe(2);
    expect(typeof (saveArgs[1] as Blok).blocks.insert).toBe('function');
    expect(keyArgs).toEqual([{ data: saveArgs[0], recreateKey: ['docA'] }]);
  });

  it('serializes nothing without a save handler, and starts and stops with onSaveWithKey', async () => {
    // An edit alone reads the edited block. Only a whole document save reads the other one.
    const data: OutputData = { blocks: [...doc('docA').blocks, ...doc('other', 'p2').blocks] };
    const view = render(editorFor('docA', { data }));
    const edit = async (text: string): Promise<void> => {
      typeInto(view.getByTestId('editor'), text);
      await settle(900);
    };

    const first = await ready(() => host.editor);

    saveStarted.mockClear();
    await edit('docA edited 1');
    expect(saveStarted).not.toHaveBeenCalledWith('other');

    view.rerender(editorFor('docA', { data, onSaveWithKey: (...args) => note('docA', ...args) }));
    await edit('docA edited 2');
    expect(saveStarted).toHaveBeenCalledWith('other');
    expect(host.landed).toEqual([{ to: 'docA', recreateKey: undefined }]);

    view.rerender(editorFor('docA', { data }));
    await settle(100);
    saveStarted.mockClear();
    await edit('docA edited 3');
    expect(saveStarted).not.toHaveBeenCalledWith('other');
    expect(host.landed).toHaveLength(1);
    expect(host.editor === first).toBe(true);
  });
});
