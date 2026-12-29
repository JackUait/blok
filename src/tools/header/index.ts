import { oncePerTask } from '../../components/utils/once-per-task';
import { describeHeader } from '../../shared/tool-descriptions/header';
import { headerSanitize } from '../../shared/tool-descriptions/sanitize/blocks';
/**
 * Header Tool for the Blok Editor
 * Provides Headings Blocks (H1-H6)
 *
 * Based on @editorjs/header by CodeX
 * @license MIT
 */
import type {
  API,
  BlockAPI,
  BlockTool,
  BlockToolConstructorOptions,
  BlockToolData,
  PasteEvent,
  ToolboxConfig,
  ConversionConfig,
  SanitizerConfig,
  PasteConfig,
} from '../../../types';
import type { MenuConfig } from '../../../types/tools/menu-config';
import { DATA_ATTR } from '../../components/constants';
import { IconH120, IconH220, IconH320, IconH420, IconH520, IconH620, IconToggleH120, IconToggleH220, IconToggleH320, IconToggleH420, IconToggleH520, IconToggleH620 } from '../../components/icons';
import { findOwn } from '../../components/utils/own-element';
import { getPlaceholderClasses, setupPlaceholder } from '../../components/utils/placeholder';
import { twMerge } from '../../components/utils/tw';
import { stripFakeBackgroundElements } from '../../components/utils/html';
import { HEADER_BASE_CLASSES, HEADER_LEVEL_CLASSES, HEADER_READ_ONLY_TOGGLE_CLASS, HEADER_TOGGLEABLE_INDENT_CLASS } from '../../shared/tool-classes/header';
import { TOGGLE_CHILDREN_CLASSES } from '../../shared/tool-classes/toggle';
import { applyBlockColor, buildBlockColorTunes, type BlockColorData } from '../../components/shared/block-color';
import { PASTE_FILL_ATTR, readPasteFill } from '../../components/modules/paste/paste-fill';
import { normalizeHeadingAnchor } from '../../shared/heading-anchor';
import { BODY_PLACEHOLDER_STYLES, TOGGLE_ATTR } from '../toggle/constants';
import { buildArrow } from '../toggle/dom-builder';
import { isTitleToggleClick, updateArrowState, updateBodyPlaceholderVisibility, updateChildrenVisibility, updateToggleEmptyState } from '../toggle/toggle-lifecycle';
import { handleHeaderToggleEnter, handleHeaderToggleBackspace } from './header-toggle-keyboard';
import { renderHeadingPreview, renderToggleHeadingPreview } from './preview';
import { overrideStatic } from '../../components/utils/override-static';

/**
 * Toggle-heading icon per level. Keyed 1-6 so toggle headings stay one-to-one
 * with the plain heading levels (H1-H6) everywhere they are offered.
 */
const TOGGLE_HEADING_ICONS: Record<number, string> = {
  1: IconToggleH120,
  2: IconToggleH220,
  3: IconToggleH320,
  4: IconToggleH420,
  5: IconToggleH520,
  6: IconToggleH620,
};

/**
 * Tool's input and output data format
 */
export interface HeaderData extends BlockToolData, BlockColorData {
  /** Header's content */
  text: string;
  /** Header's level from 1 to 6 */
  level: number;
  /** Whether this header has toggle (collapse/expand) behavior */
  isToggleable?: boolean;
  /**
   * Anchor id for in-document links (`<a href="#...">`), rendered as the heading
   * element's `id`. Captured from the `id` of a pasted heading — that is how
   * Google Docs and exported HTML address their own sections — and preserved on
   * save so those links keep resolving. Takes precedence over an id derived by
   * the `anchorIds` config.
   */
  anchor?: string;
}

/** Deeper levels stay out of the plain insert menu; a search still finds them. */
const LAST_LISTED_LEVEL = 4;

/**
 * Keys whose change setData cannot apply in place.
 */
const RENDER_SHAPING_KEYS = ['level', 'isToggleable', 'textColor', 'backgroundColor'] as const;

/**
 * Level-specific overrides for customization
 */
export interface HeaderLevelConfig {
  /** Custom HTML tag to use (e.g., 'div', 'p', 'span') */
  tag?: string;
  /** Custom display name for this level */
  name?: string;
  /** Custom font size (e.g., '3em', '24px') */
  size?: string;
  /** Custom margin top (e.g., '20px', '1rem') */
  marginTop?: string;
  /** Custom margin bottom (e.g., '10px', '0.5rem') */
  marginBottom?: string;
}

/**
 * Tool's config from Editor
 */
export interface HeaderConfig {
  /** Block's placeholder */
  placeholder?: string;
  /** Heading levels */
  levels?: number[];
  /** Default level */
  defaultLevel?: number;
  /** Level-specific overrides keyed by level number (1-6) */
  levelOverrides?: Record<number, HeaderLevelConfig>;
  /** Custom shortcuts per level. If undefined, uses default markdown (#, ##, etc). If empty {}, disables all shortcuts. */
  shortcuts?: Record<number, string>;
  /**
   * Opt-in text-derived anchor ids on rendered heading elements (default: off).
   *
   * - `true` — use the built-in slugifier: strips zero-width characters and
   *   punctuation (Unicode letters and digits survive, case is PRESERVED) and
   *   collapses whitespace runs into single hyphens
   *   (e.g. «Обучайте команду» → id "Обучайте-команду").
   * - a function `(text, blockId) => string` — consumer-provided id generator
   *   receiving the heading's plain text and the block id; return an empty
   *   string to skip setting an id.
   *
   * The id is re-derived when the heading text changes and survives level
   * changes and re-renders. Toggle headings get ids through the same path.
   *
   * NOTE: cross-block duplicate deduplication is explicitly OUT of scope —
   * two headings with identical text produce identical ids. Consumers that
   * need uniqueness must dedup themselves.
   */
  anchorIds?: boolean | ((text: string, blockId: string) => string);
}

/**
 * Built-in anchor-id slugifier used when `anchorIds: true`.
 *
 * Rules: strip zero-width characters, treat punctuation as a word separator
 * while KEEPING Unicode letters and digits (Cyrillic survives; "а/б" becomes
 * "а-б", not "аб"), preserve letter case, trim, and collapse whitespace runs
 * into a single hyphen. Returns an empty string when nothing survives (caller
 * then sets no id).
 *
 * @param text - the heading's plain text content
 * @returns the derived anchor id, or an empty string
 */
