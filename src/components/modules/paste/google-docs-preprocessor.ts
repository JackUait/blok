import { mapToNearestPresetColor } from '../../utils/color-mapping';
import { normalizeInlineMarkupIn } from '../../utils/inline-normalization';
import {
  isDefaultDarkBackground as isDefaultDarkBackgroundShared,
  isDefaultWhiteBackground as isDefaultWhiteBackgroundShared,
  isInvisibleBackground,
  isNearBlackText,
} from '../../utils/default-page-colors';

import { COLUMNS_CANDIDATE_ATTR } from './constants';
import { parseUntrustedHtml } from '../../utils/inert-html';
import { trimTrailingBreaks } from '../../utils/trailing-breaks';
import { isSpacerParagraph } from '../../utils/spacer-paragraph';
import { ownPastedCells, ownPastedRows } from '../../../tools/table/table-cell-paste';
import { isSafeCssColor } from '../../../shared/css-color';
import { docsFillName, PASTE_FILL_ATTR } from './paste-fill';

/**
 * Pre-process Google Docs clipboard HTML before sanitization.
 *
 * Google Docs wraps content in `<b id="docs-internal-guid-...">` and
 * encodes formatting as inline styles on `<span>` elements rather than
 * semantic tags.  The sanitizer strips `<span>` (not in the allowed
 * config), destroying formatting.  This function converts style-based
 * spans to `<b>`/`<i>`/`<mark>` BEFORE the sanitizer runs.
 *
 * @param html - raw clipboard HTML string
 * @param options.keepTables - skip the layout-table passes (unwrap, columns
 *   stamp): a paste into a table cell keeps every table a table
 * @returns preprocessed HTML string
 */
export function preprocessGoogleDocsHtml(html: string, { keepTables = false }: { keepTables?: boolean } = {}): string {
  const wrapper = parseUntrustedHtml(html);

  // A fill stamp is ours to write: any other source's copy of it is dropped.
  wrapper.querySelectorAll(`[${PASTE_FILL_ATTR}]`).forEach((el) => el.removeAttribute(PASTE_FILL_ATTR));

  const isGoogleDocs = unwrapGoogleDocsContent(wrapper);

  if (isGoogleDocs) {
    // Before promoteImages: the checkbox is an <img> it would lift out of the item.
    convertChecklistCheckboxes(wrapper);
    stampBlockFills(wrapper);
    rebaseListLevels(wrapper);
  }

  convertGoogleDocsStyles(wrapper, isGoogleDocs);

  if (isGoogleDocs) {
    unwrapDocInternalLinks(wrapper);
  }

  if (isGoogleDocs && !keepTables) {
    unwrapLayoutSingleColumnTables(wrapper);
  }

  /**
   * Unwrapping `<p>` line-boundaries inside table cells is a property of the
   * cell HTML, not of the source app: Word, Notion exports, and generic web
   * tables all wrap each cell line in its own `<p>` exactly like Google Docs.
   * The sanitizer strips `<p>` (not in the allowed config), so if this only ran
   * for Google-Docs-flagged HTML every other source lost its in-cell line
   * breaks. Run it for all pasted HTML.
   */
  convertTableCellParagraphs(wrapper);

  if (isGoogleDocs && !keepTables) {
    stampColumnsCandidateTables(wrapper);
  }

  if (isGoogleDocs) {
    promoteImages(wrapper);
  }

  /**
   * The conversion above is per-`<span>`, because that is the only unit the
   * source gives us — and Google Docs writes a separate span for every text
   * run, including runs holding just a `<br>` or a single space. Collapse the
   * resulting identical neighbours here, at the point that creates them, so
   * every consumer of this function (paste and the CLI converter alike) gets
   * the collapsed form.
   */
  normalizeInlineMarkupIn(wrapper);

  return wrapper.innerHTML;
}

/**
 * Promote every `<img>` under the wrapper to a top-level sibling.
 *
 * Google Docs pastes images wrapped inside a `<p>` (often further nested
 * under `<span>`s).  The paste pipeline splits top-level siblings into
 * separate blocks, so an `<img>` buried inside a `<p>` never gets a chance
 * to become its own image block.  This splits each enclosing ancestor at
 * the image boundary so the `<img>` ends up as a direct child of the
 * wrapper, with any before/after content preserved in clones of the
 * original ancestors.
 */
