<script lang="ts">
  import { untrack } from 'svelte';
  import BlokEditor from '../../src/BlokEditor.svelte';
  import type { OutputData } from '@/types';

  interface Note {
    doc: OutputData;
  }
  let { first, onSave }: { first: Note; onSave: (data: OutputData) => void } = $props();
  let note = $state.raw<Note | null>(untrack(() => first));

  export const close = () => {
    note = null;
  };
</script>

{#if note}
  <BlokEditor bind:data={note.doc} {onSave} />
{/if}
