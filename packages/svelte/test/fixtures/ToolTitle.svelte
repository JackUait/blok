<script lang="ts">
  import { getContext } from 'svelte';
  const i18n = getContext<{ quote: string } | undefined>('i18n');
</script>
<span data-testid="live-title">{i18n?.quote ?? 'Quote'}</span>
