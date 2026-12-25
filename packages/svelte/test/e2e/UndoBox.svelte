<script lang="ts">
  import type { SvelteBlockRenderProps } from '@bloklabs/svelte';

  let { BlockChildren }: SvelteBlockRenderProps<Record<string, never>> = $props();
</script>

<!-- data-blok-*, so the exactness snapshot records the mark. -->
<BlockChildren childAttributes={(_child, index) => ({ 'data-blok-step': index })} />
