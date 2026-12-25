<script lang="ts">
  let { bad }: { bad: boolean } = $props();
  const text = $derived.by(() => {
    if (bad) {
      throw new Error('bad data');
    }
    return 'fine';
  });
</script>
<p class="fragile">{text}</p>
