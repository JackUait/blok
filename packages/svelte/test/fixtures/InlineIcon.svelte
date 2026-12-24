<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { SvelteInlineToolRenderProps } from '../../src/inline-tool.js';
  import InlineNested from './InlineNested.svelte';

  let { active, config }: SvelteInlineToolRenderProps<{ color?: string; onGone?: () => void }> = $props();
  let clicks = $state(0);
  onDestroy(() => config.onGone?.());
</script>
<button class="inline-icon" data-clicks={clicks} onclick={() => (clicks += 1)}>{active}:{config.color ?? ''}</button>
<InlineNested />
