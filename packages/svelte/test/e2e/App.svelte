<script lang="ts">
  import { BlokEditor, BlokTitle } from '@bloklabs/svelte';
  import type { OutputData } from '@bloklabs/core';
  import type { AppProps } from './main.js';

  let { tools, withTitle, onEditor }: AppProps = $props();

  const page = (id: string, text: string): OutputData => ({ blocks: [{ id, type: 'paragraph', data: { text } }] });

  let ed = $state<BlokEditor>();
  let doc = $state.raw(page('block1', 'Hello from Svelte'));
  let status = $state('loading');
  let output = $state('');
  let titleLog = $state('');
  let readOnly = $state(false);
  let theme = $state<'light' | 'dark'>('light');
  let width = $state<'full' | 'narrow'>('full');
  let showTitle = $state(true);
  let showEditor = $state(true);

  const pageTitle = $derived(
    withTitle
      ? {
          onChange: (title: string) => {
            titleLog = title;
          },
        }
      : undefined
  );

  const save = async (): Promise<void> => {
    output = JSON.stringify(await ed?.save(), null, 2);
  };
</script>

<div data-blok-testid="status">{status}</div>
<button data-blok-testid="save" onclick={save}>Save</button>
<button data-blok-testid="toggle-readonly" onclick={() => (readOnly = !readOnly)}>Toggle Read Only</button>
<button data-blok-testid="toggle-theme" onclick={() => (theme = theme === 'light' ? 'dark' : 'light')}>Toggle Theme</button>
<button data-blok-testid="toggle-width" onclick={() => (width = width === 'full' ? 'narrow' : 'full')}>Toggle Width</button>
<button data-blok-testid="open-second" onclick={() => (doc = page('block2', 'Second document'))}>Open Second</button>
<button data-blok-testid="toggle-editor" onclick={() => (showEditor = !showEditor)}>Toggle Editor</button>
{#if withTitle}
  <button data-blok-testid="toggle-title" onclick={() => (showTitle = !showTitle)}>Toggle Title</button>
  <div data-blok-testid="title-log">{titleLog}</div>
  <div data-blok-testid="title-area">
    {#if showTitle}
      <BlokTitle editor={ed?.instance() ?? null} data-blok-testid="title-host" />
    {/if}
    <div data-blok-testid="title-meta">Owner: E2E · Updated today</div>
  </div>
{/if}
{#if showEditor}
  <BlokEditor
    bind:this={ed}
    bind:data={doc}
    {tools}
    {pageTitle}
    {readOnly}
    {theme}
    {width}
    id="editor-container"
    data-blok-testid="editor-container"
    onReady={(editor) => {
      status = 'ready';
      onEditor(editor);
    }}
  />
{/if}
<pre data-blok-testid="bound">{JSON.stringify(doc)}</pre>
<pre data-blok-testid="output" id="output">{output}</pre>
