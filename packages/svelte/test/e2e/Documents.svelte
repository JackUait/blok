<script lang="ts">
  import { BlokEditor } from '@bloklabs/svelte';
  import type { OutputData } from '@bloklabs/core';
  import type { StartProps } from './main.js';

  let { tools, onEditor }: StartProps = $props();

  const page = (id: string, text: string): OutputData => ({ blocks: [{ id, type: 'paragraph', data: { text } }] });

  let docs = $state<Record<string, OutputData>>({ a: page('a1', 'Document A'), b: page('b1', 'Document B') });
  let id = $state('a');
  let status = $state('loading');

  const open = (next: string): void => {
    status = 'loading';
    id = next;
  };
</script>

<div data-blok-testid="status">{status}</div>
<button data-blok-testid="open-a" onclick={() => open('a')}>Open A</button>
<button data-blok-testid="open-b" onclick={() => open('b')}>Open B</button>
<BlokEditor
  bind:data={docs[id]}
  recreateKey={id}
  {tools}
  data-blok-testid="editor-container"
  onReady={(editor) => {
    status = `ready ${id}`;
    onEditor(editor);
  }}
/>
<pre data-blok-testid="bound-a">{JSON.stringify(docs.a)}</pre>
<pre data-blok-testid="bound-b">{JSON.stringify(docs.b)}</pre>
