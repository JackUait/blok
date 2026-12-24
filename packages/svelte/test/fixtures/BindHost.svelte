<script lang="ts">
  import { untrack } from 'svelte';
  import BlokEditor from '../../src/BlokEditor.svelte';
  import type { BlokEditorExports, BlokEditorProps, SaveInfo } from '../../src/types.js';
  import type { OutputData } from '@/types';

  interface Props {
    docs: Record<string, OutputData>;
    variant: 'one' | 'deep' | 'map' | 'one-way';
    tools?: BlokEditorProps['tools'];
    swap?: 'recreate' | 'key' | 'none';
    /** Takes the document id from the save, not from the current `id`. */
    idFromSave?: boolean;
    onSave?: (id: string, data: OutputData) => void;
    onReady?: (sameAsRef: boolean) => void;
  }
  let { docs: initial, variant, tools, swap = 'none', idFromSave = false, onSave, onReady }: Props = $props();

  let docs = $state<Record<string, OutputData>>(untrack(() => initial));
  let id = $state('A');
  let bumps = $state(0);
  let doc = $state.raw(untrack(() => initial.A));
  let deep = $state(untrack(() => initial.A));
  let shown = $state(true);
  let ed = $state<BlokEditorExports>();

  const shared = $derived({
    tools,
    recreateKey: swap === 'recreate' ? `${id}:${bumps}` : undefined,
    onSave: (data: OutputData, _api: unknown, info: SaveInfo) =>
      onSave?.(idFromSave ? String(info.recreateKey).split(':')[0] : id, data),
    onReady: (blok: unknown) => onReady?.(ed?.instance() === blok),
  });

  export const editor = () => ed;
  export const read = () => $state.snapshot({ docs, doc, deep });
  export const switchTo = (next: string) => {
    id = next;
    doc = docs[next];
  };
  export const bump = () => {
    bumps += 1;
  };
  export const setDoc = (next: OutputData) => {
    doc = next;
  };
  export const editDeep = (change: (target: OutputData) => void) => change(deep);
  export const show = (value: boolean) => {
    shown = value;
  };
</script>

{#if shown}
  {#key swap === 'key' ? id : 0}
    {#if variant === 'one'}
      <BlokEditor bind:this={ed} bind:data={doc} {...shared} />
    {:else if variant === 'deep'}
      <BlokEditor bind:this={ed} bind:data={deep} {...shared} />
    {:else if variant === 'map'}
      <BlokEditor bind:this={ed} bind:data={docs[id]} {...shared} />
    {:else}
      <BlokEditor bind:this={ed} data={doc} {...shared} />
    {/if}
  {/key}
{/if}
