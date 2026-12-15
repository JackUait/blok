/**
 * DOM Builder - Pure functions for DOM creation.
 *
 * These functions are extracted from ListItem for testability.
 * They create DOM elements without side effects.
 */

import { DATA_ATTR } from '../../components/constants';
import { applyBlockColor } from '../../components/shared/block-color';
import { getPlaceholderClasses } from '../../components/utils/placeholder';
import { twMerge } from '../../components/utils/tw';

import {
  INDENT_PER_LEVEL,
  ORDERED_INDENT_PER_LEVEL,
  BASE_STYLES,
  ITEM_STYLES,
  CHECKLIST_ITEM_STYLES,
  CHECKBOX_STYLES,
  TOOL_NAME,
} from './constants';
import {
  LIST_CHECKED_CLASSES,
  LIST_CHECKLIST_CONTENT_CLASSES,
  LIST_CONTENT_CLASSES,
} from '../../shared/tool-classes/list';
import { createTodoBox, paintTodoBox, type TodoBoxContext } from './todo-box';
import type { ListItemData, ListItemStyle } from './types';

/**
 * Test ID constants for DOM elements
 */
export const LIST_TEST_IDS = {
  contentContainer: 'list-content-container',
  checklistContent: 'list-checklist-content',
} as const;

/** Monotonic sequence backing stable content-div ids for checkbox labelling. */
const checklistItemIdSeq = { current: 0 };

/**
 * Sync a checklist checkbox control's checked state and its `data-state`
 * (`checked` | `unchecked`) attribute — the single seam every toggle path uses
 * so the accessible control state never drifts from the visible tick.
 *
 * @param checkbox - the checklist `<input type="checkbox">`
 * @param checked - whether the item is checked
 */
export const applyCheckboxState = (checkbox: HTMLInputElement, checked: boolean): void => {
  // Set the IDL `checked` property (drives the `:checked` pseudo used by the
  // checklist CSS) without a param-property assignment. Must set the property,
  // not the `checked` attribute — this seam runs on toggle paths after the
  // control's dirty-checked flag is set, where the attribute no longer reflects
  // current checkedness.
  Reflect.set(checkbox, 'checked', checked);
  checkbox.setAttribute('data-state', checked ? 'checked' : 'unchecked');
};

/**
 * The single seam every checked-state change goes through — pointer click,
 * Cmd/Ctrl+Enter keyboard toggle, and programmatic in-place `setData({checked})`.
 * Keeps the checkbox control (`checked` + `data-state`) AND the text element
 * (`data-checked` attribute + strike-through classes) in sync, so the dark-mode
 * CSS keyed off `[data-checked="true"]` (src/styles/checklist.css) never drifts
 * from the visible tick.
 *
 * @param checkbox - the checklist `<input type="checkbox">`, if present
 * @param content - the item's text element, if present
 * @param checked - whether the item is checked
 */
export const applyChecklistCheckedState = (
  checkbox: HTMLInputElement | null,
  content: HTMLElement | null,
  checked: boolean
): void => {
  if (checkbox) {
    applyCheckboxState(checkbox, checked);
  }

  if (content) {
    LIST_CHECKED_CLASSES.forEach((cls) => content.classList.toggle(cls, checked));
    content.setAttribute('data-checked', String(checked));
  }
};

/**
 * Interface for elements that can store placeholder text before setup
 */
export interface PlaceholderElement extends HTMLElement {
  _placeholder?: string;
  /**
   * Get the placeholder text for this element
   */
  getPlaceholder(): string | undefined;
}

/**
 * Set placeholder on an element and add public getter method
 */
export const setPlaceholder = (element: HTMLElement, placeholder: string): void => {
  const placeholderElement = element as PlaceholderElement;
  placeholderElement._placeholder = placeholder;
  Object.defineProperty(placeholderElement, 'getPlaceholder', {
    value: () => placeholderElement._placeholder,
    writable: false,
    enumerable: true,
    configurable: false,
  });
};

/**
 * Context object for DOM building operations
 */
