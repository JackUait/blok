import { ALLOWED_MARK_STYLE_PROPS } from '../../shared/table/cell-sanitize';
import type { SanitizerConfig } from '../../../types/configs/sanitizer-config';
import type { CellPlacement, ClipboardBlockData, TableCellsClipboard, TableClipboardCell } from './types';
import { mapPastedTableCells } from './table-operations';
import {
  hoistTableCaptions,
  ownPastedRows,
  parseCellContentToBlocks,
  serializeCellBlocksToHtml,
} from './table-cell-paste';
import { mapToNearestPresetColor } from '../../components/utils/color-mapping';
import {
  convertSpanToSemanticHtml,
  isDefaultDarkBackground,
  isDefaultWhiteBackground,
} from '../../components/modules/paste/google-docs-preprocessor';
import { isInvisibleBackground, isNearBlackText } from '../../components/utils/default-page-colors';
import { CELL_CODE_TAG } from '../../components/modules/paste/constants';
import { isSafeCssColor } from '../../shared/css-color';
import { clean, sanitizeBlocks } from '../../components/utils/sanitizer';
import { INLINE_TEXT_SANITIZE } from '../../components/shared/inline-content-sanitize';
import { PAGE_REFERENCE_ATTR, mayHoldPageReference, preservePageReferenceAnchor } from '../../shared/page-reference';
import { resolvePresetColorVars, resolvePresetColors } from '../../components/shared/resolve-preset-colors';
import { presetColorVars } from '../../components/shared/color-presets';
import { parseUntrustedDocument, parseUntrustedHtml } from '../../components/utils/inert-html';
import { trimTrailingBreaks } from '../../components/utils/trailing-breaks';
import { splitTsv } from '../../components/utils/tsv';
import type { TextDirection } from '../../components/utils/direction';
import { isCellWithBlocks, type TableData } from '../../shared/table/types';

/** Attribute name used to embed clipboard data on the HTML table element. */
const DATA_ATTR = 'data-blok-table-cells';

/**
 * Marks on a whole-table copy, so a paste of the html alone keeps the layout.
 * Each must be whitelisted on TABLE in the table's pasteConfig, or the paste
 * sanitizer strips it before onPaste reads it.
 */
export const TABLE_HEADINGS_ATTR = 'data-blok-table-headings';
export const TABLE_COL_WIDTHS_ATTR = 'data-blok-table-col-widths';
export const TABLE_INITIAL_COL_WIDTH_ATTR = 'data-blok-table-initial-col-width';

/**
 * Entry describing one cell to be serialized for the clipboard.
 */
interface CellEntry {
  row: number;
  col: number;
  blocks: ClipboardBlockData[];
  color?: string;
  textColor?: string;
  placement?: CellPlacement;
  /** Columns spanned when the cell is a merge origin (default 1). */
  colspan?: number;
  /** Rows spanned when the cell is a merge origin (default 1). */
  rowspan?: number;
}

/**
 * Build a {@link TableCellsClipboard} payload from a flat list of cell entries.
 *
 * Row/col indices are normalized so the minimum becomes 0.
 * Empty input produces `{ rows: 0, cols: 0, cells: [] }`.
 */
export function serializeCellsToClipboard(entries: CellEntry[]): TableCellsClipboard {
  if (entries.length === 0) {
    return { rows: 0, cols: 0, cells: [] };
  }

  const minRow = Math.min(...entries.map((e) => e.row));
  const minCol = Math.min(...entries.map((e) => e.col));

  // Merge origins extend the payload by their span: a fully merged region
  // contributes a single physical entry but covers span-many positions.
  const maxRow = Math.max(...entries.map((e) => e.row + (e.rowspan ?? 1) - 1));
  const maxCol = Math.max(...entries.map((e) => e.col + (e.colspan ?? 1) - 1));

  const rows = maxRow - minRow + 1;
  const cols = maxCol - minCol + 1;

  // Pre-fill positions as "covered": any position without a physical cell
  // entry is a merge-covered coordinate, NOT an empty cell. Flagging it lets
  // paste skip it instead of wiping the destination cell. Real entries below
  // overwrite this with an un-flagged cell.
  const cells: TableCellsClipboard['cells'] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => ({ blocks: [] as ClipboardBlockData[], covered: true }))
  );

  for (const entry of entries) {
    const r = entry.row - minRow;
    const c = entry.col - minCol;

    cells[r][c] = { blocks: entry.blocks };

    if (entry.color !== undefined) {
      cells[r][c].color = entry.color;
    }

    if (entry.textColor !== undefined) {
      cells[r][c].textColor = entry.textColor;
    }

    if (entry.placement !== undefined) {
      cells[r][c].placement = entry.placement;
    }

    if ((entry.colspan ?? 1) > 1) {
      cells[r][c].colspan = entry.colspan;
    }

    if ((entry.rowspan ?? 1) > 1) {
      cells[r][c].rowspan = entry.rowspan;
    }
  }

  return { rows, cols, cells };
}

