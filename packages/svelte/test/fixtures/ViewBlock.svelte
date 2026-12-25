<script lang="ts">
  let props: Record<string, unknown> = $props();
</script>

<em class="read-view">{Object.keys(props).sort().join(',')}</em>