export interface DOMBuilderContext {
  /** The list item data */
  data: ListItemData;
  /** Whether the editor is in read-only mode */
  readOnly: boolean;
  /** Placeholder text for empty list items */
  placeholder: string;
  /** Custom item color if configured */
  itemColor?: string;
  /** Custom item size if configured */
  itemSize?: string;
  /** Optional keydown event handler */
  keydownHandler?: ((event: KeyboardEvent) => void) | null;
  /** Visual depth for marker display (overrides data.depth for marker only) */
  markerDepth?: number;
  /** A to-do's assignee and due date box. Without it a to-do has no box. */
  todo?: Omit<TodoBoxContext, 'readOnly'>;
}

/**
 * Result of building a list item element
 */
export interface BuildResult {
  /** The wrapper element */
  wrapper: HTMLElement;
  /** The content element for text input */
  contentElement: HTMLElement;
  /** The marker element (for bullets/numbers) */
  markerElement: HTMLElement | null;
  /** The checkbox element (for checklists only) */
  checkboxElement: HTMLInputElement | null;
}

/**
 * Build the complete list item DOM structure.
 *
 * @param context - The builder context
 * @returns Object containing the created elements
 */
export const buildListItem = (context: DOMBuilderContext): BuildResult => {
  const { data, keydownHandler, readOnly } = context;

  const wrapper = buildWrapper(context);

  const itemContent = data.style === 'checklist'
    ? buildChecklistContent(context)
    : buildStandardContent(context);

  wrapper.appendChild(itemContent);

  if (!readOnly && keydownHandler) {
    wrapper.addEventListener('keydown', keydownHandler);
  }

  // Extract element references for the result
  const markerElement = itemContent.querySelector<HTMLElement>('[data-list-marker]');
  const checkboxElement = itemContent.querySelector<HTMLInputElement>('input[type="checkbox"]');
  const contentElement = data.style === 'checklist'
    ? itemContent.querySelector<HTMLElement>(`[data-blok-testid="${LIST_TEST_IDS.checklistContent}"]`)
    : itemContent.querySelector<HTMLElement>(`[data-blok-testid="${LIST_TEST_IDS.contentContainer}"]`);

  applyListItemColor(itemContent, contentElement ?? itemContent, data);

  return {
    wrapper,
    contentElement: contentElement ?? itemContent,
    markerElement,
    checkboxElement,
  };
};

/** Private custom property `src/styles/checklist.css` reads for the box line and checked fill. */
const CHECKLIST_INK = '--_blok-checklist-ink';

/**
 * Text color on the text; the fill on the row, so it covers the marker or checkbox as in Notion.
 * The text color stays off the row: clearing it there would wipe the itemColor config.
 *
 * @param row - the item's role="listitem" row
 * @param content - the item's text element
 * @param data - the item's data
 */
export const applyListItemColor = (row: HTMLElement, content: HTMLElement, data: ListItemData): void => {
  applyBlockColor(content, data, { shape: 'line', fill: row });

  const checkbox = row.querySelector<HTMLInputElement>(':scope > input[type="checkbox"]');

  if (checkbox === null) {
    return;
  }

  // A coloured to-do draws its box in the text colour, as in Notion; the row's colour is the itemColor config.
  const ink = content.style.color || row.style.color;

  if (checkbox.style.getPropertyValue(CHECKLIST_INK) === ink) {
    return;
  }

  if (ink) {
    checkbox.style.setProperty(CHECKLIST_INK, ink);
  } else {
    checkbox.style.removeProperty(CHECKLIST_INK);
  }
};


/**
 * Build the outer wrapper element.
 *
 * @param context - The builder context
 * @returns The wrapper element
 */
