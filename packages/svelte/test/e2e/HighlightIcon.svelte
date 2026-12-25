<script lang="ts">
  import type { SvelteInlineToolRenderProps } from '@bloklabs/svelte';

  let { active }: SvelteInlineToolRenderProps = $props();
</script>

<span data-blok-testid="highlight-icon">{active ? 'on' : 'off'}</span>
