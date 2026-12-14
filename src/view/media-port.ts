/**
 * The `mediaOrigins` start option as an agent media port, for runtimes with no DOM (blok-mcp and
 * the server runtime bundle). It mirrors the editor's port in editor-ports.ts.
 */
import { parseFragment } from '../html';
import type { ChildNode as HtmlChildNode, Element as HtmlElement } from '../html';

import { mediaOriginOf, mediaServerOf } from '../shared/mcp/media-origins';
import type { AgentPorts } from '../shared/agent/types';

type MediaPort = NonNullable<AgentPorts['media']>;

// href loads only on these; on <a> it is a link.
const HREF_LOADS = new Set(['image', 'use', 'feimage', 'link']);
const LOADING_ATTRIBUTES = new Set(['src', 'poster', 'data', 'background']);
const CSS_URL = /url\(\s*(['"]?)([^'")]*)\1\s*\)/gi;

const srcsetUrls = (value: string): string[] =>
  value.split(',').map(candidate => candidate.trim().split(/\s+/)[0]).filter(url => url !== '');

const cssUrls = (css: string): string[] => [...css.matchAll(CSS_URL)].map(match => match[2]);

const isElement = (node: HtmlChildNode): node is HtmlElement => 'tagName' in node;

const textOf = (element: HtmlElement): string =>
  element.childNodes.map(child => (child.nodeName === '#text' && 'value' in child ? child.value : '')).join('');

const elementUrls = (element: HtmlElement): string[] => {
  const tag = element.tagName.toLowerCase();
  // The parser moves `xlink:href` to name `href` with prefix `xlink`.
  const fromAttributes = element.attrs.flatMap((attr) => {
    const name = attr.name.toLowerCase();

    if (name === 'srcset' || name === 'imagesrcset') {
      return srcsetUrls(attr.value);
    }
    if (name === 'style') {
      return cssUrls(attr.value);
    }
    if (name === 'href' || name === 'xlink:href') {
      return HREF_LOADS.has(tag) ? [attr.value] : [];
    }

    return LOADING_ATTRIBUTES.has(name) ? [attr.value] : [];
  });

  return tag === 'style' ? [...fromAttributes, ...cssUrls(textOf(element))] : fromAttributes;
};

// Template content too: the editor's DOMParser skips it, but listing more only refuses more.
const nodeUrls = (nodes: readonly HtmlChildNode[]): string[] => nodes.flatMap((node) => {
  if (!isElement(node)) {
    return [];
  }
  const inner = 'content' in node ? [...node.childNodes, ...node.content.childNodes] : node.childNodes;

  return [...elementUrls(node), ...nodeUrls(inner)];
});

/** Every URL `html` would load once rendered. */
const urlsInHtml = (html: string): string[] => nodeUrls(parseFragment(html).childNodes);

/**
 * Undefined for no list or an empty one: nothing is checked. Entries that are not origins or
 * schemes are dropped, so a list of only bad entries refuses every server URL.
 */
export const mediaOriginsPort = (origins: readonly unknown[] | undefined): MediaPort | undefined => {
  if (origins === undefined || origins.length === 0) {
    return undefined;
  }
  const allowed = new Set(origins.flatMap(entry => {
    const origin = typeof entry === 'string' ? mediaOriginOf(entry) : null;

    return origin === null ? [] : [origin];
  }));

  return {
    allows: (url) => {
      const server = mediaServerOf(url);

      if (typeof server === 'string') {
        return server === 'none';
      }

      return allowed.has(server.scheme) || allowed.has(server.origin);
    },
    urlsInHtml,
  };
};
