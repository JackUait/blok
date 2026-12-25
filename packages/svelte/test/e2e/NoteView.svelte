<script lang="ts">
  import type { SvelteBlockViewProps } from '@bloklabs/svelte';
  import type { NoteConfig, NoteData } from './note-tool.js';

  let { data }: SvelteBlockViewProps<NoteData, NoteConfig> = $props();
</script>

<p data-blok-testid="note-view">{data.text}</p>