export function slugifyHeadingText(text: string): string {
  return text
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim()
    .replace(/\s+/g, '-');
}

/**
 * Heading level information
 */
interface Level {
  /** Level number */
  number: number;
  /** HTML tag corresponding with level number */
  tag: string;
  /** Translation key for this level (e.g., 'tools.header.heading1') */
  nameKey: string;
  /** Display name for this level (user override or fallback) */
  name: string;
  /** Icon */
  icon: string;
  /** Tailwind classes for styling */
  styles: string;
  /** Inline styles for custom overrides */
  inlineStyles: Partial<CSSStyleDeclaration>;
}

/**
 * Base styles for all header levels. A function, not a static or a module
 * constant: a top-level `.join()` is a call that consumer bundlers keep.
 * Static presentational classes live in `src/shared/tool-classes/header.ts`
 * so the view emitter stamps the exact same set (padding routes through the
 * public --blok-block-padding-* tokens there). `outline-hidden` stays here: it
 * suppresses the focus ring on a contenteditable host and has no static
 * counterpart.
 */
const baseStyles = (): string => `${HEADER_BASE_CLASSES.join(' ')} outline-hidden`;

/**
 * Default level configurations using Tailwind CSS classes. A function for the
 * same reason as {@link baseStyles}.
 */
const defaultLevels = (): Array<{
  number: number;
  tag: string;
  nameKey: string;
  name: string;
  icon: string;
  styles: string;
}> => [
  { number: 1, tag: 'H1', nameKey: 'tools.header.heading1', name: `Heading ${1}`, icon: IconH120, styles: HEADER_LEVEL_CLASSES[1].join(' ') },
  { number: 2, tag: 'H2', nameKey: 'tools.header.heading2', name: `Heading ${2}`, icon: IconH220, styles: HEADER_LEVEL_CLASSES[2].join(' ') },
  { number: 3, tag: 'H3', nameKey: 'tools.header.heading3', name: `Heading ${3}`, icon: IconH320, styles: HEADER_LEVEL_CLASSES[3].join(' ') },
  { number: 4, tag: 'H4', nameKey: 'tools.header.heading4', name: `Heading ${4}`, icon: IconH420, styles: HEADER_LEVEL_CLASSES[4].join(' ') },
  { number: 5, tag: 'H5', nameKey: 'tools.header.heading5', name: `Heading ${5}`, icon: IconH520, styles: HEADER_LEVEL_CLASSES[5].join(' ') },
  { number: 6, tag: 'H6', nameKey: 'tools.header.heading6', name: `Heading ${6}`, icon: IconH620, styles: HEADER_LEVEL_CLASSES[6].join(' ') },
];

/**
 * Header block for the Blok Editor.
 *
 * @author CodeX (team@ifmo.su)
 * @copyright CodeX 2018
 * @license MIT
 * @version 2.0.0
 */
export class Header implements BlockTool {
  public static get 'blok.runtimePartsOwner'(): string {
    return 'header';
  }

  public static get describe(): typeof describeHeader {
    return describeHeader;
  }

  public static set describe(value: typeof describeHeader) {
    overrideStatic(this, 'describe', value);
  }

  /**
   * Editor API
   */
  private api: API;

  /**
   * Read-only mode flag
   */
  private readOnly: boolean;

  /**
   * Cleanup function for the placeholder, returned by setupPlaceholder().
   * Stored so we can tear down the placeholder when entering read-only mode.
   */
  private placeholderCleanup: (() => void) | null = null;

  /**
   * Tool's settings passed from Editor
   */
  private _settings: HeaderConfig;

  /**
   * Block's data
   */
  private _data: HeaderData;

  /**
   * Main Block wrapper
   */
  private _element: HTMLHeadingElement;

  /**
   * Arrow element for toggle heading
   */
  private _arrowElement: HTMLElement | null = null;

  /**
   * Wrapper div containing the arrow + heading element for toggle headings.
   * The arrow lives here (not inside the heading) to avoid Blink's behavior
   * of clearing the selection when a SPAN child is present in a contenteditable.
   */
  private _wrapper: HTMLElement | null = null;

  /**
   * The inner row div that wraps only the arrow and heading element.
   * This is the `position: relative` context for the arrow so that `top: 50%`
   * resolves against the heading height only — not the full wrapper height
   * that includes the [data-blok-toggle-children] container.
   */
  private _headerRow: HTMLElement | null = null;

  /**
   * Container element for child blocks when the heading is toggleable.
   * Mirrors the [data-blok-toggle-children] container used by the toggle list
   * tool so that BlockHierarchy can place child blocks inside it.
   */
  private _childContainerElement: HTMLElement | null = null;

  /**
   * Body placeholder element shown when toggle is open and has no children.
   */
  private _bodyPlaceholderElement: HTMLElement | null = null;

  /**
   * Whether the toggle is currently open (expanded)
   */
  private _isOpen: boolean;

  private unsubscribeOpen: (() => void) | null = null;

  /**
   * Block ID from the editor
   */
  private blockId?: string;

  /**
   * Block instance — used to dispatch a change after a color edit.
   */
  private block?: BlockAPI;

  /**
   * Render plugin's main Element and fill it with saved data
   *
   * @param options - constructor options
   * @param options.data - previously saved data
   * @param options.config - user config for Tool
   * @param options.api - Editor API
   * @param options.readOnly - read only mode flag
   * @param options.block - block instance
   */
  constructor({ data, config, api, readOnly, block }: BlockToolConstructorOptions<HeaderData, HeaderConfig>) {
    this.api = api;
    this.readOnly = readOnly;
    this._settings = config || {};
    this._data = this.normalizeData(data);

    if (block) {
      this.blockId = block.id;
      this.block = block;
    }

    // Before getTag(): it stamps the open state on the heading.
    this._isOpen = this.readPersonalOpen();
    this._element = this.getTag();

    this.applyAnchorId();

    if (!readOnly && this._data.isToggleable) {
      this.api.events.on('block changed', this.handleBlockChanged);
    }
  }

