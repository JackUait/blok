import { Dom as $ } from '../dom';
import { DATA_ATTR } from '../constants/data-attributes';

const BLOCK_HOLDER_SELECTOR = '[data-blok-element]';
const TABLE_CELL_BLOCKS_SELECTOR = '[data-blok-table-cell-blocks]';
/** Tool UI that is always in the DOM next to the user's content: a toggle's arrow and body placeholder, a list marker, a checkbox, a code block's header and line numbers. */
const CHROME_SELECTOR = `[${DATA_ATTR.chrome}]`;
/** The block toolbar moves into the hovered block's holder. Kept in a copy, it strips the block's trailing space. */
const TOOLBAR_SELECTOR = `[${DATA_ATTR.toolbar}]`;

/**
 * Whether `element` belongs to the block whose holder is `holder`, not to a
 * block nested inside it. A holder that lacks the attribute (unit stubs) still
 * owns everything no nested holder claims.
 * @param holder - the block's holder
 * @param element - an element inside the holder
 */
const isOwnedBy = (holder: Element, element: Element): boolean => {
  const owner = element.closest(BLOCK_HOLDER_SELECTOR);

  return owner === null || owner === holder || !holder.contains(owner);
};

/**
 * Whether `element` sits in one of `holders`. Climbs from the element, so the
 * cost follows the nesting, not how many holders there are.
 * @param element - the element; being one of the holders itself does not count
 * @param holders - the holders
 */
export const isInsideAny = (element: Element, holders: ReadonlySet<Element>): boolean => {
  const cursor = { element: element.parentElement };

  while (cursor.element !== null && !holders.has(cursor.element)) {
    cursor.element = cursor.element.parentElement;
  }

  return cursor.element !== null;
};

/**
 * The first element matching `selector` that belongs to the block itself.
 *
 * Use this instead of `holder.querySelector` for any marker nested blocks also
 * carry (toggle state, child slots, headings, list attributes). A container's
 * holder holds its children's holders, so a raw query can return a CHILD's
 * marker: a value selector like `[data-blok-toggle-open="false"]` skips the
 * block's own marker, and a container without the marker finds a child's.
 *
 * A selector that matches a nested holder itself counts as that child's.
 * @param holder - the block's holder, or any root the block owns (a tool wrapper)
 * @param selector - CSS selector to match
 */
export const findOwn = (holder: Element, selector: string): Element | null => {
  const first = holder.querySelector(selector);

  if (first === null || isOwnedBy(holder, first)) {
    return first;
  }

  return Array.from(holder.querySelectorAll(selector)).find(element => isOwnedBy(holder, element)) ?? null;
};

const findOutside = (root: Element, selector: string, areas: string): Element | null => {
  for (const child of root.children) {
    if (child.matches(BLOCK_HOLDER_SELECTOR)) {
      continue;
    }

    const found = child.matches(selector) ? child : null;
    const inside = found === null && !child.matches(areas) ? findOutside(child, selector, areas) : found;

    if (inside !== null) {
      return inside;
    }
  }

  return null;
};

/**
 * {@link findOwn} that does not look inside the block's child areas: a query
 * for a missing marker reads every child of the block. A block without an area
 * of its own is searched whole.
 * @param holder - the block's holder
 * @param selector - CSS selector to match; an area itself may match
 * @param areas - CSS selector of the elements that hold only child blocks
 */
export const findOwnOutsideChildren = (holder: Element, selector: string, areas: string): Element | null => {
  const area = holder.querySelector(areas);

  return area !== null && isOwnedBy(holder, area) ? findOutside(holder, selector, areas) : findOwn(holder, selector);
};

/**
 * Every element matching `selector` that belongs to the block itself, in
 * document order. The counting form of {@link findOwn}.
 * @param holder - the block's holder, or any root the block owns (a tool wrapper)
 * @param selector - CSS selector to match
 */
