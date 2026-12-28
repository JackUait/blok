/**
 * Block-level Markdown serialization, shared by both inline backends.
 *
 * A block's inline content is an HTML fragment, and the two callers read it in
 * different ways: the editor walks a live DOM (`src/markdown/blocks-to-markdown.ts`),
 * while the view renderer must stay DOM-free and walks src/html
 * (`src/view/blocks-to-markdown.ts`). Everything ABOVE that line — which tool
 * becomes which Markdown construct, how containers own their children, how a
 * table becomes a pipe grid — is identical, and lives here so the two cannot
 * drift. Parity is pinned by test/unit/markdown/blocks-to-markdown.parity.test.ts.
 *
 * PURITY CONTRACT: no DOM, no HTML parser, no editor imports. Only the injected
 * `InlineBackend` touches HTML.
 */

import type { BlockToolData } from '../../types';
import type { PageInfo } from '../../types/tools/page';
import { orderByContent } from '../shared/content-order';
import { databaseRowTitle, inRowOrder, isTemplateRow, titlePropertyIdOf } from '../shared/database-rows';
import { placeText, verificationStatus } from '../shared/database/tier3-values';
import type { PropertyValue } from '../shared/database/types';
import { ALERT_STYLE, alertKindFor } from './alerts';
import { claimedCellTexts, leadingCellText, repairedTableRows } from '../shared/table-grid';
import { isPagePointer } from '../shared/page-pointer';
import { hasUnsafeUrlProtocol } from '../shared/url-policy';
import { matchEmbedService } from '../shared/embed-registry';
import type { MarkdownPart as WrittenTrees } from '../shared/agent/markdown-parts';
import { withoutAnnotations } from '../shared/annotation-blocks';

export interface SerializableBlock {
  /**
   * Block id. Required for tools whose data references OTHER blocks by id —
   * `table`, whose cells hold their content as child block ids — and for every
   * container that renders its own children.
   */
  id?: string;
  /** Id of the structural parent, used to resolve a block's descendants. */
  parentId?: string | null;
  /**
   * Child ids in order. Children are serialized in this order, then any child
   * not listed here in array order; without it, array order alone.
   */
  contentIds?: string[];
  tool: string;
  data: BlockToolData;
  /**
   * Structural nesting depth (the parentId chain length), applied as leading
   * indentation so a Tab/drag-nested block serializes nested instead of flat —
   * matching Notion's Markdown export. Always honoured for `list` (list nesting
   * is structural now, with a fallback to the legacy flat `data.depth` for
   * imported lists that have no structural parent yet); for every other tool
   * only inside a list item, where four spaces continue the item instead of
   * opening an indented code block.
   */
  indent?: number;
  /**
   * Ids this block names in its `content[]` that the document does not carry.
   * Resolution belongs to whoever built the document (the view's document
   * model); the core only reports what it is handed.
   */
  unresolvedChildIds?: string[];
}

/** Reads a block's inline HTML. The only part of serialization that needs a parser. */
export interface InlineBackend {
  /**
   * Inline HTML → inline Markdown (marks, links, `<br>`).
   * @param html - the block field's inline HTML
   * @param onLoss - called with the construct name of every mark the walk had
   * to unwrap because Markdown cannot express it (see {@link inlineLosses}).
   * @param onFootnote - called with the body of every hint in the field;
   * returns the marker to write after the hinted phrase. Without it a hint
   * reads as its phrase alone.
   */
  inlineToMarkdown(html: string, onLoss?: (construct: string) => void, onFootnote?: FootnoteSink): string;
}

/** Takes one footnote body and returns the marker to put after the phrase. */
export type FootnoteSink = (body: string) => string;

/**
 * A hint's marker until the whole document is laid out: only then is the
 * order of appearance, and so the footnote number, known. Private-use
 * characters, so no escaping pass touches it.
 */
const FOOTNOTE_OPEN = '\uE000';
const FOOTNOTE_CLOSE = '\uE001';
const FOOTNOTE_MARKER = new RegExp(`${FOOTNOTE_OPEN}(\\d+)${FOOTNOTE_CLOSE}`, 'g');

/**
 * The body of a hint's footnote: its text, then ` — subtitle`. Later lines are
 * indented four spaces, which is what keeps them inside the definition.
 * @param text - the hint text
 * @param subtitle - the hint's subtitle, if any
 */
export const annotationFootnote = (text: string, subtitle: string | null): string => {
  const whole = subtitle === null || subtitle === '' ? text : `${text} — ${subtitle}`;

  return markdownTextEscaper(whole)(whole).split('\n').join('\n    ');
};

/**
 * Number the hint markers in order of appearance and append their definitions.
 * @param markdown - the laid-out document, markers included
 * @param bodies - footnote bodies, indexed as the markers name them
 */
const resolveFootnotes = (markdown: string, bodies: string[]): string => {
  const order: number[] = [];
  const text = markdown.replace(FOOTNOTE_MARKER, (marker: string, index: string): string => {
    const body = Number(index);

    if (bodies[body] === undefined) {
      return marker;
    }

    if (!order.includes(body)) {
      order.push(body);
    }

    return `[^${order.indexOf(body) + 1}]`;
  });

  return order.length === 0
    ? text
    : `${text}\n\n${order.map((body, position) => `[^${position + 1}]: ${bodies[body]}`).join('\n')}`;
};

/** Inline marks whose tag alone names the loss. */
const NAMED_INLINE_LOSSES: Record<string, string> = {
  u: 'underline',
  sup: 'superscript',
  sub: 'subscript',
};

/** What each inline loss costs, in the report's plain language. */
const INLINE_LOSS_DETAILS: Record<string, string> = {
  'text-color': 'inline text colour has no Markdown equivalent; the text is kept, its colour is lost',
  highlight: 'inline highlighting has no Markdown equivalent; the text is kept, its highlight is lost',
  underline: 'inline underline has no Markdown equivalent; the text is kept as ordinary text',
  superscript: 'superscript has no Markdown equivalent; the text is kept as ordinary text',
  subscript: 'subscript has no Markdown equivalent; the text is kept as ordinary text',
};

/**
 * Inline constructs Markdown cannot express, named by the element that carries
 * them. A backend reports these from the branch that unwraps an unknown tag —
 * the text survives, the mark does not.
 * @param tagName - lowercase tag name of the element being unwrapped
 * @param style - its `style` attribute, if any
 * @returns construct names to report, empty when the element loses nothing
 */
export const inlineLosses = (tagName: string, style: string | null): string[] => {
  const named = NAMED_INLINE_LOSSES[tagName];

  if (named !== undefined) {
    return [named];
  }

  /**
   * The marker tool writes both colour modes onto ONE `<mark>`, so an element
   * can carry two losses at once. A bare `<mark>` is the tool's plain
   * highlight; a bare `<span>` decorates nothing and loses nothing.
   */
  if (tagName !== 'mark' && tagName !== 'span') {
    return [];
  }

  const declarations = style ?? '';
  const losses = [
    /(^|;)\s*color\s*:/i.test(declarations) ? 'text-color' : '',
    /background-color\s*:/i.test(declarations) ? 'highlight' : '',
  ].filter((loss) => loss !== '');

  return losses.length === 0 && tagName === 'mark' ? ['highlight'] : losses;
};

/** Escapes one text node's value; code spans pass {@link RAW_TEXT} instead. */
export type TextEscaper = (text: string) => string;

/** Text inside a code span is literal: escaping it would print the backslashes. */
export const RAW_TEXT: TextEscaper = (text) => text;

/** Where a bare URL starts. GFM links it as written, so a backslash inside would join the URL. */
const BARE_URL_START = /(?:https?:\/\/|www\.)/g;

/** What ends a bare URL. */
const BARE_URL_END = /[\s<]/g;

/**
 * `text.split(/((?:https?:\/\/|www\.)[^\s<]*)/)`: prose and bare URLs in
 * turn, each URL at an odd index. Two searches, not that regex: its greedy
 * run made QuickJS allocate over 256 MiB on a 12 MiB bookmark URL.
 * @param text - plain text
 */
export const splitBareUrls = (text: string): string[] => {
  const parts: string[] = [];
  BARE_URL_START.lastIndex = 0;
  /* eslint-disable no-restricted-syntax -- cursors moved as the scan goes */
  let from = 0;
  let start = BARE_URL_START.exec(text);
  /* eslint-enable no-restricted-syntax */

  while (start !== null) {
    BARE_URL_END.lastIndex = start.index + start[0].length;
    const end = BARE_URL_END.exec(text)?.index ?? text.length;

    parts.push(text.slice(from, start.index), text.slice(start.index, end));
    from = end;
    BARE_URL_START.lastIndex = end;
    start = BARE_URL_START.exec(text);
  }
  parts.push(text.slice(from));

  return parts;
};

