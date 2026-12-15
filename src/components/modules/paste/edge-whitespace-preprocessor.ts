import { parseUntrustedHtml } from '../../utils/inert-html';

/**
 * A browser does not show spaces and line breaks at the start or end of a
 * line in normal text: `<p> I'm</p>` reads "I'm", and `<li>Area:\n<ul>` reads
 * "Area:". Blok keeps every character it is given, so the pasted text would
 * gain a space the source never showed. This drops them at the edges of each
 * line of a paragraph, heading or list item.
 *
 * No-break spaces stay, and so does text whose spaces show: code, `<pre>`,
 * and `white-space: pre*` (Google Docs writes every run that way).
 *
 * @param html - raw clipboard HTML
 * @returns the HTML with line edges trimmed, or the input when nothing changed
 */
export function trimLineEdgeWhitespace(html: string): string {
  if (!/<(?:p|li|h[1-6])[\s>]/i.test(html)) {
    return html;
  }

  const wrapper = parseUntrustedHtml(html);
  const changed = Array.from(wrapper.querySelectorAll(LINE_SELECTOR))
    .flatMap((line) => lineRuns(line))
    .map(trimRun)
    .some(Boolean);

  return changed ? wrapper.innerHTML : html;
}

const LINE_SELECTOR = 'p, li, h1, h2, h3, h4, h5, h6';

/** Elements that start a new line inside a line element. */
const BLOCK_TAGS = new Set(['P', 'DIV', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'TABLE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BR', 'HR', 'IMG']);

/** Only collapsible whitespace: U+00A0 is not in it. */
const LEADING = /^[ \t\n\r\f]+/;
const TRAILING = /[ \t\n\r\f]+$/;

/** Text nodes of a line, cut into runs at every nested block. */
function lineRuns(line: Element): Text[][] {
  const runs: Text[][] = [[]];
  const walk = (node: Node): void => {
    node.childNodes.forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        runs[runs.length - 1].push(child as Text);
      } else if (child instanceof Element && BLOCK_TAGS.has(child.tagName)) {
        runs.push([]);
      } else if (child instanceof Element) {
        walk(child);
      }
    });
  };

  walk(line);

  return runs;
}

/** Whether the text's spaces show: code, pre, or a white-space: pre* style up to its line. */
function keepsSpaces(text: Text): boolean {
  const owner = text.parentElement;

  if (owner === null || owner.closest('pre, code, textarea') !== null) {
    return true;
  }

  return owner.closest('[style*="white-space"]')?.getAttribute('style')?.match(/white-space\s*:\s*(pre|break-spaces)/i) != null;
}

/** Trims collapsible whitespace off the start and end of one run. */
function trimRun(run: Text[]): boolean {
  if (run.length === 0 || run.some(keepsSpaces)) {
    return false;
  }

  const trimEdge = (nodes: Text[], edge: RegExp): boolean => {
    const node = nodes.find((text) => (text.textContent ?? '') !== '');

    if (node === undefined || !edge.test(node.textContent ?? '')) {
      return false;
    }
    node.textContent = (node.textContent ?? '').replace(edge, '');

    // A run of only whitespace is empty now; the next node may carry more.
    return (node.textContent === '' ? trimEdge(nodes.slice(nodes.indexOf(node) + 1), edge) : false) || true;
  };

  const leading = trimEdge(run, LEADING);
  const trailing = trimEdge([...run].reverse(), TRAILING);

  return leading || trailing;
}
