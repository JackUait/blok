/**
 * Parses pasted table-cell HTML into block inserts.
 *
 * Cell content arriving through Table.onPaste is a sanitized HTML string that
 * may still carry block-level structure — `<ul>/<ol>/<li>` (kept by the paste
 * sanitizer) and `<p>` boundaries. Flattening it into `<br>`-split paragraphs
 * (the old behavior) silently destroys list items, so this walker emits a
 * proper block per structural element instead: list items become `list`
 * blocks (style/depth/checked preserved), everything else becomes paragraphs.
 */
import {
  detectStyleFromPastedContent,
  extractDepthFromPastedContent,
  extractPastedContent,
  extractStartFromPastedContent,
} from '../list/paste-handler';
import type { ListItemStyle } from '../list/types';
import { trimTrailingBreaks } from '../../components/utils/trailing-breaks';
import { CELL_CODE_TAG } from '../../components/modules/paste/constants';
import { parseUntrustedDocument, parseUntrustedHtml } from '../../components/utils/inert-html';
import { splitAroundImages } from '../../components/modules/normalizeInlineImages';

export type CellBlockInsert =
  | { tool: 'paragraph'; data: { text: string } }
  | { tool: 'list'; data: { text: string; style: ListItemStyle; checked: boolean; depth: number; start?: number } }
  | { tool: 'code'; data: { code: string } }
  | { tool: 'image'; data: { url: string; alt?: string } }
  | { tool: 'toggle'; data: { text: string }; children: CellBlockInsert[] };

export { CELL_BLOCK_TAGS_SANITIZE } from '../../shared/table/cell-sanitize';

const BR_AT_START_RE = /^<br\s*\/?>/i;

/** Longest `<br ... />` the split looks for; a `<br>` with more padding than this is left alone. */
const BR_LOOKAHEAD = 16;

/**
 * Index just past the tag that opens at `from`. A `>` inside a quoted
 * attribute value does not end the tag.
 * @param html - the markup
 * @param from - index of the tag's `<`
 */