function findTopLevelAncestor(node: Element, wrapper: HTMLElement): Element | null {
  const parent = node.parentElement;

  if (parent === null) {
    return null;
  }

  return parent === wrapper ? node : findTopLevelAncestor(parent, wrapper);
}

/**
 * Shallow-clone `parent` and move every sibling before `pivot` into the clone.
 * Returns the clone (or null if it would be empty and `carry` is null).
 */
function buildBeforeHalf(parent: Element, pivot: Node, carry: Node | null): Element | null {
  const clone = parent.cloneNode(false) as Element;
  const siblings: Node[] = [];

  for (const child of Array.from(parent.childNodes)) {
    if (child === pivot) break;
    siblings.push(child);
  }

  siblings.forEach((sib) => clone.appendChild(sib));

  if (carry !== null) {
    clone.appendChild(carry);
  }

  return clone.childNodes.length > 0 ? clone : null;
}

/**
 * Shallow-clone `parent` and move every sibling after `pivot` into the clone,
 * preceded by an inner `carry` node if present.
 */
function buildAfterHalf(parent: Element, pivot: Node, carry: Node | null): Element | null {
  const clone = parent.cloneNode(false) as Element;
  const allChildren = Array.from(parent.childNodes);
  const pivotIndex = allChildren.findIndex((child) => child === pivot);
  const siblings = allChildren.slice(pivotIndex + 1);

  if (carry !== null) {
    clone.appendChild(carry);
  }

  siblings.forEach((sib) => clone.appendChild(sib));

  return clone.childNodes.length > 0 ? clone : null;
}

/**
 * Walk up from `img` to `topLevel`, splitting each ancestor at the image boundary.
 * Returns the before/after halves (clones of original ancestors, minus the image).
 */
function splitAncestorsAroundImage(img: Element, topLevel: Element): { before: Node | null; after: Node | null } {
  const reduce = (current: Element, before: Node | null, after: Node | null): { before: Node | null; after: Node | null } => {
    if (current === topLevel) return { before, after };

    const parent = current.parentElement;

    if (parent === null) return { before, after };

    const nextBefore = buildBeforeHalf(parent, current, before);
    const nextAfter = buildAfterHalf(parent, current, after);

    return reduce(parent, nextBefore, nextAfter);
  };

  return reduce(img, null, null);
}

function hasTableAncestorWithin(node: Element, wrapper: HTMLElement): boolean {
  const parent = node.parentElement;

  if (parent === null || parent === wrapper) {
    return false;
  }

  if (parent.tagName === 'TABLE') {
    return true;
  }

  return hasTableAncestorWithin(parent, wrapper);
}

function promoteImages(wrapper: HTMLElement): void {
  const imgs = Array.from(wrapper.querySelectorAll('img'));

  for (const img of imgs) {
    /**
     * Images inside a <table> must stay in their cell. Promoting them would
     * split the table around the image boundary, destroying the original
     * row/column layout and scattering the cell contents across half-tables.
     */
    if (hasTableAncestorWithin(img, wrapper)) continue;

    const topLevel = findTopLevelAncestor(img, wrapper);

    if (!topLevel) continue;

    const { before, after } = splitAncestorsAroundImage(img, topLevel);
    const frag = document.createDocumentFragment();

    if (before) frag.appendChild(before);
    frag.appendChild(img);
    if (after) frag.appendChild(after);

    topLevel.replaceWith(frag);
  }
}

/**
 * Strip Google Docs wrapper elements to expose underlying content.
 * Google Docs wraps clipboard HTML in `<b id="docs-internal-guid-...">`.
 * Content may be split across multiple child `<div>` elements (e.g. one
 * per table), so all children are moved out of the wrapper.
 *
 * @returns true if Google Docs content was detected
 */
function unwrapGoogleDocsContent(wrapper: HTMLElement): boolean {
  const googleDocsWrapper = wrapper.querySelector<HTMLElement>('b[id^="docs-internal-guid-"]');

  if (!googleDocsWrapper) {
    return false;
  }

  const fragment = document.createDocumentFragment();

  while (googleDocsWrapper.firstChild) {
    fragment.appendChild(googleDocsWrapper.firstChild);
  }

  googleDocsWrapper.replaceWith(fragment);

  return true;
}

/**
 * Give each Docs checklist item a checkbox input, the form the list tool reads
 * a checklist and its checked state from. It replaces the checkbox picture; a
 * range that ends inside an item copies no picture at all.
 */
