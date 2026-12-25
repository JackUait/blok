<script lang="ts">
  import type { SvelteBlockRenderProps } from '@bloklabs/svelte';

  let { BlockChildren }: SvelteBlockRenderProps<{ name: string }> = $props();
</script>

<section data-blok-testid="panel">
  <BlockChildren childAttributes={(_child, index) => ({ 'data-step': index + 1 })} />
</section>