  /**
   * Styles
   * @deprecated Use data-blok-tool attribute instead (DATA_ATTR.tool)
   */
  private get _CSS(): { block: string; wrapper: string } {
    return {
      block: this.api.styles.block,
      wrapper: '',
    };
  }

  /**
   * Check if data is valid HeaderData
   *
   * @param data - data to check
   * @returns true if data is HeaderData
   */
  private isHeaderData(data: unknown): data is HeaderData {
    return typeof data === 'object' && data !== null && 'text' in data;
  }

  /**
   * Normalize input data
   *
   * @param data - saved data to process
   * @returns normalized HeaderData
   */
  private normalizeData(data: HeaderData | Record<string, never>): HeaderData {
    if (!this.isHeaderData(data)) {
      return { text: '', level: this.defaultLevel.number };
    }

    const parsedLevel = parseInt(String(data.level));
    const isValidLevel = data.level !== undefined && !isNaN(parsedLevel);

    const normalized: HeaderData = {
      text: data.text || '',
      level: isValidLevel ? this.nearestAllowedLevel(parsedLevel) : this.defaultLevel.number,
    };

    if (data.isToggleable === true) {
      normalized.isToggleable = true;
    }

    if (typeof data.textColor === 'string') {
      normalized.textColor = data.textColor;
    }

    if (typeof data.backgroundColor === 'string') {
      normalized.backgroundColor = data.backgroundColor;
    }

    const anchor = normalizeHeadingAnchor(data.anchor);

    if (anchor !== undefined) {
      normalized.anchor = anchor;
    }

    /**
     * Sanitize text to remove any previously saved arrow HTML (backwards compatibility)
     */
    if (normalized.text) {
      const temp = document.createElement('div');

      temp.innerHTML = normalized.text;

      const arrowEl = temp.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`);

      if (arrowEl) {
        arrowEl.remove();
        normalized.text = temp.innerHTML;
      }
    }

    return normalized;
  }

  /**
   * Return Tool's view.
   * For toggle headings, returns a wrapper div that contains the arrow and the heading.
   * The arrow is a sibling of the heading (not inside it), which is required to avoid
   * Blink's behavior of clearing the selection when a SPAN is present in a contenteditable.
   *
   * @returns HTMLElement (wrapper div for toggle headings, heading element otherwise)
   */
  public render(): HTMLElement {
    if (this._data.isToggleable) {
      this._wrapper = this.buildWrapper();
      this.followPersonalOpen();

      return this._wrapper;
    }
    return this._element;
  }

  /**
   * Called after the block is rendered in the DOM.
   * Hides children if the toggle heading is collapsed.
   */
  public rendered(): void {
    if (this._data.isToggleable) {
      // Runs after insert, so isCreatedHere is known; still before paint.
      if (
        this.blockId !== undefined
        && this.api.viewState.get(this.blockId, 'open') === undefined
        && this.api.viewState.isCreatedHere(this.blockId)
      ) {
        this.setOpenState(true);
      }

      this.updateChildrenVisibility();
      this.updateBodyPlaceholderVisibility();
    }
  }

  /**
   * Called by the editor each time the block content is updated (e.g. after
   * user edits reach the mutation observer). Keeps the text-derived anchor id
   * in sync with the current heading text.
   */
  public updated(): void {
    this.applyAnchorId();
  }

  /**
   * Derive and apply the anchor id onto the heading element, per the
   * `anchorIds` config option. No-op when the option is absent/false.
   * An empty derived id removes the attribute. The id is only written when it
   * actually changed, so repeated calls (e.g. from the `updated` lifecycle)
   * never produce spurious DOM mutations.
   */
  private applyAnchorId(): void {
    if (!this._element) {
      return;
    }

    /**
     * A stored anchor is what existing in-document links already point at, so it
     * wins over anything derived from the current text — renaming a heading must
     * not break the links into it.
     */
    if (this._data.anchor !== undefined) {
      if (this._element.id !== this._data.anchor) {
        this._element.id = this._data.anchor;
      }

      return;
    }

    const anchorIds = this._settings.anchorIds;

    if (!anchorIds) {
      return;
    }

    const text = this._element.textContent ?? '';
    const id = typeof anchorIds === 'function'
      ? anchorIds(text, this.blockId ?? '')
      : slugifyHeadingText(text);

    if (id === '') {
      this._element.removeAttribute('id');
    } else if (this._element.id !== id) {
      this._element.id = id;
    }
  }

  /**
   * Called when the block is removed. Cleans up event listeners.
   */
  public removed(): void {
    this.api.events.off('block changed', this.handleBlockChanged);
    this.refreshBodyState.cancel();
    this._element.removeEventListener('keydown', this.handleKeyDown);
    this.stopFollowingPersonalOpen();
  }

  public destroy(): void {
    this.stopFollowingPersonalOpen();
  }

  /**
   * Toggle read-only mode in-place without re-rendering the DOM element.
   * Manages contentEditable, keydown listener (for toggle headings),
   * placeholder setup/teardown, and body placeholder click handler.
   *
   * @param state - true to enter read-only mode, false to exit
   */
  public setReadOnly(state: boolean): void {
    if (!this._element) {
      return;
    }

    const wasReadOnly = this.readOnly;

    this.readOnly = state;
    this._element.classList.toggle(HEADER_READ_ONLY_TOGGLE_CLASS, state && this._data.isToggleable === true);

    if (state) {
      this._element.contentEditable = 'false';

      if (this._data.isToggleable) {
        this._element.removeEventListener('keydown', this.handleKeyDown);
      }

      this._bodyPlaceholderElement?.removeEventListener('click', this.handleBodyPlaceholderClick);

      if (!wasReadOnly) {
        this.api.events.off('block changed', this.handleBlockChanged);
        this.refreshBodyState.cancel();
      }

      if (this.placeholderCleanup) {
        this.placeholderCleanup();
        this.placeholderCleanup = null;
      }
    } else {
      this._element.contentEditable = 'true';

      if (this._data.isToggleable) {
        this._element.addEventListener('keydown', this.handleKeyDown);
      }

      // A stable handler ref makes a repeated add a DOM no-op.
      this._bodyPlaceholderElement?.addEventListener('click', this.handleBodyPlaceholderClick);

      if (wasReadOnly && this._data.isToggleable) {
        this.api.events.on('block changed', this.handleBlockChanged);
      }

      const translatedName = this.api.i18n.t(this.currentLevel.nameKey);
      const placeholderText = this.resolvePlaceholderText(translatedName);

      this.placeholderCleanup?.();
      this.placeholderCleanup = setupPlaceholder(this._element, placeholderText);
    }

    if (this._data.isToggleable) {
      this.updateBodyPlaceholderVisibility();
    }
  }

  /**
   * Expand the toggle heading (no-op if not toggleable or already expanded).
   * Can be called externally via block.call('expand').
   */
  public expand(): void {
    if (!this._data.isToggleable || this._isOpen) {
      return;
    }

    this.setOpenState(true);
  }

  /**
   * Collapse the toggle heading (no-op if not toggleable or already collapsed).
   * Can be called externally via block.call('collapse').
   */
  public collapse(): void {
    if (!this._data.isToggleable || !this._isOpen) {
      return;
    }

    this.setOpenState(false);
  }

  /**
   * Returns header block tunes config. Levels are not here: Turn into changes them.
   *
   * @returns MenuConfig array
   */
  public renderSettings(): MenuConfig {
    return buildBlockColorTunes({
      data: this._data,
      i18n: this.api.i18n,
      onPick: (field, value): void => this.setBlockColor(field, value),
    });
  }

  /**
   * Persist a block-level color pick (text or background) and re-paint the
   * heading. Mirrors the toggle open-state sync: mutate _data, update the live
   * element, and dispatch a change so the new color reaches Yjs (save() reads
   * the color back off _data).
   *
   * @param field - 'textColor' or 'backgroundColor'
   * @param value - preset name, or undefined to clear the field
   */
  private setBlockColor(field: keyof BlockColorData, value: string | undefined): void {
    if (value === undefined) {
      this._data[field] = undefined;
    } else {
      this._data[field] = value;
    }

    applyBlockColor(this._element, this._data);
    this.block?.dispatchChange();
  }

  /**
   * Method that specified how to merge two Text blocks.
   * Called by Editor by backspace at the beginning of the Block
   *
   * @param data - saved data to merge with current block
   */
  public merge(data: HeaderData): void {
    /**
     * Strip any arrow HTML from incoming data to prevent injection of toggle markup
     * (backwards compatibility: old saved data may have had the arrow inside the text).
     */
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = data.text;
    const arrowInData = tempDiv.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`);

    if (arrowInData) {
      arrowInData.remove();
    }

    this._element.insertAdjacentHTML('beforeend', tempDiv.innerHTML);
  }

