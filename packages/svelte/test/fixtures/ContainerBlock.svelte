<script lang="ts">
  import type { BlockAPI } from '@/types';
  import type { ChildAttributes, SvelteBlockRenderProps } from '../../src/block-types.js';

  type Decorator = (child: BlockAPI, index: number) => ChildAttributes;
  type Config = { childAttributes?: Decorator; childContentAttributes?: Decorator };

  let { data, commit, config, BlockChildren, toolbarAnchor }: SvelteBlockRenderProps<
    { open: boolean; mark: string },
    Config
  > = $props();
  let local = $state('one');
</script>

<header {@attach toolbarAnchor}>
  <button class="fold" onclick={() => commit({ open: !data.open })}>fold</button>
  <button class="local" onclick={() => (local = 'two')}>local</button>
</header>
{#if data.open}
  <BlockChildren
    childAttributes={(child, index) => ({
      'data-step-index': String(index),
      'data-local': local,
      [`data-mark-${data.mark}`]: '',
      ...config.childAttributes?.(child, index),
    })}
    childContentAttributes={config.childContentAttributes}
  />
{/if}