/** An `&` that would read as a character reference. */
const ENTITY_LIKE = /&(?=#[0-9]{1,7};|#[xX][0-9a-fA-F]{1,6};|[A-Za-z][A-Za-z0-9]{1,31};)/g;

/** ASCII punctuation: the characters a CommonMark backslash escapes. */
const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;

/** Characters {@link escapeProse} may escape; text without any is returned as is. */
const PROSE_SIGNIFICANT = /[\\`[\]*~_<$&]/;

const isSpace = (character: string | undefined): boolean => character !== undefined && /\s/.test(character);

const isWordCharacter = (character: string | undefined): boolean =>
  character !== undefined && /[\p{L}\p{N}]/u.test(character);

/**
 * Escape one run of prose (no URL inside) so it reads back as the same text.
 *
 * Minimal on purpose: the editor's `text/plain` clipboard flavour IS this
 * Markdown, so a character is escaped only where it could open or close a
 * construct. The neighbours of a text node are unknown, so its edges count as
 * "could touch markup".
 * @param text - plain text
 * @param dollars - whether `$` could pair into inline math in this field
 */
const escapeProse = (text: string, dollars: boolean): string => {
  if (!PROSE_SIGNIFICANT.test(text)) {
    return text;
  }

  return text.replace(/[\\`[\]*~_<$]/g, (character: string, index: number): string => {
    const before = text[index - 1];
    const after = text[index + 1];

    switch (character) {
      case '\\':
        return after === undefined || ASCII_PUNCTUATION.test(after) ? '\\\\' : character;
      /** Flanked by spaces on both sides, these can neither open nor close. */
      case '*':
      case '~':
        return isSpace(before) && isSpace(after) ? character : `\\${character}`;
      /** `_` never opens or closes inside a word (`snake_case`). */
      case '_':
        return (isWordCharacter(before) && isWordCharacter(after)) || (isSpace(before) && isSpace(after))
          ? character
          : '\\_';
      case '<':
        return after !== undefined && /[A-Za-z/!?]/.test(after) ? '\\<' : character;
      case '$':
        return dollars ? '\\$' : character;
      default:
        return `\\${character}`;
    }
  }).replace(ENTITY_LIKE, '\\&');
};

/**
 * Escape a plain-text field (a page title, a file name) written where inline
 * Markdown is read.
 * @param text - plain text, never HTML
 */
const escapePlainText = (text: string): string => escapeLineStarts(markdownTextEscaper(text)(text));

/**
 * A ` #` run at the end of a heading line would be read as its closing sequence.
 * @param line - one heading line
 */
