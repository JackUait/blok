import { BlokEditor } from '@bloklabs/solid';
import { createSignal, Show } from 'solid-js';
import { createDocs } from './major';

const page = (id, text) => ({ blocks: [{ id, type: 'paragraph', data: { text } }] });

/** Two documents. `keyed` gives each an editor of its own, else `recreateKey` replaces one editor. */
export const Documents = (props) => {
  const [docs, putDoc] = createDocs({ a: page('a1', 'Document A'), b: page('b1', 'Document B') });
  const [id, setId] = createSignal('a');
  const [status, setStatus] = createSignal('loading');

  const open = (next) => {
    setStatus('loading');
    setId(next);
  };
  const ready = (editor) => {
    setStatus(`ready ${id()}`);
    props.onEditor(editor);
  };

  return (
    <>
      <div data-blok-testid="status">{status()}</div>
      <button data-blok-testid="open-a" onClick={() => open('a')}>Open A</button>
      <button data-blok-testid="open-b" onClick={() => open('b')}>Open B</button>
      <Show
        when={props.keyed}
        fallback={
          <BlokEditor
            recreateKey={id()}
            data={docs[id()]}
            onSave={(doc, _api, { recreateKey }) => putDoc(recreateKey, doc)}
            tools={props.tools}
            data-blok-testid="editor-container"
            onReady={ready}
          />
        }
      >
        <Show when={id()} keyed>
          {(docId) => (
            <BlokEditor
              data={docs[docId]}
              onSave={(doc) => putDoc(docId, doc)}
              tools={props.tools}
              data-blok-testid="editor-container"
              onReady={ready}
            />
          )}
        </Show>
      </Show>
      <pre data-blok-testid="bound-a">{JSON.stringify(docs.a)}</pre>
      <pre data-blok-testid="bound-b">{JSON.stringify(docs.b)}</pre>
    </>
  );
};
