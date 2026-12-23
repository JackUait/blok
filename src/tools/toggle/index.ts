import { oncePerTask } from '../../components/utils/once-per-task';
import { describeToggle } from '../../shared/tool-descriptions/toggle';
import { toggleSanitize } from '../../shared/tool-descriptions/sanitize/blocks';
/**
 * Toggle Tool for the Blok Editor
 * Provides collapsible toggle blocks with an arrow indicator.
 *
 * @license MIT
 */

import type {
  API,
  BlockAPI,
  BlockTool,
  BlockToolConstructorOptions,
  ToolboxConfig,
  ConversionConfig,
  SanitizerConfig,
  ToolSanitizerConfig,
  PasteConfig,
  PasteEvent,
} from '../../../types';
import type { MenuConfig } from '../../../types/tools/menu-config';

import {
  saveToggleItem,
  mergeToggleItemData,
  setToggleItemData,
  parseHTML,
} from './block-operations';
import { applyBlockColor, buildBlockColorTunes } from '../../components/shared/block-color';
import { clean } from '../../components/utils/sanitizer';
import { ARIA_LABEL_COLLAPSE_KEY, ARIA_LABEL_EXPAND_KEY, BODY_PLACEHOLDER_KEY, PLACEHOLDER_KEY, TOOL_NAME } from './constants';
import { IconToggleList20 } from '../../components/icons';
import { renderTogglePreview } from './preview';
import { createArrowTooltip, isTitleToggleClick, renderToggleItem, updateArrowState, updateChildrenVisibility, updateBodyPlaceholderVisibility, updateToggleEmptyState } from './toggle-lifecycle';
import { handleToggleEnter, handleToggleBackspace } from './toggle-keyboard';
import type { ToggleItemData, ToggleItemConfig } from './types';
import { overrideStatic } from '../../components/utils/override-static';
import { TOGGLE_READ_ONLY_TITLE_CLASS } from '../../shared/tool-classes/toggle';

export class ToggleItem implements BlockTool {
  public static get describe(): typeof describeToggle {
    return describeToggle;
  }

  public static set describe(value: typeof describeToggle) {
    overrideStatic(this, 'describe', value);
  }

  private api: API;
  private readOnly: boolean;
  private _settings: ToggleItemConfig;
  private _data: ToggleItemData;
  private _element: HTMLElement | null = null;
  private _contentElement: HTMLElement | null = null;
  private _arrowElement: HTMLElement | null = null;
  private _bodyPlaceholderElement: HTMLElement | null = null;
  private _childContainerElement: HTMLElement | null = null;
  private _isOpen: boolean;
  private unsubscribeOpen: (() => void) | null = null;

  private blockId?: string;

  private block?: BlockAPI;

  constructor({ data, config, api, readOnly, block }: BlockToolConstructorOptions<ToggleItemData, ToggleItemConfig>) {
    this.api = api;
    this.readOnly = readOnly;
    this._settings = config || {};
    this._data = this.normalizeData(data);

    if (block) {
      this.blockId = block.id;
      this.block = block;
    }

    this._isOpen = this.readPersonalOpen();

    if (!readOnly) {
      this.api.events.on('block changed', this.handleBlockChanged);
    }
  }

  private normalizeData(data: ToggleItemData | Record<string, never>): ToggleItemData {
    if (typeof data === 'object' && data !== null && 'text' in data) {
      const normalized: ToggleItemData = {
        text: typeof data.text === 'string' ? data.text : '',
      };

      const { textColor, backgroundColor } = data as ToggleItemData;

      if (typeof textColor === 'string') {
        normalized.textColor = textColor;
      }

      if (typeof backgroundColor === 'string') {
        normalized.backgroundColor = backgroundColor;
      }

      return normalized;
    }

    // Legacy toggleList format: { title, isExpanded }. isExpanded is ignored: open state is personal.
    if (typeof data === 'object' && data !== null && 'title' in data) {
      const legacyData = data as Record<string, unknown>;

      return { text: typeof legacyData.title === 'string' ? legacyData.title : '' };
    }

    return { text: '' };
  }

  private get placeholder(): string {
    if (this._settings.placeholder) {
      return this._settings.placeholder;
    }

    const translated = this.api.i18n.t(PLACEHOLDER_KEY);

    if (translated !== PLACEHOLDER_KEY) {
      return translated;
    }

    return 'Toggle';
  }

