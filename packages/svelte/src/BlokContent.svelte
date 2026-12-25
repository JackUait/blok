<script lang="ts">
  import { getAllContexts, setContext } from 'svelte';
  import { attachEditor } from './attach-editor.js';
  import { BLOK_INSTANCE } from './keys.js';
  import type { BlokContentProps } from './types.js';

  let { editor, children: _children, ...rest }: BlokContentProps & { children?: unknown } = $props();
  let container: HTMLDivElement;

  setContext(BLOK_INSTANCE, {
    get current() {
      return editor;
    },
  });
  const context = getAllContexts();

  // Derived, or a parent that spreads its props attaches again on every change.
  const current = $derived(editor);

  $effect(() => {
    if (current !== null) {
      return attachEditor(current, container, context);
    }
  });
</script>

<div {...rest} bind:this={container}></div>