export const buildWrapper = (context: DOMBuilderContext): HTMLElement => {
  const { data } = context;

  const wrapper = document.createElement('div');
  wrapper.className = BASE_STYLES;
  wrapper.setAttribute(DATA_ATTR.tool, TOOL_NAME);
  // Parent for the role="listitem" this wrapper always contains — without it every
  // list item in the editor is an orphan (axe aria-required-parent). Each item is
  // its own block with its own wrapper, so a run of items announces as N one-item
  // lists rather than one N-item list. That is the accepted ceiling: one role="list"
  // spanning consecutive item blocks would need an element wrapping their holders,
  // which the child-holder decoration law forbids.
  wrapper.setAttribute('role', 'list');
  wrapper.setAttribute('data-list-style', data.style);
  wrapper.setAttribute('data-list-depth', String(data.depth ?? 0));

  // Store start value as data attribute for sibling items to read
  if (data.start !== undefined && data.start !== 1) {
    wrapper.setAttribute('data-list-start', String(data.start));
  }

  return wrapper;
};

/**
 * Build standard content (for unordered and ordered lists).
 *
 * @param context - The builder context
 * @returns The list item element containing marker and content
 */
export const buildStandardContent = (context: DOMBuilderContext): HTMLElement => {
  const { data, itemColor, itemSize, placeholder, markerDepth } = context;

  const item = document.createElement('div');
  item.setAttribute('role', 'listitem');
  item.className = twMerge(ITEM_STYLES, 'flex', ...getPlaceholderClasses('always'));

  // Apply custom styles if configured
  if (itemColor) {
    item.style.color = itemColor;
  }
  if (itemSize) {
    item.style.fontSize = itemSize;
  }

  // Apply indentation based on depth (ordered lists use smaller indent to match Notion)
  const depth = data.depth ?? 0;
  if (depth > 0) {
    const indent = data.style === 'ordered' ? ORDERED_INDENT_PER_LEVEL : INDENT_PER_LEVEL;
    item.style.marginInlineStart = `${depth * indent}px`;
  }

  // Create marker element (use visual depth for marker display when provided)
  const marker = createMarker(data.style, markerDepth ?? depth);
  marker.setAttribute('data-list-marker', 'true');
  marker.setAttribute('data-blok-mutation-free', 'true');
  marker.setAttribute(DATA_ATTR.chrome, '');
  item.appendChild(marker);

  // Create content container
  const contentContainer = document.createElement('div');
  contentContainer.className = twMerge(LIST_CONTENT_CLASSES, 'outline-hidden', ...getPlaceholderClasses('always'));
  contentContainer.setAttribute('data-blok-testid', LIST_TEST_IDS.contentContainer);
  contentContainer.contentEditable = context.readOnly ? 'false' : 'true';
  contentContainer.innerHTML = data.text;

  // Store placeholder for setup by caller
  setPlaceholder(contentContainer, placeholder);

  item.appendChild(contentContainer);

  return item;
};

/**
 * Build checklist content with checkbox.
 *
 * @param context - The builder context
 * @returns The checklist item element
 */
export const buildChecklistContent = (context: DOMBuilderContext): HTMLElement => {
  const { data, itemColor, itemSize, placeholder, readOnly } = context;

  const wrapper = document.createElement('div');
  wrapper.setAttribute('role', 'listitem');
  wrapper.className = CHECKLIST_ITEM_STYLES;

  // Apply custom styles if configured
  if (itemColor) {
    wrapper.style.color = itemColor;
  }
  if (itemSize) {
    wrapper.style.fontSize = itemSize;
  }

  // Apply indentation based on depth
  const depth = data.depth ?? 0;
  if (depth > 0) {
    wrapper.style.marginInlineStart = `${depth * INDENT_PER_LEVEL}px`;
  }

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.className = CHECKBOX_STYLES;
  checkbox.disabled = readOnly;
  checkbox.setAttribute(DATA_ATTR.chrome, '');

  const content = document.createElement('div');
  content.className = twMerge(
    LIST_CHECKLIST_CONTENT_CLASSES,
    'outline-hidden',
    data.checked ? LIST_CHECKED_CLASSES : '',
    ...getPlaceholderClasses('focus')
  );
  content.setAttribute('data-blok-testid', LIST_TEST_IDS.checklistContent);
  content.setAttribute('data-checked', String(data.checked));
  // Stable id so the nameless checkbox can borrow the item's text as its label.
  content.id = `blok-checklist-item-${(checklistItemIdSeq.current += 1)}`;
  content.contentEditable = readOnly ? 'false' : 'true';
  content.innerHTML = data.text;

  // The checkbox has no visible label of its own — point it at the text.
  checkbox.setAttribute('aria-labelledby', content.id);
  applyCheckboxState(checkbox, Boolean(data.checked));

  // Store placeholder for setup by caller
  setPlaceholder(content, placeholder);

  wrapper.appendChild(checkbox);

  if (context.todo === undefined) {
    wrapper.appendChild(content);

    return wrapper;
  }

  // The box floats at the end of the first line. The body is a flex item, so it
  // holds the float, and the text's first line wraps around it.
  const body = document.createElement('div');
  const box = createTodoBox();

  body.className = 'flex-1';
  body.setAttribute('data-blok-todo-body', '');
  paintTodoBox(box, data, { ...context.todo, readOnly });
  body.append(box, content);
  wrapper.appendChild(body);

  return wrapper;
};