  /**
   * Validate Text block data:
   * - check that text is a string
   *
   * @param blockData - data received after saving
   * @returns false if saved data is not correct, otherwise true
   */
  public validate(blockData: HeaderData): boolean {
    return typeof blockData.text === 'string';
  }

  /**
   * Update tool data in-place without full DOM re-render.
   * Called by DataPersistenceManager during undo/redo to apply Yjs state
   * without destroying and recreating the DOM.
   *
   * @param newData - The new data from Yjs
   * @returns true if the update was applied in-place
   */
  public setData(newData: HeaderData): boolean {
    const next = this.normalizeData(newData);

    // The tag, colours, arrow and child slot are built only by render().
    if (RENDER_SHAPING_KEYS.some(key => next[key] !== this._data[key])) {
      this.showChildrenWhenUntoggled(next);

      return false;
    }

    this._data = next;

    if (typeof newData.text === 'string') {
      this._element.innerHTML = newData.text;
    }

    this.applyAnchorId();

    return true;
  }

  /**
   * A plain heading has no arrow to open, so children its collapse hid must
   * show. Runs before the re-render, while the old holder still tells whether
   * the heading itself is hidden (then its children stay hidden too).
   * @param next - the data the heading is about to render
   */
  private showChildrenWhenUntoggled(next: HeaderData): void {
    if (this._data.isToggleable !== true || next.isToggleable === true || this.blockId === undefined) {
      return;
    }

    if (this.block?.holder?.closest('.hidden') === null) {
      updateChildrenVisibility(this.api, this.blockId, true);
    }
  }

  /**
   * Extract Tool's data from the view.
   * Reads directly from this._element (the heading) which never contains the arrow —
   * the arrow lives in the wrapper div (sibling), so no cloning/stripping is needed.
   *
   * @returns saved data
   */
  public save(_toolsContent: HTMLElement): HeaderData {
    const data: HeaderData = {
      text: stripFakeBackgroundElements(this._element.innerHTML),
      level: this.currentLevel.number,
    };

    if (this._data.isToggleable === true) {
      data.isToggleable = true;
    }

    if (this._data.textColor) {
      data.textColor = this._data.textColor;
    }

    if (this._data.backgroundColor) {
      data.backgroundColor = this._data.backgroundColor;
    }

    if (this._data.anchor !== undefined) {
      data.anchor = this._data.anchor;
    }

    return data;
  }

  /**
   * Allow Header to be converted to/from other blocks
   */
  public static get conversionConfig(): ConversionConfig {
    return {
      export: 'text', // use 'text' property for other blocks
      import: 'text', // fill 'text' property from other block's export string
    };
  }

  public static get richTextFields(): string[] {
    return ['text'];
  }

  /** A toggle heading is deleted with everything inside it; a plain heading lifts its children, except in a column. */
  public static get deletesChildrenWhen(): Record<string, unknown> {
    return { isToggleable: true };
  }

  /**
   * Sanitizer Rules
   */
  public static get sanitize(): SanitizerConfig {
    return headerSanitize();
  }

  /**
   * Returns true to notify core that read-only is supported
   *
   * @returns true
   */
  public static get isReadOnlySupported(): boolean {
    return true;
  }

  /**
   * Get current Tool's data.
   * The heading element never contains the arrow (it lives in the wrapper sibling),
   * so innerHTML can be read directly without any stripping.
   *
   * @returns Current data
   */
  public get data(): HeaderData {
    this._data.text = this._element.innerHTML;
    this._data.level = this.currentLevel.number;

    return this._data;
  }