const escapeClosingHashes = (line: string): string => line.replace(/([ \t])(#+)([ \t]*)$/, '$1\\$2$3');

/** CommonMark ends a line at `\r\n`, `\r` or `\n`; any of them would end the heading. */
const LINE_BREAK = /\r\n?|\n/g;

/**
 * Plain text (a page title) as the text of one ATX heading line.
 * @param text - plain text, never HTML
 */
export const markdownHeadingText = (text: string): string =>
  escapeClosingHashes(escapePlainText(text.replace(LINE_BREAK, ' ')));

/**
 * Put a page title, as a `#` heading, in front of exported Markdown. An emoji
 * icon leads the heading; an image icon has no Markdown form and is left out.
 * @param markdown - the exported body
 * @param title - the document's `title`
 * @param icon - the document's `icon`
 */
export const withMarkdownTitle = (markdown: string, title: unknown, icon: unknown): string => {
  if (typeof title !== 'string' || title.trim() === '') {
    return markdown;
  }

  const emoji = isRecord(icon) && icon.type === 'emoji' ? asString(icon.value).replace(LINE_BREAK, ' ') : '';
  const line = `# ${emoji === '' ? '' : `${markdownTextEscaper(emoji)(emoji)} `}${markdownHeadingText(title)}`;

  return markdown === '' ? line : `${line}\n\n${markdown}`;
};

/**
 * The escaper for one inline field's text nodes.
 *
 * `$` is escaped only when the field could pair two of them: it holds an
 * equation (written as `$…$`, which makes the importer load the math syntax)
 * or two `$` of its own. A lone price stays readable.
 * @param html - the field's inline HTML
 */
export const markdownTextEscaper = (html: string): TextEscaper => {
  const pairs = (): boolean => html.includes(EQUATION_MARKER) || (html.match(/\$/g) ?? []).length >= 2;

  return (text) => {
    // Most texts: nothing to escape, so where the URLs are does not matter.
    if (!PROSE_SIGNIFICANT.test(text)) {
      return text;
    }
    const dollars = text.includes('$') && pairs();

    /** The capture group keeps each URL in the split, at every odd index. */
    return splitBareUrls(text)
      .map((part, index) => (index % 2 === 1 ? part : escapeProse(part, dollars)))
      .join('');
  };
};

/** The inline-equation attribute, spelled out: the core stays import-free. Matches `EQUATION_SOURCE_ATTR`. */
const EQUATION_MARKER = 'data-latex';

/** Characters a bare destination cannot hold: they end it or start raw HTML. */
const DESTINATION_BREAKER = /[\u0000-\u0020\u007f<>]/;

/** Every character {@link markdownDestination} may rewrite: breakers, `&`, parens and `\`. */
const DESTINATION_SPECIAL = /[\u0000-\u0020\u007f<>&()\\]/g;

/** {@link DESTINATION_SPECIAL} without the `g` flag, so `test` keeps no state. */
const HAS_DESTINATION_SPECIAL = /[\u0000-\u0020\u007f<>&()\\]/;

/** What follows `&` in a CommonMark character reference. The longest entity name is 31 letters. */
const CHARACTER_REFERENCE_TAIL = /^(?:#\d{1,7}|#[xX][\da-fA-F]{1,6}|[A-Za-z][A-Za-z\d]{0,31});/;

/**
 * True when the parens in `url` pair up, as CommonMark requires of a bare
 * destination. Every backslash before them is escaped, so all of them count.
 * @param url - the raw URL
 */
const parensBalanced = (url: string): boolean => {
  /**
   * indexOf, not a regex or a split: a pasted image's data URL runs to MiB,
   * and the Go server's regex engine holds every match of a global replace
   * (an 8 MiB URL held 1 GiB). Each next paren is searched for once.
   */
  /* eslint-disable no-restricted-syntax -- two cursors and a count, moved as the scan goes */
  let depth = 0;
  let open = url.indexOf('(');
  let close = url.indexOf(')');
  /* eslint-enable no-restricted-syntax */

  while (open >= 0 || close >= 0) {
    if (close < 0 || (open >= 0 && open < close)) {
      depth += 1;
      open = url.indexOf('(', open + 1);
      continue;
    }
    /** Once below zero a `)` has closed the destination; later parens cannot fix it. */
    depth -= 1;
    if (depth < 0) {
      return false;
    }
    close = url.indexOf(')', close + 1);
  }

  return depth === 0;
};

/**
 * The URL to write as a Markdown destination, or null when it must not be
 * written. A renderer turns every destination into a live link or image, so a
 * script-capable URL is refused. `kind` is the Markdown shape: `![..](..)` is
 * 'src', `[..](..)` is 'href' (a clickable link refuses data: and blob:).
 *
 * Only what would end the destination early is escaped, so a well-formed URL
 * is written byte for byte. `\` is backslash-escaped, not percent-encoded:
 * browsers read `\` as `/` in http URLs, so `%5C` would change the URL.
 * @param url - the raw URL
 * @param kind - 'src' for an image, 'href' for a link
 */
export const markdownDestination = (url: string, kind: 'href' | 'src'): string | null => {
  if (hasUnsafeUrlProtocol(url, kind)) {
    return null;
  }
  /** A replace that matches nothing still made QuickJS allocate the size of the string, and a data URL runs to MiB. */
  if (!HAS_DESTINATION_SPECIAL.test(url)) {
    return url;
  }

  const escapeParens = !parensBalanced(url);

  /**
   * Only these characters can change, so the rest is never split apart. Jint
   * caps allocation per call, and a string per character of a pasted image's
   * data URL ran past it.
   */
  return url.replace(DESTINATION_SPECIAL, (char: string, index: number) => {
    if (DESTINATION_BREAKER.test(char)) {
      return encodeURIComponent(char);
    }
    /** A renderer decodes `&#106;` to `j`, so `&#106;avascript:` would pass the check above. */
    if (char === '&') {
      return CHARACTER_REFERENCE_TAIL.test(url.slice(index + 1, index + 40)) ? '\\&' : char;
    }
    /** Decided on what the next character is written as: `\%20` would escape the `%`. */
    if (char === '\\') {
      const next = url[index + 1];

      return next === undefined || DESTINATION_BREAKER.test(next) || ASCII_PUNCTUATION.test(next) ? '\\\\' : char;
    }

    return escapeParens ? `\\${char}` : char;
  });
};

/**
 * Write an inline equation's source as `$…$` math. An empty source writes
 * nothing: `$$` would open display math. Trimmed, because `$ x $` is not
 * read as math.
 * @param latex - the equation's LaTeX source
 */
export const inlineEquation = (latex: string): string => (latex.trim() === '' ? '' : `$${latex.trim()}$`);

/** The first character, after up to 3 spaces, of every line {@link escapeLineStarts} rewrites. */
const LINE_START_SIGNIFICANT = /^ {0,3}[#>+\-=\d]/;

const escapeLineStart = (line: string): string => (!LINE_START_SIGNIFICANT.test(line) ? line : line
  .replace(/^( {0,3})(#{1,6})(?=[ \t]|$)/, '$1\\$2')
  .replace(/^( {0,3})>/, '$1\\>')
  .replace(/^( {0,3})([+-])(?=[ \t]|$)/, '$1\\$2')
  .replace(/^( {0,3})(-+|=+)([ \t]*)$/, '$1\\$2$3')
  .replace(/^( {0,3}\d{1,9})([.)])(?=[ \t]|$)/, '$1\\$2'));

/**
 * Escape what text can only mean at the start of a line: an ATX heading, a
 * blockquote, a list marker, a setext underline or a thematic break. A line
 * starts after every newline, and these can interrupt a paragraph.
 *
 * Other lines skip the five replaces: on one 12 MiB line (a pasted data URL)
 * they made QuickJS allocate over 64 MiB.
 * @param markdown - one inline field's Markdown
 */
const escapeLineStarts = (markdown: string): string =>
  (markdown.includes('\n') ? markdown.split('\n').map(escapeLineStart).join('\n') : escapeLineStart(markdown));

/** A construct that could not be carried into Markdown as-is. */
export interface MarkdownDegradation {
  /**
   * What degraded. A block tool name (`callout`) on the way out; a Markdown
   * construct (`html`) on the way in.
   */
  construct: string;
  /** `dropped` — nothing was emitted; `degraded` — emitted, but lossy. */
  action: 'dropped' | 'degraded';
  /** Plain-language explanation of what was lost. */
  detail: string;
}

/** Number of spaces used per nesting level. */
const LIST_INDENT = '    ';

/**
 * The code tool's "no language" id — `DEFAULT_LANGUAGE` in
 * src/tools/code/constants.ts, and the fallback `mdast-to-blocks.ts` writes for
 * an info-less fence. Inlined rather than imported: the core stays pure.
 */
const PLAIN_TEXT_LANGUAGE = 'plain text';

/**
 * Tools that render their own descendants and therefore CLAIM them: a claimed
 * block is never also emitted as a loose top-level line. Table cells hold their
 * content as child block ids; the rest are structural containers.
 */
const CONTAINER_TOOLS = new Set([
  'table',
  'callout',
  'quote',
  'toggle',
  /** Legacy alias of `toggle`; `column_list`'s is `columns`. Both still arrive from imports. */
  'toggleList',
  'column_list',
  'columns',
  'column',
  'tabs',
  'tab',
  'database',
  'database-row',
]);

/**
 * Coerce an unknown value to a string, treating non-strings as empty. Block data
 * values are typed loosely, so this guards against stringifying objects.
 * @param value - value to coerce
 */
const asString = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * The stored embed `service` when `url` really matches it, else ''. The
 * field is free text in saved data, so it must not name another site's link.
 * Some registry id builders throw in the Jint server runtime (no
 * URLSearchParams); that reads as no match.
 * @param service - stored service name
 * @param url - stored source URL
 */
const matchedService = (service: string, url: string): string => {
  if (service === '') {
    return '';
  }

  try {
    return matchEmbedService(url)?.service === service ? service : '';
  } catch {
    return '';
  }
};

/**
 * Narrow an unknown value to a plain record.
 * @param value - value to check
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** Lookup structures shared by every block in one serialization run. */
interface SerializationContext {
  /** Every block of the run, keyed by id. */
  byId: Map<string, SerializableBlock>;
  /** Structural children, keyed by parent id. */
  childrenOf: Map<string, SerializableBlock[]>;
  /** Reads inline HTML. */
  inline: InlineBackend;
  /** Authorized page metadata for the static view. */
  pageInfo?: (pageId: string) => PageInfo | null | undefined;
  /** Link for an allowed page. Never asked for an unresolved, missing or denied one. */
  pageHref?: (pageId: string) => string;
  /** Collects degradations; discarded when the caller asked for no report. */
  warnings: MarkdownDegradation[];
  /** Ids already on the render stack — breaks parent-reference cycles. */
  active: Set<string>;
  /** Inline losses already reported, so one kind is named once per document. */
  inlineSeen: Set<string>;
  /** Hint footnote bodies, in the order the fields were read. */
  footnotes: string[];
  /** Whether a table cell or a relation named a block that is not here. */
  looksOutside: boolean;
}

/** A block another one names by its id. Not its child, so it may be anywhere in the document. */
const blockNamed = (id: string, context: SerializationContext): SerializableBlock | undefined => {
  const block = context.byId.get(id);

  if (block === undefined) {
    Object.assign(context, { looksOutside: true });
  }

  return block;
};

/** Consecutive list items are one list; a blank line ends any other block. */
const between = (before: string, after: string): string => (before === 'list' && after === 'list' ? '\n' : '\n\n');

/**
 * Record a degradation.
 * @param context - the serialization context
 * @param construct - tool name that degraded
 * @param action - whether anything was emitted
 * @param detail - plain-language explanation
 */
const warn = (
  context: SerializationContext,
  construct: string,
  action: MarkdownDegradation['action'],
  detail: string
): void => {
  context.warnings.push({ construct,
    action,
    detail });
};

/**
 * What an inline backend writes for `<br>`: a CommonMark hard break. Two
 * trailing spaces, not `\`, so a plain-text paste of the clipboard's
 * Markdown shows no stray backslash. A bare newline is a soft break and
 * re-imports as a space.
 */
export const HARD_BREAK = '  \n';

const BLANK_LINE = /^[ \t]*$/;

/**
 * CommonMark has no hard break at the end of a block: it is dropped (or, as
 * `\`, read as a literal backslash). Editables often end in a filler `<br>`.
 *
 * Strips what `/(?: {2}\n[ \t]*)+$/` would, line by line: that regex retries
 * from every break and goes quadratic on many breaks followed by text.
 * @param markdown - an inline field's Markdown
 */
const stripTrailingHardBreaks = (markdown: string): string => {
  if (!markdown.includes('\n')) {
    return markdown;
  }
  const lines = markdown.split('\n');
  const body = lines.slice(0, -1);

  if (body.length === 0 || !BLANK_LINE.test(lines[lines.length - 1])) {
    return markdown;
  }

  const blankBreaks = body.reduceRight((count, line, index) =>
    count === body.length - 1 - index && BLANK_LINE.test(line) && line.endsWith('  ') ? count + 1 : count, 0);
  const before = body.length - 1 - blankBreaks;
  const start = before >= 0 && body[before].endsWith('  ') ? before : before + 1;

  if (start === body.length) {
    return markdown;
  }

  return [...body.slice(0, start), body[start].slice(0, -2)].join('\n');
};

/**
 * A break with nothing before it on its line would leave a whitespace-only
 * line, which ENDS the paragraph. That line takes the `\` form instead.
 */
const BREAK_ONLY_LINES = /(?<=^|\n) {2}\n/g;

/** What a parser, {@link escapeProse} or the line passes may change anywhere in a field. */
const INLINE_SIGNIFICANT = /[\\`[\]*~_<$&\n\r\u0000]/;

/** Both hard-break forms, for fields that must spell a break as `<br>`. */
const HARD_BREAKS = /(?: {2}|\\)\n/g;

/**
 * Convert one inline field, reporting the marks Markdown cannot carry.
 *
 * A kind is reported ONCE per document: the report carries no block location,
 * so a second identical line says nothing the first did not — and a document
 * that colours half its words would otherwise bury every other warning.
 * @param context - the serialization context
 * @param html - the field's inline HTML
 */
const inlineMarkdown = (context: SerializationContext, html: string): string => {
  // Most fields: plain words on one line read the same in both.
  if (!INLINE_SIGNIFICANT.test(html) && !LINE_START_SIGNIFICANT.test(html)) {
    return html;
  }
  const markdown = stripTrailingHardBreaks(context.inline.inlineToMarkdown(html, (construct: string): void => {
    if (context.inlineSeen.has(construct)) {
      return;
    }

    context.inlineSeen.add(construct);
    warn(context, construct, 'degraded', INLINE_LOSS_DETAILS[construct] ?? `${construct} has no Markdown equivalent`);
  }, (body: string): string => `${FOOTNOTE_OPEN}${context.footnotes.push(body) - 1}${FOOTNOTE_CLOSE}`));

  return escapeLineStarts(markdown.includes('\n') ? markdown.replace(BREAK_ONLY_LINES, '\\\n') : markdown);
};

/**
 * Join loss names into a readable list: `a`, `a and b`, `a, b and c`.
 * @param items - loss names in report order
 */
const joinLosses = (items: string[]): string =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/**
 * Report the presentation fields a block carries that Markdown cannot.
 *
 * One line per block, not per field: they degrade together (the block is
 * rendered as its plain Markdown construct) and a consumer acts on them the
 * same way. Only NON-DEFAULT values reach here — a field at its default loses
 * nothing, and warning about it would fire on nearly every document.
 * @param context - the serialization context
 * @param block - the block being serialized
 * @param rendering - what the block is rendered as
 * @param losses - the fields lost, in report order
 */
const warnPresentationLosses = (
  context: SerializationContext,
  block: SerializableBlock,
  rendering: string,
  losses: string[]
): void => {
  if (losses.length === 0) {
    return;
  }

  warn(
    context,
    block.tool,
    'degraded',
    `${block.tool} is rendered as ${rendering}; its ${joinLosses(losses)} ${losses.length === 1 ? 'is' : 'are'} lost`
  );
};

/**
 * Report children a container named but the document does not carry.
 *
 * A reference that resolves to nothing loses its content with nothing to show
 * for it. Staying silent here is what let a truncated article keep reporting
 * fidelity full.
 * @param context - the serialization context
 * @param block - the container that named them
 * @param count - how many references could not be resolved
 */
const warnUnresolvedChildren = (context: SerializationContext, block: SerializableBlock, count: number): void => {
  if (count === 0) {
    return;
  }

  const one = count === 1;

  warn(
    context,
    block.tool,
    'dropped',
    `${count} child block reference${one ? '' : 's'} could not be resolved and ${one ? 'was' : 'were'} dropped`
  );
};

/**
 * Read a table block's cell grid, tolerating the legacy string-cell format.
 * @param data - the table block's data
 */
const readTableGrid = (data: BlockToolData): Array<Array<Record<string, unknown>>> => {
  const { content } = data;

  if (!Array.isArray(content)) {
    return [];
  }

  return content.map((row) => {
    if (!Array.isArray(row)) {
      return [];
    }

    return row.map((cell: unknown) => (isRecord(cell) ? cell : { text: asString(cell) }));
  });
};

/**
 * Whether a cell spans more than the one grid position a pipe table gives it.
 * @param cell - one cell of the grid
 */
const isMerged = (cell: Record<string, unknown>): boolean =>
  (typeof cell.colspan === 'number' && cell.colspan > 1) || (typeof cell.rowspan === 'number' && cell.rowspan > 1);

/**
 * A cell's placement, `top-left` when unset or unknown.
 * @param cell - one cell of the grid
 */
const placementOf = (cell: Record<string, unknown>): string =>
  typeof cell.placement === 'string' && /^(top|middle|bottom)-(left|center|right)$/.test(cell.placement)
    ? cell.placement
    : 'top-left';

/**
 * Each column's shared horizontal placement, or `null` when its cells disagree.
 * Covered (merged-into) cells are skipped: they render nothing. A missing cell
 * in a short row is an empty default cell.
 * @param grid - the cell grid, already normalized
 */
const columnAlignments = (grid: Array<Array<Record<string, unknown>>>): Array<string | null> => {
  const columns = grid.reduce((max, row) => Math.max(max, row.length), 0);

  return Array.from({ length: columns }, (_unused, index) => {
    const found = new Set(grid
      .map((row) => row[index] ?? {})
      .filter((cell) => cell.mergedInto === undefined)
      .map((cell) => placementOf(cell).split('-')[1]));

    return found.size > 1 ? null : [...found][0] ?? 'left';
  });
};

/** GFM delimiter cell per horizontal placement. Left is the default, so it stays bare. */
const ALIGNMENT_DELIMITERS: Record<string, string> = {
  center: ':---:',
  right: '---:',
};

/**
 * Write one line of code as a GFM code span. The fence is longer than any
 * backtick run inside, and a space pads content that touches a backtick, so the
 * span cannot close early. Leading/trailing spaces on both sides would be
 * stripped by the parser, hence padded too.
 * @param text - one line of literal code
 */
export const codeSpan = (text: string): string => {
  if (text === '') {
    return '';
  }

  const longest = (text.match(/`+/g) ?? []).reduce((max, run) => Math.max(max, run.length), 0);
  const fence = '`'.repeat(longest + 1);
  const spaced = text.startsWith(' ') && text.endsWith(' ') && text.trim() !== '';
  const pad = text.startsWith('`') || text.endsWith('`') || spaced ? ' ' : '';

  return `${fence}${pad}${text}${pad}${fence}`;
};

/**
 * The table fields a GFM pipe table cannot carry, in report order.
 *
 * Column widths and text size are left out on purpose: the tool writes
 * `colWidths` on every table it creates, so reporting it would warn on every
 * document that holds a table at all.
 * @param data - the table block's data
 * @param grid - the cell grid, already normalized
 */
const tablePresentationLosses = (
  data: BlockToolData,
  grid: Array<Array<Record<string, unknown>>>
): string[] => {
  const cells = grid.flat();
  const coloured = cells.some((cell) => asString(cell.color) !== '' || asString(cell.textColor) !== '');
  /** A column whose cells share one horizontal placement rides out in the delimiter row. */
  const vertical = cells.some((cell) => !placementOf(cell).startsWith('top-'));
  const mixed = columnAlignments(grid).some((alignment) => alignment === null);

  return [
    cells.some(isMerged) ? 'merged cells' : '',
    data.withHeadingColumn === true ? 'heading column' : '',
    coloured ? 'cell colours' : '',
    vertical || mixed ? 'cell placement' : '',
    data.stretched === true ? 'full-width layout' : '',
  ].filter((loss) => loss !== '');
};

/**
 * Escape a cell's Markdown so it cannot break the pipe-table grid: `|` is
 * escaped and hard line breaks become `<br>` (GFM cells are single-line).
 *
 * The table splits on a `|` behind an EVEN backslash run, so every pipe must
 * end up behind an odd one. Escaped text always leaves an even run (+1). An
 * odd run is raw — a code span or an equation — and takes +2:
 * the grid holds, but the content gains a backslash, so it is reported.
 * @param markdown - the cell's Markdown
 * @param onLossy - called when a raw backslash run sits before a pipe
 */
const escapeTableCell = (markdown: string, onLossy: () => void): string => {
  // Split on pipes by hand: `/(\\*)\|/g` rescans a backslash run from every offset.
  const parts = markdown.replace(HARD_BREAKS, '\n').split('|');

  return parts.map((part, index) => {
    if (index === parts.length - 1) {
      return part;
    }

    const run = Array.from(part).reduce((count, character) => (character === '\\' ? count + 1 : 0), 0);

    if (run % 2 === 1) {
      onLossy();

      return `${part}\\\\|`;
    }

    return `${part}\\|`;
  }).join('').replace(/\n/g, '<br>');
};

/**
 * Serialize one cell child block plus its structural descendants.
 * @param block - the cell's child block
 * @param context - the serialization context
 * @param depth - nesting depth relative to the cell
 */
const cellBlockLines = (
  block: SerializableBlock,
  context: SerializationContext,
  depth: number,
  degraded: Set<string>
): string[] => {
  if (block.tool !== 'paragraph') {
    degraded.add(block.tool);
  }

  /**
   * A fence cannot live in a one-line pipe cell: its lines would be joined
   * with `<br>` and read back as literal text inside one code span, with the
   * language glued to the first line. Each line becomes its own code span.
   */
  if (block.tool === 'code') {
    const literal = asString(block.data.code);
    const code = literal !== '' ? literal : decodeCharacterReferences(asString(block.data.text));

    warn(context, 'code', 'degraded', 'code block in a table cell is rendered as one inline code span per line; its language and block form are lost');

    return [code.split(/\r\n|\r|\n/).map(codeSpan).join('\n')];
  }

  const lines = [blockToMarkdown({ ...block,
    indent: depth }, context)];

  // A container already rendered its own subtree above.
  if (CONTAINER_TOOLS.has(block.tool)) {
    return lines;
  }

  // Pushed one by one: spreading into push() throws past ~125k lines.
  for (const child of context.childrenOf.get(block.id ?? '') ?? []) {
    cellBlockLines(child, context, depth + 1, degraded).forEach((line) => lines.push(line));
  }

  return lines;
};

/**
 * Serialize a table block as a GFM pipe table.
 *
 * Documented degradations (GFM pipe tables cannot express these):
 * - **Merged cells**: `colspan`/`rowspan` are dropped. The origin cell keeps its
 *   content in place and the cells it covered serialize as empty, so the grid
 *   stays rectangular.
 * - **Heading column** (`withHeadingColumn`): serialized as a plain column.
 * - **No heading row** (`withHeadings: false`): GFM requires a header, so an
 *   EMPTY header row is emitted and every data row stays a data row (rather than
 *   promoting the first row to a heading and lying about the data).
 * - **Multi-block cells**: joined with `<br>`, since a pipe-table cell is inline-only.
 * @param block - the table block
 * @param context - the serialization context (resolves cell child blocks by id)
 */
const tableToMarkdown = (block: SerializableBlock, context: SerializationContext): string => {
  const grid = readTableGrid({ content: repairedTableRows(block.data.content) });

  if (grid.length === 0) {
    return '';
  }

  const columns = grid.reduce((max, row) => Math.max(max, row.length), 0);
  const unresolved: string[] = [];
  const degraded = new Set<string>();
  const rawPipes = { found: false };

  const rows = grid.map((row) =>
    Array.from({ length: columns }, (_unused, index) => {
      const cell = row[index];

      if (cell === undefined) {
        return '';
      }

      if (cell.mergedInto !== undefined) {
        return '';
      }

      const ids = Array.isArray(cell.blocks) ? cell.blocks.filter((id: unknown): id is string => typeof id === 'string') : [];
      const blockLines = ids.flatMap((id) => {
        const cellBlock = blockNamed(id, context);

        if (cellBlock === undefined) {
          unresolved.push(id);

          return [];
        }

        return cellBlockLines(cellBlock, context, 0, degraded);
      });
      const own = leadingCellText(cell) ?? (blockLines.length === 0 ? asString(cell.text) : '');
      const lines = [
        ...(own === '' ? [] : [inlineMarkdown(context, own)]),
        ...blockLines,
        ...claimedCellTexts(cell).map((text) => inlineMarkdown(context, text)),
      ];

      return escapeTableCell(lines.join('\n'), () => {
        rawPipes.found = true;
      }).trim();
    })
  );

  warnUnresolvedChildren(context, block, unresolved.length);
  warnPresentationLosses(context, block, 'a GFM pipe table', tablePresentationLosses(block.data, readTableGrid(block.data)));

  if (rawPipes.found) {
    warn(context, block.tool, 'degraded', 'a backslash before a pipe inside code or an equation cannot be written exactly in a pipe table; it gains a backslash');
  }

  /** Code reports itself; a paragraph is what a cell reads back as, so it loses nothing. */
  const flattened = [...degraded].filter((tool) => tool !== 'code');

  if (flattened.length > 0) {
    warn(context, block.tool, 'degraded', `a pipe-table cell holds only inline text, so its ${joinLosses(flattened)} blocks are flattened into the cell's text`);
  }

  const withHeadings = block.data.withHeadings === true;
  /**
   * An all-empty header row is how a HEADLESS table is written (GFM requires a
   * header), so a real heading row that happens to be blank carries a bare
   * `<br>` in its first cell. No content exports as that alone — trailing
   * breaks are stripped and cells trimmed — and the importer reads it as empty.
   */
  const blankHeading = withHeadings && rows[0].every((cell) => cell === '');
  const header = withHeadings
    ? rows[0].map((cell, index) => (blankHeading && index === 0 ? '<br>' : cell))
    : Array.from({ length: columns }, () => '');
  const body = withHeadings ? rows.slice(1) : rows;
  const delimiter = columnAlignments(grid).map((alignment) => ALIGNMENT_DELIMITERS[alignment ?? ''] ?? '---');

  return [header, delimiter, ...body].map((row) => `| ${row.join(' | ')} |`).join('\n');
};

/**
 * Serialize an ordered run of blocks: empty results contribute nothing (so a
 * block with no Markdown representation leaves no stray blank line), and two
 * consecutive list items are joined tightly.
 * @param blocks - blocks to serialize, in document order
 * @param context - the serialization context
 */
const sequenceToMarkdown = (blocks: SerializableBlock[], context: SerializationContext): string =>
  sequenceOf(blocks, context).text;

/** The Markdown of a run of blocks, with the tools that wrote its first and its last line. */
const sequenceOf = (blocks: SerializableBlock[], context: SerializationContext): { text: string; first: string; last: string } => {
  /**
   * Collected then joined once. Concatenating onto an accumulator instead
   * re-allocates the whole document per block, which is quadratic: a long
   * article allocates tens of megabytes and trips the server runtime's
   * per-conversion memory limit outright.
   */
  const parts: string[] = [];
  const ends = { first: '', last: '' };

  for (const block of blocks) {
    const markdown = blockToMarkdown(block, context);

    if (markdown === '') {
      continue;
    }
    if (parts.length > 0) {
      parts.push(between(ends.last, block.tool));
    } else {
      ends.first = block.tool;
    }
    parts.push(markdown);
    ends.last = block.tool;
  }

  return { text: parts.join(''), ...ends };
};

/**
 * Every descendant a container has to render itself, in document order.
 *
 * `collectOwnedIds` claims descendants transitively, so a block deeper than one
 * level is never emitted at top level — rendering only the direct children
 * dropped it with nothing to show for it. A nested container is included but
 * not descended into: it renders its own subtree, and walking past it would
 * emit those blocks twice.
 * @param block - the container block
 * @param context - the serialization context
 */
const ownedSubtree = (block: SerializableBlock, context: SerializationContext): SerializableBlock[] => {
  const collected: SerializableBlock[] = [];
  const seen = new Set<string>();

  /**
   * Append one parent's children, then their own, depth first.
   * @param parentId - id whose children to append
   */
  const walk = (parentId: string): void => {
    if (seen.has(parentId)) {
      return;
    }

    seen.add(parentId);

    for (const child of context.childrenOf.get(parentId) ?? []) {
      collected.push(child);

      if (child.id !== undefined && !CONTAINER_TOOLS.has(child.tool)) {
        walk(child.id);
      }
    }
  };

  walk(block.id ?? '');

  return collected;
};

/**
 * The id of the leading paragraph child a legacy container's `title` was
 * expanded into, so the container can render that title itself instead of
 * letting it through as an ordinary body paragraph.
 * @param block - the legacy container block
 * @param context - the serialization context
 * @param title - the container's `data.title` ('' when it has none)
 */
const legacyTitleChildId = (
  block: SerializableBlock,
  context: SerializationContext,
  title: string
): string | undefined => {
  if (title === '') {
    return undefined;
  }

  const first = (context.childrenOf.get(block.id ?? '') ?? [])[0];

  return first !== undefined && first.tool === 'paragraph' && asString(first.data.text) === title
    ? first.id
    : undefined;
};

/**
 * Serialize a container's structural children as a Markdown run.
 *
 * Children are re-based to indent 0 relative to their container: a container
 * expresses its own nesting through its Markdown construct (a blockquote, a
 * bold summary), never through leading spaces, so carrying the absolute depth
 * inward would indent the body into a code block.
 * @param block - the container block
 * @param context - the serialization context
 * @param omitId - a child the container renders itself and must not repeat
 */
const childrenToMarkdown = (
  block: SerializableBlock,
  context: SerializationContext,
  omitId?: string
): string => {
  const children = ownedSubtree(block, context).filter((child) => child.id !== omitId);
  /**
   * Re-base against the container's ORIGINAL indent, not the copy's: a nested
   * container (a column inside a column list) is itself rendered from a copy
   * whose indent was already zeroed, while its children still carry their
   * absolute depth. Subtracting the zeroed value would leave them indented.
   */
  const original = (block.id === undefined ? undefined : context.byId.get(block.id)) ?? block;
  const base = Math.max(Number(original.indent ?? 0), 0) + 1;

  return sequenceToMarkdown(
    children.map((child) => ({ ...child,
      indent: Math.max(Math.max(Number(child.indent ?? 0), 0) - base, 0) })),
    context
  );
};

/**
 * A database row: its bold title, then its page body.
 * @param row - the row block
 * @param context - the serialization context
 * @param title - the row title
 */
const databaseRowToMarkdown = (row: SerializableBlock, context: SerializationContext, title: string): string => {
  const heading = title === '' ? '' : `**${escapePlainText(title)}**`;

  return [heading, childrenToMarkdown(row, context)].filter((part) => part !== '').join('\n\n');
};

/**
 * A callout as a GitHub alert. The marker line and a blank quote line come
 * first, so a first child that cannot interrupt a paragraph (a list, a table)
 * is not read as part of the marker's line.
 * @param block - the callout block
 * @param context - the serialization context
 */
const calloutToMarkdown = (block: SerializableBlock, context: SerializationContext): string => {
  // The callout tool loads a missing emoji as its default and a missing colour as none.
  const emoji = typeof block.data.emoji === 'string' ? block.data.emoji : ALERT_STYLE.callout.emoji;
  const backgroundColor = typeof block.data.backgroundColor === 'string' ? block.data.backgroundColor : null;
  const kind = alertKindFor(emoji, backgroundColor);
  const losses = [
    ...(ALERT_STYLE[kind].emoji === emoji ? [] : ['emoji']),
    ...(ALERT_STYLE[kind].backgroundColor === backgroundColor ? [] : ['background colour']),
    ...(typeof block.data.textColor === 'string' && block.data.textColor !== '' ? ['text colour'] : []),
  ];

  if (losses.length > 0) {
    warn(context, block.tool, 'degraded', `callout is written as a [!${kind.toUpperCase()}] alert; its ${joinLosses(losses)} ${losses.length > 1 ? 'are' : 'is'} lost`);
  }

  const body = childrenToMarkdown(block, context);

  return prefixLines(body === '' ? `[!${kind.toUpperCase()}]` : `[!${kind.toUpperCase()}]\n\n${body}`, '> ');
};

const isRecordValue = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * One database cell as Markdown table text, the way the grid shows it.
 * @param property - the schema property
 * @param value - the row's stored value
 * @param context - the serialization context (resolves relation titles)
 */
const databaseCellMarkdown = (property: Record<string, unknown>, value: unknown, context: SerializationContext): string => {
  const options = isRecordValue(property.config) && Array.isArray(property.config.options) ? property.config.options.filter(isRecordValue) : [];
  const labelOf = (id: string): string => asString(options.find((option) => option.id === id)?.label);
  const ids = (Array.isArray(value) ? value : [value]).flatMap((item: unknown) => {
    const id = isRecordValue(item) ? item.id : item;

    return typeof id === 'string' && id !== '' ? [id] : [];
  });
  const plain = (text: string): string => escapePlainText(text);

  switch (property.type) {
    case 'checkbox':
      return value === true ? 'Yes' : 'No';
    case 'select':
    case 'status':
    case 'multiSelect':
      return plain(ids.map(labelOf).filter((label) => label !== '').join(', '));
    case 'person':
    case 'createdBy':
    case 'lastEditedBy':
      return plain(ids.join(', '));
    case 'relation':
      return plain(ids.map((id) => {
        const row = blockNamed(id, context);
        const database = typeof row?.parentId === 'string' ? context.byId.get(row.parentId) : undefined;
        const title = row === undefined ? '' : databaseRowTitle(row, database === undefined ? undefined : titlePropertyIdOf(database.data));

        return title === '' ? id : title;
      }).join(', '));
    case 'files':
      return plain(Array.isArray(value) ? value.flatMap((file: unknown) => (isRecordValue(file) && typeof file.url === 'string' ? [file.url] : [])).join(', ') : '');
    case 'richText':
      // A legacy rich text value is a small document: its blocks' inline text, one per line.
      return isRecordValue(value) && Array.isArray(value.blocks)
        ? value.blocks.filter(isRecordValue).map((inner) => inlineMarkdown(context, asString(isRecordValue(inner.data) ? inner.data.text : ''))).filter((line) => line !== '').join(HARD_BREAK)
        : plain(asString(value));
    case 'uniqueId': {
      const prefix = isRecordValue(property.uniqueId) ? asString(property.uniqueId.prefix) : '';

      return typeof value === 'number' ? plain(prefix === '' ? String(value) : `${prefix}-${value}`) : '';
    }
    case 'place':
      return plain(placeText(value as PropertyValue));
    case 'verification':
      return value === undefined || value === null ? '' : verificationStatus(value);
    default:
      return typeof value === 'string' || typeof value === 'number' ? plain(String(value)) : '';
  }
};

/**
 * A database as its bold title, then a GFM table: the row title, then every
 * schema property in order. Each row's page body follows the table under the
 * row's bold title. The table pastes back as a table, not a database.
 * @param block - the database block
 * @param context - the serialization context
 */
const databaseToMarkdown = (block: SerializableBlock, context: SerializationContext): string => {
  const { data } = block;
  const children = context.childrenOf.get(block.id ?? '') ?? [];
  const titleId = titlePropertyIdOf(data);
  const rows = inRowOrder(children.filter((child) => child.tool === 'database-row' && !isTemplateRow(child)));
  const schema = (Array.isArray(data.schema) ? data.schema.filter(isRecordValue) : [])
    .map((property, index) => ({ property, index }))
    .sort((a, b) => {
      const pa = asString(a.property.position);
      const pb = asString(b.property.position);

      if (pa === pb) {
        return a.index - b.index;
      }

      return pa < pb ? -1 : 1;
    })
    .map(({ property }) => property);
  const titleProperty = schema.find((property) => property.type === 'title');
  const columns = schema.filter((property) => property !== titleProperty);
  const cell = (text: string): string => escapeTableCell(text, () => undefined).trim();
  const header = [asString(titleProperty?.name) || 'Name', ...columns.map((property) => asString(property.name))].map((name) => cell(escapePlainText(name)));
  const lines = rows.map((row) => {
    const properties = isRecordValue(row.data.properties) ? row.data.properties : {};

    return [
      cell(escapePlainText(databaseRowTitle(row, titleId))),
      ...columns.map((property) => cell(databaseCellMarkdown(property, properties[asString(property.id)], context))),
    ];
  });
  const table = [header, header.map(() => '---'), ...lines].map((line) => `| ${line.join(' | ')} |`).join('\n');
  const bodies = rows.map((row) => {
    const body = childrenToMarkdown(row, context);
    const title = databaseRowTitle(row, titleId);

    return body === '' || title === '' ? body : `**${escapePlainText(title)}**\n\n${body}`;
  });
  const title = asString(data.title);

  return [title === '' ? '' : `**${escapePlainText(title)}**`, table, ...bodies].filter((part) => part !== '').join('\n\n');
};

/**
 * Whether a block sits inside a list item. Four leading spaces continue a list
 * item, but outside one they are an indented code block — so a non-list block
 * only carries a flat indent when a list actually owns it.
 * @param block - the block being serialized
 * @param context - the serialization context
 */
const isUnderList = (
  block: SerializableBlock,
  context: SerializationContext
): boolean => {
  if (typeof block.parentId !== 'string') {
    return false;
  }
  const above = new Set([block.parentId]);

  // for...of also visits ids added during the loop, and a Set adds each once.
  for (const id of above) {
    const parent = context.byId.get(id);

    if (parent?.tool === 'list') {
      return true;
    }
    if (typeof parent?.parentId === 'string') {
      above.add(parent.parentId);
    }
  }

  return false;
};

/**
 * Prefix every line of a block of text, including empty ones — the shape a
 * Markdown blockquote requires to stay one quote rather than several.
 * @param text - text to prefix
 * @param prefix - the line prefix
 */
const prefixLines = (text: string, prefix: string): string =>
  text.split('\n').map((line) => prefix + line).join('\n');

/**
 * The number an ordered item's marker carries.
 *
 * The list tool stores `data.start` on the FIRST item of a group and omits it
 * when it is 1 (`data-normalizer.ts`), never copying it onto the items that
 * follow — which matches Markdown, where an ordered list takes its numbering
 * from the first item alone, so `5.` then `1.` then `1.` renders 5, 6, 7.
 * CommonMark's marker is 0-999999999: anything outside that (or not a whole
 * number) is not a marker at all and would turn the item into a paragraph.
 * @param data - the list block's data
 * @returns the number to print before the dot
 */
const orderedMarkerNumber = (data: BlockToolData): number => {
  const { start } = data;

  return typeof start === 'number' && Number.isInteger(start) && start >= 0 && start <= 999999999 ? start : 1;
};

/** Character references a legacy text field can carry, and what they stand for. */
const NAMED_CHARACTER_REFERENCES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
};

/**
 * Resolve HTML character references, leaving every tag as literal text.
 *
 * Only a legacy code block whose content sits in `data.text` reaches this —
 * `data.text` is the inline-HTML field everywhere else, so its `<` and `&`
 * arrive escaped (`escapeHtml` in mdast-to-blocks.ts is the exact inverse).
 * Tags are never parsed: that is what turned a code sample into a script sink.
 * One pass, so `&amp;lt;` — an ESCAPED `&lt;` — decodes once, not twice. A
 * reference without its `;` is left alone rather than guessed at.
 * @param text - possibly escaped text
 * @returns the text with its character references resolved
 */
const decodeCharacterReferences = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]*);/gi, (reference: string, body: string): string => {
    if (!body.startsWith('#')) {
      return NAMED_CHARACTER_REFERENCES[body.toLowerCase()] ?? reference;
    }

    const hex = body[1] === 'x' || body[1] === 'X';
    const codePoint = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
    /** A surrogate half or an out-of-range value is not a character. */
    const isCharacter = codePoint > 0 && codePoint <= 0x10ffff && (codePoint < 0xd800 || codePoint > 0xdfff);

    return isCharacter ? String.fromCodePoint(codePoint) : reference;
  });

