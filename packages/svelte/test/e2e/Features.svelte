<script lang="ts">
  import { BlokEditor, BlokView } from '@bloklabs/svelte';
  import type { OutputData } from '@bloklabs/core';
  import type { StartProps } from './main.js';
  import { noteState } from './note-state.svelte.js';
  import { NoteTool } from './note-tool.js';

  let { tools, onEditor }: StartProps = $props();

  let ed = $state<BlokEditor>();
  let doc = $state.raw<OutputData>({
    blocks: [
      { id: 'note1', type: 'note', data: { text: 'note one' } },
      { id: 'text1', type: 'paragraph', data: { text: 'body one' } },
    ],
  });
  let step = $state(1);
  let hideNote = $state(false);
  let locale = $state('en');
  let readyCount = $state(0);
  let shownLocale = $state('en');

  const allTools = $derived.by(() => {
    const now = step;

    return {
      ...tools,
      note: {
        class: NoteTool,
        config: { label: `label ${now}`, pick: () => `picked ${now}` },
        ...(hideNote ? { toolbox: false as const } : {}),
      },
    };
  });
</script>

<button data-blok-testid="next-step" onclick={() => (step += 1)}>Next step</button>
<button data-blok-testid="rename" onclick={() => (noteState.name = 'Svelte Notiz')}>Rename</button>
<button data-blok-testid="toggle-note" onclick={() => (hideNote = !hideNote)}>Toggle note</button>
<button data-blok-testid="german" onclick={() => (locale = 'de')}>German</button>
<button data-blok-testid="switch-read-only" onclick={() => ed?.setReadOnly()}>Switch read-only</button>
<button data-blok-testid="clear" onclick={() => ed?.clear()}>Clear</button>
<output data-blok-testid="ready-count">{readyCount}</output>
<output data-blok-testid="shown-locale">{shownLocale}</output>
<output data-blok-testid="asked">{noteState.asked.join(' ')}</output>
<BlokEditor
  bind:this={ed}
  bind:data={doc}
  tools={allTools}
  {locale}
  data-blok-testid="editor-container"
  onReady={(editor) => {
    readyCount += 1;
    editor.events.on('i18n:changed', (change) => (shownLocale = change.locale));
    onEditor(editor);
  }}
/>
<BlokView data={doc} data-blok-testid="view" renderers={{ note: (data, { sanitizeInline }) => `<p>view of ${sanitizeInline(String(data.text))}</p>` }} />
