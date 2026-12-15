/**
 * Pre-process Notion clipboard HTML before sanitization.
 *
 * Notion encodes block/inline state with classes (`to-do-list`, `checkbox-on`,
 * `toggle`, `callout`, `block-color-*`) and non-semantic markup that Blok's
 * sanitizer strips.  This function rewrites that markup into Blok's allowed
 * semantic tag set BEFORE the sanitizer runs.  It mirrors
 * `preprocessGoogleDocsHtml` and is a no-op when the source is not Notion.
 *
 * Scope note: this is the HTML *fallback* path (Notion desktop app /
 * cross-browser paste).  The higher-fidelity path parses Notion's proprietary
 * `text/_notion-blocks-v3-production` JSON flavor directly when present
 * (web→web); see docs/plans/2026-06-22-notion-paste-migration-design.md §4.1b.
 *
 * @param html - raw clipboard HTML string
 * @returns preprocessed HTML string (unchanged when not Notion)
 */
import { parseUntrustedHtml } from '../../utils/inert-html';

import { CALLOUT_EMOJI_ATTR } from './callout-emoji-attr';

export function preprocessNotionHtml(html: string): string {
  const wrapper = parseUntrustedHtml(html);

  if (!isNotionClipboard(wrapper)) {
    return html;
  }

  normalizeInlineMarks(wrapper);
  convertEscapedAsides(wrapper);

  return wrapper.innerHTML;
}

/**
 * Centralized Notion clipboard signature.  This is the ONE place to update
 * when Notion changes its class names.
 */
const NOTION_SIGNATURE_SELECTOR = [
  'figure.callout',
  'ul.to-do-list',
  'ul.toggle',
  'ol.numbered-list',
  'ul.bulleted-list',
  '.notion-text-equation-token',
  '[class*="block-color-"]',
  'figure.equation',
].join(', ');

/**
 * Whether the pasted markup originated from Notion.
 */
function isNotionClipboard(wrapper: HTMLElement): boolean {
  return wrapper.querySelector(NOTION_SIGNATURE_SELECTOR) !== null || hasNotionCopyComment(wrapper);
}

/** Notion's Markdown-like fallback ends with `<!-- notionvc: <uuid> -->`. */
function hasNotionCopyComment(wrapper: HTMLElement): boolean {
  return Array.from(wrapper.childNodes).some((node) => node.nodeType === Node.COMMENT_NODE && /^\s*notionvc:/.test(node.textContent ?? ''));
}

const ASIDE_OPEN = '<aside>';
const ASIDE_CLOSE = '</aside>';
const LEADING_ICON = /^\s*(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s+/u;

const isOpenLine = (el: Element): boolean => el.tagName === 'P' && (el.textContent ?? '').trimStart().startsWith(ASIDE_OPEN);
const isCloseLine = (el: Element): boolean => el.tagName === 'P' && (el.textContent ?? '').trim() === ASIDE_CLOSE;

/** The `</aside>` line that closes `open`, counting callouts nested in it. */
function closingLine(open: Element): Element | null {
  const find = (el: Element | null, depth: number): Element | null => {
    if (el === null) {
      return null;
    }
    if (isCloseLine(el)) {
      return depth === 0 ? el : find(el.nextElementSibling, depth - 1);
    }

    return find(el.nextElementSibling, isOpenLine(el) ? depth + 1 : depth);
  };

  return find(open.nextElementSibling, 0);
}

/**
 * Notion's fallback writes a callout as escaped text: a `<p>` starting with
 * "<aside>", a line break, the icon and the first line, then the callout's
 * blocks, then a `<p>` holding "</aside>". This rebuilds the `<aside>`, with
 * the icon on it and the first line as its first paragraph. The fallback has
 * no callout color, so none is set: a guessed gray would be wrong for the rest.
 */
function convertEscapedAsides(wrapper: HTMLElement): void {
  const open = Array.from(wrapper.querySelectorAll('p')).find(isOpenLine);
  const close = open === undefined ? null : closingLine(open);

  if (open === undefined || close === null) {
    return;
  }

  const aside = open.ownerDocument.createElement('aside');
  const firstLine = open.cloneNode(true) as Element;

  dropOpenMarker(firstLine);
  const icon = takeLeadingIcon(firstLine);

  if (icon !== null) {
    aside.setAttribute(CALLOUT_EMOJI_ATTR, icon);
  }
  if ((firstLine.textContent ?? '').trim() !== '' || firstLine.querySelector('img') !== null) {
    aside.appendChild(firstLine);
  }
  while (open.nextSibling !== null && open.nextSibling !== close) {
    aside.appendChild(open.nextSibling);
  }
  close.remove();
  open.replaceWith(aside);
  // Inner callouts now sit in the aside; the next pass finds them.
  convertEscapedAsides(wrapper);
}

/** Removes the "<aside>" text and the line break after it. */
function dropOpenMarker(line: Element): void {
  const text = line.firstChild;

  if (text?.nodeType === Node.TEXT_NODE) {
    text.textContent = (text.textContent ?? '').replace(/^\s*<aside>/, '');
    if ((text.textContent ?? '').trim() === '') {
      text.remove();
    }
  }
  if (line.firstChild instanceof Element && line.firstChild.tagName === 'BR') {
    line.firstChild.remove();
  }
}

/** Takes the callout's icon off the start of its first line. */
function takeLeadingIcon(line: Element): string | null {
  const text = line.firstChild;
  const match = text?.nodeType === Node.TEXT_NODE ? LEADING_ICON.exec(text.textContent ?? '') : null;

  if (text === null || match === null) {
    return null;
  }
  text.textContent = (text.textContent ?? '').slice(match[0].length);
  if (text.textContent === '') {
    text.remove();
  }

  return match[1];
}

/**
 * Rewrite inline marks that Blok's sanitizer strips into allowed equivalents.
 *
 * Notion emits strikethrough as `<del>`/`<strike>`, but Blok's strikethrough
 * inline tool only whitelists `<s>` — so the others are dropped unless rewritten.
 */
function normalizeInlineMarks(wrapper: HTMLElement): void {
  wrapper.querySelectorAll('del, strike').forEach((el) => {
    // Created in el's own (inert) document: a live <s> would load whatever the
    // pasted markup carries the moment its innerHTML is written.
    const s = el.ownerDocument.createElement('s');

    s.innerHTML = el.innerHTML;
    el.replaceWith(s);
  });
}
