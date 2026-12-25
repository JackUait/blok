<script lang="ts">
  import { untrack } from 'svelte';
  import { Breadcrumbs as BreadcrumbsRuntime } from '@bloklabs/core';
  import { follow } from './follow.js';
  import { sameConfig } from './live-tool-config.js';
  import { hookNames, livePages } from './live-pages.js';
  import { snapshot, toPlain } from './plain.svelte.js';
  import type { BreadcrumbsProps } from './types.js';

  let {
    trail,
    pages,
    navigator,
    label,
    look,
    messages,
    nonce,
    children: _children,
    ...rest
  }: BreadcrumbsProps & { children?: unknown } = $props();
  let holder: HTMLDivElement;

  /** `drawn` is a copy of the trail on screen, so an array edited in place still differs. */
  const state: { bar: BreadcrumbsRuntime | null; drawn: BreadcrumbsProps['trail'] | null } = { bar: null, drawn: null };
  // One `$derived` per value, or a parent that spreads its props rebuilds the bar
  // on every change.
  const readsTrail = $derived(typeof trail === 'function');
  const hooks = $derived(hookNames(pages));
  const words = $derived(messages);
  const hasMenus = $derived(navigator);
  const heading = $derived(label);
  const style = $derived(look);
  const key = $derived(nonce);

  const copyTrail = (): BreadcrumbsProps['trail'] => (typeof trail === 'function' ? trail : snapshot(trail));

  $effect(() => {
    // The bar checks which page hooks exist only when it is built.
    follow(readsTrail, hooks);
    const options = { navigator: hasMenus, label: heading, look: style, messages: toPlain(words), nonce: key };

    untrack(() => {
      const drawn = copyTrail();

      state.drawn = drawn;
      state.bar = new BreadcrumbsRuntime({
        ...options,
        holder,
        // The bar keeps this function, so it reads the latest prop.
        trail: typeof drawn === 'function' ? () => (typeof trail === 'function' ? trail() : trail) : drawn,
        pages: livePages(() => pages),
      });
    });

    return () => {
      state.bar?.destroy();
      state.bar = null;
    };
  });

  // After the effect above: a rebuilt bar already has the new trail.
  $effect(() => {
    const next = copyTrail();
    const { bar, drawn } = state;

    if (bar === null || next === drawn || (typeof next !== 'function' && sameConfig(next, drawn))) {
      return;
    }
    state.drawn = next;
    untrack(() => (typeof next === 'function' ? void bar.refresh() : bar.setTrail(next)));
  });
</script>

<div {...rest} bind:this={holder}></div>