/**
 * The image fields a Markdown image cannot carry, in report order.
 *
 * Defaults come from `types/tools/image.d.ts` (width 100, alignment centre,
 * frame 'none', rounded true) and count as "not set": an image that never left
 * them loses nothing, and reporting it would warn on almost every document.
 * `fileName` and the cached natural dimensions are metadata, not presentation,
 * so they are not losses.
 * @param data - the image block's data
 */
const imagePresentationLosses = (data: BlockToolData): string[] => {
  const width = typeof data.width === 'number' && data.width !== 100;
  const alignment = typeof data.alignment === 'string' && data.alignment !== 'center';
  const frame = typeof data.frame === 'string' && data.frame !== 'none';
  const adjusted = isRecord(data.adjust)
    && Object.values(data.adjust).some((value) => typeof value === 'number' && value !== 0);

  return [
    /** The export shows the UNCROPPED image, so a crop is lost content, not chrome. */
    isRecord(data.crop) ? 'crop' : '',
    Array.isArray(data.markup) && data.markup.length > 0 ? 'markup' : '',
    typeof data.rotation === 'number' && data.rotation !== 0 ? 'rotation' : '',
    data.flipX === true ? 'mirror' : '',
    typeof data.straighten === 'number' && data.straighten !== 0 ? 'straighten' : '',
    typeof data.filter === 'string' && data.filter !== 'none' ? 'filter' : '',
    adjusted ? 'adjustments' : '',
    width ? 'width' : '',
    alignment ? 'alignment' : '',
    typeof data.size === 'string' && data.size !== '' ? 'size preset' : '',
    frame ? 'frame' : '',
    data.rounded === false ? 'square corners' : '',
  ].filter((loss) => loss !== '');
};

