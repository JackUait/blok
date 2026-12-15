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
// The parser reads these as text, but a browser with scripting off (or another parser) may read markup.
const RAW_TEXT = new Set(['noscript', 'noembed', 'noframes', 'xmp', 'iframe']);
// Lower case: the parser gives SVG names in camel case (animateMotion).
const ANIMATIONS = new Set(['set', 'animate', 'animatemotion', 'animatetransform', 'animatecolor']);
// What an animation may change. Anything else (href, filter, mask, cursor) can make it load.
const SAFE_ANIMATION_TARGETS = new Set([
  'opacity', 'fill-opacity', 'stroke-opacity', 'transform', 'x', 'y', 'cx', 'cy', 'r', 'rx', 'ry',
  'width', 'height', 'stroke-width', 'offset', 'points', 'd', 'fill', 'stroke', 'color', 'stop-color',
]);

/**
 * Stands for HTML whose loads this port cannot list. It is not an http(s) URL, so `allows` must
 * refuse it by name; the gate shows it as the URL it refused.
 */
const UNREADABLE = 'blok:html-the-media-check-cannot-read';

// More candidates than any real srcset; past it the port refuses rather than parse agent-sized input.
const MAX_SRCSET_CANDIDATES = 64;

const isSrcsetGap = (char: string): boolean => char === ',' || /\s/.test(char);

/**
 * Split as a browser does: a URL keeps the commas inside it, and descriptors run to a comma
 * outside brackets. Walks one index over the string: the agent picks the srcset, and goja, Jint
 * and QuickJS have small stacks.
 */
const srcsetUrls = (value: string): string[] => {
  const urls: string[] = [];
  const at = { index: 0 };
  const skip = (stop: (char: string) => boolean): number => {
    const start = at.index;

    while (at.index < value.length && !stop(value[at.index])) {
      at.index += 1;
    }

    return start;
  };

  for (;;) {
    skip(char => !isSrcsetGap(char));
    if (at.index === value.length) {
      return urls;
    }
    if (urls.length === MAX_SRCSET_CANDIDATES) {
      return [UNREADABLE];
    }
    const raw = value.slice(skip(char => /\s/.test(char)), at.index);
    const url = raw.replace(/,+$/, '');

    if (url.includes(',')) {
      return [UNREADABLE];
    }
    urls.push(url);
    // A URL that ended in commas has no descriptors.
    const descriptors = raw === url ? value.slice(skip(char => char === ','), at.index) : '';

    if (descriptors.includes('(') || descriptors.includes(')')) {
      return [UNREADABLE];
    }
  }
};

/** The first index at or after `from` where `stop` holds, or the length. */
const scanTo = (css: string, from: number, stop: (char: string) => boolean): number => {
  const at = { index: from };

  while (at.index < css.length && !stop(css[at.index])) {
    at.index += 1;
  }

  return at.index;
};

const skipSpace = (css: string, from: number): number => scanTo(css, from, char => !/\s/.test(char));

/**
 * One `url(...)` whose name ends before `from`: its URL and where it ends, or null when it is
 * not a plain quoted or unquoted URL. A scan, not a regex: a backtracking regex here took
 * seconds on a few thousand spaces an agent can write.
 */