function convertChecklistCheckboxes(wrapper: HTMLElement): void {
  for (const item of Array.from(wrapper.querySelectorAll('li[role="checkbox"]'))) {
    const picture = Array.from(item.children).find((child) => child.tagName === 'IMG');
    const input = item.ownerDocument.createElement('input');

    input.setAttribute('type', 'checkbox');
    if (item.getAttribute('aria-checked') === 'true') {
      input.setAttribute('checked', '');
    }
    if (picture === undefined) {
      item.prepend(input);
    } else {
      picture.replaceWith(input);
    }
  }
}

/** Docs strikes a checked item's text itself; that line-through is not a mark. */
const isCheckedChecklistText = (node: Element): boolean =>
  node.closest('li[role="checkbox"][aria-checked="true"]') !== null;

/**
 * Stamp each shaded paragraph or heading with its preset fill. A list item's
 * shading sits on the `<p>` inside it, but the list tool receives the `<li>`.
 * Table cells keep their own color handling.
 */
function stampBlockFills(wrapper: HTMLElement): void {
  for (const block of Array.from(wrapper.querySelectorAll('p, h1, h2, h3, h4, h5, h6'))) {
    const color = readBackgroundColor(block.getAttribute('style') ?? '');
    const name = color === undefined || block.closest('td, th') !== null ? null : docsFillName(color);

    if (name !== null) {
      (block.closest('li') ?? block).setAttribute(PASTE_FILL_ATTR, name);
    }
  }
}

/**
 * A list copied from inside Docs keeps its levels (`aria-level="2"`), as if
 * the user had built it at the top: the shallowest pasted level moves to 1,
 * and an item never sits more than one level below the item before it in the
 * same run of lists (a run starting at level 2 has no item to nest under).
 */
function rebaseListLevels(wrapper: HTMLElement): void {
  const items = Array.from(wrapper.querySelectorAll('li[aria-level]')).filter((item) => item.closest('td, th') === null);
  const levels = items.map((item) => Number(item.getAttribute('aria-level')));

  if (levels.length === 0 || levels.some((level) => !Number.isInteger(level) || level < 1)) {
    return;
  }
  const shift = Math.min(...levels) - 1;
  const run = { top: null as Element | null, level: 0 };

  items.forEach((item, i) => {
    const top = findTopLevelAncestor(item, wrapper);
    const continuesRun = top === run.top || (run.top !== null && run.top.nextElementSibling === top);
    const level = Math.min(levels[i] - shift, (continuesRun ? run.level : 0) + 1);

    run.top = top;
    run.level = level;
    if (level !== levels[i]) {
      item.setAttribute('aria-level', String(level));
    }
  });
}


