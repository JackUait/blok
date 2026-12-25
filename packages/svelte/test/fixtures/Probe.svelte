<script lang="ts">
  import { getContext, onDestroy } from 'svelte';
  let { label = '', config, onGone }: { label?: string; config?: Record<string, unknown>; onGone?: () => void } = $props();
  const theme = getContext<string | undefined>('theme') ?? 'default';
  let clicks = $state(0);
  onDestroy(() => onGone?.());
</script>
<button class="probe" onclick={() => (clicks += 1)}>{theme}:{label}:{clicks}:{JSON.stringify(config ?? null)}</button>
