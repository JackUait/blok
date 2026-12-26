import { computed, Fragment, h, toValue, type MaybeRefOrGetter, type VNode } from 'vue';
import { blocksToViewNodes, type BlocksToHtmlOptions } from '@bloklabs/core/view';
import type { LooseOutputData, OutputData } from '@bloklabs/core';

import { viewNodesToVue } from './view-nodes-to-vue';

/**
 * Shows a saved document with no element around it, for places where a `<div>`
 * is not allowed, such as a `<label>`. Works on a server too.
 *
 * Call the result in a render function, or use it as a component:
 * `<component :is="content" />`.
 *
 * `classes` is off by default: the classes of the editor need extra elements
 * around each block.
 * @param data - the saved document
 * @param options - the same options as `blocksToHtml`
 */
export const useBlokView = (
  data: MaybeRefOrGetter<OutputData | LooseOutputData | null | undefined>,
  options?: MaybeRefOrGetter<BlocksToHtmlOptions | undefined>
): (() => VNode) => {
  const nodes = computed(() => blocksToViewNodes(toValue(data), toValue(options)));

  // New elements on each call: Vue cannot put one vnode in two places.
  return () => h(Fragment, null, viewNodesToVue(nodes.value));
};
