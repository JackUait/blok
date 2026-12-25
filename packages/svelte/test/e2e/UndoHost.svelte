<script lang="ts">
  import { BlokEditor } from '@bloklabs/svelte';
  import type { OutputData } from '@bloklabs/core';
  import type { UndoHostProps } from './main.js';

  let { data, tools, id, testid, onReady, onBound }: UndoHostProps = $props();
  // svelte-ignore state_referenced_locally
  let doc = $state.raw<OutputData | undefined>(data);
  let readOnly = $state(false);

  export const setReadOnly = (state: boolean): void => {
    readOnly = state;
  };
</script>

{#if onBound}
  <BlokEditor
    {id}
    data-blok-testid={testid}
    bind:data={
      () => doc,
      (next) => {
        doc = next;
        onBound?.(next);
      }
    }
    {tools}
    {readOnly}
    {onReady}
  />
{:else}
  <BlokEditor {id} data-blok-testid={testid} {data} {tools} {readOnly} {onReady} />
{/if}
