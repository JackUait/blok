<script lang="ts">
  import { getContext, onDestroy } from 'svelte';
  import type { SvelteBlockRenderProps } from '../../src/block-types.js';

  type Data = { count: number; label: string };
  type Config = { onProps?: (props: unknown) => void; onGone?: () => void; onDraw?: () => void; accent?: string };

  let props: SvelteBlockRenderProps<Data, Config> = $props();
  const theme = getContext<string | undefined>('theme') ?? 'none';
  let clicks = $state(0);

  // svelte-ignore state_referenced_locally
  props.config.onProps?.(props);
  onDestroy(() => props.config.onGone?.());
  $effect(() => {
    void props.data;
    props.config.onDraw?.();
  });
</script>

<span
  class="view"
  contenteditable="true"
  data-theme={theme}
  data-read-only={String(props.readOnly)}
  data-accent={props.config.accent}
  data-clicks={clicks}
>{props.data.label}:{props.data.count}</span>
<button class="click" onclick={() => (clicks += 1)}>click</button>
<button class="add" onclick={() => props.commit({ count: props.data.count + 1 })}>add</button>
<button class="same" onclick={() => props.commit({ count: props.data.count })}>same</button>