/**
 * Minimal shape of a list item needed to serialize semantic clipboard HTML.
 */
export interface SemanticListItem {
  /** Item text content (may include inline HTML) */
  text: string;
  /** List style: unordered, ordered, or checklist */
  style: ListItemStyle;
  /** Checked state for checklist items */
  checked?: boolean;
  /** Nesting depth level (0 = root, 1 = first indent, …) */
  depth?: number;
  /** First number of an ordered list; written only on the item that opens an `<ol>` */
  start?: number;
}

/**
 * Build SEMANTIC list HTML (`<ul>`/`<ol>` with `<li>` items) from a flat,
 * depth-carrying list of items — the `text/html` clipboard flavor for a copied
 * Blok list.
 *
 * Blok renders list items as non-semantic `<div role="listitem">` with a marker
 * `<span>`, so copying the rendered DOM into Word/Google-Docs/another HTML editor
 * would otherwise collapse the list into paragraphs (and leak the bullet glyph as
 * literal text). Emitting real nested `<ul>`/`<ol>` keeps the structure and the
 * ordered-vs-unordered-vs-checklist distinction, with NO marker-glyph text.
 *
 * @param items - list items in document order, each carrying its depth
 * @returns a container element whose children are the top-level list element(s)
 */
export const buildSemanticListHtml = (items: SemanticListItem[]): HTMLElement => {
  const container = document.createElement('div');

  type Level = { style: ListItemStyle; listEl: HTMLElement; lastItem: HTMLElement | null };
  const stack: Level[] = [];

  const makeListElement = (style: ListItemStyle): HTMLElement =>
    document.createElement(style === 'ordered' ? 'ol' : 'ul');

  const buildItemElement = (item: SemanticListItem): HTMLElement => {
    const li = document.createElement('li');

    if (item.style === 'checklist') {
      const checkbox = document.createElement('input');

      checkbox.type = 'checkbox';
      checkbox.checked = Boolean(item.checked);

      // innerHTML writes the attribute, not the property; a paste reads it.
      if (item.checked === true) {
        checkbox.setAttribute('checked', '');
      }

      const text = document.createElement('span');

      text.innerHTML = item.text;

      // Implicit labelling (wrapping <label>) rather than id + for/aria-labelledby:
      // this markup is pasted into a FOREIGN document where our ids can collide with
      // the host's, and id-stripping sanitizers are common — both break an id-based
      // pairing silently, while the nesting survives as long as the <label> does.
      const label = document.createElement('label');

      label.appendChild(checkbox);
      label.appendChild(text);
      li.appendChild(label);
    } else {
      li.innerHTML = item.text;
    }

    return li;
  };

  // Return the open list level for `depth`, opening (and anchoring) a fresh
  // list element when none is open or the open one has a different style.
  const ensureLevel = (item: SemanticListItem, depth: number): Level => {
    const existing = stack[depth];

    if (existing !== undefined && existing.style === item.style) {
      return existing;
    }

    const listEl = makeListElement(item.style);

    if (item.style === 'ordered' && item.start !== undefined && item.start !== 1) {
      listEl.setAttribute('start', String(item.start));
    }

    if (depth === 0) {
      container.appendChild(listEl);
    } else {
      const parent = stack[depth - 1];
      const anchor = parent.lastItem ?? parent.listEl.appendChild(document.createElement('li'));

      parent.lastItem = anchor;
      anchor.appendChild(listEl);
    }

    const level: Level = { style: item.style, listEl, lastItem: null };

    stack[depth] = level;
    stack.length = depth + 1;

    return level;
  };

  // A run copied from inside a list starts below depth 0.
  const base = Math.min(...items.map((item) => Math.max(0, item.depth ?? 0)));

  for (const item of items) {
    // Clamp so an item can be at most one level deeper than the deepest open
    // list — a jump from depth 0 to 2 would otherwise leave an orphan level.
    const depth = Math.min(Math.max(0, (item.depth ?? 0) - base), stack.length);

    // Close any levels deeper than this item's depth.
    while (stack.length > depth + 1) {
      stack.pop();
    }

    const level = ensureLevel(item, depth);
    const li = buildItemElement(item);

    level.listEl.appendChild(li);
    level.lastItem = li;
  }

  return container;
};

