<script lang="ts">
  import { getContext, untrack } from 'svelte';
  import {
    applyChildDecoration,
    BlockChildrenMounted,
    mountChildBlocks,
    withSlotlessDescendants,
  } from '@bloklabs/core/adapters';
  import type { BlockChildrenProps } from './block-types.js';
  import type { BlockScope } from './block-portal-registry.svelte.js';
  import type { ContainerWatcher } from './child-watch.js';
  import { BLOK_BLOCK } from './keys.js';

  let { childAttributes, childContentAttributes }: BlockChildrenProps = $props();

  const scope = getContext<BlockScope | null | undefined>(BLOK_BLOCK);

  if (scope === null || scope === undefined) {
    throw new Error('[Blok] <BlockChildren> works only in a component of createSvelteBlock.');
  }
  const { block, api, lastSlot, ledger, childWatch } = scope;
  let slot: HTMLDivElement;
  let passes = $state(0);

  const watcher: ContainerWatcher = {
    id: block.id,
    // Untracked: a host's effect that adds a block would else run again forever.
    onChange: () =>
      untrack(() => {
        passes += 1;
      }),
  };

  $effect(() => childWatch.watch(api, watcher));

  // Undo of a new order moves the holders and sends no event. Our own moves are
  // dropped at the end of each pass.
  const order: { observer: MutationObserver | null } = { observer: null };

  $effect(() => {
    const observer = new MutationObserver(watcher.onChange);

    order.observer = observer;
    observer.observe(slot, { childList: true });

    return () => observer.disconnect();
  });

  $effect(() => {
    void passes;
    // Untracked: core reads and moves DOM here, only the callbacks below are the block's own.
    const children = untrack(() => {
      const list = block.getChildren();
      // A slotless child's own children live in this slot too.
      const hosted = withSlotlessDescendants(list, (id) => api.blocks.getChildren(id));

      mountChildBlocks(slot, hosted, lastSlot.current);
      lastSlot.current = slot;
      order.observer?.takeRecords();
      childWatch.setHosted(
        watcher,
        hosted.map((child) => child.id)
      );

      return list;
    });

    applyChildDecoration(ledger, children, { childAttributes, childContentAttributes });
    untrack(() => {
      api.events?.emit(BlockChildrenMounted, { blockId: block.id, childIds: children.map((child) => child.id) });
    });
  });
</script>

<div bind:this={slot} data-blok-nested-blocks=""></div>
