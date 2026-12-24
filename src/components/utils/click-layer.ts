import type { Block } from '../block';
import { DATA_ATTR } from '../constants/data-attributes';

/** ARIA widgets take focus and act on their own press, as native controls do. */
const WIDGET_ROLES = [
  'button', 'link', 'checkbox', 'radio', 'switch', 'slider', 'spinbutton', 'option', 'tab',
  'combobox', 'textbox', 'searchbox', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'treeitem', 'gridcell',
];

/**
 * A press on one of these inside a block is the part's own, never a block select.
 * A focusable part (`tabindex`) must keep its press, or a cancelled press leaves it unfocused.
 * The toolbar and popovers mount inside the hovered block's holder. A keyboard
 * owner (the breadcrumb) owns keys only, so its empty room still selects.
 */
const OWN_CLICK = [
  'a', 'button', 'input', 'textarea', 'select', 'label', 'iframe', 'video', 'audio', 'canvas',
  '[tabindex]', '[draggable="true"]', ...WIDGET_ROLES.map((role) => `[role="${role}"]`),
  `[${DATA_ATTR.ownClick}]`, `[${DATA_ATTR.toolbar}]`, `[${DATA_ATTR.popover}]`,
].join(', ');

const EDITABLE = '[contenteditable="true"], [contenteditable="plaintext-only"]';

/** The toolbar's own frames: their empty room (the actions' end padding) lies over the side band. */
const TOOLBAR_FRAME = `[${DATA_ATTR.toolbar}], [${DATA_ATTR.toolbarActions}]`;

/** How far the block box reaches past the content box on each side: where the selection plate ends. */
const BAND = 4;

/** How far the text line reaches past the input's content box (Notion's 2px leaf padding). */
const LINE_EDGE = 2;

/**
 * What a plain left press decides (RULES §1a):
 * - `own`: a part with its own action;
 * - `text`: the block's text line, so the caret;
 * - `box`: the block box off the text line; `selects` is the block's `clickSelects`;
 * - `outside`: no block box under the press.
 */
export type ClickLayer =
  | { kind: 'own' }
  | { kind: 'text'; block: Block }
  | { kind: 'box'; block: Block; selects: boolean }
  | { kind: 'outside' };

export interface ClickLayerContext {
  /** The block manager's lookup from a node to its innermost block. */
  findBlock: (node: Node) => Block | undefined;
  /** The element at a client point. */
  hitAt?: (x: number, y: number) => Element | null;
}

const contentOf = (block: Block): Element | null => block.holder.querySelector(`:scope > [${DATA_ATTR.elementContent}]`);

/** The block box: the holder's height across the content box plus the band. */
const inBox = (block: Block, x: number, y: number): boolean => {
  const content = contentOf(block);

  if (content === null) {
    return false;
  }
  const holder = block.holder.getBoundingClientRect();
  const side = content.getBoundingClientRect();

  // Chrome hit-tests the fractional point but hands the event whole pixels.
  return y >= Math.floor(holder.top) && y <= Math.ceil(holder.bottom) && x >= Math.floor(side.left - BAND) && x <= Math.ceil(side.right + BAND);
};

const shown = (input: HTMLElement): boolean => typeof input.checkVisibility !== 'function' || input.checkVisibility();

/** The block's own inputs: a nested block's are its own. */
const ownInputs = (block: Block): HTMLElement[] => block.inputs.filter((input) => input.closest(`[${DATA_ATTR.id}]`) === block.holder && shown(input));

/** On a text line: an input's content box, grown by the 2px edge. Its padding past that is the block box. */
const onTextLine = (input: HTMLElement, x: number, y: number): boolean => {
  const rect = input.getBoundingClientRect();
  const style = window.getComputedStyle(input);
  const pad = (value: string): number => parseFloat(value) || 0;

  return x >= rect.left + pad(style.paddingLeft) - LINE_EDGE
    && x <= rect.right - pad(style.paddingRight) + LINE_EDGE
    && y >= rect.top + pad(style.paddingTop) - LINE_EDGE
    && y <= rect.bottom - pad(style.paddingBottom) + LINE_EDGE;
};

/**
 * The text field under a press in a read-only editor. It is no longer an input,
 * but its line is the same, the empty end past the text included (RULES E1).
 */
const readOnlyField = (block: Block, target: Element): HTMLElement | null => {
  const field = target.closest(`[${DATA_ATTR.readonly}] [contenteditable="false"]:not([${DATA_ATTR.mutationFree}])`);

  return field instanceof HTMLElement && field.closest(`[${DATA_ATTR.id}]`) === block.holder ? field : null;
};

/**
 * Whether the press lies on text drawn right in the pressed element: a tool's
 * plain text. It keeps the text selectable.
 * Text that cannot be selected (a list marker) stays part of the box.
 */
