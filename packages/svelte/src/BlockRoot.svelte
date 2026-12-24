<script lang="ts">
  import { onMount, setContext, untrack } from 'svelte';
  import { DATA_ATTR, syncContentDirection } from '@bloklabs/core/adapters';
  import { BLOK_BLOCK } from './keys.js';
  import type { BlockEntry } from './block-portal-registry.svelte.js';

  let { entry }: { entry: BlockEntry } = $props();

  // An entry never changes for a mounted root; only `entry.props` does.
  const { component: Block, viewComponent: View, scope, onMounted } = untrack(() => entry);
  const failure: { props: unknown; retry: (() => void) | null } = { props: null, retry: null };

  // A view has no write path, and it is always read-only.
  const viewProps = (props: Record<string, unknown>): Record<string, unknown> => {
    const { commit: _commit, readOnly: _readOnly, ...rest } = props;

    return rest;
  };

  setContext(BLOK_BLOCK, scope);
  onMount(() => {
    onMounted?.();
  });

  // Without a handler the error would leave core's render() half done.
  const onerror = (error: unknown, reset: () => void): void => {
    failure.props = untrack(() => entry.props);
    failure.retry = reset;
    console.error('[Blok] A block component threw.', error);
  };

  // Core stamps the text direction before this component is drawn, and skips what
  // changes in our host later.
  $effect(() => {
    const readOnly = entry.props.readOnly === true;
    const { hostEl } = entry;
    const holder = hostEl.closest<HTMLElement>(`[${DATA_ATTR.element}]`);
    const content = hostEl.closest<HTMLElement>(`[${DATA_ATTR.elementContent}]`);

    if (scope !== null && holder !== null && content !== null) {
      syncContentDirection(content, hostEl, holder, readOnly);
    }
  });

  // New props can fix a broken block, so try it again.
  $effect(() => {
    const { retry } = failure;

    if (entry.props === failure.props || retry === null) {
      return;
    }
    failure.retry = null;
    // After this flush: in Svelte's async mode a retry inside it fails again.
    queueMicrotask(() => {
      if (entry.handle !== null) {
        retry();
      }
    });
  });
</script>

<svelte:boundary {onerror}>{#if View !== null && entry.props.readOnly === true}<View {...viewProps(entry.props)} />{:else}<Block {...entry.props} />{/if}</svelte:boundary>