const endOfTag = (html: string, from: number): number => {
  const scan = /[>"']/g;

  scan.lastIndex = from + 1;

  const state = { match: scan.exec(html) };

  while (state.match !== null) {
    if (state.match[0] === '>') {
      return state.match.index + 1;
    }

    const closingQuote = html.indexOf(state.match[0], state.match.index + 1);

    if (closingQuote === -1) {
      return html.length;
    }

    scan.lastIndex = closingQuote + 1;
    state.match = scan.exec(html);
  }

  return html.length;
};

/**
 * Split inline markup on its `<br>` tags. A plain `split(/<br>/)` also cuts a
 * `<br>` written INSIDE an attribute value (a hint's text is one), which tears
 * the element in two; this walks tag by tag instead.
 * @param html - inline markup
 */
const splitInlineSegments = (html: string): string[] => {
  const segments: string[] = [];
  const cursor = { start: 0, index: html.indexOf('<') };

  while (cursor.index !== -1) {
    const lineBreak = BR_AT_START_RE.exec(html.slice(cursor.index, cursor.index + BR_LOOKAHEAD));

    if (lineBreak === null) {
      cursor.index = html.indexOf('<', endOfTag(html, cursor.index));

      continue;
    }

    segments.push(html.slice(cursor.start, cursor.index));
    cursor.start = cursor.index + lineBreak[0].length;
    cursor.index = html.indexOf('<', cursor.start);
  }

  segments.push(html.slice(cursor.start));

  return segments.map(segment => segment.trim()).filter(Boolean);
};

const imageData = (url: string, alt: string | null): { url: string; alt?: string } =>
  alt !== null && alt !== '' ? { url, alt } : { url };

/**
 * A cell holds an image as its own block. Left inline, the saver splits it out
 * with an id no live block has.
 */
const inlineSegmentToInserts = (html: string): CellBlockInsert[] => {
  const pieces = splitAroundImages(html);

  if (pieces === null) {
    return [{ tool: 'paragraph', data: { text: html } }];
  }

  return pieces.flatMap((piece): CellBlockInsert[] => {
    if (piece.kind === 'image') {
      return [{ tool: 'image', data: imageData(piece.url, piece.alt) }];
    }

    return piece.empty ? [] : [{ tool: 'paragraph', data: { text: piece.html } }];
  });
};

const isListElement = (node: Node): node is HTMLElement =>
  node instanceof HTMLElement && (node.tagName === 'UL' || node.tagName === 'OL');

/**
 * Convert every `<li>` of a pasted list element (nested lists included, both
 * in-place and hoisted-to-sibling shapes) into `list` block inserts.
 *
 * @param list - the `<ul>`/`<ol>` element, still attached to the cell wrapper
 *   so style detection (parent tag) and depth (aria-level / ancestor count)
 *   see the real context
 */
const listElementToInserts = (list: HTMLElement): CellBlockInsert[] =>
  Array.from(list.querySelectorAll('li')).map(li => {
    const style = detectStyleFromPastedContent(li, list.tagName === 'OL' ? 'ordered' : 'unordered');
    const depth = extractDepthFromPastedContent(li);

    // Nested lists inside the item are emitted as their own inserts by the
    // querySelectorAll walk — strip them from this item's text.
    const clone = li.cloneNode(true) as HTMLElement;

    clone.querySelectorAll('ul, ol').forEach(nested => nested.remove());

    const { text, checked } = extractPastedContent(clone);
    // The paste pre-pass stamps an `<ol start>` on its first item.
    const start = extractStartFromPastedContent(li);

    return {
      tool: 'list' as const,
      data: { text: trimTrailingBreaks(text).trim(), style, checked, depth, ...(start === undefined ? {} : { start }) },
    };
  });

/**
 * Rows of the outermost table(s) under `root`, in document order. A nested
 * table's rows are descendants too and would otherwise read as outer rows.
 */
export const ownPastedRows = (root: Element): Element[] =>
  Array.from(root.querySelectorAll('tr')).filter(row => {
    const outer = row.closest('table')?.parentElement?.closest('table');

    return outer === null || outer === undefined || !root.contains(outer);
  });

/** A pasted row's own TD/TH cells (not those of a table nested in a cell). */
export const ownPastedCells = (row: Element): Element[] =>
  Array.from(row.children).filter(cell => cell.tagName === 'TD' || cell.tagName === 'TH');

/** A `<pre>`'s text with each `<br>` read as a newline, as the code tool reads it. */
const preText = (pre: HTMLElement): string => {
  const copy = pre.cloneNode(true) as HTMLElement;

  copy.querySelectorAll('br').forEach(br => br.replaceWith('\n'));

  return copy.textContent ?? '';
};

const CELL_HEADINGS_AND_QUOTES = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote'];
// No details or summary: nodesToInserts reads <details> as a toggle.
const CELL_BOXES = ['div', 'section', 'address', 'dl', 'dt', 'dd', 'hr'];
const CELL_TEXT_BLOCKS = [...CELL_HEADINGS_AND_QUOTES, ...CELL_BOXES]
  .flatMap(tag => [`td ${tag}`, `th ${tag}`])
  .join(', ');
const CELL_BOX_TAGS = new Set(CELL_BOXES.map(tag => tag.toUpperCase()));

/** A box inside a list item or code: its `<br>`s would land in that one item's text. */
const isBoxInLineOwner = (el: Element): boolean =>
  CELL_BOX_TAGS.has(el.tagName) && ['LI', 'PRE'].includes(el.parentElement?.closest('li, pre, td, th')?.tagName ?? '');

/**
 * A cell holds no header, quote or other block-level box, and sanitizers unwrap
 * them with no boundary, gluing them to the next text. Swap each for its
 * content between `<br>`s so it parses as its own paragraph; the parser drops
 * the empty runs.
 *
 * @param root - holds the table(s), or is a cell itself
 */
export const unwrapCellHeadingsAndQuotes = (root: Element): void => {
  for (const el of Array.from(root.querySelectorAll(CELL_TEXT_BLOCKS))) {
    if (isBoxInLineOwner(el)) {
      continue;
    }

    const doc = el.ownerDocument;

    el.replaceWith(doc.createElement('br'), ...Array.from(el.childNodes), doc.createElement('br'));
  }
};

/**
 * Move each table's `<caption>` out to a `<p>` just before its table. A
 * table block reads only rows, so a caption left inside is lost. A bare
 * `<caption>` outside a table is dropped by the HTML parser, hence the `<p>`.
 */
export const hoistTableCaptions = (doc: Document): void => {
  for (const caption of Array.from(doc.querySelectorAll('caption'))) {
    const table = caption.closest('table');

    if (table !== null && (caption.textContent ?? '').trim() !== '') {
      const paragraph = doc.createElement('p');

      paragraph.append(...Array.from(caption.childNodes));
      table.before(paragraph);
    }
    caption.remove();
  }
};

/** {@link hoistTableCaptions} on raw clipboard HTML; the input as is when it has no caption. */
export const hoistPastedTableCaptions = (html: string): string => {
  if (!/<caption[\s>]/i.test(html)) {
    return html;
  }

  const doc = parseUntrustedDocument(html);

  hoistTableCaptions(doc);

  return doc.documentElement.outerHTML;
};

/**
 * Ready a pasted table's cells for the paste sanitizer: swap each `<pre>` for
 * {@link CELL_CODE_TAG} so it is kept, and see {@link unwrapCellHeadingsAndQuotes}.
 * Runs on raw clipboard HTML, before that sanitizer.
 */
export const protectPastedCellBlocks = (html: string): string => {
  const wrapper = parseUntrustedHtml(html);
  const pres = wrapper.querySelectorAll<HTMLElement>('td pre, th pre');
  const textBlocks = wrapper.querySelector(CELL_TEXT_BLOCKS);

  if (pres.length === 0 && textBlocks === null) {
    return html;
  }

  unwrapCellHeadingsAndQuotes(wrapper);

  pres.forEach(pre => {
    const stand = pre.ownerDocument.createElement(CELL_CODE_TAG);

    stand.textContent = preText(pre);
    pre.replaceWith(stand);
  });

  return wrapper.innerHTML;
};

const isCodeElement = (node: Node): node is HTMLElement =>
  node instanceof HTMLElement && (node.tagName === 'PRE' || node.tagName === CELL_CODE_TAG.toUpperCase());

const escapeText = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const isSummary = (node: Node): node is HTMLElement =>
  node instanceof HTMLElement && node.tagName === 'SUMMARY';

const nodesToInserts = (nodes: Node[]): CellBlockInsert[] => {
  const inserts: CellBlockInsert[] = [];
  const inlineParts: string[] = [];

  const flushInline = (): void => {
    splitInlineSegments(inlineParts.join('')).forEach(text => inserts.push(...inlineSegmentToInserts(text)));
    inlineParts.length = 0;
  };

  for (const node of nodes) {
    if (isListElement(node)) {
      flushInline();
      inserts.push(...listElementToInserts(node));
    } else if (node instanceof HTMLElement && (node.tagName === 'P' || node.tagName === 'DIV')) {
      flushInline();
      inlineParts.push(node.innerHTML);
      flushInline();
    } else if (node instanceof HTMLElement && node.tagName === 'DETAILS') {
      // Read inline, the summary glues to the body's first line.
      flushInline();
      const body = Array.from(node.childNodes);

      inserts.push({
        tool: 'toggle',
        data: { text: body.find(isSummary)?.innerHTML.trim() ?? '' },
        children: nodesToInserts(body.filter(child => !isSummary(child))),
      });
    } else if (isCodeElement(node)) {
      flushInline();
      inserts.push({ tool: 'code', data: { code: preText(node) } });
    } else if (node instanceof HTMLElement && node.tagName === 'TABLE') {
      // A cell cannot hold a table: each nested cell becomes its own blocks.
      // Inline, its cells' text would glue into one run.
      flushInline();
      ownPastedRows(node).flatMap(ownPastedCells).forEach(cell => inserts.push(...nodesToInserts(Array.from(cell.childNodes))));
    } else if (node instanceof HTMLElement && node.tagName === 'HR') {
      // A cell holds no divider; the rule still ends the line.
      flushInline();
    } else if (node instanceof HTMLElement && (node.tagName === 'DETAILS' || node.tagName === 'SUMMARY')) {
      // Kept inline, the text sanitizer strips the tags and glues summary to body,
      // and a nested <br> would split the element's markup in two.
      flushInline();
      inserts.push(...nodesToInserts(Array.from(node.childNodes)));
    } else {
      // inlineParts is HTML: a text node's `<` must stay text, not turn into a tag.
      inlineParts.push(node instanceof HTMLElement ? node.outerHTML : escapeText(node.textContent ?? ''));
    }
  }

  flushInline();

  return inserts;
};

const escapeAttribute = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const cellBlockText = (data: Record<string, unknown>): string =>
  typeof data.text === 'string' ? data.text : '';

/** An image block as the inline `<img>` that {@link parseCellContentToBlocks} reads back. */
const imageHtml = (data: Record<string, unknown>): string => {
  if (typeof data.url !== 'string' || data.url === '') {
    return '';
  }

  const src = data.url;
  const alt = typeof data.alt === 'string' && data.alt !== '' ? ` alt="${escapeAttribute(data.alt)}"` : '';

  return `<img src="${escapeAttribute(src)}"${alt}>`;
};

/**
 * Paragraph text for a cell block whose tool is not registered, so a missing
 * tool degrades to text instead of losing the content.
 */
export const cellBlockFallbackText = (data: Record<string, unknown>): string => {
  if (typeof data.text === 'string') {
    return data.text;
  }

  if (typeof data.url === 'string') {
    return imageHtml(data);
  }

  if (typeof data.code !== 'string') {
    return '';
  }

  const escaper = document.createElement('div');

  escaper.textContent = data.code;

  return escaper.innerHTML.replace(/\n/g, '<br>');
};

/**
 * Parse a pasted cell's HTML into ordered block inserts.
 *
 * @param html - the sanitized cell innerHTML captured by parsePastedTable
 */
export const parseCellContentToBlocks = (html: string): CellBlockInsert[] => {
  const wrapper = parseUntrustedHtml(html);
  const inserts = nodesToInserts(Array.from(wrapper.childNodes));

  return inserts.length > 0 ? inserts : [{ tool: 'paragraph', data: { text: '' } }];
};

interface SerializableCellBlock {
  tool: string;
  data: Record<string, unknown>;
}

const isSerializableListBlock = (block: SerializableCellBlock): boolean =>
  block.tool === 'list' && typeof block.data.text === 'string';

const listItemHtml = (data: Record<string, unknown>): string => {
  const depth = typeof data.depth === 'number' ? data.depth : 0;
  const text = typeof data.text === 'string' ? data.text : '';
  const checkbox = data.style === 'checklist'
    ? `<input type="checkbox"${data.checked === true ? ' checked' : ''}>`
    : '';

  return `<li aria-level="${depth + 1}">${checkbox}${text}</li>`;
};

/**
 * Serialize a cell's blocks back into HTML that {@link parseCellContentToBlocks}
 * reconstructs losslessly: paragraph runs join with `<br>`, list runs become
 * `<ul>`/`<ol>` whose items carry depth as `aria-level` and checklist state as
 * a checkbox input. Used when cell blocks must travel through the text-only
 * cell-content channel (e.g. clipboard payload → new table data) — without
 * this, list blocks inside copied cells silently flatten to plain text.
 *
 * @param blocks - the cell's blocks as `{tool, data}` pairs
 */
export const serializeCellBlocksToHtml = (blocks: SerializableCellBlock[]): string => {
  const parts: string[] = [];
  const paragraphRun: string[] = [];
  const listRun: SerializableCellBlock[] = [];

  const flushParagraphs = (): void => {
    if (paragraphRun.length > 0) {
      parts.push(paragraphRun.join('<br>'));
      paragraphRun.length = 0;
    }
  };

  const flushList = (): void => {
    if (listRun.length === 0) {
      return;
    }

    const tag = listRun[0].data.style === 'ordered' ? 'ol' : 'ul';

    parts.push(`<${tag}>${listRun.map(block => listItemHtml(block.data)).join('')}</${tag}>`);
    listRun.length = 0;
  };

  for (const block of blocks) {
    if (!isSerializableListBlock(block)) {
      flushList();
      paragraphRun.push(block.tool === 'image' ? imageHtml(block.data) : cellBlockText(block.data));
      continue;
    }

    flushParagraphs();

    // Ordered and unordered/checklist items live in different list elements
    // so the parser's parent-tag style detection reconstructs each style.
    const runIsOrdered = listRun[0]?.data.style === 'ordered';
    const blockIsOrdered = block.data.style === 'ordered';

    if (listRun.length > 0 && runIsOrdered !== blockIsOrdered) {
      flushList();
    }

    listRun.push(block);
  }

  flushParagraphs();
  flushList();

  return parts.join('');
};
