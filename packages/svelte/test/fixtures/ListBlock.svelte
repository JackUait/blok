<script lang="ts">
  import { untrack } from 'svelte';
  import type { SvelteBlockRenderProps } from '../../src/block-types.js';

  let { data, commit }: SvelteBlockRenderProps<{ rows: { name: string }[] }> = $props();
  let rows = $state(untrack(() => data.rows.map((row) => ({ ...row }))));
</script>

<button
  class="push"
  onclick={() => {
    rows.push({ name: `row ${rows.length}` });
    commit({ rows });
  }}
>push</button>
<button
  class="rename"
  onclick={() => {
    rows[0].name = 'renamed';
    commit({ rows });
  }}
>rename</button>