const cssUrlAt = (css: string, from: number): { url: string; end: number } | null => {
  const start = skipSpace(css, from);
  const quote = css[start] === '"' || css[start] === "'" ? css[start] : '';
  const urlStart = start + quote.length;
  const urlEnd = scanTo(css, urlStart, char => (quote === '' ? `'")`.includes(char) : char === quote));
  const url = css.slice(urlStart, urlEnd);

  if (urlEnd === css.length || /['")]/.test(url)) {
    return null;
  }
  const close = quote === '' ? urlEnd : skipSpace(css, urlEnd + 1);

  return css[close] === ')' ? { url, end: close + 1 } : null;
};

/** Fails closed on CSS it might misread: escapes, imports, image-set, a url( it cannot read. */
const cssUrls = (css: string): string[] => {
  const lower = css.toLowerCase();

  if (css.includes('\\') || lower.includes('@import') || lower.includes('image-set(')) {
    return [UNREADABLE];
  }
  const urls: string[] = [];
  const at = { index: lower.indexOf('url(') };

  while (at.index !== -1) {
    const found = cssUrlAt(css, at.index + 'url('.length);

    if (found === null) {
      return [UNREADABLE];
    }
    urls.push(found.url);
    at.index = lower.indexOf('url(', found.end);
  }

  // A url( inside a URL it read is one this scan skipped.
  return lower.split('url(').length - 1 === urls.length ? urls : [UNREADABLE];
};

const isElement = (node: HtmlChildNode): node is HtmlElement => 'tagName' in node;

/** Every node below `nodes`, template content too. A loop: the parser does not cap nesting depth. */
const descendants = (nodes: readonly HtmlChildNode[]): HtmlChildNode[] => {
  const found: HtmlChildNode[] = [];
  const pending = [...nodes].reverse();

  for (;;) {
    const node = pending.pop();

    if (node === undefined) {
      return found;
    }
    found.push(node);
    if (isElement(node)) {
      const inner = 'content' in node ? [...node.childNodes, ...node.content.childNodes] : node.childNodes;

      // One at a time: spreading a huge child list into push() overflows the stack.
      [...inner].reverse().forEach(child => pending.push(child));
    }
  }
};

/**
 * The element's own text, or null when it holds markup. In HTML these elements hold only text;
 * an element inside (SVG style) is markup this port does not read.
 */
const textOf = (element: HtmlElement): string | null =>
  element.childNodes.some(isElement)
    ? null
    : element.childNodes.map(child => (child.nodeName === '#text' && 'value' in child ? child.value : '')).join('');

const animationUrls = (element: HtmlElement): string[] => {
  const attribute = (name: string): string | undefined => element.attrs.find(attr => attr.name.toLowerCase() === name)?.value;
  const target = attribute('attributename')?.trim().toLowerCase();
  // animateMotion moves along a path and names no attribute.
  const safeTarget = target === undefined
    ? element.tagName.toLowerCase() === 'animatemotion'
    : SAFE_ANIMATION_TARGETS.has(target);
  const values = [attribute('from'), attribute('to'), attribute('by'), ...(attribute('values') ?? '').split(';')]
    .flatMap(value => value === undefined || value.trim() === '' ? [] : [value.trim()]);

  // A color may be a url( to a paint server.
  if (!safeTarget || values.some(value => value.toLowerCase().includes('url('))) {
    return [UNREADABLE];
  }

  return values;
};

/** What one attribute loads, by its name. */
const attributeUrls = (tag: string, name: string, value: string): string[] => {
  if (name === 'srcset' || name === 'imagesrcset') {
    return srcsetUrls(value);
  }
  if (name === 'style') {
    return cssUrls(value);
  }
  // HTML this port never parses.
  if (name === 'srcdoc') {
    return [UNREADABLE];
  }
  if (name === 'href' || name === 'xlink:href') {
    if (HREF_LOADS.has(tag)) {
      return [value];
    }

    // <base href> moves every relative URL to another server.
    return tag === 'base' ? [UNREADABLE] : [];
  }

  return LOADING_ATTRIBUTES.has(name) ? [value] : [];
};

const elementUrls = (element: HtmlElement): string[] => {
  const tag = element.tagName.toLowerCase();
  // The parser moves `xlink:href` to name `href` with prefix `xlink`.
  const fromAttributes = element.attrs.flatMap((attr) => {
    const name = attr.name.toLowerCase();
    // SVG fill, filter, mask, clip-path, marker-* and cursor load a url( too.
    const fromUrlValue = name !== 'style' && attr.value.toLowerCase().includes('url(') ? cssUrls(attr.value) : [];

    return [...attributeUrls(tag, name, attr.value), ...fromUrlValue];
  });

  const fromTag = ((): string[] => {
    const text = tag === 'style' || RAW_TEXT.has(tag) ? textOf(element) : '';

    if (text === null) {
      return [UNREADABLE];
    }
    if (tag === 'style') {
      return cssUrls(text);
    }
    if (RAW_TEXT.has(tag)) {
      return text.trim() === '' ? [] : [UNREADABLE];
    }

    return ANIMATIONS.has(tag) ? animationUrls(element) : [];
  })();

  return [...fromAttributes, ...fromTag];
};

// Template content too: the editor's DOMParser skips it, but listing more only refuses more.
const nodeUrls = (nodes: readonly HtmlChildNode[]): string[] =>
  descendants(nodes).flatMap(node => (isElement(node) ? elementUrls(node) : []));

/** Every URL `html` would load once rendered, or UNREADABLE for what this cannot tell. */
const urlsInHtml = (html: string): string[] => nodeUrls(parseFragment(html).childNodes);

/**
 * Undefined when the option is absent or an empty list: nothing is checked. Any other value that
 * is not a list of strings refuses every server URL, and so does a list of only bad entries.
 */
export const mediaOriginsPort = (origins: unknown): MediaPort | undefined => {
  if (origins === undefined || (Array.isArray(origins) && origins.length === 0)) {
    return undefined;
  }
  const entries: unknown[] = Array.isArray(origins) ? origins : [];
  const readable = Array.isArray(origins) && entries.every(entry => typeof entry === 'string');
  const allowed = new Set(readable ? entries.flatMap(entry => {
    const origin = typeof entry === 'string' ? mediaOriginOf(entry) : null;

    return origin === null ? [] : [origin];
  }) : []);

  return {
    allows: (url) => {
      if (url === UNREADABLE) {
        return false;
      }
      const server = mediaServerOf(url);

      if (typeof server === 'string') {
        return server === 'none';
      }

      return allowed.has(server.scheme) || allowed.has(server.origin);
    },
    urlsInHtml,
  };
};