export const findAllOwn = (holder: Element, selector: string): Element[] =>
  Array.from(holder.querySelectorAll(selector)).filter(element => isOwnedBy(holder, element));

/**
 * Whether `root` has a child that matches the first selector, with a child
 * that matches the next one, and so on: `:scope > a > b`. A query for that
 * reads every element of the block, and a toggle heading can hold the page.
 * @param root - the block's holder
 * @param selectors - one per level
 */
export const hasChildAt = (root: Element, [selector, ...rest]: readonly string[]): boolean =>
  selector === undefined
  || Array.from(root.children).some((child) => child.matches(selector) && hasChildAt(child, rest));

/**
 * A copy of a block's element without nested child blocks and without tool
 * chrome: the block's own content only. Blocks in a table cell stay, because
 * they are the table's own cell content.
 * @param root - the block's holder or tool root
 */
export const ownClone = (root: HTMLElement): HTMLElement => {
  const clone = root.cloneNode(true) as HTMLElement;

  clone.querySelectorAll(`${CHROME_SELECTOR}, ${TOOLBAR_SELECTOR}`).forEach((chrome) => chrome.remove());
  clone.querySelectorAll(BLOCK_HOLDER_SELECTOR).forEach((nested) => {
    const cell = nested.closest(TABLE_CELL_BLOCKS_SELECTOR);

    if (cell === null || !clone.contains(cell)) {
      nested.remove();
    }
  });

  return clone;
};

/**
 * Calls `visit` with each text node under `root` that is not inside tool
 * chrome, in document order, until it returns false. `root` itself may be chrome.
 */
const visitTextWithoutChrome = (root: Node, visit: (text: string) => boolean): boolean => {
  for (const node of root.childNodes) {
    if (!visitNode(node, visit)) {
      return false;
    }
  }

  return true;
};

const visitNode = (node: Node, visit: (text: string) => boolean): boolean => {
  if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) {
    return visit((node as CharacterData).data);
  }

  return !(node instanceof Element) || node.matches(CHROME_SELECTOR) || visitTextWithoutChrome(node, visit);
};

/**
 * The text of `root` without tool chrome. Nested child blocks' text stays.
 * @param root - a block's holder, tool root or child container
 */
export const textWithoutChrome = (root: Element): string => {
  const parts: string[] = [];

  visitTextWithoutChrome(root, (text) => {
    parts.push(text);

    return true;
  });

  return parts.join('');
};

/**
 * Whether {@link textWithoutChrome} is empty or only whitespace. Stops at the
 * first visible character.
 * @param root - a block's holder, tool root or child container
 */
export const isTextBlankWithoutChrome = (root: Element): boolean => {
  const state = { blank: true };

  visitTextWithoutChrome(root, (text) => {
    state.blank = text.trim() === '';

    return state.blank;
  });

  return state.blank;
};

/**
 * Whether `root` holds no text and no single-tag content (img, input, hr…),
 * like `Dom.isEmpty`, but skipping tool chrome. Chrome stays in the DOM (a
 * list marker's "•", a checkbox, an svg's whitespace), so a plain read makes
 * the block look filled. Nested child blocks still count.
 * @param root - the block's holder or tool root
 */
export const isContentEmpty = (root: Node): boolean => {
  const pending: Node[] = [ root ];

  while (pending.length > 0) {
    const node = pending.shift();

    if (node === undefined || (node instanceof Element && node.matches(CHROME_SELECTOR))) {
      continue;
    }

    if ($.isLeaf(node) && !$.isNodeEmpty(node)) {
      return false;
    }

    pending.push(...Array.from(node.childNodes));
  }

  return true;
};

/**
 * Whether `root` holds an element matching `selector` outside tool chrome.
 * @param root - the block's holder or tool root
 * @param selector - CSS selector to match
 */
export const hasContentMatching = (root: Element, selector: string): boolean =>
  Array.from(root.querySelectorAll(selector)).some((element) => element.closest(CHROME_SELECTOR) === null);
