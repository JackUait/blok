import { BlokEditor, BlokView } from '@bloklabs/solid';
import { createMemo, createSignal } from 'solid-js';
import { asked, setNoteName } from './note-state';
import { NoteTool } from './note-tool';

const renderers = { note: (data, { sanitizeInline }) => `<p>view of ${sanitizeInline(String(data.text))}</p>` };

export const Features = (props) => {
  const [editor, setEditor] = createSignal();
  const [doc, setDoc] = createSignal({
    blocks: [
      { id: 'note1', type: 'note', data: { text: 'note one' } },
      { id: 'text1', type: 'paragraph', data: { text: 'body one' } },
    ],
  });
  const [step, setStep] = createSignal(1);
  const [hideNote, setHideNote] = createSignal(false);
  const [locale, setLocale] = createSignal('en');
  const [readyCount, setReadyCount] = createSignal(0);

  const tools = createMemo(() => {
    const now = step();

    return {
      ...props.tools,
      note: {
        class: NoteTool,
        config: { label: `label ${now}`, pick: () => `picked ${now}` },
        ...(hideNote() ? { toolbox: false } : {}),
      },
    };
  });

  return (
    <>
      <button data-blok-testid="next-step" onClick={() => setStep((now) => now + 1)}>Next step</button>
      <button data-blok-testid="rename" onClick={() => setNoteName('Solid Notiz')}>Rename</button>
      <button data-blok-testid="toggle-note" onClick={() => setHideNote((hidden) => !hidden)}>Toggle note</button>
      <button data-blok-testid="german" onClick={() => setLocale('de')}>German</button>
      <button data-blok-testid="switch-read-only" onClick={() => editor()?.setReadOnly()}>Switch read-only</button>
      <button data-blok-testid="clear" onClick={() => editor()?.clear()}>Clear</button>
      <output data-blok-testid="ready-count">{readyCount()}</output>
      <output data-blok-testid="asked">{asked().join(' ')}</output>
      <BlokEditor
        ref={setEditor}
        data={doc()}
        onSave={setDoc}
        tools={tools()}
        locale={locale()}
        data-blok-testid="editor-container"
        onReady={(blok) => {
          setReadyCount((count) => count + 1);
          props.onEditor(blok);
        }}
      />
      <BlokView data={doc()} data-blok-testid="view" renderers={renderers} />
    </>
  );
};
