import { BlokEditor, BlokTitle } from '@bloklabs/solid';
import { createMemo, createSignal, Show } from 'solid-js';
import { providerOf } from './major';
import { CounterTool, FieldTool, HighlightTool, PanelTool, TeamContext, TextColorTool, UnderlineTool } from './tools';

const page = (id, text) => ({ blocks: [{ id, type: 'paragraph', data: { text } }] });

const customBlocks = {
  blocks: [
    { id: 'text1', type: 'paragraph', data: { text: 'Mark this' } },
    { id: 'counter1', type: 'counter', data: { count: 3 } },
    { id: 'panel1', type: 'panel', data: { name: 'steps' }, content: ['inner1'] },
    { id: 'inner1', type: 'paragraph', data: { text: 'First step' }, parent: 'panel1' },
    { id: 'field1', type: 'field', data: { text: 'field' } },
  ],
};

const Team = providerOf(TeamContext);

export const App = (props) => {
  const [editor, setEditor] = createSignal();
  const [doc, setDoc] = createSignal(props.withBlocks ? customBlocks : page('block1', 'Hello from Solid'));
  const [status, setStatus] = createSignal('loading');
  const [output, setOutput] = createSignal('');
  const [titleLog, setTitleLog] = createSignal('');
  const [readOnly, setReadOnly] = createSignal(false);
  const [theme, setTheme] = createSignal('light');
  const [width, setWidth] = createSignal('full');
  const [showTitle, setShowTitle] = createSignal(true);
  const [showEditor, setShowEditor] = createSignal(true);

  const tools = createMemo(() => ({
    ...props.tools,
    counter: CounterTool,
    panel: PanelTool,
    field: FieldTool,
    highlight: HighlightTool,
    e2eUnderline: UnderlineTool,
    textColor: TextColorTool,
  }));

  const save = async () => {
    setOutput(JSON.stringify(await editor()?.save(), null, 2));
  };

  return (
    <Team value="Docs team">
      <div data-blok-testid="status">{status()}</div>
      <button data-blok-testid="save" onClick={save}>Save</button>
      <button data-blok-testid="toggle-readonly" onClick={() => setReadOnly((on) => !on)}>Toggle Read Only</button>
      <button data-blok-testid="toggle-theme" onClick={() => setTheme((now) => (now === 'light' ? 'dark' : 'light'))}>Toggle Theme</button>
      <button data-blok-testid="toggle-width" onClick={() => setWidth((now) => (now === 'full' ? 'narrow' : 'full'))}>Toggle Width</button>
      <button data-blok-testid="open-second" onClick={() => setDoc(page('block2', 'Second document'))}>Open Second</button>
      <button data-blok-testid="toggle-editor" onClick={() => setShowEditor((on) => !on)}>Toggle Editor</button>
      <Show when={props.withTitle}>
        <button data-blok-testid="toggle-title" onClick={() => setShowTitle((on) => !on)}>Toggle Title</button>
        <div data-blok-testid="title-log">{titleLog()}</div>
        <div data-blok-testid="title-area">
          <Show when={showTitle()}>
            <BlokTitle editor={editor()?.instance() ?? null} data-blok-testid="title-host" />
          </Show>
          <div data-blok-testid="title-meta">Owner: E2E · Updated today</div>
        </div>
      </Show>
      <Show when={showEditor()}>
        <BlokEditor
          ref={setEditor}
          data={doc()}
          onSave={setDoc}
          tools={tools()}
          pageTitle={props.withTitle ? { onChange: setTitleLog } : undefined}
          readOnly={readOnly()}
          theme={theme()}
          width={width()}
          id="editor-container"
          data-blok-testid="editor-container"
          onReady={(blok) => {
            setStatus('ready');
            props.onEditor(blok);
          }}
        />
      </Show>
      <pre data-blok-testid="bound">{JSON.stringify(doc())}</pre>
      <pre data-blok-testid="output" id="output">{output()}</pre>
    </Team>
  );
};