  public render(): HTMLElement {
    const result = renderToggleItem({
      data: this._data,
      readOnly: this.readOnly,
      isOpen: this._isOpen,
      placeholder: this.placeholder,
      keydownHandler: null,
      onArrowClick: () => this.toggleOpen(),
      onBodyPlaceholderClick: null,
      bodyPlaceholderText: this.api.i18n.t(BODY_PLACEHOLDER_KEY),
      ariaLabels: {
        collapse: this.api.i18n.t(ARIA_LABEL_COLLAPSE_KEY),
        expand: this.api.i18n.t(ARIA_LABEL_EXPAND_KEY),
      },
      tooltip: createArrowTooltip(),
    });

    this._element = result.wrapper;
    this._contentElement = result.contentElement;
    this._arrowElement = result.arrowElement;
    this._bodyPlaceholderElement = result.bodyPlaceholderElement;
    this._childContainerElement = result.childContainerElement;

    this.paintColor(result.contentElement);

    /**
     * Listen for input events from child blocks so the empty-state attribute
     * (and the hollow arrow it drives) tracks what the user is typing in
     * real time.
     */
    this._childContainerElement.addEventListener('input', this.handleChildContainerInput);

    this.followPersonalOpen();

    this._contentElement.addEventListener('click', this.handleTitleClick);
    this._contentElement.classList.toggle(TOGGLE_READ_ONLY_TITLE_CLASS, this.readOnly);

    if (!this.readOnly) {
      this.wireEditableListeners();
    }

    return this._element;
  }

  /**
   * Kept out of render(): a collaboration session boots every block read-only
   * and flips it editable in place via setReadOnly(false), without a re-render.
   * Stable handler refs make a repeated add a DOM no-op, so nothing stacks.
   */
  private wireEditableListeners(): void {
    this._contentElement?.addEventListener('keydown', this.handleKeyDown);
    this._bodyPlaceholderElement?.addEventListener('click', this.handleBodyPlaceholderClick);
  }

  private unwireEditableListeners(): void {
    this._contentElement?.removeEventListener('keydown', this.handleKeyDown);
    this._bodyPlaceholderElement?.removeEventListener('click', this.handleBodyPlaceholderClick);
  }

  private handleTitleClick = (event: MouseEvent): void => {
    if (this.readOnly && isTitleToggleClick(event)) {
      this.toggleOpen();
    }
  };

  private handleChildContainerInput = (): void => {
    updateToggleEmptyState(this._element, this._childContainerElement);
  };

  public rendered(): void {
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

  public save(): ToggleItemData {
    return saveToggleItem(this._data, this._element, this.getContentElement.bind(this));
  }

  public validate(_blockData: ToggleItemData): boolean {
    return true;
  }

  public merge(data: ToggleItemData): void {
    mergeToggleItemData(
      {
        data: this._data,
        getContentElement: this.getContentElement.bind(this),
        parseHTML,
      },
      data
    );
  }

  public onPaste(event: PasteEvent): void {
    const detail = event.detail;

    if (!('data' in detail)) {
      return;
    }

    const content = detail.data as HTMLElement;
    const summary = content.querySelector('summary');
    const rawText = summary !== null ? summary.innerHTML : content.innerHTML;
    const text = clean(rawText, ToggleItem.sanitize.text as SanitizerConfig);

    this._data = { text };

    const contentEl = this.getContentElement();

    if (contentEl !== null) {
      contentEl.innerHTML = text;
    }
  }

  public setData(newData: ToggleItemData): boolean {
    const result = setToggleItemData(
      this._data,
      this.normalizeData(newData),
      this.getContentElement.bind(this)
    );

    this._data = result.newData;
    this._isOpen = this.readPersonalOpen();

    if (this._contentElement) {
      this.paintColor(this._contentElement);
    }

    if (this._arrowElement && this._element) {
      updateArrowState(this._arrowElement, this._element, this._isOpen, {
        collapse: this.api.i18n.t(ARIA_LABEL_COLLAPSE_KEY),
        expand: this.api.i18n.t(ARIA_LABEL_EXPAND_KEY),
      });
    }

    this.updateChildrenVisibility();
    this.updateBodyPlaceholderVisibility();

    return result.inPlace;
  }

  /**
   * Text color on the title; the fill on its row, so it covers the arrow as Notion's covers a bullet.
   * @param title - the toggle's title element
   */
  private paintColor(title: HTMLElement): void {
    applyBlockColor(title, this._data, { shape: 'line', fill: title.parentElement ?? title });
  }

  public renderSettings(): MenuConfig {
    return buildBlockColorTunes({
      data: this._data,
      i18n: this.api.i18n,
      onPick: (field, value): void => {
        this._data[field] = value;

        if (this._contentElement) {
          this.paintColor(this._contentElement);
        }

        this.block?.dispatchChange();
      },
    });
  }

  /**
   * Expand the toggle (no-op if already expanded).
   * Can be called externally via block.call('expand').
   */
  public expand(): void {
    if (this._isOpen) {
      return;
    }

    this.setOpenState(true);
  }

  /**
   * Collapse the toggle (no-op if already collapsed).
   * Can be called externally via block.call('collapse').
   */
  public collapse(): void {
    if (!this._isOpen) {
      return;
    }

    this.setOpenState(false);
  }

  public setReadOnly(state: boolean): void {
    if (!this._element) {
      return;
    }

    const wasReadOnly = this.readOnly;

    this.readOnly = state;

    // Toggle contentEditable on the content element
    if (this._contentElement) {
      this._contentElement.contentEditable = state ? 'false' : 'true';
      this._contentElement.classList.toggle(TOGGLE_READ_ONLY_TITLE_CLASS, state);
    }

    if (state) {
      this.unwireEditableListeners();
    } else {
      this.wireEditableListeners();
    }

    // Manage block changed event subscription
    if (state && !wasReadOnly) {
      this.api.events.off('block changed', this.handleBlockChanged);
      this.refreshBodyState.cancel();
    } else if (!state && wasReadOnly) {
      this.api.events.on('block changed', this.handleBlockChanged);
    }

    // Update body placeholder visibility (hidden in read-only mode)
    this.updateBodyPlaceholderVisibility();
  }

  public removed(): void {
    this.api.events.off('block changed', this.handleBlockChanged);
    this.refreshBodyState.cancel();
    this.stopFollowingPersonalOpen();
  }

  public destroy(): void {
    this.stopFollowingPersonalOpen();
  }

  private readPersonalOpen(): boolean {
    return this.blockId !== undefined && this.api.viewState.get(this.blockId, 'open') === true;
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

  private getContentElement(): HTMLElement | null {
    return this._contentElement;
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
        collapse: this.api.i18n.t(ARIA_LABEL_COLLAPSE_KEY),
        expand: this.api.i18n.t(ARIA_LABEL_EXPAND_KEY),
      });
    }

