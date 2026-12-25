<script lang="ts">
  import type { SvelteBlockRenderProps } from '@bloklabs/svelte';
  import { getContext } from 'svelte';

  let { data, commit, readOnly }: SvelteBlockRenderProps<{ count: number }> = $props();
  const team = getContext<string>('team');
  let clicks = $state(0);

  const add = (): void => {
    clicks += 1;
    commit({ count: data.count + 1 });
  };
</script>

<span data-blok-testid="counter-team">{team}</span>
<span data-blok-testid="counter-value">{data.count}</span>
<span data-blok-testid="counter-clicks">{clicks}</span>
{#if !readOnly}
  <button data-blok-testid="counter-add" onclick={add}>+1</button>
{/if}
