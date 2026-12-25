<script lang="ts">
  import { Breadcrumbs, useBlocks, useBlok, useBlokReady } from '@bloklabs/svelte';
  import type { StartProps } from './main.js';

  let { tools, onEditor }: StartProps = $props();

  const data = {
    blocks: Array.from({ length: 80 }, (_, index) => ({
      id: `line${index}`,
      type: 'paragraph',
      data: { text: `Line ${index}` },
    })),
  };
  let opened = $state('');
  let shown = $state(true);
  let place = $state<HTMLElement>();

  const blok = useBlok(() => ({ tools, data, onReady: () => undefined }));
  const blocks = useBlocks(() => blok.current);
  const ready = useBlokReady({ within: () => place });

  $effect(() => {
    if (blok.current !== null) {
      onEditor(blok.current);
    }
  });
</script>

<button data-blok-testid="add" onclick={() => blocks.insert({ type: 'paragraph', data: { text: 'Added' } })}>Add</button>
<button data-blok-testid="show" onclick={() => (shown = !shown)}>Show</button>
<output data-blok-testid="count">{blocks.getBlocksCount()}</output>
<output data-blok-testid="opened">{opened}</output>
<output data-blok-testid="is-ready">{ready.current}</output>
<Breadcrumbs
  trail={[
    { pageId: 'home', title: 'Home' },
    { pageId: 'here', title: 'Here' },
  ]}
  pages={{
    open: (id) => {
      opened = id;
    },
  }}
  data-blok-testid="crumbs"
/>
<div bind:this={place}>
  {#if shown}
    <div data-blok-testid="editor-container" {@attach blok.attach}></div>
  {/if}
</div>
