import { NS } from './tags';
import type { Attribute } from './token';
import { appendChild, createDocumentFragment, createElement, createTextNode } from './tree';
import type { DocumentFragment, ParentNode } from './tree';

/** Tags the parser gives no treatment of their own when they are closed in order. No `<a>` inside `<a>`. */
const PLAIN_TAGS = new Set([
  'a', 'abbr', 'b', 'cite', 'code', 'del', 'em', 'i', 'ins', 'kbd', 'mark', 's', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'u',
]);

const CHARACTERS = new Map([['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['nbsp', '\u00a0']]);

const ATTRIBUTE_NAME = /^[a-z][a-z0-9-]*$/;

/** The text with its character references read, or null when one is not in `CHARACTERS`. */
const readText = (source: string): string | null => {
  if (!source.includes('&')) {
    return source;
  }

  const [first, ...rest] = source.split('&');
  const read = rest.map((part) => {
    const end = part.indexOf(';');
    const character = end === -1 ? undefined : CHARACTERS.get(part.slice(0, end));

    return character === undefined ? null : character + part.slice(end + 1);
  });

  return read.includes(null) ? null : first + read.join('');
};

/** ` name="value"` pairs, one space before each, or null for any other spelling. */
const readAttributes = (source: string): Attribute[] | null => {
  const attributes: Attribute[] = [];
  const cursor = { at: 0 };

  while (cursor.at < source.length) {
    const equals = source.indexOf('="', cursor.at);
    const end = equals === -1 ? -1 : source.indexOf('"', equals + 2);
    const name = source.slice(cursor.at + 1, equals);
    const value = end === -1 ? null : readText(source.slice(equals + 2, end));

    if (value === null || source[cursor.at] !== ' ' || !ATTRIBUTE_NAME.test(name) || attributes.some((other) => other.name === name)) {
      return null;
    }
    attributes.push({ name, value });
    cursor.at = end + 1;
  }

  return attributes;
};

/** What a reader makes of the markup. `Parent` is whatever it hangs children on. */
export interface InlineBuilder<Parent> {
  text(parent: Parent, value: string): void;
  /** `source` answers the element's own markup, once the whole text is read. */
  element(parent: Parent, name: string, attributes: Attribute[], source: () => string): Parent;
}

interface OpenTag<Parent> {
  name: string;
  node: Parent;
  range: { start: number; end: number };
}

/**
 * Reads text with plain inline tags, all closed in order, as the full parser
 * would. False for anything else: what was built until then is of no use.
 */
export const buildPlainInline = <Parent>(html: string, root: Parent, builder: InlineBuilder<Parent>): boolean => {
  // The full parser rewrites these two.
  if (html.includes('\r') || html.includes('\0')) {
    return false;
  }

  const open: Array<OpenTag<Parent>> = [ { name: '', node: root, range: { start: 0, end: html.length } } ];
  const add = (parent: Parent, name: string, attributes: Attribute[], range: OpenTag<Parent>['range']): Parent =>
    builder.element(parent, name, attributes, () => html.slice(range.start, range.end));
  const cursor = { at: 0 };

  while (cursor.at < html.length) {
    const start = html.indexOf('<', cursor.at);
    const text = readText(html.slice(cursor.at, start === -1 ? html.length : start));
    const current = open[open.length - 1];

    if (text === null) {
      return false;
    }
    if (text !== '') {
      builder.text(current.node, text);
    }
    if (start === -1) {
      break;
    }

    const end = html.indexOf('>', start);
    const tag = html.slice(start + 1, end);

    if (end === -1) {
      return false;
    }
    cursor.at = end + 1;

    if (tag === 'br') {
      add(current.node, tag, [], { start, end: cursor.at });
      continue;
    }
    if (tag === `/${current.name}` && open.length > 1) {
      current.range.end = cursor.at;
      open.pop();
      continue;
    }

    const space = tag.indexOf(' ');
    const name = space === -1 ? tag : tag.slice(0, space);
    const attributes = space === -1 ? [] : readAttributes(tag.slice(space));

    if (attributes === null || !PLAIN_TAGS.has(name) || (name === 'a' && open.some((parent) => parent.name === name))) {
      return false;
    }

    const range = { start, end: start };

    open.push({ name, node: add(current.node, name, attributes, range), range });
  }

  return open.length === 1;
};

const TREE: InlineBuilder<ParentNode> = {
  text: (parent, value) => appendChild(parent, createTextNode(value)),
  element: (parent, name, attributes) => {
    const element = createElement(name, NS.HTML, attributes);

    appendChild(parent, element);

    return element;
  },
};

/**
 * {@link buildPlainInline} into the tree the full parser builds, or null. Most
 * stored text is like this, and in a server's script engine the full parser is
 * many times slower.
 */
export const readPlainInline = (html: string): DocumentFragment | null => {
  const fragment = createDocumentFragment();

  return buildPlainInline<ParentNode>(html, fragment, TREE) ? fragment : null;
};
