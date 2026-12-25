import type { API, BlockTool, BlockToolConstructorOptions, BlockToolData } from '../../../types';
import { DATA_ATTR } from '../../components/constants';
import { Dom as $ } from '../../components/dom';

export interface StubData extends BlockToolData {
  title: string;
  savedData: BlockToolData;
  /** Translation key of the title, when there is one */
  titleKey?: string;
  /** The words of a block that is only shown, one entry per line */
  words?: Array<{ text: string; depth: number }>;
}

/**
 * This tool will be shown in place of a block without corresponding plugin
 * It will store its data inside and pass it back with article saving
 */
export class Stub implements BlockTool {
  /**
   * Notify core that tool supports read-only mode
   */
  public static isReadOnlySupported = true;

  public static frameRadius = 'var(--blok-radius-block)';

  /**
   * Main stub wrapper
   */
  private readonly wrapper: HTMLElement;

  /**
   * Blok API
   */
  private readonly api: API;

  /**
   * Stub title — tool name
   */
  private readonly title: string;

  /**
   * Stub hint
   */
  private readonly subtitle: string;

  /**
   * Words to show in place of the hint
   */
  private readonly words: NonNullable<StubData['words']>;

  /**
   * Original Tool data
   */
  private readonly savedData: BlockToolData;

  /**
   * @param options - constructor options
   * @param options.data - stub tool data
   * @param options.api - Blok API
   */
  constructor({ data, api }: BlockToolConstructorOptions<StubData>) {
    this.api = api;
    this.words = data.words ?? [];
    this.title = data.titleKey === undefined
      ? data.title || this.api.i18n.t('tools.stub.error')
      : this.api.i18n.t(data.titleKey);
    // A block with words is on screen; it only takes no typing.
    this.subtitle = this.api.i18n.t(this.words.length > 0 ? 'tools.database.lockedButton' : 'tools.stub.blockCannotBeDisplayed');
    this.savedData = data.savedData;

    this.wrapper = this.make();
  }

  /**
   * Returns stub holder
   * @returns {HTMLElement}
   */
  public render(): HTMLElement {
    return this.wrapper;
  }

  /**
   * Return a deep copy of the original Tool data.
   *
   * Must never return the retained `savedData` by reference: the saver pushes
   * this object straight into the `editor.save()` output, so an aliased return
   * would let a consumer mutating the save result corrupt subsequent saves.
   * @returns {BlockToolData}
   */
  public save(): BlockToolData {
    try {
      return structuredClone(this.savedData);
    } catch {
      // Data carrying non-cloneable values (e.g. functions) falls back to a
      // shallow copy, which at least detaches the top-level object.
      return { ...this.savedData };
    }
  }

  /**
   * Toggle read-only mode in-place.
   * Stub has no interactive elements, so this is intentionally a no-op.
   *
   * @param _state - read-only state (unused)
   */
  public setReadOnly(_state: boolean): void {
    // no-op: stub blocks have no editable content
  }

  /**
   * Create Tool html markup
   * @returns {HTMLElement}
   */
  private make(): HTMLElement {
    const wrapper = $.make('div', 'relative flex items-center pt-4.5 pb-2.5 px-3 mt-4 mb-2.5 rounded-(--blok-radius-block) border-[1.5px] border-dashed border-(--blok-line-strong) bg-[repeating-linear-gradient(135deg,transparent_0_9px,var(--blok-fill-strong-overlay)_9px_10px)] text-sm leading-normal text-(--blok-text-soft)');
    const infoContainer = $.make('div', 'min-w-0 flex-1');
    const title = $.make('div', 'absolute -top-px start-3 -translate-y-1/2 max-w-[calc(100%-1.5rem)] truncate py-[3px] px-[7px] rounded-(--blok-radius-control) border border-(--blok-line) bg-(--blok-fill-page) font-medium text-xs leading-normal text-(--blok-text)', {
      textContent: this.title,
    });
    const subtitle = $.make('div', '', {
      textContent: this.subtitle,
    });

    wrapper.setAttribute(DATA_ATTR.tool, 'stub');
    wrapper.setAttribute(DATA_ATTR.stub, '');
    // "This block cannot be displayed" is information, not an interruption, so
    // the placeholder is a polite status rather than an alert.
    wrapper.setAttribute('role', this.words.length > 0 ? 'note' : 'status');
    infoContainer.setAttribute(DATA_ATTR.stubInfo, '');
    title.setAttribute(DATA_ATTR.stubTitle, '');
    subtitle.setAttribute(DATA_ATTR.stubSubtitle, '');

    for (const { text, depth } of this.words) {
      const line = $.make('div', 'whitespace-pre-wrap break-words text-base text-(--blok-text)', { textContent: text });

      line.dir = 'auto';
      line.style.paddingInlineStart = `calc(${depth} * var(--blok-space-6))`;
      infoContainer.appendChild(line);
    }

    infoContainer.appendChild(subtitle);

    wrapper.appendChild(title);

    wrapper.appendChild(infoContainer);

    return wrapper;
  }
}