    this.updateChildrenVisibility();
    this.updateBodyPlaceholderVisibility();
  }

  private toggleOpen(): void {
    this.setOpenState(!this._isOpen);
  }

  private updateChildrenVisibility(): void {
    if (this.blockId === undefined) {
      return;
    }

    updateChildrenVisibility(this.api, this.blockId, this._isOpen, this._childContainerElement, this._arrowElement);
  }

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

    updateToggleEmptyState(this._element, this._childContainerElement);
  }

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

    // Hide the body placeholder now that a child exists
    this._bodyPlaceholderElement?.classList.add('hidden');
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void this.handleEnter();

      return;
    }

    if (event.key === 'Backspace') {
      void this.handleBackspace(event);

      return;
    }
  };

  private createKeyboardContext(): Parameters<typeof handleToggleEnter>[0] {
    return {
      api: this.api,
      blockId: this.blockId,
      data: this._data,
      element: this._element,
      getContentElement: this.getContentElement.bind(this),
      syncContentFromDOM: this.syncContentFromDOM.bind(this),
      isOpen: this._isOpen,
      setOpen: (open: boolean) => {
        this.setOpenState(open);
      },
    };
  }

  private async handleEnter(): Promise<void> {
    await handleToggleEnter(this.createKeyboardContext());

    // After Enter may create a child, update body placeholder visibility
    this.updateBodyPlaceholderVisibility();
  }

  private async handleBackspace(event: KeyboardEvent): Promise<void> {
    await handleToggleBackspace(this.createKeyboardContext(), event);
  }

  private syncContentFromDOM(): void {
    const contentEl = this.getContentElement();

    if (contentEl) {
      this._data.text = contentEl.innerHTML;
    }
  }

  public static get toolbox(): ToolboxConfig {
    return {
      icon: IconToggleList20,
      titleKey: 'toggleList',
      name: TOOL_NAME,
      searchTerms: ['toggle', 'collapse', 'expand', 'accordion'],
      searchTermKeys: ['toggle', 'collapse', 'expand', 'accordion'],
      shortcut: '>',
      section: 'basic',
      preview: { render: renderTogglePreview, descriptionKey: 'toolbox.preview.toggleList' },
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
    return toggleSanitize();
  }

  public static get pasteConfig(): PasteConfig {
    return {
      tags: ['DETAILS'],
    };
  }

  public static get isReadOnlySupported(): boolean {
    return true;
  }

  /**
   * Enter on a toggle's empty last child adds another line to the toggle body
   * instead of escaping it. Declared rather than inferred from the
   * `data-blok-toggle-open` marker this tool renders, so the rule is the same
   * one a host container opts into.
   */
  public static get keepsChildrenOnEnter(): boolean {
    return true;
  }

  /** Deleting the toggle deletes everything inside it, hidden or not. */
  public static get deletesChildren(): boolean {
    return true;
  }
}

export type { ToggleItemConfig, ToggleItemData };
