<script lang="ts">
  import { onDestroy } from 'svelte';

  onDestroy(() => {
    throw new Error('cleanup broke');
  });
</script>

<b>bad</b>