  /**
   * Store data in plugin:
   * - at the this._data property
   * - at the HTML
   *
   * @param data - data to set
   */
  public set data(data: HeaderData) {
    this._data = this.normalizeData(data);

    /**
     * If level is set and block in DOM
     * then replace it to a new block
     */
    if (data.level !== undefined && this._element.parentNode) {
      /**
       * Remove the existing keydown listener before replacing the element.
       * removeEventListener is a no-op if the listener was never added.
       */
      this._element.removeEventListener('keydown', this.handleKeyDown);

      /**
       * Create a new tag
       */
      const newHeader = this.getTag();

      /**
       * Save Block's content
       */
      newHeader.innerHTML = this._element.innerHTML;

      /**
       * Replace blocks
       */
      this._element.parentNode.replaceChild(newHeader, this._element);

      /**
       * Save new block to private variable
       */
      this._element = newHeader;
    }

    /**
     * If data.text was passed then update block's content
     */
    if (data.text !== undefined) {
      this._element.innerHTML = this._data.text || '';
    }

    /**
     * Update toggle state: manage the wrapper div that holds the arrow as a sibling
     * of the heading element (keeping arrow outside the contenteditable h2).
     */
    if (this._data.isToggleable) {
      if (!this._wrapper) {
        this._isOpen = this.readPersonalOpen();
      }

      this._element.setAttribute(TOGGLE_ATTR.toggleOpen, String(this._isOpen));
      this._element.className = twMerge(baseStyles(), this.currentLevel.styles, getPlaceholderClasses('always'), HEADER_TOGGLEABLE_INDENT_CLASS);

      if (!this._wrapper) {
        /**
         * Toggle was just enabled: wrap the heading in a new wrapper div and
         * prepend the arrow to the wrapper (not to the heading).
         */
        this.createToggleWrapper();
        this.followPersonalOpen();
      } else if (!findOwn(this._wrapper, `[${TOGGLE_ATTR.toggleArrow}]`)) {
        /**
         * Wrapper exists but arrow was removed (e.g. after innerHTML reset) — re-add it.
         */
        const arrow = this.buildArrow();
        this._arrowElement = arrow;
        (this._headerRow ?? this._wrapper).prepend(arrow);
      }
    } else {
      this._element.removeAttribute(TOGGLE_ATTR.toggleOpen);
      this._element.className = twMerge(baseStyles(), this.currentLevel.styles, getPlaceholderClasses('always'));
      this._arrowElement = null;

      if (this._wrapper) {
        /**
         * Toggle was just disabled: remove the wrapper and put the heading directly
         * in the wrapper's parent.
         */
        this._wrapper.parentNode?.replaceChild(this._element, this._wrapper);
        this._wrapper = null;
        this._headerRow = null;
      }
    }

    // The className writes above drop it.
    this._element.classList.toggle(HEADER_READ_ONLY_TOGGLE_CLASS, this.readOnly && this._data.isToggleable === true);

    /**
     * Re-derive the anchor id: the element may have just been rebuilt (level
     * change) or its text replaced.
     */
    this.applyAnchorId();
  }

  /**
   * Resolve the placeholder text for the heading element.
   * Returns the settings placeholder (translated) if set, otherwise falls back
   * to the translated level name when a translation exists, or the bare level name.
   *
   * @param translatedName - The already-translated level name key value
   * @returns The resolved placeholder string
   */
  private resolvePlaceholderText(translatedName: string): string {
    if (this._settings.placeholder) {
      return this.api.i18n.t(this._settings.placeholder);
    }

    if (translatedName !== this.currentLevel.nameKey) {
      return translatedName;
    }

    return this.currentLevel.name;
  }

  /**
   * Get tag for target level
   * By default returns second-leveled header
   *
   * @returns HTMLHeadingElement
   */
  private getTag(): HTMLHeadingElement {
    /**
     * Create element for current Block's level
     */
    const tag = document.createElement(this.currentLevel.tag) as HTMLHeadingElement;

    /**
     * Add text to block
     */
    tag.innerHTML = this._data.text || '';

    /**
     * Add styles class using twMerge to combine base and level-specific styles.
     * When isToggleable, add start padding to leave room for the arrow (which lives
     * in the wrapper div as a sibling, not inside this element).
     */
    tag.className = twMerge(baseStyles(), this.currentLevel.styles, getPlaceholderClasses('always'), this._data.isToggleable ? HEADER_TOGGLEABLE_INDENT_CLASS : '');

    /**
     * Apply inline styles for custom overrides (dynamic values from config)
     */
    const { inlineStyles } = this.currentLevel;

    if (inlineStyles) {
      Object.assign(tag.style, inlineStyles);
    }

    /**
     * Set data attribute for tool identification
     */
    tag.setAttribute(DATA_ATTR.tool, 'header');

    /**
     * Stamp the heading level as its own attribute (independent of the tag
     * name) so the CSS in src/styles/heading.css can key per-level rules on
     * level rather than tag — a level remapped to a custom tag via
     * levelOverrides[n].tag would otherwise match no per-level rule.
     */
    tag.setAttribute(DATA_ATTR.headingLevel, String(this.currentLevel.number));

    /**
     * Make tag editable
     */
    tag.contentEditable = this.readOnly ? 'false' : 'true';

    /**
     * Set toggle attribute on the heading element itself (not on the wrapper).
     * The wrapper is managed separately in render() / set data().
     */
    if (this._data.isToggleable) {
      tag.setAttribute(TOGGLE_ATTR.toggleOpen, String(this._isOpen));
    }

    const translatedName = this.api.i18n.t(this.currentLevel.nameKey);
    const placeholderText = this.resolvePlaceholderText(translatedName);

    /**
     * Only wire up the placeholder when editable. In read-only mode the heading
     * must not display a placeholder (matching the paragraph tool and Notion),
     * so we leave data-placeholder unset — the empty:before content then resolves
     * to an empty string and nothing is rendered.
     */
    if (!this.readOnly) {
      this.placeholderCleanup = setupPlaceholder(tag, placeholderText);
    }

    if (!this.readOnly && this._data.isToggleable) {
      tag.addEventListener('keydown', this.handleKeyDown);
    }

    tag.addEventListener('click', this.handleTitleClick);
    tag.classList.toggle(HEADER_READ_ONLY_TOGGLE_CLASS, this.readOnly && this._data.isToggleable === true);

    /**
     * Apply Notion-style block-level text/background color (stored as preset
     * names in data, rendered via CSS vars). Runs on every getTag() so a level
     * change (which rebuilds the element) re-applies the current color.
     */
    applyBlockColor(tag, this._data);

    return tag;
  }

