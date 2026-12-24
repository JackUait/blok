<script lang="ts">
  import BlokEditor from '../../src/BlokEditor.svelte';
  import { useBlocks } from '../../src/useBlocks.svelte.js';
  import type { BlokEditorExports } from '../../src/types.js';

  let { recreateKey }: { recreateKey: number } = $props();
  let ed = $state<BlokEditorExports>();
  const blocks = useBlocks(() => ed?.instance() ?? null);

  export const count = () => blocks.getBlocksCount();
</script>

<BlokEditor bind:this={ed} {recreateKey} onBlocksRendered={() => undefined} />
<p>{blocks.getBlocksCount()}</p>