/**
 * Data keys serializeCellBlocksToHtml writes and parseCellContentToBlocks reads
 * back. Any other key (a block color, a list `start`) is lost on that channel.
 */
const TEXT_CHANNEL_KEYS: Record<string, ReadonlySet<string>> = {
  paragraph: new Set(['text']),
  list: new Set(['text', 'style', 'checked', 'depth']),
};

/**
 * Whether a payload block survives the HTML `text` channel losslessly.
 * Everything else needs the structured `blockData` seed.
 */
export const isTextSerializable = (block: ClipboardBlockData): boolean => {
  const keys = TEXT_CHANNEL_KEYS[block.tool];

  return keys !== undefined
    && typeof block.data.text === 'string'
    && block.tunes === undefined
    && (block.children === undefined || block.children.length === 0)
    && Object.entries(block.data).every(([key, value]) => value === undefined || keys.has(key));
};

/**
 * Escape a string for safe interpolation into clipboard HTML markup
 * (attribute values and text content alike).
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * External-app rendering of one non-text block: markup for the `text/html`
 * flavor plus its plain-text equivalent for the `text/plain` flavor.
 */
interface ExternalBlockRender {
  html: string;
  text: string;
}

/**
 * First URL a block's data exposes (image `file.url`, embed `source`,
 * bookmark `url`, …), or null when the block carries none.
 */
function extractBlockUrl(data: Record<string, unknown>): string | null {
  const file = data.file;

  if (typeof file === 'object' && file !== null) {
    const fileUrl = (file as { url?: unknown }).url;

    if (typeof fileUrl === 'string' && fileUrl.length > 0) {
      return fileUrl;
    }
  }

  for (const key of ['url', 'source', 'src', 'link', 'embed']) {
    const value = data[key];

    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  }

  return null;
}

/**
 * Render a block that has no text representation (image, code, embed,
 * bookmark, file…) for the external clipboard flavors. Returns null for
 * ordinary text blocks — those go through {@link serializeCellBlocksToHtml}.
 *
 * Without this, every such block serialized to '' and the cell reached
 * Word/Docs/Sheets as an EMPTY <td> even though the JSON payload carried it.
 */
export function renderNonTextBlock(block: ClipboardBlockData): ExternalBlockRender | null {
  const { tool, data } = block;

  if (typeof data.code === 'string' && tool === 'code') {
    return {
      html: `<pre><code>${escapeHtml(data.code)}</code></pre>`,
      text: data.code,
    };
  }

  const url = extractBlockUrl(data);

  if (url === null) {
    return null;
  }

  const caption = [data.caption, data.title].find(
    (value): value is string => typeof value === 'string' && value.length > 0
  ) ?? '';

  if (tool === 'image') {
    const alt = caption.length > 0 ? ` alt="${escapeHtml(caption)}"` : '';

    return { html: `<img src="${escapeHtml(url)}"${alt}>`, text: caption.length > 0 ? caption : url };
  }

  const label = caption.length > 0 ? caption : url;

  return { html: `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>`, text: label };
}

/** Horizontal alignment keywords Blok's placement can express. */
const HORIZONTAL_ALIGNMENTS = ['left', 'center', 'right'] as const;
/** Vertical alignment keywords Blok's placement can express. */
const VERTICAL_ALIGNMENTS = ['top', 'middle', 'bottom'] as const;

/**
 * Placement left/right mean the grid's start/end, while text-align in the
 * exported HTML is physical: an RTL grid swaps them.
 */
const MIRRORED_SIDE = { left: 'right', center: 'center', right: 'left' } as const;

function mirrorSide<Side extends keyof typeof MIRRORED_SIDE>(side: Side, direction: TextDirection): Side | typeof MIRRORED_SIDE[Side] {
  return direction === 'rtl' ? MIRRORED_SIDE[side] : side;
}

/**
 * Inline styles carrying a cell's 9-way placement into external apps
 * (Word/Docs read text-align + vertical-align on the <td>).
 */
function placementStyles(placement: CellPlacement | undefined, direction: TextDirection): string[] {
  if (placement === undefined) {
    return [];
  }

  const [vertical, horizontal] = placement.split('-');
  const side = HORIZONTAL_ALIGNMENTS.find(value => value === horizontal) ?? 'left';

  return [`text-align: ${mirrorSide(side, direction)}`, `vertical-align: ${vertical}`];
}

/**
 * Inverse of {@link placementStyles}: map a pasted cell's `text-align` /
 * `vertical-align` onto Blok's per-cell placement. Returns undefined for the
 * default (top-left) alignment and for keywords Blok cannot express (justify).
 */
export function placementFromAlignment(
  textAlign: string | undefined,
  verticalAlign: string | undefined,
  direction: TextDirection = 'ltr',
): CellPlacement | undefined {
  const keyword = textAlign?.trim().toLowerCase();
  const physical = HORIZONTAL_ALIGNMENTS.find(value => value === keyword);
  // start/end are already grid-logical, like placement, so no mirroring.
  // blocksToHtml writes the end side as this var (CELL_HORIZONTAL in src/view/emitters.ts).
  const isEnd = keyword === 'end' || keyword?.replace(/\s+/g, '') === 'var(--_blok-end-side,right)';
  const logical = isEnd ? 'right' : 'left';
  const horizontal = physical === undefined ? logical : mirrorSide(physical, direction);
  const vertical = VERTICAL_ALIGNMENTS.find(value => value === verticalAlign?.trim().toLowerCase()) ?? 'top';

  if (horizontal === 'left' && vertical === 'top') {
    return undefined;
  }

  return `${vertical}-${horizontal}`;
}