  /**
   * Build the arrow element for toggle heading.
   *
   * The arrow is absolutely positioned within the header row, sitting in the area
   * on the inline-start side of the heading text (which has HEADER_TOGGLEABLE_INDENT_CLASS padding). This keeps the arrow
   * completely outside the heading's contenteditable scope, allowing Chrome to
   * place a cursor and insert text without interference.
   *
   * The pill keeps the shared fixed 24px square (h-6 w-6 from ARROW_STYLES) so its
   * height is identical at every heading level. To sit on the FIRST line of a
   * (possibly multi-line) heading its CENTER is anchored there, not its box sized
   * to it: top-[calc(var(--blok-block-padding-top,7px)+0.65em)] = the heading's
   * top padding (the same token baseStyles() uses, 7px default) plus half a
   * line (the heading's rendered line-height is 1.3, set via the
   * --blok-heading-line-height token in src/styles/heading.css, not a Tailwind
   * class on this element), and -translate-y-1/2 pulls the fixed pill up so its own
   * center lands on that point. The `em` must resolve against the heading font-size
   * — which the arrow (a sibling of the heading, not a child) does not inherit — so
   * we copy the level's text-size class onto it; this keeps alignment correct at
   * every level. mt-0 drops the toggle-list vertical offset baked into ARROW_STYLES.
   * Using top-1/2 would instead center the arrow across the whole (multi-line) heading.
   *
   * @returns The arrow element
   */
  private buildArrow(): HTMLElement {
    const textSizeClass = this.currentLevel.styles.match(/\btext-(?:xs|sm|base|lg|xl|\dxl)\b/)?.[0] ?? '';
    const arrow = buildArrow(this._isOpen, () => this.toggleOpen(), {}, {
      collapse: this.api.i18n.t('tools.toggle.ariaLabelCollapse'),
      expand: this.api.i18n.t('tools.toggle.ariaLabelExpand'),
    });

    arrow.className = twMerge(arrow.className, 'absolute start-0.5 top-[calc(var(--blok-block-padding-top,7px)_+_0.65em)] -translate-y-1/2 mt-0 ms-0', textSizeClass);

    return arrow;
  }

  /**
   * Build the wrapper div that contains the arrow and heading as siblings.
   * The wrapper has relative positioning so the absolutely-positioned arrow
   * is anchored to it. The heading occupies the full width with HEADER_TOGGLEABLE_INDENT_CLASS padding.
   *
   * @returns The wrapper element (with arrow and heading already appended)
   */
  private buildWrapper(): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.setAttribute(TOGGLE_ATTR.toggleEmpty, 'true');

    // Inner row: positioning context for the arrow (only heading height, not children).
    const headerRow = document.createElement('div');
    headerRow.className = 'relative group/toggle-row';
    this._headerRow = headerRow;

    const arrow = this.buildArrow();
    this._arrowElement = arrow;
    headerRow.appendChild(arrow);
    headerRow.appendChild(this._element);
    wrapper.appendChild(headerRow);

    const bodyPlaceholder = document.createElement('div');
    // ms-6.5 + px-1.5 = 32px lines the body up with the children container (ps-8).
    bodyPlaceholder.className = twMerge(BODY_PLACEHOLDER_STYLES, 'ms-6.5');
    bodyPlaceholder.setAttribute(TOGGLE_ATTR.toggleBodyPlaceholder, '');
    bodyPlaceholder.setAttribute(DATA_ATTR.chrome, '');
    // Class changes on the body placeholder (show/hide) must not trigger didMutated →
    // syncBlockDataToYjs, which would create a spurious Yjs undo entry when a child
    // block is inserted via Enter. The placeholder holds no user-editable content.
    bodyPlaceholder.setAttribute('data-blok-mutation-free', 'true');
    bodyPlaceholder.textContent = this.api.i18n.t('tools.toggle.bodyPlaceholder');
    if (!this.readOnly) {
      bodyPlaceholder.addEventListener('click', this.handleBodyPlaceholderClick);
    }
    this._bodyPlaceholderElement = bodyPlaceholder;
    wrapper.appendChild(bodyPlaceholder);

    const childContainer = document.createElement('div');
    childContainer.className = TOGGLE_CHILDREN_CLASSES.join(' ');
    childContainer.setAttribute(TOGGLE_ATTR.toggleChildren, '');
    childContainer.setAttribute(DATA_ATTR.nestedBlocks, '');
    // Block DOM mutations inside the children container from triggering the header tool's
    // didMutated → syncBlockDataToYjs path (same rationale as the toggle list tool).
    childContainer.setAttribute('data-blok-mutation-free', 'true');
    /**
     * Listen for typing inside child blocks so the empty-state attribute
     * (and the hollow arrow it drives) tracks what the user types in real time.
     */
    childContainer.addEventListener('input', this.handleChildContainerInput);
    this._childContainerElement = childContainer;
    wrapper.appendChild(childContainer);

