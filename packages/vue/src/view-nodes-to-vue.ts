import { h, type VNode } from 'vue';
import type { ViewNode } from '@bloklabs/core/view';

/**
 * Vue keeps `key` and `ref` for itself. It reads `^name` as the attribute
 * `name`, and `.name` as a property, so those would get past the sanitizer.
 * @param name - attribute name from the view tree
 */
const isPlainName = (name: string): boolean => name !== 'key' && name !== 'ref' && !/^[.^]/.test(name);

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

    return h(node.tag, { ...attrs, ...key }, viewNodesToVue(node.children));
  });
