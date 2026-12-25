<script lang="ts">
  import Hooks from './Hooks.svelte';
  import type { StartProps } from './main.js';

  let props: StartProps = $props();
  let here = $state(true);
</script>

<button data-blok-testid="leave" onclick={() => (here = false)}>Leave</button>
{#if here}
  <Hooks {...props} />
{/if}
