/**
 * Blok's HTML parser: parse5's results, without the DOM and without parse5.
 */
import { Parser } from './parser';
import { readPlainInline } from './plain-inline';
import { NS } from './tags';
import type { Document, DocumentFragment, Element } from './tree';

/** Parses a whole document, as parse5's `parse` does with its default options. */
export const parse = (html: string): Document => Parser.parse(html);

/**
 * Parses a fragment. Without a context element it parses inside a `<template>`,
 * as parse5's `parseFragment` does.
 */
export function parseFragment(html: string): DocumentFragment;
export function parseFragment(context: Element, html: string): DocumentFragment;
export function parseFragment(contextOrHtml: Element | string, html?: string): DocumentFragment {
  const [context, source] = typeof contextOrHtml === 'string' ? [null, contextOrHtml] : [contextOrHtml, html ?? ''];
  // Both contexts read inline markup as a body does. Others, like a select or a foreign element, do not.
  const readsAsBody = context === null || (context.tagName === 'div' && context.namespaceURI === NS.HTML);
  const plain = readsAsBody ? readPlainInline(source) : null;

  if (plain !== null) {
    return plain;
  }

  const parser = Parser.getFragmentParser(context);

  parser.tokenizer.write(source);

  return parser.getFragment();
}

export { buildPlainInline } from './plain-inline';
export type { InlineBuilder } from './plain-inline';
export * from './tree';
export { NS, DOCUMENT_MODE, TAG_ID, getTagID } from './tags';
export type { Attribute } from './token';
export { serialize, serializeOuter } from './serializer';
