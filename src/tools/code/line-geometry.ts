/**
 * Line geometry for the code area. One logical line can wrap onto several
 * visual rows (`whitespace-pre-wrap`), so the gutter and the active-line band
 * read row counts from the rendered text instead of assuming one row per line.
 */

/** Marks a group of lines, see `line-groups.ts`. */
export const LINE_GROUP_ATTR = 'data-line-group';

/** Height of one visual row, from the code area's computed line-height. */
export function rowHeight(code: HTMLElement): number {
  const style = getComputedStyle(code);
  const lineHeight = parseFloat(style.lineHeight);

  if (Number.isFinite(lineHeight) && lineHeight > 0) {
    return lineHeight;
  }

  // `normal` has no pixel value; 1.2 is the usual UA approximation.
  return parseFloat(style.fontSize) * 1.2 || 0;
}

export interface TextRun {
  node: Text;
  start: number;
}

/** Every text node under `root` with its starting offset, from one walk. */
export function textRuns(root: Node): TextRun[] {
  const walker = (root.ownerDocument ?? document).createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const runs: TextRun[] = [];
  const total = { offset: 0 };

  // eslint-disable-next-line no-restricted-syntax -- TreeWalker requires iteration with nextNode()
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node as Text;

    runs.push({ node: text, start: total.offset });
    total.offset += text.data.length;
  }

  return runs;
}

/** The run holding `target`, by binary search. A boundary offset resolves to the earlier run's end. */
export function positionIn(runs: TextRun[], target: number): { node: Text; offset: number } | null {
  if (runs.length === 0) {
    return null;
  }

  const search = (low: number, high: number): number => {
    if (low >= high) {
      return low;
    }

    const mid = Math.ceil((low + high) / 2);

    return runs[mid].start < target ? search(mid, high) : search(low, mid - 1);
  };

  const run = runs[search(0, runs.length - 1)];

  return { node: run.node, offset: Math.min(target - run.start, run.node.data.length) };
}

/** How much text of `root` comes before a place in it. */
export function textOffset(root: Node, container: Node, offset: number): number {
  const range = (root.ownerDocument ?? document).createRange();

  range.selectNodeContents(root);
  range.setEnd(container, offset);

  return range.toString().length;
}

/** The place of a text offset under `root`. A boundary offset resolves to the earlier node's end. */
export function textPosition(root: Node, target: number): { node: Text; offset: number } | null {
  const walker = (root.ownerDocument ?? document).createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const rest = { length: target };

  // eslint-disable-next-line no-restricted-syntax -- TreeWalker requires iteration with nextNode()
  for (let node = walker.nextNode() as Text | null; node !== null; node = walker.nextNode() as Text | null) {
    if (node.length >= rest.length) {
      const next = rest.length === node.length && node.data.endsWith('\n') ? walker.nextNode() as Text | null : null;
      const isAtSeam = next !== null && groupOf(next) !== groupOf(node);

      // The end of a group's last line break shows on that line, not on the next one.
      return isAtSeam ? { node: next, offset: 0 } : { node, offset: rest.length };
    }
    rest.length -= node.length;
  }

  return null;
}

const groupOf = (text: Text): Element | null => text.parentElement?.closest(`[${LINE_GROUP_ATTR}]`) ?? null;

/** Visual rows one non-empty line occupies, read from its text's client rects. */
function rowsOf(code: HTMLElement, runs: TextRun[], start: number, end: number, row: number): number {
  const from = positionIn(runs, start + 1);
  const to = positionIn(runs, end);

  if (!from || !to) {
    return 1;
  }

  const range = code.ownerDocument.createRange();

  range.setStart(from.node, Math.max(0, from.offset - 1));
  range.setEnd(to.node, to.offset);

  // WebKit adds a zero-width box at the end of the line above; counting it adds a row to every line.
  const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 0);

  if (rects.length === 0) {
    return 1;
  }

  const top = Math.min(...rects.map((rect) => rect.top));
  const bottom = Math.max(...rects.map((rect) => rect.bottom));

  return Math.max(1, Math.round((bottom - top) / row));
}

/** How many items at the start of both lists are equal. */
const equalAtStart = (a: string[], b: string[]): number => {
  const changed = a.findIndex((line, index) => line !== b[index]);

  return changed === -1 ? a.length : changed;
};

/**
 * Visual rows per logical line. Skips per-line measuring when the text has no
 * wrapped line at all. When one wraps, only the lines that changed since the
 * last call are measured: typing asks on every letter.
 */
export class LineRowMeter {
  private known: { lines: string[]; rows: number[]; width: number; row: number } | null = null;

  public measure(code: HTMLElement): number[] {
    const lines = (code.textContent ?? '').split('\n');
    const row = rowHeight(code);
    const style = getComputedStyle(code);
    const contentHeight = code.clientHeight - parseFloat(style.paddingTop || '0') - parseFloat(style.paddingBottom || '0');
    const total = Math.round(contentHeight / row);
    const width = code.clientWidth;

    if (row <= 0 || total <= lines.length) {
      const rows = lines.map(() => 1);

      this.known = row <= 0 ? null : { lines, rows, width, row };

      return rows;
    }

    const kept = this.known?.width === width && this.known.row === row
      ? this.rowsFromKnown(code, lines, row, this.known)
      : null;
    // A line can wrap anew with the same text, when a highlight makes it bold.
    const rows = kept !== null && kept.reduce((sum, count) => sum + count, 0) === total
      ? kept
      : rowsBetween(code, lines, row, 0, lines.length);

    this.known = { lines, rows, width, row };

    return rows;
  }

  private rowsFromKnown(code: HTMLElement, lines: string[], row: number, known: { lines: string[]; rows: number[] }): number[] {
    const start = equalAtStart(lines, known.lines);
    const end = equalAtStart(lines.slice(start).reverse(), known.lines.slice(start).reverse());

    return [
      ...known.rows.slice(0, start),
      ...rowsBetween(code, lines, row, start, lines.length - end),
      ...known.rows.slice(known.rows.length - end),
    ];
  }
}

/** Visual rows of the lines from `from` up to `to`, read from the page. */
function rowsBetween(code: HTMLElement, lines: string[], row: number, from: number, to: number): number[] {
  if (from >= to) {
    return [];
  }

  const runs = textRuns(code);
  // Client rects carry ancestor transforms (a dialog opening from scale(0.92))
  // and the line-height does not, so scale the row to match the rects.
  const scale = code.offsetHeight > 0 ? code.getBoundingClientRect().height / code.offsetHeight : 1;
  const place = { start: lines.slice(0, from).reduce((sum, line) => sum + line.length + 1, 0) };

  return lines.slice(from, to).map((line) => {
    const { start } = place;

    place.start += line.length + 1;

    return line === '' ? 1 : rowsOf(code, runs, start, start + line.length, row * scale);
  });
}

/** Visual rows per logical line, for code that is measured once. */
export function measureLineRows(code: HTMLElement): number[] {
  return new LineRowMeter().measure(code);
}

/** Logical line holding a collapsed caret inside `code`, or null when there is none. */
export function caretLineIndex(code: HTMLElement): number | null {
  const selection = code.ownerDocument.getSelection();

  if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) {
    return null;
  }

  const caret = selection.getRangeAt(0);

  if (!code.contains(caret.startContainer)) {
    return null;
  }

  const before = code.ownerDocument.createRange();

  before.selectNodeContents(code);
  before.setEnd(caret.startContainer, caret.startOffset);

  return before.toString().split('\n').length - 1;
}
