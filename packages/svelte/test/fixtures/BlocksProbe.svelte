<script lang="ts">
  import { useBlocks } from '../../src/useBlocks.svelte.js';
  import type { Blok } from '@/types';

  let { editor, parent = 'card', within, onEvaluate }: {
    editor: Blok | null;
    parent?: string | null;
    within?: string | null;
    onEvaluate?: () => void;
  } = $props();
  const api = useBlocks(() => editor, { within: () => within ?? null });
  const children = $derived.by(() => {
    onEvaluate?.();

    return api.getChildren(parent).map((node) => node.id).join(',');
  });

  export const blocks = () => api;
</script>

<p>{children}</p>