const onRenderedText = (target: Element, x: number, y: number): boolean => {
  const style = window.getComputedStyle(target);

  // Safari reads only the prefixed name.
  if ((style.userSelect || style.getPropertyValue('-webkit-user-select')) === 'none') {
    return false;
  }

  return Array.from(target.childNodes).some((node) => {
    if (node.nodeType !== Node.TEXT_NODE || (node.textContent ?? '').trim() === '') {
      return false;
    }
    const range = document.createRange();

    range.selectNodeContents(node);

    // jsdom has no range geometry.
    return typeof range.getClientRects === 'function' && Array.from(range.getClientRects()).some((rect) =>
      x >= rect.left - LINE_EDGE && x <= rect.right + LINE_EDGE && y >= rect.top - LINE_EDGE && y <= rect.bottom + LINE_EDGE);
  });
};

const depth = (node: Element): number => (node.parentElement === null ? 1 : 1 + depth(node.parentElement));

/**
 * The innermost block whose box holds the point. The side band lies outside
 * the holder, so a press there lands on the container and is found by looking
 * one band step inward.
 */
/** The element at a point under the toolbar's frames. */
const underToolbar = (x: number, y: number): Element | null => {
  if (typeof document.elementsFromPoint !== 'function') {
    return null;
  }

  return document.elementsFromPoint(x, y).find((el) => el.closest(TOOLBAR_FRAME) === null) ?? null;
};

const blockAt = (ctx: ClickLayerContext, target: Element, x: number, y: number): Block | undefined => {
  const hitAt = ctx.hitAt ?? underToolbar;
  const reach = BAND + 1;
  const candidates = [ target, hitAt(x + reach, y), hitAt(x - reach, y) ]
    .flatMap((node) => (node === null ? [] : [ ctx.findBlock(node) ]))
    .filter((block): block is Block => block !== undefined && inBox(block, x, y));

  return candidates.sort((a, b) => depth(b.holder) - depth(a.holder))[0];
};

/**
 * Whether the press landed on an element around one of the block's own text
 * fields. Chrome moves the caret into the field from such a press, so a block
 * that never click-selects cancels it to leave its box inert (RULES E11, E12).
 * A field of a nested block (a table cell's line) is that block's, and keeps it.
 * @param block - the block whose box was pressed
 * @param target - the element the press landed on
 */
export const wrapsOwnInput = (block: Block, target: Element): boolean => ownInputs(block).some((input) => input !== target && target.contains(input));

/**
 * What a plain left press at a client point does (RULES E1, E2, E7, §1f).
 * @param ctx - block lookup and hit testing
 * @param target - the element the press landed on
 * @param x - client x
 * @param y - client y
 */
export const resolveClickLayer = (ctx: ClickLayerContext, pressed: Element, x: number, y: number): ClickLayer => {
  const hitAt = ctx.hitAt ?? underToolbar;
  // The toolbar's empty room is not a part: the press goes to what lies under it.
  const target = pressed.matches(TOOLBAR_FRAME) ? hitAt(x, y) ?? pressed : pressed;

  if (target.closest(OWN_CLICK) !== null) {
    return { kind: 'own' };
  }
  const block = blockAt({ ...ctx, hitAt }, target, x, y);

  if (block === undefined) {
    return { kind: 'outside' };
  }
  const field = readOnlyField(block, target);
  const inputs = field === null ? ownInputs(block) : [ field ];
  const editable = target.closest(EDITABLE);

  // A field the block does not list as an input (a widget's own editor) keeps its press.
  if (editable instanceof HTMLElement && block.holder.contains(editable) && !block.inputs.includes(editable)) {
    return { kind: 'own' };
  }
  if (inputs.some((input) => onTextLine(input, x, y)) || onRenderedText(target, x, y)) {
    return { kind: 'text', block };
  }

  return { kind: 'box', block, selects: block.tool.clickSelects };
};

/** A left press with no modifier key: Shift and Cmd+Shift presses keep their own paths. */
export const isPlainPress = (event: MouseEvent): boolean => event.button === 0 && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;

const EDITOR = '[data-blok-testid="blok-editor"]';

/** Per editor, per event: editors on one page each read their own layer of the same press. */
const layers = new WeakMap<HTMLElement, WeakMap<Event, ClickLayer>>();

/**
 * The layer of a press or click in one editor, read once per event: the press
 * handlers of several modules ask in turn, and must agree.
 * @param redactor - the editor surface
 * @param findBlock - the editor's lookup from a node to its block
 * @param event - the press or click
 */
export const editorClickLayer = (redactor: HTMLElement, findBlock: (node: Node) => Block | undefined, event: MouseEvent): ClickLayer => {
  const seen = layers.get(redactor) ?? new WeakMap<Event, ClickLayer>();
  const known = seen.get(event);

  if (known !== undefined) {
    return known;
  }
  layers.set(redactor, seen);
  const target = event.target;
  // A press inside a nested editor mounted in this one is that editor's.
  const ours = target instanceof Element && redactor.contains(target) && target.closest(EDITOR) === redactor.closest(EDITOR);
  const layer = ours ? resolveClickLayer({ findBlock }, target, event.clientX, event.clientY) : { kind: 'outside' as const };

  seen.set(event, layer);

  return layer;
};
