import type { Renderer2 } from '@angular/core';
import type { ViewNode } from '@bloklabs/core/view';

const NAMESPACES: Partial<Record<string, string>> = { svg: 'svg', math: 'math' };

/**
 * Replaces the content of `root` with the nodes. A stack, not recursion: a
 * stored document can nest deeper than the call stack.
 * @param renderer - makes the elements, in a browser or on the server
 * @param root - the element to fill
 * @param nodes - the sanitized nodes of a document
 */
export const drawViewNodes = (renderer: Renderer2, root: HTMLElement, nodes: ViewNode[]): void => {
  for (const child of Array.from(root.childNodes)) {
    renderer.removeChild(root, child);
  }

  const stack: Array<{ parent: Element; nodes: ViewNode[]; namespace: string | undefined }> = [
    { parent: root, nodes, namespace: undefined },
  ];

  for (let level = stack.pop(); level !== undefined; level = stack.pop()) {
    const { parent, namespace } = level;

    for (const node of level.nodes) {
      if ('text' in node) {
        renderer.appendChild(parent, renderer.createText(node.text));
        continue;
      }

      const own = NAMESPACES[node.tag] ?? namespace;
      const element = renderer.createElement(node.tag, own) as Element;

      Object.entries(node.attrs).forEach(([name, value]) => renderer.setAttribute(element, name, value));
      renderer.appendChild(parent, element);
      stack.push({
        parent: element,
        nodes: node.children,
        // The parser writes tag names in lower case.
        namespace: node.tag === 'foreignobject' ? undefined : own,
      });
    }
  }
};
