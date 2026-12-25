<script lang="ts">
  import BlokEditor from '../../src/BlokEditor.svelte';
  import { useBlocks } from '../../src/useBlocks.svelte.js';
  import type { BlokEditorExports, BlokEditorProps } from '../../src/types.js';
  import type { UseBlocksApi } from '@bloklabs/core/adapters';

  interface Props extends BlokEditorProps {
    write: ((blocks: UseBlocksApi) => void) | null;
  }
  let { write, ...rest }: Props = $props();
  let ed = $state<BlokEditorExports>();
  const blocks = useBlocks(() => ed?.instance() ?? null);

  export const editor = () => ed;

  // A tracked write, as an app does it.
  $effect(() => {
    write?.(blocks);
  });
</script>

<BlokEditor bind:this={ed} {...rest} />
<p class="count">{blocks.getBlocksCount()}</p>
