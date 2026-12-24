<script lang="ts">
  import { blocksToHtml } from '@bloklabs/core/view';
  import { toPlain } from './plain.svelte.js';
  import type { BlokViewProps } from './types.js';

  let {
    data,
    schema,
    renderers,
    inlineRenderers,
    onUnknownBlock,
    toolAttributes,
    blockIds,
    transformUrl,
    classes = true,
    pageHref,
    pageInfo,
    direction,
    title,
    children: _children,
    ...rest
  }: BlokViewProps & { children?: unknown } = $props();

  // `blocksToHtml` strips unsafe markup.
  const html = $derived(
    blocksToHtml(toPlain(data), {
      schema,
      renderers,
      inlineRenderers,
      onUnknownBlock,
      toolAttributes,
      blockIds,
      transformUrl,
      classes,
      pageHref,
      pageInfo,
      direction,
      title: title === true,
    })
  );
</script>

<div data-blok-interface="view" dir={direction} title={typeof title === 'string' ? title : undefined} {...rest}>{@html html}</div>
