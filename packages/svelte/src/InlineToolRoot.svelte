<script lang="ts">
  import { setContext, untrack, type Component } from 'svelte';
  import type { InlineToolHandle, SvelteInlineToolRenderProps } from './inline-tool.js';
  import { BLOK_INLINE_TOOL } from './keys.js';

  interface Props extends SvelteInlineToolRenderProps {
    component: Component<SvelteInlineToolRenderProps>;
    api: InlineToolHandle['api'];
    mark: InlineToolHandle['mark'];
  }

  let { component, active, config, api, mark }: Props = $props();

  // Only `active` and `config` change after the mount.
  const Tool = untrack(() => component);

  setContext(BLOK_INLINE_TOOL, {
    get active() {
      return active;
    },
    get config() {
      return config;
    },
    get api() {
      return api;
    },
    get mark() {
      return mark;
    },
  } satisfies InlineToolHandle);
</script>

<Tool {active} {config} />
