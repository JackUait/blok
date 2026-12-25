<script lang="ts">
  import { setContext, untrack } from 'svelte';
  import { useBlok } from '../../src/useBlok.svelte.js';
  import { provideBlok } from '../../src/provide-blok.js';
  import BlokContent from '../../src/BlokContent.svelte';
  import type { UseBlokConfig } from '../../src/types.js';

  interface Props {
    config: UseBlokConfig;
    recreateKey?: unknown;
    defaults?: Partial<UseBlokConfig>;
    shown?: boolean;
    mode?: 'content' | 'attach';
    theme?: string;
  }
  let { config, recreateKey, defaults, shown = true, mode = 'content', theme = 'host' }: Props = $props();

  setContext('theme', untrack(() => theme));
  if (untrack(() => defaults) !== undefined) {
    provideBlok(() => defaults ?? {});
  }
  const blok = useBlok(() => config, () => recreateKey);

  // Set after the call on purpose: blocks must still see it.
  setContext('late', 'late');

  export const current = () => blok.current;
</script>

{#if shown}
  {#if mode === 'attach'}
    <div class="target" {@attach blok.attach}></div>
  {:else}
    <BlokContent editor={blok.current} class="target" />
  {/if}
{/if}