/**
 * Extract the raw HTML content from a single block's data.
 *
 * Looks for `data.text` (string), then `data.items` (array of strings),
 * and falls back to an empty string.
 */
function extractBlockHtml(block: ClipboardBlockData): string {
  const { data } = block;

  if (typeof data.text === 'string') {
    return data.text;
  }

  if (Array.isArray(data.items)) {
    return (data.items as unknown[])
      .filter((item): item is string => typeof item === 'string')
      .join(' ');
  }

  return '';
}

/**
 * Strip HTML tags from a string, returning only the visible text content.
 */
function stripHtmlTags(html: string): string {
  const root = parseUntrustedHtml(html);

  // textContent drops <br> with no gap. A space, not "\n": the TSV has no quoting, so "\n" would split the row.
  root.querySelectorAll('br').forEach(br => br.replaceWith(' '));

  return root.textContent ?? '';
}

/**
 * Extract a plain-text representation from a single block's data.
 * HTML tags are stripped so only visible text remains. Blocks with no text
 * (image, code, embed…) contribute their caption / source / code instead of
 * an empty string.
 */
function extractBlockPlainText(block: ClipboardBlockData): string {
  return renderNonTextBlock(block)?.text ?? stripHtmlTags(extractBlockHtml(block));
}

/**
 * Blocks in document order: each block, then its nested children.
 * External apps have no block nesting, so children follow their parent as siblings.
 */
function flattenClipboardBlocks(blocks: ClipboardBlockData[]): ClipboardBlockData[] {
  return blocks.flatMap(block => [block, ...flattenClipboardBlocks(block.children ?? [])]);
}

/**
 * Render one clipboard cell's blocks as external-app HTML: text and list
 * blocks go through the canonical serializer (so lists stay real <ul>/<ol>
 * markup), and non-text blocks render as <img>/<pre><code>/<a> instead of
 * collapsing to nothing.
 */
function renderCellBlocksHtml(cellBlocks: ClipboardBlockData[]): string {
  // A toggle keeps its children inside its <details>, which parseCellContentToBlocks reads back.
  const flattenOutsideToggles = (blocks: ClipboardBlockData[]): ClipboardBlockData[] =>
    blocks.flatMap(block => block.tool === 'toggle' ? [block] : [block, ...flattenOutsideToggles(block.children ?? [])]);
  const blocks = flattenOutsideToggles(cellBlocks);

  // Consecutive text blocks are grouped so the canonical serializer sees each
  // run whole — a list run must stay inside ONE <ul>/<ol>.
  type CellGroup = { external: string } | { textRun: ClipboardBlockData[] };

  const groups: CellGroup[] = [];

  for (const block of blocks) {
    if (block.tool === 'toggle') {
      groups.push({ external: `<details><summary>${extractBlockHtml(block)}</summary>${renderCellBlocksHtml(block.children ?? [])}</details>` });

      continue;
    }

    const external = renderNonTextBlock(block);

    if (external !== null) {
      groups.push({ external: external.html });

      continue;
    }

    // Blocks without a string `text` (legacy items-array shapes) are
    // normalized to paragraphs so the canonical serializer — which keeps
    // list blocks as real <ul>/<ol> markup for external apps — can
    // render every block.
    const normalized = typeof block.data.text === 'string'
      ? block
      : { tool: 'paragraph', data: { text: extractBlockHtml(block) } };

    const last = groups[groups.length - 1];

    if (last !== undefined && 'textRun' in last) {
      last.textRun.push(normalized);
    } else {
      groups.push({ textRun: [normalized] });
    }
  }

  return groups
    .map(group => 'external' in group ? group.external : serializeCellBlocksToHtml(group.textRun))
    .join('');
}

/**
 * Resolve Blok color tokens in a cell's visible HTML.
 * @param html - the cell's rendered content
 */
function resolveCellContentColors(html: string): string {
  if (presetColorVars(html).length === 0) {
    return html;
  }

  const wrapper = parseUntrustedHtml(html);

  resolvePresetColors(wrapper);

  return wrapper.innerHTML;
}

/**
 * A cell block whose page references become plain links: a pasted copy must
 * not claim the page again.
 * @param block - a cell block as the clipboard carries it
 */
export const withPlainPageReferences = (block: ClipboardBlockData): ClipboardBlockData => {
  const text = block.data.text;

  return {
    ...block,
    data: typeof text === 'string' && mayHoldPageReference(text)
      ? { ...block.data, text: clean(text, INLINE_TEXT_SANITIZE) }
      : block.data,
    ...(block.children === undefined ? {} : { children: block.children.map(withPlainPageReferences) }),
  };
};

