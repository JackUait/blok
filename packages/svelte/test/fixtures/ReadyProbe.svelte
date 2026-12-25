<script lang="ts">
  import { useBlokReady } from '../../src/useBlokReady.svelte.js';

  let { scoped, settleOn, resolved = true }: { scoped: boolean; settleOn?: 'ready' | 'rendered'; resolved?: boolean } = $props();
  let scope = $state<HTMLElement>();
  // svelte-ignore state_referenced_locally
  const ready = useBlokReady({ ...(scoped ? { within: () => (resolved ? scope : null) } : {}), settleOn });

  export const isReady = () => ready.current;
</script>

<div bind:this={scope}></div>
<p>{ready.current ? 'ready' : 'waiting'}</p>
