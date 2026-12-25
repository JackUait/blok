<script lang="ts">
  import type { BlokTitleProps } from './types.js';

  let { editor, children: _children, ...rest }: BlokTitleProps & { children?: unknown } = $props();
  let host: HTMLDivElement;

  // Derived, or a parent that spreads its props moves the title on every change.
  const current = $derived(editor);

  $effect(() => {
    const mounted = current;

    if (mounted === null) {
      return;
    }

    mounted.title.mount(host);

    return () => {
      // `destroy()` deletes the editor's fields.
      if ('title' in mounted) {
        mounted.title.mount(null);
      }
    };
  });
</script>

<div {...rest} bind:this={host}></div>
