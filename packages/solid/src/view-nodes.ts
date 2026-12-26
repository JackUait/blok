import type { ViewNode } from '@bloklabs/core/view';

/** Their text is written as it is: a browser would show an escape in it. */
const RAW_TEXT: ReadonlySet<string> = new Set(['style', 'script', 'xmp', 'iframe', 'noembed', 'noframes']);
const VOID: ReadonlySet<string> = new Set(
  'area base br col embed hr img input link meta param source track wbr'.split(' ')
);
/** A browser drops one line break right after the start tag of these. */
const EATS_LINE_BREAK: ReadonlySet<string> = new Set(['pre', 'textarea', 'listing']);
const ENTITIES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

const escape = (text: string): string => text.replace(/[&<>"]/g, (char) => ENTITIES[char]);

/** The document as elements of the browser. The HTML parser knows the namespaces and any depth. */
export const parseNodes = (html: string): Node[] => {
  // A template's document is inert: images load only once their element is in the page.
  const holder = document.createElement('template').content.ownerDocument.createElement('div');

  holder.innerHTML = html;
  const comments = holder.ownerDocument.createTreeWalker(holder, NodeFilter.SHOW_COMMENT);
  const found: Node[] = [];

  while (comments.nextNode() !== null) {
    found.push(comments.currentNode);
  }
  found.forEach((comment) => holder.ownerDocument.adoptNode(comment));

  return [...holder.childNodes];
};

interface Level {
  nodes: readonly ViewNode[];
  next: number;
  /** The element around the nodes. */
  tag: string;
  /** In svg or math a browser reads the text of a `<style>` as markup, so it is escaped there. */
  isForeign: boolean;
}

/** The document for a server. A stack, not recursion: stored markup can nest deeper than the call stack. */
export const writeNodes = (nodes: readonly ViewNode[]): string => {
  const out: string[] = [];
  const stack: Level[] = [{ nodes, next: 0, tag: '', isForeign: false }];

  while (stack.length > 0) {
    const level = stack[stack.length - 1];

    if (level.next === level.nodes.length) {
      stack.pop();
      out.push(level.tag === '' ? '' : `</${level.tag}>`);
      continue;
    }
    const node = level.nodes[level.next];
    const { tag, isForeign } = level;

    level.next += 1;
    if ('text' in node) {
      out.push(level.next === 1 && EATS_LINE_BREAK.has(tag) && node.text.startsWith('\n') ? '\n' : '');
      out.push(RAW_TEXT.has(tag) && !isForeign ? node.text : escape(node.text));
      continue;
    }
    const attributes = Object.entries(node.attrs).map(([name, value]) => ` ${name}="${escape(value)}"`);

    out.push(`<${node.tag}${attributes.join('')}>`);
    if (!VOID.has(node.tag)) {
      stack.push({
        nodes: node.children,
        next: 0,
        tag: node.tag,
        isForeign: isForeign || node.tag === 'svg' || node.tag === 'math',
      });
    }
  }

  return out.join('');
};
