import { describeParagraph } from '../../shared/tool-descriptions/paragraph';
import { paragraphSanitize } from '../../shared/tool-descriptions/sanitize/blocks';
/**
 * Paragraph Tool for the Blok Editor
 * Provides Text Block
 *
 * Based on @editorjs/paragraph by CodeX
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
  ToolSanitizerConfig,
  PasteConfig,
} from '../../../types';
import type { MenuConfig } from '../../../types/tools';
import { DATA_ATTR } from '../../components/constants';
import { IconText20 } from '../../components/icons';
import { applyBlockColor, buildBlockColorTunes, type BlockColorData } from '../../components/shared/block-color';
import { PASTE_FILL_ATTR, readPasteFill } from '../../components/modules/paste/paste-fill';
import { fillWithLazyImages, withoutLazyMarks } from '../../components/utils/near-viewport';
import { stripFakeBackgroundElements } from '../../components/utils';
import { getPlaceholderClasses, isContentEmpty, setupPlaceholder } from '../../components/utils/placeholder';
import { twMerge } from '../../components/utils/tw';
import { PARAGRAPH_CLASSES } from '../../shared/tool-classes/paragraph';
import { renderTextPreview } from './preview';
import { overrideStatic } from '../../components/utils/override-static';

/**
 * Tool's input and output data format
 */
export interface ParagraphData extends BlockToolData, BlockColorData {
  /** Paragraph's content. Can include HTML tags: <a><b><i> */
  text: string;
}

/**
 * Style overrides for paragraph customization
 */
export interface ParagraphStyleConfig {
  /** Custom font size (e.g., '16px', '1rem') */
  size?: string;
  /** Custom line height (e.g., '1.6', '24px') */
  lineHeight?: string;
  /** Custom margin top (e.g., '10px', '0.5rem') */
  marginTop?: string;
  /** Custom margin bottom (e.g., '10px', '0.5rem') */
  marginBottom?: string;
}

/**
 * Tool's config from Editor
 *
 * To customize the toolbox icon, use the `toolbox` property in the tool settings:
 * @example
 * ```typescript
 * tools: {
 *   paragraph: {
 *     toolbox: {
 *       icon: '<svg>...</svg>',
 *       title: 'Custom Text'
 *     }
 *   }
 * }
 * ```
 */
export interface ParagraphConfig {
  /** Placeholder for the empty paragraph */
  placeholder?: string;
  /** Whether or not to keep blank paragraphs when saving editor data */
  preserveBlank?: boolean;
  /** Style overrides for paragraph customization */
  styles?: ParagraphStyleConfig;
  /** Index signature for additional tool options */
  [key: string]: unknown;
}

/**
 * Helper function to parse HTML string into DocumentFragment
 *
 * @param html - HTML string to parse
 * @returns DocumentFragment with parsed nodes
 */
const parseHtml = (html: string): DocumentFragment => {
  const wrapper = document.createElement('div');

  wrapper.innerHTML = html.trim();

  const fragment = document.createDocumentFragment();

  fragment.append(...Array.from(wrapper.childNodes));

  return fragment;
};

/**
 * Edit-only wrapper classes. The static presentational ones live in
 * `src/shared/tool-classes/paragraph.ts` so the view emitter stamps the exact
 * same set — see that module for why the split exists.
 */
const EDIT_CLASSES = ['outline-hidden'];

/** Merged once: the inputs are fixed and a big table renders thousands of paragraphs. */
const viewClassName: { value?: string } = {};

const getViewClassName = (): string => {
  viewClassName.value ??= twMerge(PARAGRAPH_CLASSES, EDIT_CLASSES, getPlaceholderClasses('focus'));

  return viewClassName.value;
};

/**
 * Paragraph block for the Blok Editor.
 * Represents a regular text block
 *
 * @author CodeX (team@codex.so)
 * @copyright CodeX 2018
 * @license MIT
 */
export class Paragraph implements BlockTool {
  public static get describe(): typeof describeParagraph {
    return describeParagraph;
  }

  public static set describe(value: typeof describeParagraph) {
    overrideStatic(this, 'describe', value);
  }