/**
 * The html a copy of a whole table block writes: the same table a copy of
 * all its cells writes, so cell lists and merges survive. It has no cell
 * payload: a paste in a cell would then take the cells, not the block copy.
 * @param data - the table block's saved data
 * @param cellBlocks - a cell's blocks by id, each with its children inside it
 * @param direction - the table's text direction
 */
export function tableClipboardHtml(
  data: TableData,
  cellBlocks: (ids: string[]) => ClipboardBlockData[],
  direction: TextDirection = 'ltr'
): string {
  const entries = (Array.isArray(data.content) ? data.content : []).flatMap((row, rowIndex) =>
    row.flatMap((cell, colIndex): CellEntry[] => {
      if (!isCellWithBlocks(cell)) {
        return [{ row: rowIndex, col: colIndex, blocks: [{ tool: 'paragraph', data: { text: cell } }] }];
      }

      if (cell.mergedInto !== undefined) {
        return [];
      }

      return [{
        row: rowIndex,
        col: colIndex,
        blocks: cellBlocks(cell.blocks).map(withPlainPageReferences),
        ...(cell.color !== undefined ? { color: cell.color } : {}),
        ...(cell.textColor !== undefined ? { textColor: cell.textColor } : {}),
        ...(cell.placement !== undefined ? { placement: cell.placement } : {}),
        ...((cell.colspan ?? 1) > 1 ? { colspan: cell.colspan } : {}),
        ...((cell.rowspan ?? 1) > 1 ? { rowspan: cell.rowspan } : {}),
      }];
    })
  );
  const payload = serializeCellsToClipboard(entries);

  if (data.withHeadings) {
    payload.withHeadings = true;
  }

  if (data.withHeadingColumn) {
    payload.withHeadingColumn = true;
  }

  if (data.colWidths?.length === payload.cols) {
    payload.colWidths = [...data.colWidths];
  }

  const wrapper = parseUntrustedHtml(buildClipboardHtml(payload, direction));
  const table = wrapper.querySelector('table');
  const headings = `${data.withHeadings ? 'row ' : ''}${data.withHeadingColumn ? 'column' : ''}`.trim();

  table?.removeAttribute(DATA_ATTR);
  table?.setAttribute(TABLE_HEADINGS_ATTR, headings === '' ? 'none' : headings);

  if (payload.colWidths !== undefined) {
    table?.setAttribute(TABLE_COL_WIDTHS_ATTR, payload.colWidths.join(','));
  }

  if (typeof data.initialColWidth === 'number' && data.initialColWidth > 0) {
    table?.setAttribute(TABLE_INITIAL_COL_WIDTH_ATTR, String(data.initialColWidth));
  }

  return wrapper.innerHTML;
}

/** The layout a whole-table copy marked on its html. */
export interface CopiedTableLayout {
  withHeadings: boolean;
  withHeadingColumn: boolean;
  colWidths?: number[];
  initialColWidth?: number;
}

/**
 * Read the marks {@link tableClipboardHtml} writes. Null when the table has
 * none, so html from outside Blok keeps its own heading rules.
 * @param table - the pasted table element
 * @param cols - the column count of the pasted grid
 */
export function readCopiedTableLayout(table: Element, cols: number): CopiedTableLayout | null {
  const headings = table.getAttribute(TABLE_HEADINGS_ATTR);

  if (headings === null) {
    return null;
  }

  const tokens = headings.split(/\s+/);
  const colWidths = table.getAttribute(TABLE_COL_WIDTHS_ATTR)?.split(',').map(Number);
  const initialColWidth = Number(table.getAttribute(TABLE_INITIAL_COL_WIDTH_ATTR));

  return {
    withHeadings: tokens.includes('row'),
    withHeadingColumn: tokens.includes('column'),
    ...(isValidColWidths(colWidths, cols) ? { colWidths } : {}),
    ...(Number.isFinite(initialColWidth) && initialColWidth > 0 ? { initialColWidth } : {}),
  };
}

/**
 * Build an HTML `<table>` string that carries the clipboard payload in a
 * `data-blok-table-cells` attribute.
 *
 * External apps receive a clean HTML table, while Blok's paste handler can
 * detect and extract the structured JSON.
 */
