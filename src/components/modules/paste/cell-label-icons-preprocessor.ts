import { parseUntrustedHtml } from '../../utils/inert-html';

/**
 * Google Docs building blocks (decision log, project assets, ...) put a small
 * icon image in front of each column label: `<img width="20" height="16">`
 * then a run starting with a space, " Files". Blok has no inline icon, so the
 * cell would get an image block above its label. The icon is dropped and the
 * label keeps its text.
 *
 * Only a small image inside a table cell, first in its line and followed by a
 * label, counts. An image alone in a cell or after text is content and stays.
 *
 * @param html - raw clipboard HTML
 * @returns the HTML without the label icons, or the input when nothing matched
 */
export function dropCellLabelIcons(html: string): string {
  if (!html.includes('docs-internal-guid-') || !/<img[\s>]/i.test(html)) {
    return html;
  }

  const wrapper = parseUntrustedHtml(html);

  if (wrapper.querySelector('[id^="docs-internal-guid-"]') === null) {
    return html;
  }

  const icons = Array.from(wrapper.querySelectorAll('td img, th img')).filter(isLabelIcon);

  if (icons.length === 0) {
    return html;
  }

  icons.forEach((img) => {
    const label = textAfter(img);

    if (label !== null) {
      label.textContent = (label.textContent ?? '').replace(/^\s+/, '');
    }
    removeWithEmptyWrappers(img);
  });

  return wrapper.innerHTML;
}

/** Docs writes the icons at 20x16; 24 leaves a little room. */
const MAX_ICON_SIZE = 24;

const isSmall = (img: Element): boolean => ['width', 'height'].every((attr) => {
  const value = Number.parseFloat(img.getAttribute(attr) ?? '');

  return Number.isFinite(value) && value > 0 && value <= MAX_ICON_SIZE;
});

const lineOf = (img: Element): Element | null => img.closest('p, td, th');

/** The text nodes of a line, in order. */
const textNodes = (line: Element): Text[] => {
  const walk = (node: Node): Text[] => (node.nodeType === Node.TEXT_NODE ? [node as Text] : Array.from(node.childNodes).flatMap(walk));

  return walk(line);
};

const precedes = (a: Node, b: Node): boolean => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

/** The first text node after the image in its line. */
function textAfter(img: Element): Text | null {
  const line = lineOf(img);

  return line === null ? null : textNodes(line).find((node) => precedes(img, node) && (node.textContent ?? '') !== '') ?? null;
}

function isLabelIcon(img: Element): boolean {
  const line = lineOf(img);

  if (line === null || !isSmall(img) || line.querySelectorAll('img').length !== 1) {
    return false;
  }

  const before = textNodes(line).filter((node) => precedes(node, img)).map((node) => node.textContent ?? '').join('');
  const after = textAfter(img)?.textContent ?? '';

  return before.trim() === '' && /^\s+\S/.test(after);
}

/** Removes the image and any wrapper it leaves empty, up to its line. */
function removeWithEmptyWrappers(img: Element): void {
  const line = lineOf(img);
  const outermost = (node: Element): Element => {
    const parent = node.parentElement;

    return parent !== null && parent !== line && parent.childNodes.length === 1 ? outermost(parent) : node;
  };

  outermost(img).remove();
}
