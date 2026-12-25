import type { ViewNode } from '@bloklabs/core/view';
import { solid } from './solid-runtime';

/** Sanitized view nodes as elements and text. Solid escapes the text on a server. */
export const drawViewNodes = (nodes: readonly ViewNode[]): unknown[] =>
  nodes.map((node) =>
    'text' in node
      ? node.text
      : solid.markup(node.tag, node.attrs, node.children.length === 0 ? undefined : () => drawViewNodes(node.children))
  );