/**
 * Serialize a single block to a Markdown line (or fenced/quoted block).
 * @param block - the block to serialize
 * @param context - the serialization context
 */
const blockToMarkdown = (block: SerializableBlock, context: SerializationContext): string => {
  /** Cycle guard: a parent-reference loop must not recurse forever. */
  if (block.id !== undefined && context.active.has(block.id)) {
    return '';
  }

  if (block.id !== undefined) {
    context.active.add(block.id);
  }

  /**
   * `content[]` is the canonical containment form, so a block-level reference
   * that resolves to nothing costs exactly what an unresolved table cell
   * reference costs — and said nothing about it.
   */
  warnUnresolvedChildren(context, block, block.unresolvedChildIds?.length ?? 0);

  try {
    return blockMarkdownBody(block, context);
  } finally {
    if (block.id !== undefined) {
      context.active.delete(block.id);
    }
  }
};

/** Deepest stored list depth written as spaces. Data can hold any number, and `repeat` throws on a huge one. */
const MAX_STORED_DEPTH = 256;

/**
 * A list item's own `depth` as a number of levels.
 * @param value - the stored value
 */
const storedDepth = (value: unknown): number => {
  const depth = Number(value ?? 0);

  return Number.isFinite(depth) ? Math.min(Math.max(depth, 0), MAX_STORED_DEPTH) : 0;
};