/** A link to a heading or bookmark inside a Docs document. */
const DOC_INTERNAL_LINK = /^https:\/\/docs\.google\.com\/document\/d\/[^/?#]+[^#]*#(?:heading|bookmark)=/i;

/**
 * Keep only the text of links to a Docs document's own headings and
 * bookmarks: their target is not in Blok. Runs after the style pass, which
 * already dropped the link's own color and underline.
 *
 * A contents or captions entry is such a link with a tab and a page number
 * (or "content not found") after it. Pages mean nothing in Blok, so the tab
 * and what follows it go too.
 */
function unwrapDocInternalLinks(wrapper: HTMLElement): void {
  for (const anchor of Array.from(wrapper.querySelectorAll('a[href]'))) {
    if (!DOC_INTERNAL_LINK.test(anchor.getAttribute('href') ?? '')) {
      continue;
    }
    const tab = anchor.querySelector('.Apple-tab-span');
    const last = anchor.lastChild;

    if (tab !== null && last !== null) {
      const pageRef = anchor.ownerDocument.createRange();

      pageRef.setStartBefore(tab);
      pageRef.setEndAfter(last);
      pageRef.deleteContents();
    }
    anchor.replaceWith(...Array.from(anchor.childNodes));
  }
}

/**
 * Determine the background-color style declaration for a Google Docs element.
 *
 * When a background color is present, it is mapped to the nearest preset.
 * When only a foreground color is present, an explicit `transparent` background
 * is returned so the mark element doesn't inherit an unwanted background.
 */
function resolveBackgroundStyle(hasBgColor: boolean, hasColor: boolean, mappedBg: string): string {
  if (hasBgColor) {
    return `background-color: ${mappedBg}`;
  }

  if (hasColor) {
    return 'background-color: transparent';
  }

  return '';
}

/** The blue Docs paints every link with; any other color on link text is the user's. */
const isDocsLinkColor = (color: string): boolean => color.trim().toLowerCase() === '#1155cc';

/**
 * Whether an element's text is entirely a link's text.
 *
 * Editors color link text with their own link color (Google Docs `#1155cc`,
 * Word `#0563c1`, …). Pasted links should always render with Blok's default
 * link color, so any color sitting on link text is dropped. This returns true
 * when the node is inside an `<a>`, or wraps an `<a>` that covers all of its
 * text — the two shapes clipboards emit for a colored link. A span that only
 * partially overlaps a link (surrounding text + link) is intentional text
 * formatting and returns false so its color survives.
 */
function isLinkContent(node: Element): boolean {
  if (node.closest('a') !== null) {
    return true;
  }

  const anchor = node.querySelector('a');

  return anchor !== null && anchor.textContent?.trim() === node.textContent?.trim();
}

/**
 * Compute the relative luminance of a CSS color value.
 * Supports rgb(), rgba(), hsl(), hsla(), and hex (#rrggbb / #rgb) formats.
 * Alpha components are ignored — only the base RGB channels are used.
 * Returns a value in [0, 1], or -1 if the format is unrecognized.
 * Uses simplified linear luminance (no gamma correction), adequate for
 * threshold comparisons at this scale.
 */
function computeRelativeLuminance(color: string): number {
  const normalized = color.replace(/\s/g, '').toLowerCase();

  /* rgb() and rgba() — alpha component is optional and ignored */
  const rgbMatch = /^rgba?\((\d+),(\d+),(\d+)(?:,[\d.]+)?\)$/.exec(normalized);

  if (rgbMatch) {
    const r = parseInt(rgbMatch[1], 10) / 255;
    const g = parseInt(rgbMatch[2], 10) / 255;
    const b = parseInt(rgbMatch[3], 10) / 255;

    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  /* hsl() and hsla() — alpha component is optional and ignored */
  const hslMatch = /^hsla?\(([\d.]+),([\d.]+)%,([\d.]+)%(?:,[\d.]+)?\)$/.exec(normalized);

  if (hslMatch) {
    const h = parseFloat(hslMatch[1]) / 360;
    const s = parseFloat(hslMatch[2]) / 100;
    const l = parseFloat(hslMatch[3]) / 100;

    if (s === 0) {
      return 0.2126 * l + 0.7152 * l + 0.0722 * l; // achromatic: r = g = b = l
    }

    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hueToChannel = (t: number): number => {
      const wrapped = (() => {
        if (t < 0) return t + 1;
        if (t > 1) return t - 1;

        return t;
      })();

      if (wrapped < 1 / 6) { return p + (q - p) * 6 * wrapped; }
      if (wrapped < 1 / 2) { return q; }
      if (wrapped < 2 / 3) { return p + (q - p) * (2 / 3 - wrapped) * 6; }

      return p;
    };

    const r = hueToChannel(h + 1 / 3);
    const g = hueToChannel(h);
    const b = hueToChannel(h - 1 / 3);

    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  const hexMatch = /^#([0-9a-f]{6}|[0-9a-f]{3})$/.exec(normalized);

  if (hexMatch) {
    const hex = hexMatch[1];
    const expand = hex.length === 3
      ? [hex[0] + hex[0], hex[1] + hex[1], hex[2] + hex[2]]
      : [hex.substring(0, 2), hex.substring(2, 4), hex.substring(4, 6)];
    const r = parseInt(expand[0], 16) / 255;
    const g = parseInt(expand[1], 16) / 255;
    const b = parseInt(expand[2], 16) / 255;

    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  return -1;
}

/**
 * Re-exports for backward compatibility with table-cell-clipboard and other
 * callers that still import these helpers from this module. The canonical
 * implementations live in `src/components/utils/default-page-colors.ts`.
 */
export const isDefaultWhiteBackground = isDefaultWhiteBackgroundShared;
export const isDefaultDarkBackground = isDefaultDarkBackgroundShared;

/**
 * Check whether a CSS color value is a near-white (dark mode default text) color.
 * When the browser natively copies from a contenteditable in dark mode, it includes
 * the resolved light page text color (e.g. rgb(226, 224, 220) for Blok's #e2e0dc
 * default text). These should not be treated as intentional marker formatting for
 * non-Google-Docs content.
 *
 * Uses relative luminance > 0.75, which is above all Blok text presets while
 * catching typical dark mode default text colors.
 *
 * Returns false for unrecognized color formats (luminance === -1) so unknown
 * formats are treated conservatively: they are not filtered out here, but any
 * color that cannot be parsed also cannot be mapped to a preset, so the
 * sanitizer will strip it regardless.
 */
function isDefaultLightText(color: string): boolean {
  const luminance = computeRelativeLuminance(color);

  return luminance >= 0 && luminance > 0.75;
}

/**
 * Optionally wrap innerHTML in a `<mark>` with mapped color styles.
 * Returns the original content unchanged when no color formatting is needed.
 */
function buildMarkWrapper(
  innerHTML: string,
  hasColor: boolean,
  hasBgColor: boolean,
  color: string | undefined,
  bgColor: string | undefined
): string {
  if (!hasColor && !hasBgColor) {
    return innerHTML;
  }

  const mappedColor = hasColor && color !== undefined ? mapToNearestPresetColor(color, 'text') : '';
  const mappedBg = hasBgColor && bgColor !== undefined ? mapToNearestPresetColor(bgColor, 'bg') : '';

  const colorStyles = [
    hasColor ? `color: ${mappedColor}` : '',
    resolveBackgroundStyle(hasBgColor, hasColor, mappedBg),
  ].filter(Boolean).join('; ');

  return colorStyles
    ? `<mark style="${colorStyles};">${innerHTML}</mark>`
    : innerHTML;
}

/**
 * Convert a single style `<span>` to semantic HTML.
 *
 * For Google Docs content, all non-transparent backgrounds are treated as
 * intentional formatting.  For browser-native clipboard content, default
 * page values (black text, white background) are filtered out so computed
 * styles on plain text don't produce spurious `<mark>` elements.
 *
 * @returns replacement HTML string, or `null` if the span should be left as-is
 */
const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';

const BOLD_WEIGHT = /font-weight\s*:\s*(700|bold)/i;

/**
 * Docs headings whose text runs are not all bold. In those, a bold run is
 * the user's bold; in a heading bold all through, it is the heading's weight.
 * Read before any span is replaced.
 */
function headingsWithBoldRuns(wrapper: HTMLElement): Set<Element> {
  const headings = Array.from(wrapper.querySelectorAll(HEADING_SELECTOR)).filter((heading) => {
    const runs = Array.from(heading.querySelectorAll('span[style]')).filter((run) => (run.textContent ?? '').trim() !== '');
    const bold = runs.filter((run) => BOLD_WEIGHT.test(run.getAttribute('style') ?? ''));

    return bold.length > 0 && bold.length < runs.length;
  });

  return new Set(headings);
}

const SCRIPT_TAGS: Record<string, string | undefined> = { super: 'sup', sub: 'sub' };

/**
 * A style's background colour: the `background-color` longhand, else the
 * colour in a `background` shorthand (Word and Writer highlights). The
 * shorthand is read by a style parser in an inert document, so a `url()`
 * in it is never fetched.
 */
function readBackgroundColor(style: string): string | undefined {
  const longhand = /background-color\s*:\s*([^;]+)/i.exec(style)?.[1];

  if (longhand !== undefined) {
    return longhand.trim();
  }

  if (!/(?<![a-z-])background\s*:/i.test(style)) {
    return undefined;
  }

  const probe = document.implementation.createHTMLDocument('').createElement('div');

  probe.style.cssText = style;

  const color = probe.style.backgroundColor;

  // currentcolor is valid but paints the text's own colour behind it.
  return isSafeCssColor(color) && color.toLowerCase() !== 'currentcolor' ? color : undefined;
}

interface SpanContext {
  /** Headings whose bold runs are the user's bold (see headingsWithBoldRuns). */
  boldRunHeadings?: ReadonlySet<Element>;
  /** Keep a color on link text unless it is Docs' own link blue. Off: drop every link color. */
  keepUserLinkColor?: boolean;
}

export function convertSpanToSemanticHtml(
  span: Element,
  isGoogleDocs: boolean,
  { boldRunHeadings = new Set(), keepUserLinkColor = false }: SpanContext = {}
): string | null {
  const style = span.getAttribute('style') ?? '';
  const heading = span.closest(HEADING_SELECTOR);
  /**
   * Headings are already rendered bold. A span with font-weight:700 inside a
   * heading is the default weight Google Docs writes — treating it as bold
   * would wrap the text in `<b>`, producing `<strong>` in saved data and
   * visibly doubling the weight.
   */
  const isBold = BOLD_WEIGHT.test(style) && (heading === null || boldRunHeadings.has(heading));
  const isItalic = /font-style\s*:\s*italic/i.test(style);

  const colorMatch = /(?<![a-z-])color\s*:\s*([^;]+)/i.exec(style);

  const color = colorMatch?.[1]?.trim();
  const bgColor = readBackgroundColor(style);

  /**
   * A link's own color is dropped so the link falls back to the default link
   * color instead of an explicit <mark> — pasted links always use the default
   * link color regardless of the source's color.
   */
  const isLinkColor = color !== undefined && isLinkContent(span) && (!keepUserLinkColor || isDocsLinkColor(color));

  const hasColor = !isLinkColor && (isGoogleDocs
    ? color !== undefined && !isNearBlackText(color)
    : color !== undefined && !isNearBlackText(color) && !isDefaultLightText(color));
  /**
   * Invisible backgrounds (transparent, near-white light-page bg, near-black
   * dark-page bg) are filtered for both branches. Google Docs writes the page
   * background-color onto every <span> in the clipboard payload — without this
   * filter, the nearest-preset color mapping would attach a default-bg styled
   * <mark> to every paragraph.
   */
  const hasBgColor = bgColor !== undefined && !isInvisibleBackground(bgColor);

  const decoration = isGoogleDocs ? /text-decoration(?:-line)?\s*:\s*([^;]+)/i.exec(style)?.[1] ?? '' : '';
  const verticalAlign = isGoogleDocs ? /vertical-align\s*:\s*([^;]+)/i.exec(style)?.[1]?.trim() ?? '' : '';
  // Docs underlines every link; that underline is the link style, not a mark.
  const isUnderline = /underline/i.test(decoration) && !isLinkContent(span);
  const isStrike = /line-through/i.test(decoration) && !isCheckedChecklistText(span);
  const scriptTag = SCRIPT_TAGS[verticalAlign.toLowerCase()];

  if (!isBold && !isItalic && !hasColor && !hasBgColor && !isUnderline && !isStrike && scriptTag === undefined) {
    return null;
  }

  const inner = buildMarkWrapper(span.innerHTML, hasColor, hasBgColor, color, bgColor);
  const tags = [
    isBold ? 'b' : '',
    isItalic ? 'i' : '',
    isUnderline ? 'u' : '',
    isStrike ? 's' : '',
    scriptTag ?? '',
  ].filter(Boolean);

  return tags.reduceRight((html, tag) => `<${tag}>${html}</${tag}>`, inner);
}

/**
 * Convert Google Docs style-based `<span>` elements to semantic HTML tags.
 *
 * - `<span style="font-weight:700">` or `font-weight:bold` → `<b>`
 * - `<span style="font-style:italic">` → `<i>`
 * - `<span style="color:...">` → `<mark style="color: ...">`
 * - `<span style="background-color:...">` → `<mark style="background-color: ...">`
 * - Google Docs only: `text-decoration` underline / line-through → `<u>` / `<s>`,
 *   `vertical-align` super / sub → `<sup>` / `<sub>`
 *
 * Color and bold/italic can combine: a bold red span becomes `<b><mark style="color: red;">text</mark></b>`.
 */
function convertGoogleDocsStyles(wrapper: HTMLElement, isGoogleDocs: boolean): void {
  const spans = Array.from(wrapper.querySelectorAll('span[style]'));
  const boldRunHeadings = isGoogleDocs ? headingsWithBoldRuns(wrapper) : new Set<Element>();

  // Docs nests a sup/sub run in its styled run. Inner runs go first: an outer
  // run is replaced by a copy parsed from its HTML, so an inner run still in
  // the list would be converted in a detached tree.
  for (const span of isGoogleDocs ? spans.reverse() : spans) {
    const replacement = convertSpanToSemanticHtml(span, isGoogleDocs, { boldRunHeadings, keepUserLinkColor: isGoogleDocs });

    if (replacement !== null) {
      // Range anchored in span's own (inert) document: a live range parses the
      // fragment with a browsing context, so its <img> would load right here.
      span.replaceWith(span.ownerDocument.createRange().createContextualFragment(replacement));
    }
  }

  if (isGoogleDocs) {
    convertAnchorColorStyles(wrapper);
  }
}

/**
 * Move background-color styles on `<a>` elements into `<mark>` wrappers.
 *
 * Google Docs sometimes puts background-color directly on the `<a>` element.
 * The sanitizer only allows `href`/`target`/`rel` on `<a>`, so inline styles
 * are stripped — losing the background.  This moves the background into a
 * `<mark>` wrapping the link content before sanitization runs.
 *
 * A `color` on the `<a>` is the link's own color and is dropped: pasted links
 * always render with Blok's default link color.
 */
function convertAnchorColorStyles(wrapper: HTMLElement): void {
  for (const anchor of Array.from(wrapper.querySelectorAll('a[style]'))) {
    const style = anchor.getAttribute('style') ?? '';

    const bgMatch = /background-color\s*:\s*([^;]+)/i.exec(style);
    const bgColor = bgMatch?.[1]?.trim();

    const hasBgColor = bgColor !== undefined && bgColor !== 'transparent' && bgColor !== 'inherit';

    const el = anchor as HTMLElement;

    el.style.removeProperty('color');

    if (!hasBgColor) {
      continue;
    }

    const mappedBg = mapToNearestPresetColor(bgColor, 'bg');

    el.innerHTML = `<mark style="background-color: ${mappedBg};">${el.innerHTML}</mark>`;
    el.style.removeProperty('background-color');
  }
}

/**
 * Unwrap single-column LAYOUT tables into plain top-level content.
 *
 * A one-column table can never become a `column_list` (the editor dissolves
 * single-column lists), so tables the editorial rules classify as layout —
 * a lone-cell "callout box" (any content) or a multi-row single-column stack
 * holding a photo — are unwrapped instead: the `<table>` is replaced by each
 * cell's children in row order. Text-only multi-row single-column tables are
 * genuinely tabular and stay tables. Sheets pastes and nested tables are
 * never touched.
 *
 * MUST run before `convertTableCellParagraphs` (so freed `<p>`s become
 * top-level paragraphs that split into separate blocks, not `<br>` runs) and
 * before `promoteImages` (so freed images get promoted like any other).
 */
function unwrapLayoutSingleColumnTables(wrapper: HTMLElement): void {
  if (wrapper.querySelector('google-sheets-html-origin') !== null) {
    return;
  }

  for (const table of Array.from(wrapper.querySelectorAll('table'))) {
    if (table.parentElement?.closest('table') !== null) {
      continue;
    }

    const rows = ownPastedRows(table).map(ownPastedCells);

    if (rows.length === 0 || rows.some((cells) => cells.length !== 1)) {
      continue;
    }

    const isLayout = rows.length === 1 || table.querySelector('img') !== null;

    if (!isLayout) {
      continue;
    }

    table.replaceWith(...rows.flatMap(([cell]) => Array.from(cell.childNodes)));
  }
}

/**
 * Stamp Google Docs tables that are columns LAYOUTS (not tabular data) as
 * columns candidates. Docs has no native column layout, so writers fake
 * columns with a table; the HTML paste handler expands stamped tables into
 * `column_list`/`column` blocks instead of a table block (each table column's
 * cells stack top-to-bottom inside one Blok column).
 *
 * The editorial rules for what counts as layout:
 * - a single-row table with 2 or 3 cells, whatever the content;
 * - a multi-row uniform 2-column table containing at least one image
 *   (photo+text side-by-side). Text-only multi-row tables (e.g. the
 *   what/where/for-whom "summary" table) are genuinely tabular, and so are
 *   multi-row 3-column tables even with photos (a 3-across photo grid).
 *
 * Never stamped: ragged rows or merged cells (tabular data), Google Sheets
 * pastes (a selection there is tabular data, marked by
 * `<google-sheets-html-origin>`), and tables nested inside another table
 * (columns cannot live in a table cell).
 */
function stampColumnsCandidateTables(wrapper: HTMLElement): void {
  if (wrapper.querySelector('google-sheets-html-origin') !== null) {
    return;
  }

  for (const table of Array.from(wrapper.querySelectorAll('table'))) {
    if (table.parentElement?.closest('table') !== null) {
      continue;
    }

    const rows = ownPastedRows(table).map(ownPastedCells);

    if (rows.length === 0) {
      continue;
    }

    const columnCount = rows[0].length;
    const isUniform = rows.every((cells) => cells.length === columnCount);

    if (!isUniform) {
      continue;
    }

    const isSingleRowLayout = rows.length === 1 && (columnCount === 2 || columnCount === 3);
    const isPhotoTextLayout = rows.length > 1 && columnCount === 2 && table.querySelector('img') !== null;

    if (isSingleRowLayout || isPhotoTextLayout) {
      table.setAttribute(COLUMNS_CANDIDATE_ATTR, '');
    }
  }
}

/**
 * Convert `<p>` boundaries to `<br>` line breaks inside table cells.
 *
 * Editors wrap each line in a cell as a separate `<p>`.  The sanitizer strips
 * `<p>` (not in the allowed config), losing line breaks.  Converting to `<br>`
 * preserves them since `<br>` IS in the config (`{ br: {} }`).
 *
 * Empty / nbsp-only paragraphs are visual spacers, not content lines — they are
 * dropped rather than turned into a stray blank `<br>` line in the cell.
 *
 * Only targets `<td>` and `<th>` elements — top-level `<p>` tags are left
 * intact so the paste pipeline can split them into separate blocks.
 */
/** Replace a cell `<p>` with its content + a `<br>`, or drop it if it is a spacer. */
function unwrapCellParagraph(p: Element): void {
  if (isSpacerParagraph(p)) {
    p.remove();

    return;
  }

  const before = p.previousSibling;
  // Inline text right before the paragraph would glue to its first line.
  const hasTextBefore = before !== null && !(before instanceof HTMLElement && before.tagName === 'BR')
    && (before instanceof HTMLElement || (before.textContent ?? '').trim() !== '');
  const fragment = p.ownerDocument.createRange().createContextualFragment(`${hasTextBefore ? '<br>' : ''}${p.innerHTML}<br>`);

  p.replaceWith(fragment);
}

const TEXT_ALIGN = /(?<![a-z-])text-align\s*:\s*([^;]+)/i;

/** A paragraph's text-align: its style, else Writer's `align` attribute (keywords only). */
function paragraphAlignment(p: Element): string | undefined {
  const styled = TEXT_ALIGN.exec(p.getAttribute('style') ?? '')?.[1];
  const attribute = p.getAttribute('align')?.trim();
  const alignment = styled ?? (attribute !== undefined && /^[a-z]+$/i.test(attribute) ? attribute : undefined);

  return alignment?.trim().toLowerCase();
}

/**
 * Docs, Word and Writer put a cell's alignment on its `<p>`s, which the unwrap below
 * drops. Copy it onto the cell's own style (the table reads it there) when
 * every content paragraph agrees and the cell has no text-align of its own.
 */
export function carryParagraphAlignmentToCell(cell: Element): void {
  const ownStyle = cell.getAttribute('style') ?? '';

  if (TEXT_ALIGN.test(ownStyle)) {
    return;
  }

  // A nested table's paragraphs belong to its own cells.
  const paragraphs = Array.from(cell.querySelectorAll('p'))
    .filter(p => p.closest('td, th') === cell && !isSpacerParagraph(p));
  const alignments = new Set(paragraphs.map(paragraphAlignment));
  const [alignment] = alignments;

  if (alignments.size !== 1 || alignment === undefined) {
    return;
  }

  cell.setAttribute('style', ownStyle === '' ? `text-align:${alignment}` : `${ownStyle};text-align:${alignment}`);
}

function convertTableCellParagraphs(wrapper: HTMLElement): void {
  const cells = Array.from(wrapper.querySelectorAll('td, th'));

  // Before any unwrap: an outer cell unwraps its nested cells' <p>s too.
  cells.forEach(carryParagraphAlignmentToCell);

  for (const cell of cells) {
    const paragraphs = cell.querySelectorAll('p');

    if (paragraphs.length === 0) {
      continue;
    }

    Array.from(paragraphs).forEach(unwrapCellParagraph);

    // Remove trailing <br> from the cell
    cell.innerHTML = trimTrailingBreaks(cell.innerHTML);
  }
}
