import { firstStrongDirection } from '../../shared/text-direction';
import { DATA_ATTR } from '../constants/data-attributes';
import { EQUATION_SOURCE_ATTR } from '../../shared/equation-mark';

/**
 * Text fields. While editing, a `contenteditable="false"` element is chrome (a
 * label, a widget), not text. Read-only tools turn their fields into
 * `contenteditable="false"`, so then those count.
 */
const EDITABLE_FIELD_SELECTOR = '[contenteditable]:not([contenteditable="false"])';
const READ_ONLY_FIELD_SELECTOR = '[contenteditable]';

/**
 * Not prose, in either mode: text hidden from assistive tech (a list marker
 * "a.", a readout), elements tools mark as chrome, and inline equations (math
 * is always LTR, so its letters say nothing about the text around it).
 */
const NON_CONTENT_SELECTOR = `[aria-hidden="true"], [${DATA_ATTR.chrome}], [${EQUATION_SOURCE_ATTR}]`;

/** A nested block's insides, seen from the tool root. Left out by the query: a table holds thousands of such fields. */
const NOT_NESTED = `:not(:scope [${DATA_ATTR.element}] *)`;

/** Elements inside a field whose text is not the field's. */
const ISLAND_SELECTOR = `[${DATA_ATTR.element}], [dir], [contenteditable="false"], ${NON_CONTENT_SELECTOR}`;

/**
 * First strong letter in one field. Skips nested blocks, `dir` islands (a
 * pinned or isolated run) and non-editable widgets inside the field.
 * @param field - text field to walk
 * @param holder - the block's own holder
 */
const fieldDirection = (field: HTMLElement, holder: HTMLElement): 'ltr' | 'rtl' | null => {
  // A walk calls back for each node; most fields need none.
  if (field.childElementCount === 0 || field.querySelector(ISLAND_SELECTOR) === null) {
    return firstStrongDirection(field.textContent ?? '');
  }

  const walker = document.createTreeWalker(field, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        return NodeFilter.FILTER_ACCEPT;
      }

      const element = node as Element;
      const skip = (element !== holder && element.hasAttribute(DATA_ATTR.element))
        || element.hasAttribute('dir')
        || element.getAttribute('contenteditable') === 'false'
        || element.matches(NON_CONTENT_SELECTOR);

      return skip ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
    },
  });

  // eslint-disable-next-line no-restricted-syntax -- TreeWalker requires iteration with nextNode()
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const direction = firstStrongDirection((node as Text).data);

    if (direction !== null) {
      return direction;
    }
  }

  return null;
};

/** Whether a field's text counts: not a nested block's, not pinned by the tool, not chrome. */
const isOwnField = (field: HTMLElement, toolRoot: HTMLElement, holder: HTMLElement): boolean => {
  if (field.closest(`[${DATA_ATTR.element}]`) !== holder) {
    return false;
  }
  // What is above the tool root does not count, so the root asks only itself.
  if (field === toolRoot) {
    return !field.hasAttribute('dir') && !field.matches(NON_CONTENT_SELECTOR);
  }

  const pinned = field.closest('[dir]');
  const hidden = field.closest(NON_CONTENT_SELECTOR);

  return (pinned === null || !toolRoot.contains(pinned)) && (hidden === null || !toolRoot.contains(hidden));
};

/**
 * Direction of the block's own text: its fields in document order, minus the
 * fields of nested blocks and fields the tool pinned with its own `dir`.
 * @param toolRoot - element the tool rendered
 * @param holder - the block's holder
 * @param readOnly - whether the block is read-only
 */
const ownTextDirection = (toolRoot: HTMLElement, holder: HTMLElement, readOnly: boolean): 'ltr' | 'rtl' | null => {
  // Every field's text is part of this, so no strong letter here means none in
  // any field. Spares the per-field walk for an empty table's 10k cells.
  if (firstStrongDirection(toolRoot.textContent ?? '') === null) {
    return null;
  }

  const selector = readOnly ? READ_ONLY_FIELD_SELECTOR : EDITABLE_FIELD_SELECTOR;
  // A paragraph is its own field, and its text nearly always answers.
  const own = toolRoot.matches(selector) && isOwnField(toolRoot, toolRoot, holder) ? fieldDirection(toolRoot, holder) : null;

  if (own !== null) {
    return own;
  }

  for (const field of toolRoot.querySelectorAll<HTMLElement>(`${selector}${NOT_NESTED}`)) {
    const direction = isOwnField(field, toolRoot, holder) ? fieldDirection(field, holder) : null;

    if (direction !== null) {
      return direction;
    }
  }

  return null;
};

/**
 * Stamps `dir` on the block's content element from its own text, or removes
 * it when the text has no strong letter so the block follows the editor.
 *
 * The content element is an ancestor of the tool root and sits inside any
 * parent's mutation-free child slot, so this write is never an edit (see the
 * child-holder decoration law). Writes only on change: a same-value
 * setAttribute still queues a mutation record and a style recalc.
 * @param contentElement - the block's `[data-blok-element-content]`
 * @param toolRoot - element the tool rendered
 * @param holder - the block's holder
 * @param readOnly - whether the block is read-only
 */
export const syncContentDirection = (
  contentElement: HTMLElement,
  toolRoot: HTMLElement,
  holder: HTMLElement,
  readOnly: boolean
): void => {
  const direction = ownTextDirection(toolRoot, holder, readOnly);

  if (direction === null) {
    if (contentElement.hasAttribute('dir')) {
      contentElement.removeAttribute('dir');
    }

    return;
  }

  if (contentElement.getAttribute('dir') !== direction) {
    contentElement.setAttribute('dir', direction);
  }
};
