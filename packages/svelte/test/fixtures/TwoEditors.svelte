<script lang="ts">
  import BlokEditor from '../../src/BlokEditor.svelte';
  import type { BlokEditorExports, BlokEditorProps } from '../../src/types.js';

  interface Props {
    tools: BlokEditorProps['tools'];
    first: BlokEditorProps['data'];
    second: BlokEditorProps['data'];
    showFirst?: boolean;
  }
  let { tools, first, second, showFirst = true }: Props = $props();
  let one = $state<BlokEditorExports>();
  let two = $state<BlokEditorExports>();

  export const editors = () => [one, two];
</script>

{#if showFirst}
  <section id="one"><BlokEditor bind:this={one} {tools} data={first} /></section>
{/if}
<section id="two"><BlokEditor bind:this={two} {tools} data={second} /></section>
