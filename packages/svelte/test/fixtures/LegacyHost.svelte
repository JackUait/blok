<script>
  import BlokEditor from '../../src/BlokEditor.svelte';

  export let doc;
  export let theme = 'light';
  export let saves = 0;
  export let tools = undefined;
  let ed;

  $: blocks = doc?.blocks?.length ?? 0;

  export const editor = () => ed;
  export const read = () => doc;
</script>

<BlokEditor bind:this={ed} bind:data={doc} {theme} {tools} class="legacy" onSave={() => (saves += 1)} />
<p class="count">{blocks}:{saves}</p>
