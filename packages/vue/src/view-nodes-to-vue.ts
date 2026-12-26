import { h, type VNode } from 'vue';
import type { ViewNode } from '@bloklabs/core/view';

/** Names that Vue keeps for itself, or sets as a property of the element. */
const RESERVED = new Set(['key', 'ref', 'children', 'innerHTML', 'textContent']);

/**
 * Vue reads `^name` as the attribute `name`, `.name` as a property and `onName`
 * as a listener, so those would get past the sanitizer.
 * @param name - attribute name from the view tree
 */
const isPlainName = (name: string): boolean => !RESERVED.has(name) && !/^([.^]|on[A-Z])/.test(name);

/**
 * Makes Vue elements from the view tree of core, never through `innerHTML`.
 * @param nodes - siblings in the view tree
 */
export const viewNodesToVue = (nodes: ViewNode[]): (VNode | string)[] =>
  nodes.map((node, index) => {
    if ('text' in node) {
      return node.text;
    }
    const attrs = Object.fromEntries(Object.entries(node.attrs).filter(([name]) => isPlainName(name)));
    // A changed `sandbox` does not reach a loaded page, so a changed iframe is a new one.
    const key = node.tag === 'iframe' ? { key: `${index}:${JSON.stringify(attrs)}` } : {};

    // Not a spread: its helper would move into a chunk shared with the main entry.
    return h(node.tag, Object.assign({}, attrs, key), viewNodesToVue(node.children));
  });
