<script lang="ts">
  import type { SvelteBlockRenderProps } from '@bloklabs/svelte';

  let { data, commit, config }: SvelteBlockRenderProps<{ count: number }, { button: string }> = $props();
</script>

<span data-blok-testid="rc-value">{data.count}</span>
<button data-blok-testid={config.button} onclick={() => commit({ count: data.count + 1 })}>+1</button>
