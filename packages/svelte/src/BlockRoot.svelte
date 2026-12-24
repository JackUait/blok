<script lang="ts">
  import { onMount, setContext, untrack } from 'svelte';
  import { BLOK_BLOCK } from './keys.js';
  import type { BlockEntry } from './block-portal-registry.svelte.js';

  let { entry }: { entry: BlockEntry } = $props();

  // An entry never changes for a mounted root; only `entry.props` does.
  const { component: Block, scope, onMounted } = untrack(() => entry);
  const failure: { props: unknown; retry: (() => void) | null } = { props: null, retry: null };

  setContext(BLOK_BLOCK, scope);
  onMount(() => {
    onMounted?.();
  });

  // Without a handler the error would leave core's render() half done.
  const onerror = (error: unknown, reset: () => void): void => {
    failure.props = untrack(() => entry.props);
    failure.retry = reset;
    console.error('[Blok] A block component threw.', error);
  };

  // New props can fix a broken block, so try it again.
  $effect(() => {
    const { retry } = failure;

    if (entry.props === failure.props || retry === null) {
      return;
    }
    failure.retry = null;
    untrack(retry);
  });
</script>

<svelte:boundary {onerror}><Block {...entry.props} /></svelte:boundary>
