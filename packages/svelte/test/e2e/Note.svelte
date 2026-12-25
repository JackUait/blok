<script lang="ts">
  import type { SvelteBlockRenderProps } from '@bloklabs/svelte';
  import type { NoteConfig, NoteData } from './note-tool.js';

  let { data, commit, config }: SvelteBlockRenderProps<NoteData, NoteConfig> = $props();
</script>

<b data-blok-testid="note-label">{config.label}</b>
<button data-blok-testid="note-pick" onclick={() => commit({ text: config.pick?.() ?? '' })}>Pick</button>
<p data-blok-testid="note" contenteditable="true">{data.text}</p>