/**
 * The Markdown of one block, with the cycle guard already applied by
 * {@link blockToMarkdown}. Kept between `blockToMarkdown` and `buildContext`
 * because the Markdown serialization law scans that region for `case` labels.
 * @param block - the block to serialize
 * @param context - the serialization context
 */
const blockMarkdownBody = (block: SerializableBlock, context: SerializationContext): string => {
  const { data } = block;
  const text = inlineMarkdown(context, asString(data.text));

  switch (block.tool) {
    // A pipe table must start at column 0 — a flat indent of 4 spaces would turn
    // it into an indented code block — so it is handled before `flatIndent`.
    case 'table':
      return tableToMarkdown(block, context);
    case 'list': {
      // List nesting is structural (parentId chain), carried in `indent` —
      // consistent with how Tab-nested text/headers serialize. Fall back to the
      // legacy flat `data.depth` for imported lists that have no structural parent
      // yet, so their indentation survives a copy-as-markdown.
      const structuralDepth = Math.max(Number(block.indent ?? 0), 0);
      const indent = LIST_INDENT.repeat(structuralDepth > 0 ? structuralDepth : storedDepth(data.depth));

      if (data.style === 'ordered') {
        return `${indent}${orderedMarkerNumber(data)}. ${text}`;
      }

      if (data.style === 'checklist') {
        return `${indent}- [${data.checked ? 'x' : ' '}] ${text}`;
      }

      return `${indent}- ${text}`;
    }
    /**
     * A callout carries no `data.text` of its own: its content is child
     * blocks. It is written as a GitHub alert, the marker on its own line and
     * the children below it, so the importer makes them separate child blocks.
     */
    case 'callout':
      return calloutToMarkdown(block, context);
    /**
     * Markdown has no collapsible section, so the summary becomes a bold line
     * and the body follows it as ordinary blocks.
     */
    case 'toggle':
    case 'toggleList': {
      warn(context, block.tool, 'degraded', 'toggle is rendered as a bold summary followed by its body; collapsibility is lost');

      /**
       * A legacy `toggleList` keeps its summary in `data.title`, and the view's
       * document model re-emits that title as a LEADING PARAGRAPH child. So the
       * summary is read from the data and that child is skipped, or the title
       * would print twice — once bold, once plain.
       */
      const legacyTitle = block.tool === 'toggleList' ? asString(data.title) : '';
      const summary = legacyTitle === '' ? text : inlineMarkdown(context, legacyTitle);
      const body = childrenToMarkdown(block, context, legacyTitleChildId(block, context, legacyTitle));
      const title = `**${summary}**`;

      return body === '' ? title : `${title}\n\n${body}`;
    }
    /** Markdown has no columns; the layout flattens into reading order. */
    case 'column_list':
    case 'columns':
      warn(context, block.tool, 'degraded', 'columns are flattened into sequential blocks; the side-by-side layout is lost');

      return childrenToMarkdown(block, context);
    case 'column':
      return childrenToMarkdown(block, context);
    /** Static Markdown cannot switch tabs, so every tab is written in order. */
    case 'tabs':
      if ((context.childrenOf.get(block.id ?? '') ?? []).some((child) => child.tool === 'tab')) {
        warn(context, block.tool, 'degraded', 'tabs are written one after another, each under its bold title; switching between them is lost');
      }

      return childrenToMarkdown(block, context);
    case 'database':
      return databaseToMarkdown(block, context);
    case 'database-row':
      return databaseRowToMarkdown(block, context, databaseRowTitle(block, undefined));
    case 'tab': {
      const label = escapePlainText([asString(data.icon), asString(data.title)].filter((part) => part !== '').join(' '));
      const body = childrenToMarkdown(block, context);
      // `****` alone would be a thematic break, so an empty label prints no line.
      const title = label === '' ? '' : `**${label}**`;

      return [title, body].filter((part) => part !== '').join('\n\n');
    }
    /** Pure vertical whitespace — Markdown has no representation for a gap. */
    case 'spacer':
      warn(context, block.tool, 'dropped', 'spacer is purely visual and has no Markdown equivalent');

      return '';
    /** Its trail is the page's place in the host, which the document does not hold. */
    case 'breadcrumb':
      warn(context, block.tool, 'dropped', 'a breadcrumb shows where the page sits in the host, which a document does not hold');

      return '';
    /** Its outline is derived from the headings, which serialize themselves. */
    case 'table_of_contents':
      warn(context, block.tool, 'dropped', 'a table of contents is built from the headings, which are exported on their own');

      return '';
    default:
      break;
  }

  // A non-list block keeps its Tab-indent only while a list item owns it, where
  // four spaces are the continuation. Anywhere else they are an indented code
  // block, so nesting is dropped rather than exported as code.
  const flatIndent = isUnderList(block, context)
    ? LIST_INDENT.repeat(Math.max(Number(block.indent ?? 0), 0))
    : '';

  // A consumer's own `page` tool is not Blok's pointer, so it takes the default branch.
  const branch = block.tool === 'page' && !isPagePointer(block.tool, data) ? '' : block.tool;

  switch (branch) {
    case 'header': {
      const level = Math.min(Math.max(Number(data.level) || 1, 1), 6);

      if (data.isToggleable === true) {
        warn(context, block.tool, 'degraded', 'collapsible heading is rendered as a heading followed by its body; collapsibility is lost');
      }

      /**
       * An ATX heading is one line, so a hard break would end it and push the
       * rest into a paragraph. Raw `<br>` is the one inline break a heading can
       * hold; the importer reads it back. A soft newline is just a space.
       */
      const line = escapeClosingHashes(text.replace(HARD_BREAKS, '<br>').replace(/\n/g, ' '));

      return `${flatIndent}${'#'.repeat(level)} ${line}`;
    }
    case 'quote': {
      /**
       * A legacy caption renders as a `<cite>` inside the blockquote, so it
       * stays inside the quote as an `— attribution` line. The bare `>` makes
       * it its own paragraph. An import reads it back as quote text, not as a
       * separate field, hence still degraded.
       */
      const caption = inlineMarkdown(context, asString(data.caption));

      if (caption !== '') {
        warn(context, block.tool, 'degraded', 'quote caption is rendered as an attribution line inside the blockquote; it is no longer a separate field');
      }

      const attribution = caption === '' ? '' : `— ${caption}`;
      // The children sit inside the quote, as the editor shows them.
      const body = [text, attribution, childrenToMarkdown(block, context)].filter((part) => part !== '').join('\n\n');

      /**
       * EVERY line carries the marker: a `<br>` in the quote reaches here as a
       * newline, and one prefix left line two a plain paragraph — the quote
       * silently lost half its content. A blank line is a bare `>` (the GFM
       * convention), and the flat indent repeats so a quote inside a list item
       * keeps continuing that item.
       */
      return body
        .split('\n')
        .map((line) => (line === '' ? `${flatIndent}>` : `${flatIndent}> ${line}`))
        .join('\n');
    }
    case 'code': {
      const language = asString(data.language).trim();
      const plain = language === PLAIN_TEXT_LANGUAGE || language === '';
      /** The info string is one line, so a line break in the name becomes a space. */
      const filename = asString(data.filename).replace(/\r\n|\r|\n/g, ' ');
      const hasFilename = filename.trim() !== '';
      /**
       * The first info word is the language, so a titled plain block needs one:
       * `text`, which the importer maps back to plain text when a title is there.
       * The parser decodes escapes and entities in the info string, so `\` and
       * `&` are backslash-escaped, and an escaped quote reaches the importer as
       * a bare one. So the quote is single when the name holds a double one.
       */
      const quote = filename.includes('"') && !filename.includes("'") ? "'" : '"';
      const escaped = filename.replace(quote === '"' ? /[\\"&]/g : /[\\&]/g, '\\$&');
      const title = hasFilename ? ` title=${quote}${escaped}${quote}` : '';
      const word = plain ? '' : language;
      const info = `${word === '' && hasFilename ? 'text' : word}${title}`;
      /** A backtick fence's info string may not hold a backtick; a tilde fence's may. */
      const fence = hasFilename && filename.includes('`') ? '~~~' : '```';
      /**
       * `data.code` is LITERAL text — the code tool saves the code element's
       * `textContent` — so it is emitted verbatim, every `<`, `>` and `&`
       * intact. It used to go through the inline backend's `htmlToText`, which
       * both ATE markup (`List<string>` came out `List()`) and, in the browser,
       * parsed the snippet: `innerHTML` on a detached div still fires an
       * image's `onerror`, so copying a code sample as Markdown ran it.
       */
      const literal = asString(data.code);
      const body = literal !== '' ? literal : decodeCharacterReferences(asString(data.text));

      return `${flatIndent}${fence}${info}\n${body}\n${fence}`;
    }
    /** Notion copies a block equation as its source between `$$` lines. An empty one writes nothing. */
    case 'math': {
      const latex = asString(data.latex);

      return latex.trim() === '' ? '' : `${flatIndent}$$\n${latex}\n${flatIndent}$$`;
    }
    /** `delimiter` is the Editor.js name for the same block; imported documents still carry it. */
    case 'divider':
    case 'delimiter':
      return `${flatIndent}---`;
    /**
     * `![…]` is the ALT slot, so it carries `data.alt` and nothing else.
     * `mdast-to-blocks.ts` reads that slot back into `alt` only.
     */
    case 'image': {
      const alt = asString(data.alt);
      const caption = asString(data.caption);

      warnPresentationLosses(context, block, 'a plain Markdown image', imagePresentationLosses(data));

      /** A caption equal to the alt text rides out in the alt slot: nothing is lost. */
      if (caption !== '' && caption !== alt) {
        warn(context, block.tool, 'degraded', 'image caption has no Markdown equivalent (the `![…]` slot is alt text); the caption is lost');
      }

      const src = markdownDestination(asString(data.url), 'src');

      return src === null
        ? `${flatIndent}${inlineMarkdown(context, alt)}`
        : `${flatIndent}![${inlineMarkdown(context, alt)}](${src})`;
    }
    /**
     * Markdown has no media or embed syntax, so these degrade to a link — which
     * still carries the URL. Without a case they serialized to an EMPTY line
     * (they hold no `data.text`), silently dropping the block on copy/export.
     */
    case 'video':
    case 'audio':
    case 'file':
    case 'bookmark':
    case 'embed': {
      warn(context, block.tool, 'degraded', `${block.tool} is rendered as a plain link; the embedded player or preview is lost`);

      const url = asString(data.url) || asString(data.source);
      const label = inlineMarkdown(context, asString(data.caption))
        || escapePlainText(asString(data.title) || asString(data.fileName) || matchedService(asString(data.service), url) || url);

      const href = markdownDestination(url, 'href');

      return href === null ? `${flatIndent}${label}` : `${flatIndent}[${label}](${href})`;
    }
    case 'page':
    case 'page-link': {
      const pageId = data.pageId;
      const info = typeof pageId === 'string' && pageId !== '' ? context.pageInfo?.(pageId) : undefined;
      const allowed = info !== null && info !== undefined && info.access !== 'none';
      const rawHref = allowed && typeof pageId === 'string' ? context.pageHref?.(pageId) : undefined;
      const href = typeof rawHref === 'string' && rawHref !== '' ? markdownDestination(rawHref, 'href') : null;

      if (href === null) {
        warn(context, block.tool, 'degraded', 'page link is lost');
      }
      if (info === null) {
        return `${flatIndent}Page not found`;
      }
      if (info === undefined) {
        return `${flatIndent}Page`;
      }
      if (info.access === 'none') {
        return `${flatIndent}No access`;
      }

      const title = escapePlainText(typeof info.title === 'string' && info.title !== '' ? info.title : 'New page');

      return href === null ? `${flatIndent}${title}` : `${flatIndent}[${title}](${href})`;
    }
    default: {
      const fallback = `${flatIndent}${text}`;

      /**
       * A block with no dedicated case and no inline text vanishes from the
       * output. Naming it is the runtime half of the Markdown serialization
       * law: the build-time scan cannot see a tool a consumer registered.
       */
      if (fallback.trim() === '' && typeof data.text !== 'string') {
        warn(context, block.tool, 'dropped', `\`${block.tool}\` has no Markdown representation and carries no inline text`);

        return '';
      }

      return fallback;
    }
  }
};

/**
 * Build the id/children lookups for one serialization run.
 * @param blocks - blocks to serialize
 * @param inline - the inline backend
 * @param warnings - accumulator for degradations
 */
const buildContext = (
  blocks: SerializableBlock[],
  inline: InlineBackend,
  warnings: MarkdownDegradation[],
  pageInfo?: (pageId: string) => PageInfo | null | undefined,
  pageHref?: (pageId: string) => string
): SerializationContext => {
  const byId = new Map<string, SerializableBlock>();
  const childrenOf = new Map<string, SerializableBlock[]>();

  for (const block of blocks) {
    if (block.id !== undefined) {
      byId.set(block.id, block);
    }

    const parentId = block.parentId;

    if (typeof parentId === 'string') {
      const siblings = childrenOf.get(parentId) ?? [];

      siblings.push(block);
      childrenOf.set(parentId, siblings);
    }
  }

  for (const [parentId, siblings] of childrenOf) {
    const contentIds = byId.get(parentId)?.contentIds;

    if (contentIds !== undefined) {
      childrenOf.set(parentId, orderByContent(siblings, contentIds));
    }
  }

  return { byId,
    childrenOf,
    inline,
    pageInfo,
    pageHref,
    warnings,
    active: new Set<string>(),
    inlineSeen: new Set<string>(),
    footnotes: [],
    looksOutside: false };
};

/**
 * Collect the ids of blocks a container already serializes INSIDE itself, so
 * they are not ALSO emitted as loose top-level lines. Container children live
 * in the same flat array as the container, which is why the claim has to be
 * computed up front rather than discovered during the walk.
 * @param blocks - blocks to serialize
 * @param context - the serialization context
 */
const collectOwnedIds = (blocks: SerializableBlock[], context: SerializationContext): Set<string> => {
  const owned = new Set<string>();
  const queue: string[] = [];
  const tables: SerializableBlock[] = [];

  for (const block of blocks) {
    if (block.id !== undefined && CONTAINER_TOOLS.has(block.tool)) {
      queue.push(block.id);
    }
    if (block.tool === 'table') {
      tables.push(block);
    }
  }

  /**
   * Mark one id as rendered inside a container.
   * @param id - the claimed block's id
   */
  const claimId = (id: string): void => {
    if (owned.has(id)) {
      return;
    }

    owned.add(id);
    queue.push(id);
  };

  /**
   * Queue a not-yet-owned child id.
   * @param child - a structural child of an owned block
   */
  const claim = (child: SerializableBlock): void => {
    if (child.id !== undefined) {
      claimId(child.id);
    }
  };

  /**
   * A table cell resolves its content through `byId`, not through the `parent`
   * edge, so a cell block carrying no `parentId` is rendered inside the table
   * anyway. Claiming only the structural children left it ALSO emitted as a
   * loose top-level block — the same content twice.
   */
  tables
    .flatMap((block) => readTableGrid(block.data).flat())
    .flatMap((cell): unknown[] => (Array.isArray(cell.blocks) ? cell.blocks : []))
    .filter((id): id is string => typeof id === 'string')
    .forEach((id) => {
      // Asked here too: a cell that is never written still claims its block.
      blockNamed(id, context);
      claimId(id);
    });

  // for...of also visits ids claimed during the walk. Not shift(): it copies
  // the queue, so a long child list took quadratic time.
  for (const parentId of queue) {
    (context.childrenOf.get(parentId) ?? []).forEach(claim);
  }

  return owned;
};

/** The Markdown of some whole trees of a document, not yet joined with the others. `text` holds a marker for each footnote. */
export interface MarkdownPart extends WrittenTrees {
  first: string;
  last: string;
  footnotes: string[];
  warnings: MarkdownDegradation[];
  /** The inline kinds named in `warnings`, each once. */
  inlineSeen: ReadonlySet<string>;
  /** A cell or a relation names a block of another part, or of none. */
  looksOutside: boolean;
}

/**
 * Write some whole trees of a document. {@link joinMarkdownParts} makes the document of them.
 * @param input - the trees' blocks, in document order; comment threads are left out
 * @param inline - reads the blocks' inline HTML
 */
export const writeMarkdownPart = (
  input: SerializableBlock[],
  inline: InlineBackend,
  pageInfo?: (pageId: string) => PageInfo | null | undefined,
  pageHref?: (pageId: string) => string
): MarkdownPart => {
  const warnings: MarkdownDegradation[] = [];
  const blocks = withoutAnnotations(input);
  const context = buildContext(blocks, inline, warnings, pageInfo, pageHref);
  const ownedIds = collectOwnedIds(blocks, context);
  const topLevel = blocks.filter((block) => block.id === undefined || !ownedIds.has(block.id));
  const written = sequenceOf(topLevel, context);

  return { ...written, footnotes: context.footnotes, warnings, inlineSeen: context.inlineSeen, looksOutside: context.looksOutside };
};

/** The text of a part, with its footnotes counted on from the parts before. */
const countedFrom = ({ text, footnotes }: MarkdownPart, before: number): string => (before === 0 || footnotes.length === 0
  ? text
  : text.replace(FOOTNOTE_MARKER, (_marker: string, index: string) => `${FOOTNOTE_OPEN}${Number(index) + before}${FOOTNOTE_CLOSE}`));

/** A person's own text can hold the marker's characters. Which footnote it then stands for depends on the whole document. */
const holdsStrayMarker = ({ text, footnotes }: MarkdownPart): boolean =>
  text.includes(FOOTNOTE_OPEN) && (text.match(FOOTNOTE_MARKER) ?? []).length !== footnotes.length;

/** A kind is named once per document, and a block may have the name of a kind. Adds the part's kinds to `seen`. */
const newWarningsOf = (part: MarkdownPart, seen: Set<string>): MarkdownDegradation[] => {
  const own = new Set(part.inlineSeen);

  return part.warnings.filter((item) => {
    const isKind = item.detail === INLINE_LOSS_DETAILS[item.construct] && own.delete(item.construct);
    const isNew = !isKind || !seen.has(item.construct);

    if (isKind) {
      seen.add(item.construct);
    }

    return isNew;
  });
};

/**
 * What {@link serializeBlocksToMarkdown} gives for the blocks of all parts. Undefined when a part
 * needs a block of another one.
 * @param parts - the whole document's trees, in order
 */
export const joinMarkdownParts = (parts: readonly MarkdownPart[]): { markdown: string; warnings: MarkdownDegradation[] } | undefined => {
  if (parts.length > 1 && parts.some((part) => part.looksOutside || holdsStrayMarker(part))) {
    return undefined;
  }
  const texts: string[] = [];
  const footnotes: string[] = [];
  const warnings: MarkdownDegradation[] = [];
  const inlineSeen = new Set<string>();
  const ends = { last: '' };

  for (const part of parts) {
    if (part.text !== '') {
      texts.push(...(texts.length > 0 ? [between(ends.last, part.first)] : []), countedFrom(part, footnotes.length));
      ends.last = part.last;
    }
    part.footnotes.forEach((body) => footnotes.push(body));
    warnings.push(...newWarningsOf(part, inlineSeen));
  }

  return { markdown: resolveFootnotes(texts.join(''), footnotes), warnings };
};

/**
 * Serialize an ordered list of blocks to a single Markdown string, collecting
 * every construct that could not be carried across.
 * @param input - blocks to serialize, in document order; comment threads are left out
 * @param inline - reads the blocks' inline HTML
 * @returns the Markdown and the degradations recorded while producing it
 */
export const serializeBlocksToMarkdown = (
  input: SerializableBlock[],
  inline: InlineBackend,
  pageInfo?: (pageId: string) => PageInfo | null | undefined,
  pageHref?: (pageId: string) => string
): { markdown: string; warnings: MarkdownDegradation[] } => {
  const { text, footnotes, warnings } = writeMarkdownPart(input, inline, pageInfo, pageHref);

  return { markdown: resolveFootnotes(text, footnotes), warnings };
};