export function buildClipboardHtml(payload: TableCellsClipboard, direction: TextDirection = 'ltr'): string {
  // Use single-quoted attribute so JSON double quotes don't break the HTML.
  // Escape '&' first: any reader decodes the value once, and cell text is
  // already HTML-escaped ('&lt;'), so an unescaped '&' turns it into markup.
  const json = JSON.stringify(payload).replace(/&/g, '&amp;').replace(/'/g, '&#39;');

  const rowsHtml = payload.cells
    .map((row) => {
      const cellsHtml = row
        // A merge-covered position is NOT a cell: emitting a <td> for it would
        // give external apps phantom cells and destroy the merge (which the
        // colspan/rowspan below reconstructs).
        .filter((cell) => cell.covered !== true)
        .map((cell) => {
          // Only the visible HTML gets literals: the JSON payload keeps the
          // tokens, so a paste back into Blok still follows the theme.
          const content = resolveCellContentColors(renderCellBlocksHtml(cell.blocks));

          const styles = resolvePresetColorVars([
            cell.color ? `background-color: ${cell.color}` : '',
            cell.textColor ? `color: ${cell.textColor}` : '',
            ...placementStyles(cell.placement, direction),
          ].filter(Boolean).join('; '));

          const styleAttr = styles ? ` style="${styles}"` : '';
          const colspanAttr = (cell.colspan ?? 1) > 1 ? ` colspan="${cell.colspan}"` : '';
          const rowspanAttr = (cell.rowspan ?? 1) > 1 ? ` rowspan="${cell.rowspan}"` : '';

          return `<td${styleAttr}${colspanAttr}${rowspanAttr}>${content}</td>`;
        })
        .join('');

      return `<tr>${cellsHtml}</tr>`;
    })
    .join('');

  const dirAttr = direction === 'rtl' ? ' dir="rtl"' : '';

  return `<table${dirAttr} ${DATA_ATTR}='${json}'>${rowsHtml}</table>`;
}

/**
 * Build a plain-text representation of the clipboard payload.
 *
 * Cells are separated by tabs (`\t`), rows by newlines (`\n`).
 * Multiple blocks within a cell are joined with spaces.
 * A merge-covered position writes an empty field: TSV has no spans, so
 * dropping it would shift every later cell in the row one column left.
 */
export function buildClipboardPlainText(payload: TableCellsClipboard): string {
  return payload.cells
    .map((row) =>
      row
        .map((cell) => cell.covered === true
          ? ''
          : quoteTsvField(flattenClipboardBlocks(cell.blocks).map(extractBlockPlainText).join(' '))).join('\t')
    )
    .join('\n');
}

/**
 * Spreadsheet-style quoting: a tab or line break inside a cell would
 * otherwise read as a column or row separator. {@link splitTsv} reads it back.
 */
function quoteTsvField(text: string): string {
  return /[\t\r\n"]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export { ALLOWED_MARK_STYLE_PROPS } from '../../shared/table/cell-sanitize';

/**
 * Sanitizer config for cell content: every inline mark a text block keeps,
 * plus the list structure cells carry. Link and mark rules stay cell-specific.
 */
const CELL_SANITIZE_CONFIG: SanitizerConfig = {
  ...INLINE_TEXT_SANITIZE,
  // List structure inside cells: parseCellContentToBlocks reads these to
  // reconstruct list blocks — stripping them silently flattens cell lists.
  ul: true,
  ol: true,
  li: { style: true, 'aria-level': true, 'data-list-style': true },
  input: { type: true, checked: true },
  a: (node: Element) => node.getAttribute(PAGE_REFERENCE_ATTR)
    ? preservePageReferenceAnchor(node)
    : { href: true, target: '_blank', rel: 'nofollow' },
  mark: (node: Element): { [attr: string]: boolean | string } => {
    const el = node as HTMLElement;
    const style = el.style;

    const props = Array.from({ length: style.length }, (_, i) => style.item(i));

    for (const prop of props) {
      if (!ALLOWED_MARK_STYLE_PROPS.has(prop)) {
        style.removeProperty(prop);
      }
    }

    return style.length > 0 ? { style: true } : {};
  },
};

// Pasted cells only: parseCellContentToBlocks splits a nested table into one
// block per cell. Stripped here, its cells' text would glue into one run.
const PASTED_CELL_SANITIZE_CONFIG: SanitizerConfig = {
  ...CELL_SANITIZE_CONFIG,
  table: {},
  thead: {},
  tbody: {},
  tfoot: {},
  tr: {},
  th: {},
  td: {},
  // parseCellContentToBlocks makes a code block from both.
  pre: {},
  [CELL_CODE_TAG]: {},
  // parseCellContentToBlocks makes a toggle from a details and its summary.
  details: {},
  summary: {},
  // Same as the new-table paste: the saver's normalizeInlineImages turns it
  // into an image block. clean() drops unsafe src schemes.
  img: { src: true, alt: true },
};

/**
 * Extract HTML content from a `<td>`/`<th>` element, converting Google Docs
 * style-based spans to semantic tags and sanitizing to allowed formatting only.
 *
 * - `<span style="font-weight:700">` or `font-weight:bold` → `<b>`
 * - `<span style="font-style:italic">` → `<i>`
 * - `<span style="color:...">` → `<mark style="color: ...">`
 * - `<span style="background-color:...">` → `<mark style="background-color: ...">`
 * - `text-decoration` underline / line-through → `<u>` / `<s>` (not on link text),
 *   `vertical-align` super / sub → `<sup>` / `<sub>`
 * - `<p>` boundaries → `<br>` line breaks
 * - Everything else stripped to the inline marks a text block keeps
 */
function sanitizeCellHtml(td: Element): string {
  const clone = td.cloneNode(true) as HTMLElement;

  for (const span of Array.from(clone.querySelectorAll('span[style]'))) {
    // Docs rules for every source: keep light text, map u/s/sup/sub.
    const replacement = convertSpanToSemanticHtml(span, true);

    if (replacement !== null) {
      span.replaceWith(span.ownerDocument.createRange().createContextualFragment(replacement));
    }
  }

  // Move background-color from <a> tags into <mark> wrappers.
  // The sanitizer only allows href on <a>, so an inline background would be lost.
  // A color on the <a> is the link's own color and is dropped: pasted links
  // always use Blok's default link color.
  for (const anchor of Array.from(clone.querySelectorAll('a[style]'))) {
    const style = anchor.getAttribute('style') ?? '';

    const bgMatch = /background-color\s*:\s*([^;]+)/i.exec(style);
    const bgColor = bgMatch?.[1]?.trim();

    const hasBgColor = bgColor !== undefined
      && bgColor !== 'transparent'
      && bgColor !== 'inherit'
      && !isDefaultWhiteBackground(bgColor)
      && !isDefaultDarkBackground(bgColor);

    const el = anchor as HTMLElement;

    el.style.removeProperty('color');

    if (!hasBgColor) {
      continue;
    }

    const mappedBg = mapToNearestPresetColor(bgColor, 'bg');

    el.innerHTML = `<mark style="background-color: ${mappedBg};">${el.innerHTML}</mark>`;
    el.style.removeProperty('background-color');
  }

  // Convert <p> boundaries to <br> line breaks
  for (const p of Array.from(clone.querySelectorAll('p'))) {
    const fragment = p.ownerDocument.createRange().createContextualFragment(p.innerHTML + '<br>');

    p.replaceWith(fragment);
  }

  const html = trimTrailingBreaks(clean(clone.innerHTML, PASTED_CELL_SANITIZE_CONFIG)).trim();

  return html;
}

/**
 * Parse a generic HTML table (e.g. from Google Docs, Word, Excel) into a
 * {@link TableCellsClipboard} payload.
 *
 * Each `<td>`/`<th>` becomes one or more paragraph blocks (split by line breaks).
 * content.  Returns `null` when the HTML does not contain a `<table>`, when
 * the table has no rows, or when the table already carries our custom
 * `data-blok-table-cells` attribute (those should be handled by
 * {@link parseClipboardHtml} instead).
 *
 * Takes HTML already run through `preprocessPastedHtml`: cell headings,
 * quotes and paragraph alignment are handled there, not here.
 */
export function parseGenericHtmlTable(html: string): TableCellsClipboard | null {
  if (!html) {
    return null;
  }

  const doc = parseUntrustedDocument(html);
  const table = doc.querySelector('table');

  if (!table) {
    return null;
  }

  // Defer to parseClipboardHtml for our own format
  if (table.hasAttribute(DATA_ATTR)) {
    return null;
  }

  const rows = ownPastedRows(table);

  if (rows.length === 0) {
    return null;
  }

  // Walk the rows with the shared occupancy model so colspan/rowspan place
  // every cell at its correct LOGICAL column and merges survive as
  // spans + covered flags (same fix as the top-level table paste).
  const cellGrid = mapPastedTableCells<TableClipboardCell>(rows, {
    cell: (td, { colspan, rowspan }) => ({
      ...buildCellPayloadFromTd(td),
      ...(colspan > 1 ? { colspan } : {}),
      ...(rowspan > 1 ? { rowspan } : {}),
    }),
    covered: () => ({ blocks: [], covered: true }),
    filler: () => ({ blocks: [{ tool: 'paragraph', data: { text: '' } }] }),
  });

  const maxCols = cellGrid[0]?.length ?? 0;

  if (cellGrid.length === 0 || maxCols === 0) {
    return null;
  }

  return {
    rows: cellGrid.length,
    cols: maxCols,
    cells: cellGrid,
  };
}

/**
 * Parse tab/newline-separated plain text (a terminal or CSV tool copy) into a
 * {@link TableCellsClipboard} payload, or `null` when it holds no tab: text
 * without tabs is not a grid. Short rows are padded with empty cells.
 */
export function parsePlainTextGrid(text: string): TableCellsClipboard | null {
  if (!text.includes('\t')) {
    return null;
  }

  const rows = splitTsv(text);
  const cols = Math.max(...rows.map(row => row.length));

  return {
    rows: rows.length,
    cols,
    cells: rows.map(row => Array.from({ length: cols }, (_, col) => ({
      // Plain text is not markup: escape it before the shared cell parser reads it.
      // A quoted field's line breaks become the cell's lines.
      blocks: parseCellContentToBlocks(escapeHtml(row[col] ?? '').replace(/\r\n|\r|\n/g, '<br>')),
    }))),
  };
}

/** Pasted tags that carry no content of their own. */
const PASTED_NON_CONTENT = 'style, script, meta, title, link, template';

/** Content with no text that still makes a block. */
const PASTED_TEXTLESS_CONTENT = 'img, picture, video, audio, iframe, embed, object, svg, canvas, hr';

/**
 * The pasted document with its first (outer) table removed, as HTML and as
 * plain text, or `null` when only whitespace and wrappers (Docs
 * `<b id=docs-internal-guid>`, `<meta>`, empty divs) sit outside that table.
 */
export function pastedContentOutsideTable(html: string): { html: string; text: string } | null {
  const doc = parseUntrustedDocument(html);

  // The grid paste reads only rows, so the caption is kept as outside content.
  hoistTableCaptions(doc);
  const table = doc.querySelector('table');

  if (table === null) {
    return null;
  }

  // A line break, so bare text on both sides does not glue into one word.
  table.replaceWith('\n');

  const probe = doc.body.cloneNode(true) as HTMLElement;

  probe.querySelectorAll(PASTED_NON_CONTENT).forEach(el => el.remove());

  const text = (probe.textContent ?? '').trim();

  if (text === '' && probe.querySelector(PASTED_TEXTLESS_CONTENT) === null) {
    return null;
  }

  return { html: doc.documentElement.outerHTML, text };
}

/**
 * A pasted cell's background: the `background-color` longhand, else the
 * `background` shorthand resolved by a style parser in an inert document
 * (so a `url()` in it is never fetched).
 */
function pastedBackground(style: string): string | undefined {
  const longhand = /background-color\s*:\s*([^;]+)/i.exec(style)?.[1];

  if (longhand !== undefined) {
    return longhand.trim();
  }

  if (!/(?<![a-z-])background\s*:/i.test(style)) {
    return undefined;
  }

  const probe = document.implementation.createHTMLDocument('').createElement('div');

  probe.style.cssText = style;

  return probe.style.backgroundColor || undefined;
}

/**
 * Column order of a pasted table, from the nearest inline `direction` or `dir`
 * at or above it. Pasted HTML is inert (no computed style), so walk by hand;
 * on one element the inline style wins, as it does in CSS.
 * A cell's own `dir` is its text's, not the grid's, so start at the table.
 */
export function pastedGridDirection(table: Element): TextDirection {
  // Lookbehind keeps flex-direction out.
  const styled = /(?<![a-z-])direction\s*:\s*(rtl|ltr)\b/i.exec(table.getAttribute('style') ?? '')?.[1];
  const value = (styled ?? table.getAttribute('dir'))?.trim().toLowerCase();

  if (value === 'rtl' || value === 'ltr') {
    return value;
  }

  return table.parentElement === null ? 'ltr' : pastedGridDirection(table.parentElement);
}

/**
 * Cell-level colors and placement from a pasted `<td>`/`<th>` inline style.
 * Shared by paste-into-cells and paste-as-new-table so the two cannot drift.
 */
export function readPastedCellStyle(
  style: string,
  direction: TextDirection = 'ltr',
): Pick<TableClipboardCell, 'color' | 'textColor' | 'placement'> {
  const result: Pick<TableClipboardCell, 'color' | 'textColor' | 'placement'> = {};
  const background = pastedBackground(style);

  // Skip invisible bg (transparent, near-white light page, near-black dark
  // page) so plain cells don't collapse onto the gray preset.
  if (background !== undefined && !isInvisibleBackground(background)) {
    result.color = mapToNearestPresetColor(background, 'bg');
  }

  const textColor = /(?<![a-z-])color\s*:\s*([^;]+)/i.exec(style)?.[1]?.trim();

  if (textColor !== undefined && !isNearBlackText(textColor)) {
    result.textColor = mapToNearestPresetColor(textColor, 'text');
  }

  // External apps express cell alignment as text-align / vertical-align — Blok
  // stores exactly that as the 9-way placement.
  const placement = placementFromAlignment(
    /(?<![a-z-])text-align\s*:\s*([^;]+)/i.exec(style)?.[1],
    /vertical-align\s*:\s*([^;]+)/i.exec(style)?.[1],
    direction,
  );

  if (placement !== undefined) {
    result.placement = placement;
  }

  return result;
}

/**
 * {@link readPastedCellStyle} for a pasted `<td>`/`<th>`, with the legacy
 * `align` / `valign` / `bgcolor` attributes as fallbacks. The inline style
 * wins: a legacy value is only added when the style lacks that property.
 */
export function readPastedCell(
  cell: Element,
  direction: TextDirection = 'ltr',
): Pick<TableClipboardCell, 'color' | 'textColor' | 'placement'> {
  const style = cell.getAttribute('style') ?? '';
  const declarations = [style];
  const align = cell.getAttribute('align')?.trim();
  const valign = cell.getAttribute('valign')?.trim();
  const bgcolor = cell.getAttribute('bgcolor')?.trim();

  // Keywords only, so an attribute cannot smuggle in another declaration.
  if (align !== undefined && /^[a-z]+$/i.test(align) && !/(?<![a-z-])text-align\s*:/i.test(style)) {
    declarations.push(`text-align:${align}`);
  }

  if (valign !== undefined && /^[a-z]+$/i.test(valign) && !/vertical-align\s*:/i.test(style)) {
    declarations.push(`vertical-align:${valign}`);
  }

  // Validate before it reaches the style parser: bgcolor is free text.
  if (isSafeCssColor(bgcolor) && !/(?<![a-z-])background(?:-color)?\s*:/i.test(style)) {
    declarations.push(`background-color:${bgcolor}`);
  }

  return readPastedCellStyle(declarations.join(';'), direction);
}

/**
 * Build a clipboard cell payload from a single `<td>`/`<th>`: sanitized
 * paragraph blocks (split on line breaks), list blocks for `<ul>`/`<ol>`
 * content (structure would otherwise silently flatten to text), plus
 * cell-level colors.
 */
function buildCellPayloadFromTd(td: Element): TableClipboardCell {
  const blocks: ClipboardBlockData[] = parseCellContentToBlocks(sanitizeCellHtml(td));
  const direction = pastedGridDirection(td.closest('table') ?? td);

  const cell: TableClipboardCell = { blocks, ...readPastedCell(td, direction) };

  return cell;
}

/**
 * Returns a block tool's composed sanitize config (its own fields plus the
 * inline tools enabled for it), as the editor uses when it saves or pastes that tool.
 */
export type ToolSanitizeConfigResolver = (toolName: string) => SanitizerConfig | undefined;

/**
 * Attempt to parse a {@link TableCellsClipboard} from an HTML string.
 *
 * Returns `null` if the HTML does not contain a `<table>` with the expected
 * data attribute, or if the JSON within is invalid.
 */
export function parseClipboardHtml(
  html: string,
  toolSanitizeConfig?: ToolSanitizeConfigResolver,
): TableCellsClipboard | null {
  // Match both single-quoted and double-quoted attribute values
  const pattern = new RegExp(`${DATA_ATTR}='([^']*)'|${DATA_ATTR}="([^"]*)"`, 's');
  const match = pattern.exec(html);

  if (!match) {
    return null;
  }

  try {
    // Group 1 = single-quoted value, group 2 = double-quoted value
    const raw = match[1] ?? match[2];

    if (raw === undefined) {
      return null;
    }

    // Browsers re-serialize clipboard HTML, encoding special characters inside
    // attribute values as HTML entities. Decode them back before JSON.parse.
    // Order matters: &amp; must be last to avoid double-decoding (e.g. &amp;lt; → &lt; → <).
    const jsonStr = raw
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');

    const payload = JSON.parse(jsonStr) as TableCellsClipboard;

    return sanitizeClipboardPayload(payload, toolSanitizeConfig);
  } catch {
    return null;
  }
}

/**
 * Sanitize every cell block in a parsed clipboard payload.
 *
 * The `data-blok-table-cells` fast path bypasses the generic-table sanitizer,
 * so untrusted clipboard markup could otherwise reach the DOM verbatim.
 */
function sanitizeClipboardPayload(
  payload: TableCellsClipboard,
  toolSanitizeConfig: ToolSanitizeConfigResolver | undefined,
): TableCellsClipboard {
  const cells = payload.cells.flat();

  for (const cell of cells) {
    cell.blocks = cell.blocks.map(block => sanitizeClipboardBlock(block, toolSanitizeConfig));
  }

  if (payload.colWidths === undefined || isValidColWidths(payload.colWidths, payload.cols)) {
    return payload;
  }

  const { colWidths: _invalid, ...rest } = payload;

  return rest;
}

/** Pasted widths become the new table's pixel widths, so take only one positive number per column. */
function isValidColWidths(colWidths: unknown, cols: number): colWidths is number[] {
  return Array.isArray(colWidths)
    && colWidths.length === cols
    && colWidths.every(width => typeof width === 'number' && Number.isFinite(width) && width > 0);
}

/**
 * Clean one block with its tool's own config, so a pasted cell keeps exactly
 * the marks the same block keeps anywhere else. Without that config (or when
 * the tool declares none) fall back to {@link CELL_SANITIZE_CONFIG} on `text`.
 */
function sanitizeClipboardBlock(
  block: ClipboardBlockData,
  toolSanitizeConfig: ToolSanitizeConfigResolver | undefined,
): ClipboardBlockData {
  const cleaned = sanitizeOwnBlockData(block, toolSanitizeConfig);

  if (block.children === undefined) {
    return cleaned;
  }

  return { ...cleaned, children: block.children.map(child => sanitizeClipboardBlock(child, toolSanitizeConfig)) };
}

function sanitizeOwnBlockData(
  block: ClipboardBlockData,
  toolSanitizeConfig: ToolSanitizeConfigResolver | undefined,
): ClipboardBlockData {
  const config = toolSanitizeConfig?.(block.tool);

  // `text: true` declares no tag rules, so it would pass untrusted clipboard
  // markup through untouched; such text keeps the cell floor below.
  if (config !== undefined && Object.keys(config).length > 0 && config.text !== true) {
    const [sanitized] = sanitizeBlocks([{ tool: block.tool, data: block.data }], config);

    return { ...block, data: sanitized.data };
  }

  if (typeof block.data.text === 'string') {
    return { ...block, data: { ...block.data, text: clean(block.data.text, CELL_SANITIZE_CONFIG) } };
  }

  return block;
}