/**
 * Create the marker element (bullet or number) for a list item.
 *
 * @param style - The list item style
 * @param depth - The nesting depth
 * @returns The marker element
 */
export const createMarker = (style: ListItemStyle, depth: number): HTMLElement => {
  const marker = document.createElement('span');
  marker.className = 'shrink-0 select-none';
  marker.setAttribute('aria-hidden', 'true');
  marker.contentEditable = 'false';

  if (style === 'ordered') {
    // Placeholder marker - will be updated by OrderedMarkerManager
    marker.textContent = '1.';
    // flex-end, not text-end: an overflowing flex item hangs out to the start side,
    // while overflowing text would push into the item's text.
    marker.className = twMerge(marker.className, 'flex justify-end whitespace-nowrap');
    // The number inherits the item's font size, so its gutter is expressed in
    // the same em: 0.6875em is the historical 11px at a 16px item.
    marker.style.paddingInlineEnd = '0.6875em';
    // 1.875em = 30px at a 16px item: the text starts there for every number, as in Notion.
    marker.style.width = '1.875em';
    marker.style.boxSizing = 'border-box';
  } else {
    const bulletChar = getBulletCharacter(depth);

    marker.textContent = bulletChar;
    /**
     * Every metric here is em-relative on purpose. The item's font size is
     * host-settable (`config.style.fontSize.list.item`, the tool's `itemSize`,
     * or any ambient size the editor inherits), and an absolute glyph beside
     * host-scaled text only lines up at the one size it was tuned for — the
     * 24px bullet sat 6px above the centre of its own text line at 1.5x.
     *
     * `1.5em` is the historical 24px glyph at a 16px item; the box metrics are
     * then the historical pixels over that 24px (`w-[1em]` = 24px wide), and
     * `line-height: 1` makes the marker's line box exactly 1.5em of the ITEM
     * font — the same box `leading-[1.5]` gives the content cell.
     */
    // 1.25em of the 1.5em glyph: the text starts 30px in at a 16px item, as in Notion.
    marker.className = twMerge(marker.className, 'w-[1.25em] text-center flex justify-center');
    marker.style.paddingInlineStart = 'calc(1em / 24)';
    marker.style.paddingInlineEnd = 'calc(13em / 24)';
    marker.style.fontSize = '1.5em';
    marker.style.fontFamily = 'Arial';
    marker.style.lineHeight = '1';
  }

  return marker;
};

/**
 * Get the bullet character based on nesting depth.
 *
 * @param depth - The nesting depth
 * @returns The bullet character
 */
export const getBulletCharacter = (depth: number): string => {
  const bullets = ['•', '◦', '▪'];
  return bullets[depth % bullets.length];
};