  /**
   * Default placeholder for Paragraph Tool
   *
   * @returns translation key for the default placeholder
   */
  public static get DEFAULT_PLACEHOLDER(): string {
    return 'tools.paragraph.placeholder';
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
   * Cleanup function for placeholder behavior, returned by setupPlaceholder
   */
  private placeholderCleanup: (() => void) | null = null;

  /**
   * Placeholder for Paragraph Tool
   */
  private _placeholder: string;

  /**
   * Paragraph's data
   */
  private _data: ParagraphData;

  /**
   * Paragraph's main Element
   */
  private _element: HTMLDivElement | null;

  /**
   * Whether or not to keep blank paragraphs when saving editor data
   */
  private _preserveBlank: boolean;

  /**
   * Style configuration for paragraph customization
   */
  private _styles: ParagraphStyleConfig;

  /**
   * Block instance, used to persist block-level color changes.
   */
  private block?: BlockAPI;



  /**
   * Render plugin's main Element and fill it with saved data
   *
   * @param options - constructor options
   * @param options.data - previously saved data
   * @param options.config - user config for Tool
   * @param options.api - editor.js api
   * @param options.readOnly - read only mode flag
   */
  constructor({ data, config, api, readOnly, block }: BlockToolConstructorOptions<ParagraphData, ParagraphConfig>) {
    this.api = api;
    this.readOnly = readOnly;
    this.block = block;

    this.onKeyUp = this.onKeyUp.bind(this);

    this._placeholder = config?.placeholder ?? Paragraph.DEFAULT_PLACEHOLDER;
    this._data = data ?? { text: '' };
    this._element = null;
    this._preserveBlank = config?.preserveBlank ?? false;
    this._styles = config?.styles ?? {};
  }

  /**
   * Check if text content is empty and set empty string to inner html.
   * We need this because some browsers (e.g. Safari) insert <br> into empty contenteditable elements
   *
   * @param e - key up event
   */
  public onKeyUp(e: KeyboardEvent): void {
    if (e.code !== 'Backspace' && e.code !== 'Delete') {
      return;
    }

    if (!this._element) {
      return;
    }

    const { textContent } = this._element;

    if (textContent === '') {
      this._element.innerHTML = '';
    }
  }

  /**
   * Create Tool's view
   *
   * @returns HTMLDivElement
   */



  /**
   * Build inline styles from style configuration
   *
   * @returns Partial CSSStyleDeclaration with custom styles
   */
  private buildInlineStyles(): Partial<CSSStyleDeclaration> {
    const inlineStyles: Partial<CSSStyleDeclaration> = {};

    if (this._styles.size) {
      inlineStyles.fontSize = this._styles.size;
    }
    if (this._styles.lineHeight) {
      inlineStyles.lineHeight = this._styles.lineHeight;
    }
    if (this._styles.marginTop) {
      inlineStyles.marginTop = this._styles.marginTop;
    }
    if (this._styles.marginBottom) {
      inlineStyles.marginBottom = this._styles.marginBottom;
    }

    return inlineStyles;
  }

  private drawView(): HTMLDivElement {
    const div = document.createElement('DIV') as HTMLDivElement;

    div.className = getViewClassName();
    div.setAttribute(DATA_ATTR.tool, 'paragraph');
    div.contentEditable = 'false';

    /**
     * Apply inline styles for custom overrides (dynamic values from config)
     */
    const inlineStyles = this.buildInlineStyles();

    if (Object.keys(inlineStyles).length > 0) {
      Object.assign(div.style, inlineStyles);
    }

    /**
     * Apply Notion-style block-level text/background color from saved data.
     */
    applyBlockColor(div, this._data);

    if (this._data.text) {
      fillWithLazyImages(div, this._data.text);
    } else if (this.readOnly) {
      div.innerHTML = '<br>';
    }

    if (!this.readOnly) {
      div.contentEditable = 'true';
      div.addEventListener('keyup', this.onKeyUp);
      this.placeholderCleanup = setupPlaceholder(div, this.api.i18n.t(this._placeholder), 'data-blok-placeholder-active', 'focus');
    }

    return div;
  }

  /**
   * Return Tool's view
   *
   * @returns HTMLDivElement
   */
  public render(): HTMLDivElement {
    if (!this._element) {
      this._element = this.drawView();
    }

    return this._element;
  }

  /**
   * Toggle read-only mode in-place without re-rendering the DOM element.
   * Manages contentEditable, keyup listener, placeholder, and empty-content <br>.
   *
   * @param state - true to enter read-only mode, false to exit
   */
  public setReadOnly(state: boolean): void {
    if (!this._element) {
      return;
    }

    this.readOnly = state;

    if (state) {
      this._element.contentEditable = 'false';
      this._element.removeEventListener('keyup', this.onKeyUp);

      if (this.placeholderCleanup) {
        this.placeholderCleanup();
        this.placeholderCleanup = null;
      }

      if (isContentEmpty(this._element)) {
        this._element.innerHTML = '<br>';
      }
    } else {
      this._element.contentEditable = 'true';
      this._element.addEventListener('keyup', this.onKeyUp);
      this.placeholderCleanup = setupPlaceholder(this._element, this.api.i18n.t(this._placeholder), 'data-blok-placeholder-active', 'focus');

      if (this._element.innerHTML === '<br>') {
        this._element.innerHTML = '';
      }
    }
  }

  /**
   * Update the block's placeholder text in place (reactive editor.placeholder API).
   * Updates internal state always; writes the live attribute only when editable
   * and rendered. A read-only block picks up the new text on the next edit toggle.
   *
   * @param value - new placeholder text, false to clear it, undefined for the default hint
   */
  public setPlaceholder(value: string | false | undefined): void {
    this._placeholder = value === false ? '' : value ?? Paragraph.DEFAULT_PLACEHOLDER;

    if (!this._element || this.readOnly) {
      return;
    }

    this._element.setAttribute(
      'data-blok-placeholder-active',
      value === false ? '' : this.api.i18n.t(this._placeholder)
    );
  }

  /**
   * Method that specified how to merge two Text blocks.
   * Called by Editor by backspace at the beginning of the Block
   *
   * @param data - saved data to merge with current block
   */
  public merge(data: ParagraphData): void {
    if (!this._element) {
      return;
    }

    this._data.text += data.text;

    const fragment = parseHtml(data.text);

    this._element.appendChild(fragment);
    this._element.normalize();
  }

  /**
   * Validate Paragraph block data:
   * - check for emptiness
   *
   * @param savedData - data received after saving
   * @returns false if saved data is not correct, otherwise true
   */
  public validate(savedData: ParagraphData): boolean {
    if (savedData.text.trim() === '' && !this._preserveBlank) {
      return false;
    }

    return true;
  }

  /**
   * Extract Tool's data from the view
   *
   * @param toolsContent - Paragraph tools rendered view
   * @returns saved data
   */
  public save(toolsContent: HTMLDivElement): ParagraphData {
    const data: ParagraphData = {
      text: withoutLazyMarks(stripFakeBackgroundElements(toolsContent.innerHTML)),
    };

    if (this._data.textColor) {
      data.textColor = this._data.textColor;
    }

    if (this._data.backgroundColor) {
      data.backgroundColor = this._data.backgroundColor;
    }

    return data;
  }

  /**
   * Block-settings menu: Notion-style text/background color submenus.
   *
   * @returns MenuConfig with the two block-color tunes
   */
  public renderSettings(): MenuConfig {
    return buildBlockColorTunes({
      data: this._data,
      i18n: this.api.i18n,
      onPick: (field, value): void => {
        // Assigning undefined clears the field (applyBlockColor + save treat it as unset).
        this._data[field] = value;

        if (this._element) {
          applyBlockColor(this._element, this._data);
        }

        this.block?.dispatchChange();
      },
    });
  }

  /**
   * On paste callback fired from Editor.
   *
   * @param event - event with pasted data
   */
  public onPaste(event: PasteEvent): void {
    const detail = event.detail;

    if (!('data' in detail)) {
      return;
    }

    const content = detail.data as HTMLElement;
    const backgroundColor = readPasteFill(content);

    const data: ParagraphData = {
      text: content.innerHTML,
      ...(backgroundColor !== undefined ? { backgroundColor } : {}),
    };

    this._data = data;

    if (this._element) {
      this._element.innerHTML = this._data.text || '';
      applyBlockColor(this._element, this._data);
    }
  }

  /**
   * Enable Conversion Toolbar. Paragraph can be converted to/from other tools
   *
   * @returns ConversionConfig
   */
  public static get conversionConfig(): ConversionConfig {
    return {
      export: 'text', // to convert Paragraph to other block, use 'text' property of saved data
      import: 'text', // to convert other block's exported string to Paragraph, fill 'text' property of tool data
    };
  }

  public static get richTextFields(): string[] {
    return ['text'];
  }

  /**
   * Sanitizer rules
   *
   * @returns SanitizerConfig
   */
  public static get sanitize(): ToolSanitizerConfig {
    return paragraphSanitize();
  }

  /**
   * Returns true to notify the core that read-only mode is supported
   *
   * @returns true
   */
  public static get isReadOnlySupported(): boolean {
    return true;
  }

  /**
   * Used by Editor paste handling API.
   * Provides configuration to handle P tags.
   *
   * @returns PasteConfig
   */
  public static get pasteConfig(): PasteConfig {
    return {
      // The fill stamp must be kept here, or the sanitizer strips it before onPaste.
      tags: [{ P: { [PASTE_FILL_ATTR]: true } }],
    };
  }

  /**
   * Icon and title for displaying at the Toolbox
   *
   * @returns ToolboxConfig
   */
  public static get toolbox(): ToolboxConfig {
    return {
      icon: IconText20,
      titleKey: 'text',
      searchTerms: ['p', 'paragraph', 'plain'],
      searchTermKeys: ['paragraph', 'plain'],
      section: 'basic',
      preview: { render: renderTextPreview, descriptionKey: 'toolbox.preview.text' },
    };
  }
}