    return wrapper;
  }

  private handleTitleClick = (event: MouseEvent): void => {
    if (this.readOnly && this._data.isToggleable === true && isTitleToggleClick(event)) {
      this.toggleOpen();
    }
  };

  private handleChildContainerInput = (): void => {
    updateToggleEmptyState(this._wrapper, this._childContainerElement);
  };

  /**
   * Wrap the heading element in a new wrapper div containing the toggle arrow,
   * replacing the heading's current position in the DOM.
   * Extracted to keep set data()'s nesting within the max-depth limit.
   */
  private createToggleWrapper(): void {
    const parent = this._element.parentNode;

    this._wrapper = document.createElement('div');
    this._wrapper.setAttribute(TOGGLE_ATTR.toggleEmpty, 'true');

    // Inner row: positioning context for the arrow (only heading height, not children).
    const headerRow = document.createElement('div');
    headerRow.className = 'relative';
    this._headerRow = headerRow;

    const arrow = this.buildArrow();
    this._arrowElement = arrow;
    headerRow.appendChild(arrow);

    // Replace the heading in the DOM with the new outer wrapper first (while
    // this._element is still attached), then move the heading into the inner row.
    if (parent) {
      parent.replaceChild(this._wrapper, this._element);
    }
    headerRow.appendChild(this._element);
    this._wrapper.appendChild(headerRow);
  }

  /**
   * Build the keyboard context for toggle-heading keyboard handlers.
   */
  private createKeyboardContext(): Parameters<typeof handleHeaderToggleEnter>[0] {
    return {
      api: this.api,
      blockId: this.blockId,
      getText: () => this._element.innerHTML,
      getContentElement: () => this._element,
      syncContentFromDOM: () => {
        this._data.text = this._element.innerHTML;
      },
      isOpen: this._isOpen,
      currentLevel: this.currentLevel.number,
    };
  }

  /**
   * Keydown handler attached to toggle heading elements.
   * Handles Enter (create child / split) and Backspace (remove toggle).
   */
  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void this.handleEnter();

      return;
    }

    if (event.key === 'Backspace') {
      void handleHeaderToggleBackspace(this.createKeyboardContext(), event);
    }
  };

  private async handleEnter(): Promise<void> {
    await handleHeaderToggleEnter(this.createKeyboardContext());
    this.updateChildrenVisibility();
    this.updateBodyPlaceholderVisibility();
  }

  /**
   * Toggle the open/closed state of the toggle heading.
   */
  private toggleOpen(): void {
    this.setOpenState(!this._isOpen);
  }

  private setOpenState(open: boolean): void {
    const changed = this._isOpen !== open;

    // Apply before storing: the store echoes the change to followPersonalOpen,
    // and applyOpen must then see nothing to do.
    this.applyOpen(open);

    // Personal, not document data: no dispatchChange, and allowed in read-only.
    if (changed && this.blockId !== undefined) {
      this.api.viewState.set(this.blockId, 'open', open);
    }
  }

  private applyOpen(open: boolean): void {
    if (this._isOpen === open) {
      return;
    }

    this._isOpen = open;

    if (this._arrowElement && this._element) {
      updateArrowState(this._arrowElement, this._element, this._isOpen, {
        collapse: this.api.i18n.t('tools.toggle.ariaLabelCollapse'),
        expand: this.api.i18n.t('tools.toggle.ariaLabelExpand'),
      });
    }

    this.updateChildrenVisibility();
    this.updateBodyPlaceholderVisibility();
  }

  private readPersonalOpen(): boolean {
    return this._data.isToggleable === true
      && this.blockId !== undefined
      && this.api.viewState.get(this.blockId, 'open') === true;
  }

  /**
   * Track the personal open state, set here or by another tab.
   */
  private followPersonalOpen(): void {
    this.stopFollowingPersonalOpen();

    if (this.blockId === undefined) {
      return;
    }

    this.unsubscribeOpen = this.api.viewState.onChange(this.blockId, 'open', (value) => this.applyOpen(value === true));
  }

  private stopFollowingPersonalOpen(): void {
    this.unsubscribeOpen?.();
    this.unsubscribeOpen = null;
  }

  /**
   * Show or hide child blocks based on the toggle's open state.
   */
  private updateChildrenVisibility(): void {
    if (this.blockId === undefined) {
      return;
    }

    updateChildrenVisibility(this.api, this.blockId, this._isOpen, this._childContainerElement, this._arrowElement);
  }

  /**
   * Show or hide the body placeholder based on open state and children count.
   */
  private updateBodyPlaceholderVisibility(): void {
    if (this.blockId === undefined) {
      return;
    }

    updateBodyPlaceholderVisibility(
      this._bodyPlaceholderElement,
      this.api,
      this.blockId,
      this._isOpen,
      this.readOnly
    );

    updateToggleEmptyState(this._wrapper, this._childContainerElement);
  }

  /**
   * Handle a click on the body placeholder: insert a new child paragraph and focus it.
   * Mirrors the toggle list's handleBodyPlaceholderClick.
   */
  private handleBodyPlaceholderClick = (): void => {
    if (this.blockId === undefined) {
      return;
    }

    const blockIndex = this.api.blocks.getBlockIndex(this.blockId);

    if (blockIndex === undefined) {
      return;
    }

    const newBlock = this.api.blocks.insertInsideParent(this.blockId, blockIndex + 1);

    this.api.caret.setToBlock(newBlock.id, 'start');

    this._bodyPlaceholderElement?.classList.add('hidden');
  };

  /**
   * Handle 'block changed' events to refresh body placeholder visibility.
   */
  /** Once per batch, before paint: deleting many blocks reports each one to every toggle. */
  private readonly refreshBodyState = oncePerTask(() => this.updateBodyPlaceholderVisibility());

  private handleBlockChanged = (data: unknown): void => {
    if (!this.isBlockChangedPayload(data)) {
      return;
    }

    if (data.event.type === 'block-removed' || data.event.type === 'block-added') {
      this.refreshBodyState();
    }
  };

  /**
   * Type guard for block changed payload.
   */
  private isBlockChangedPayload(data: unknown): data is { event: { type: string } } {
    return (
      typeof data === 'object' &&
      data !== null &&
      'event' in data &&
      typeof (data).event === 'object' &&
      (data).event !== null &&
      'type' in (data as { event: { type: unknown } }).event &&
      typeof (data as { event: { type: unknown } }).event.type === 'string'
    );
  }

  /**
   * Map a level the config does not allow to the nearest allowed one, the
   * way Notion turns pasted h5/h6 into its deepest heading. A tie goes to the
   * deeper level. Anything outside 1-6 falls to the default level.
   *
   * @param level - parsed level number
   * @returns allowed level number
   */
  private nearestAllowedLevel(level: number): number {
    const allowed = this.levels.map(levelItem => levelItem.number);

    if (level < 1 || level > 6) {
      return this.defaultLevel.number;
    }

    // `allowed` is ascending, so `<=` lets the deeper level win a tie.
    return allowed.reduce<number | undefined>((best, candidate) => {
      return best === undefined || Math.abs(candidate - level) <= Math.abs(best - level) ? candidate : best;
    }, undefined) ?? level;
  }

  /**
   * Get current level
   *
   * @returns Level object
   */
  private get currentLevel(): Level {
    const level = this.levels.find(levelItem => levelItem.number === this._data.level);

    return level ?? this.defaultLevel;
  }

  /**
   * Return default level
   *
   * @returns Level object
   */
  private get defaultLevel(): Level {
    /**
     * User can specify own default level value
     */
    if (!this._settings.defaultLevel) {
      /**
       * With no additional options, there will be H2 by default
       */
      return this.levels[1];
    }

    const userSpecified = this.levels.find(levelItem => {
      return levelItem.number === this._settings.defaultLevel;
    });

    if (userSpecified) {
      return userSpecified;
    }

    console.warn('(ง\'̀-\'́)ง Heading Tool: the default level specified was not found in available levels');

    return this.levels[1];
  }

  /**
   * Available header levels
   *
   * @returns Level array
   */
  private get levels(): Level[] {
    const overrides = this._settings.levelOverrides || {};

    const availableLevels: Level[] = defaultLevels().map(defaultLevel => {
      const override = overrides[defaultLevel.number] || {};

      // Build inline styles for custom overrides (dynamic values don't work with Tailwind)
      const inlineStyles: Partial<CSSStyleDeclaration> = {};

      if (override.size) {
        inlineStyles.fontSize = override.size;
      }
      if (override.marginTop) {
        inlineStyles.marginTop = override.marginTop;
      }
      if (override.marginBottom) {
        inlineStyles.marginBottom = override.marginBottom;
      }

      return {
        number: defaultLevel.number,
        tag: override.tag?.toUpperCase() || defaultLevel.tag,
        nameKey: defaultLevel.nameKey,
        name: override.name || defaultLevel.name,
        icon: defaultLevel.icon,
        styles: defaultLevel.styles,
        inlineStyles,
      };
    });

    const allowedLevels = this._settings.levels;

    return allowedLevels
      ? availableLevels.filter(l => allowedLevels.includes(l.number))
      : availableLevels;
  }

  /**
   * Handle H1-H6 tags on paste to substitute it with header Tool
   *
   * @param event - event with pasted content
   */
  public onPaste(event: PasteEvent): void {
    const detail = event.detail;

    if (!('data' in detail)) {
      return;
    }

    const content = detail.data as HTMLElement;

    /**
     * Map tag names to level numbers
     */
    const tagToLevel: Record<string, number> = {
      H1: 1,
      H2: 2,
      H3: 3,
      H4: 4,
      H5: 5,
      H6: 6,
    };

    // The data setter maps a level the config does not allow.
    const level = tagToLevel[content.tagName] ?? this.defaultLevel.number;

    const anchor = normalizeHeadingAnchor(content.getAttribute('id'));
    const backgroundColor = readPasteFill(content);

    this.data = {
      level,
      text: content.innerHTML,
      ...(anchor !== undefined ? { anchor } : {}),
      ...(backgroundColor !== undefined ? { backgroundColor } : {}),
      // A toggle heading is created toggleable before onPaste (pasted <details><summary><hN>).
      ...(this._data.isToggleable === true ? { isToggleable: true } : {}),
    };
  }

  /**
   * Used by Editor paste handling API.
   * Provides configuration to handle H1-H6 tags.
   *
   * @returns PasteConfig
   */
  public static get pasteConfig(): PasteConfig {
    return {
      /**
       * `id` must be whitelisted here or the paste sanitizer strips it before
       * onPaste runs, and every in-document link into the pasted heading dies
       * silently. Object form keeps the tag keys — the tag→tool substitution
       * registry — exactly as they were.
       */
      tags: [
        { H1: { id: true, [PASTE_FILL_ATTR]: true } },
        { H2: { id: true, [PASTE_FILL_ATTR]: true } },
        { H3: { id: true, [PASTE_FILL_ATTR]: true } },
        { H4: { id: true, [PASTE_FILL_ATTR]: true } },
        { H5: { id: true, [PASTE_FILL_ATTR]: true } },
        { H6: { id: true, [PASTE_FILL_ATTR]: true } },
      ],
    };
  }

  /**
   * Get Tool toolbox settings
   * Returns an array of all 6 heading levels, each with its own icon and title.
   * The BlockToolAdapter will filter these based on the `levels` config if specified.
   *
   * @returns ToolboxConfig array with entries for H1-H6
   */
  public static get toolbox(): ToolboxConfig {
    const headingEntries = defaultLevels().map(level => ({
      icon: level.icon,
      title: level.name,
      titleKey: level.nameKey,
      name: `header-${level.number}`,
      data: { level: level.number },
      searchTerms: [`h${level.number}`, 'title', 'header', 'heading'],
      searchTermKeys: ['title', 'header', 'heading'],
      shortcut: '#'.repeat(level.number),
      section: 'basic' as const,
      ...(level.number > LAST_LISTED_LEVEL ? { searchOnly: true } : {}),
      preview: {
        render: () => renderHeadingPreview(level.number),
        descriptionKey: `toolbox.preview.heading${level.number}`,
      },
    }));

    const toggleHeadingEntries = defaultLevels()
      .map(level => ({
        icon: TOGGLE_HEADING_ICONS[level.number],
        title: `Toggle heading ${level.number}`,
        titleKey: `tools.header.toggleHeading${level.number}`,
        name: `toggle-header-${level.number}`,
        data: { level: level.number, isToggleable: true },
        searchTerms: ['toggle', 'heading', `h${level.number}`, 'collapsible'],
        searchTermKeys: ['toggle', 'heading', 'collapsible'],
        shortcut: '>' + '#'.repeat(level.number),
        section: 'advanced' as const,
        ...(level.number > LAST_LISTED_LEVEL ? { searchOnly: true } : {}),
        preview: {
          render: () => renderToggleHeadingPreview(level.number),
          descriptionKey: 'toolbox.preview.toggleHeading',
        },
      }));

    return [...headingEntries, ...toggleHeadingEntries];
  }

}
