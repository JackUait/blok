/**
 * The `mediaOrigins` start option as an agent media port, for runtimes with no DOM (blok-mcp and
 * the server runtime bundle). It mirrors the editor's port in editor-ports.ts.
 */
import { parseFragment } from '../html';
import type { ChildNode as HtmlChildNode, Element as HtmlElement } from '../html';

import { cssUrlMatches } from '../shared/agent/css-urls';
import { mediaOriginOf, mediaServerOf } from '../shared/mcp/media-origins';
import type { AgentPorts } from '../shared/agent/types';

type MediaPort = NonNullable<AgentPorts['media']>;

// href loads only on these; on <a> it is a link.
const HREF_LOADS = new Set(['image', 'use', 'feimage', 'link']);
const LOADING_ATTRIBUTES = new Set(['src', 'poster', 'data', 'background']);
// SVG presentation attributes that take a url(). cursor loads on any element.
const URL_VALUE_ATTRIBUTES = new Set(['fill', 'stroke', 'filter', 'mask', 'clip-path', 'marker', 'marker-start', 'marker-mid', 'marker-end', 'cursor']);
const ANIMATION_VALUES = new Set(['from', 'to', 'by', 'values']);
// The parser reads these as text, but a browser with scripting off (or another parser) may read markup.
const RAW_TEXT = new Set(['noscript', 'noembed', 'noframes', 'xmp', 'iframe']);
// Lower case: the parser gives SVG names in camel case (animateMotion).
const ANIMATIONS = new Set(['set', 'animate', 'animatemotion', 'animatetransform', 'animatecolor']);
// Paint and colour may name a url() paint server, so their values must be plain colours.
const COLOUR_ANIMATION_TARGETS = new Set(['fill', 'stroke', 'color', 'stop-color', 'flood-color', 'lighting-color']);
// What an animation may change. Anything else (href, filter, mask, cursor) can make it load.
const SAFE_ANIMATION_TARGETS = new Set([
  ...COLOUR_ANIMATION_TARGETS,
  'opacity', 'fill-opacity', 'stroke-opacity', 'transform', 'x', 'y', 'cx', 'cy', 'r', 'rx', 'ry',
  'width', 'height', 'stroke-width', 'offset', 'points', 'd',
]);
// Hex, rgb()/hsl() with numbers, or a keyword (a named colour, none, currentColor, inherit).
const PLAIN_COLOUR = /^(?:#[0-9a-f]{3,8}|(?:rgba?|hsla?)\([0-9a-z.,%/+\-\s]*\)|[a-z]+)$/i;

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

/** Fails closed on CSS it might misread: escapes, imports, image-set, a url( it cannot read. */
const cssUrls = (css: string): string[] => {
  const lower = css.toLowerCase();

  if (css.includes('\\') || lower.includes('@import') || lower.includes('image-set(')) {
    return [UNREADABLE];
  }
  const { urls, names } = cssUrlMatches(css);

  // A name it did not match, or one inside a URL it did, is a url( this cannot read.
  return urls.length === names ? urls : [UNREADABLE];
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

  const plainColours = target === undefined || !COLOUR_ANIMATION_TARGETS.has(target) || values.every(value => PLAIN_COLOUR.test(value));

  if (!safeTarget || !plainColours || values.some(value => value.toLowerCase().includes('url('))) {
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

/**
 * Whether the browser reads this attribute as a URL or CSS that may load. Other attributes
 * (an <a> href, a title) load nothing, so a backslash or url( in them is just text.
 */
const isLoadAttribute = (tag: string, name: string): boolean =>
  LOADING_ATTRIBUTES.has(name)
  || URL_VALUE_ATTRIBUTES.has(name)
  || name === 'srcset' || name === 'imagesrcset'
  || ((name === 'href' || name === 'xlink:href') && (HREF_LOADS.has(tag) || tag === 'base'))
  || (ANIMATIONS.has(tag) && ANIMATION_VALUES.has(name));

const elementUrls = (element: HtmlElement): string[] => {
  const tag = element.tagName.toLowerCase();
  // The parser moves `xlink:href` to name `href` with prefix `xlink`.
  const fromAttributes = element.attrs.flatMap((attr) => {
    const name = attr.name.toLowerCase();

    if (name === 'style' || !isLoadAttribute(tag, name)) {
      return attributeUrls(tag, name, attr.value);
    }
    // A CSS escape (u\72l) hides a url( from this check, and a URL parser reads \ as /.
    // The parser has already turned NUL into U+FFFD.
    if (attr.value.includes('\\')) {
      return [UNREADABLE];
    }
    const fromUrlValue = attr.value.toLowerCase().includes('url(') ? cssUrls(attr.value) : [];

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
