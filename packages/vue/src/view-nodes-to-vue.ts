import { h, type VNode } from 'vue';
import type { ViewNode } from '@bloklabs/core/view';

/** Vue keeps these names for itself, so they cannot be attributes here. */
const RESERVED = new Set(['key', 'ref']);

/**
 * Makes Vue elements from the view tree of core, never through `innerHTML`.
 * @param nodes - siblings in the view tree
 */
export const viewNodesToVue = (nodes: ViewNode[]): (VNode | string)[] =>
  nodes.map((node) => {
    if ('text' in node) {
      return node.text;
    }
    const attrs = Object.fromEntries(Object.entries(node.attrs).filter(([name]) => !RESERVED.has(name)));

    return h(node.tag, attrs, viewNodesToVue(node.children));
  });
