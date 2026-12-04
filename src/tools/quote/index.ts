import { QUOTE_LOAD_DEFAULTS } from '../../shared/tool-actions/load-defaults';
import { describeQuote } from '../../shared/tool-descriptions/quote';
import { quoteSanitize } from '../../shared/tool-descriptions/sanitize/blocks';
import type {
  API,
  BlockTool,
  BlockToolConstructorOptions,
  BlockToolData,
  PasteEvent,
  ToolboxConfig,
  ConversionConfig,
  ToolSanitizerConfig,
  PasteConfig,
} from '../../../types';
import type { MenuConfig } from '../../../types/tools/menu-config';
import { DATA_ATTR } from '../../components/constants';
import { IconQuote20 } from '../../components/icons';
import { renderQuotePreview } from './preview';
import { stripFakeBackgroundElements } from '../../components/utils';
import { getPlaceholderClasses, isContentEmpty, setupPlaceholder } from '../../components/utils/placeholder';
import { twMerge } from '../../components/utils/tw';
import { quoteClasses } from '../../shared/tool-classes/quote';
import { overrideStatic } from '../../components/utils/override-static';
import { menuWidthPx } from '../../components/utils/popover/menu-width';

export interface QuoteData extends BlockToolData {
  text: string;
  size: 'default' | 'large';
}

const DEFAULT_PLACEHOLDER = 'tools.quote.placeholder';

/**
 * Static presentational classes (including `blok-block` and the
 * source-order-sensitive padding overrides) live in
 * `src/shared/tool-classes/quote.ts` so the view emitter stamps the exact same
 * set. `outline-hidden` stays here: it suppresses the focus ring on a
 * contenteditable host and has no static counterpart.
 */
const EDIT_CLASSES = ['outline-hidden'];

export class Quote implements BlockTool {
  public static get 'blok.runtimePartsOwner'(): string {
    return 'quote';
  }

  public static get describe(): typeof describeQuote {
    return describeQuote;
  }

  public static set describe(value: typeof describeQuote) {
    overrideStatic(this, 'describe', value);
  }

  private api: API;
  private readOnly: boolean;
  private placeholderCleanup: (() => void) | null = null;
  private _data: QuoteData;
  private _element: HTMLQuoteElement | null = null;

  constructor({ data, api, readOnly }: BlockToolConstructorOptions<QuoteData>) {
    this.api = api;
    this.readOnly = readOnly;
    this._data = {
      text: data?.text ?? '',
      size: data?.size ?? QUOTE_LOAD_DEFAULTS.size,
    };

    this.onKeyUp = this.onKeyUp.bind(this);
  }

  public onKeyUp(e: KeyboardEvent): void {
    if (e.code !== 'Backspace' && e.code !== 'Delete') {
      return;
    }

    if (!this._element) {
      return;
    }

    if (this._element.textContent === '') {
      this._element.innerHTML = '';
    }
  }

  private drawView(): HTMLQuoteElement {
    const el = document.createElement('blockquote');

    el.className = twMerge(
      quoteClasses(this._data.size === 'large' ? 'large' : 'default'),
      EDIT_CLASSES,
      getPlaceholderClasses('focus')
    );
    el.setAttribute(DATA_ATTR.tool, 'quote');
    el.contentEditable = 'false';

    if (this._data.text) {
      el.innerHTML = this._data.text;
    } else if (this.readOnly) {
      el.innerHTML = '<br>';
    }

    if (!this.readOnly) {
      el.contentEditable = 'true';
      el.addEventListener('keyup', this.onKeyUp);
      this.placeholderCleanup = setupPlaceholder(el, this.api.i18n.t(DEFAULT_PLACEHOLDER), 'data-blok-placeholder-active', 'focus');
    }

    return el;
  }

  public render(): HTMLQuoteElement {
    if (!this._element) {
      this._element = this.drawView();
    }

    return this._element;
  }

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
      this.placeholderCleanup = setupPlaceholder(this._element, this.api.i18n.t(DEFAULT_PLACEHOLDER), 'data-blok-placeholder-active', 'focus');

      if (this._element.innerHTML === '<br>') {
        this._element.innerHTML = '';
      }
    }
  }

  public save(blockContent: HTMLQuoteElement): QuoteData {
    return {
      text: stripFakeBackgroundElements(blockContent.innerHTML),
      size: this._data.size,
    };
  }

  /**
   * Integrity predicate, not an emptiness filter — see the note on
   * CodeTool.validate. An empty quote is content, not corruption.
   */
  public validate(savedData: QuoteData): boolean {
    return typeof savedData.text === 'string';
  }

  public merge(data: QuoteData): void {
    if (!this._element) {
      return;
    }

    this._data.text += data.text;

    const wrapper = document.createElement('div');
    wrapper.innerHTML = data.text.trim();
    const fragment = document.createDocumentFragment();
    fragment.append(...Array.from(wrapper.childNodes));

    this._element.appendChild(fragment);
    this._element.normalize();
  }

  public renderSettings(): MenuConfig {
    return [
      {
        icon: IconQuote20,
        title: this.api.i18n.t('tools.quote.size'),
        name: 'quote-size',
        children: {
          width: menuWidthPx('quote-size', this.api.i18n.getLocale?.()),
          items: [
            {
              icon: IconQuote20,
              name: 'quote-size-default',
              title: this.api.i18n.t('tools.quote.defaultSize'),
              onActivate: (): void => this.setSize('default'),
              closeOnActivate: true,
              isActive: this._data.size === 'default',
            },
            {
              icon: IconQuote20,
              name: 'quote-size-large',
              title: this.api.i18n.t('tools.quote.largeSize'),
              onActivate: (): void => this.setSize('large'),
              closeOnActivate: true,
              isActive: this._data.size === 'large',
            },
          ],
        },
      },
    ];
  }

  private setSize(size: 'default' | 'large'): void {
    this._data.size = size;

    if (this._element) {
      this._element.className = twMerge(
        quoteClasses(size),
        EDIT_CLASSES,
        getPlaceholderClasses('focus')
      );
    }
  }

  public onPaste(event: PasteEvent): void {
    const detail = event.detail;

    if (!('data' in detail)) {
      return;
    }

    const content = detail.data as HTMLElement;

    this._data = {
      text: content.innerHTML,
      size: this._data.size,
    };

    if (this._element) {
      this._element.innerHTML = this._data.text || '';
    }
  }

  public static get toolbox(): ToolboxConfig {
    return {
      icon: IconQuote20,
      titleKey: 'quote',
      shortcut: '"',
      searchTerms: ['quote', 'blockquote', 'citation'],
      searchTermKeys: ['quote', 'blockquote', 'citation'],
      section: 'basic',
      preview: { render: renderQuotePreview, descriptionKey: 'toolbox.preview.quote' },
    };
  }

  public static get conversionConfig(): ConversionConfig {
    return {
      export: 'text',
      import: 'text',
    };
  }

  public static get richTextFields(): string[] {
    return ['text'];
  }

  public static get sanitize(): ToolSanitizerConfig {
    return quoteSanitize();
  }

  public static get isReadOnlySupported(): boolean {
    return true;
  }

  public static get pasteConfig(): PasteConfig {
    return {
      tags: ['BLOCKQUOTE'],
    };
  }
}
