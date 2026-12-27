import { getRestrictedTools } from '../../tools/table/table-restrictions';
import { Dom } from '../dom';
import { BlokMobileLayoutToggled } from '../events';
import { SelectionUtils } from '../selection';
import type { BlockToolAdapter } from '../tools/block';
import type { ToolsCollection } from '../tools/collection';
import { beautifyShortcut, isMobileScreen } from '../utils';
import { getCaretOffset } from '../utils/caret/selection';
import { restrictedChildToolNames } from '../utils/child-tools';
import { EventsDispatcher } from '../utils/events';
import { whenIdle } from '../utils/lazy-styles';
import { Listeners } from '../utils/listeners';
import { findOwn } from '../utils/own-element';
import type { Popover } from '../utils/popover';
import { PopoverDesktop, PopoverMobile } from '../utils/popover';
import { Shortcuts } from '../utils/shortcuts';
import { translateToolTitle, type I18nInstance } from '../utils/tools';
import { menuWidthPx } from '../utils/popover/menu-width';
import { ToolboxPreview } from './toolbox-preview';
import { recentEntryNames, recentsKeyOf, recordRecentEntry } from './toolbox-recents';
import { getBlockColorToolboxEntries, type BlockColorData } from '../shared/block-color';

import type { API, BlockToolData, ToolboxConfigEntry, ToolboxPreviewConfig, PopoverItemParams, BlockAPI } from '@/types';
import type { PopoverItemDefaultBaseParams } from '@/types/utils/popover/popover-item';
import type { PopoverPositionUpdate } from '@/types/utils/popover/popover';
import { PopoverEvent } from '@/types/utils/popover/popover-event';
import { PopoverItemType } from '@/types/utils/popover/popover-item-type';
import { DATA_ATTR } from '../constants';


/**
 * @todo the first Tab on the Block — focus Plus Button, the second — focus Block Tunes Toggler, the third — focus next Block
 */

/**
 * Event that can be triggered by the Toolbox
 */
export enum ToolboxEvent {
  /**
   * When the Toolbox is opened
   */
  Opened = 'toolbox-opened',

  /**
   * When the Toolbox is closed
   */
  Closed = 'toolbox-closed',

  /**
   * When the new Block added by Toolbox
   */
  BlockAdded = 'toolbox-block-added',
}

/**
 * Events fired by the Toolbox
 *
 * Event name -> payload
 */
export interface ToolboxEventMap {
  [ToolboxEvent.Opened]: undefined;
  [ToolboxEvent.Closed]: undefined;
  [ToolboxEvent.BlockAdded]: {
    block: BlockAPI
  };
}

/**
 * Available i18n dict keys that should be passed to the constructor
 */
type ToolboxTextLabelsKeys = 'filter' | 'nothingFound' | 'slashSearchPlaceholder';

/**
 * A toolbox entry mapped to its popover item, with the section it resolved to
 * (undefined = trailing unlabeled group).
 */
type SectionedToolboxEntry = {
  params: PopoverItemDefaultBaseParams;
  name: string;
  toolName: string;
  section: string | undefined;
};

/**
 * The slash-search pill is painted around the editable's text line (its
 * content box grown by `--_blok-slash-search-pad` up and down and by
 * `--_blok-slash-search-reach` past each side, see slash-search.css), while
 * the editable keeps its own padding so the text and the block do not move.
 * Without that property the element's own box is the pill.
 * @param element - the element carrying the slash-search attribute
 */
const paintedPillRect = (element: HTMLElement): DOMRect => {
  const rect = element.getBoundingClientRect();
  const styles = window.getComputedStyle(element);
  const pad = styles.getPropertyValue('--_blok-slash-search-pad').trim();

  if (pad === '') {
    return rect;
  }

  const px = (value: string): number => parseFloat(value) || 0;
  const reach = px(styles.getPropertyValue('--_blok-slash-search-reach').trim());
  const top = rect.top + px(styles.borderTopWidth) + px(styles.paddingTop) - px(pad);
  const bottom = rect.bottom - px(styles.borderBottomWidth) - px(styles.paddingBottom) + px(pad);

  return new DOMRect(rect.left - reach, top, rect.width + 2 * reach, bottom - top);
};

/**
 * Pick the DOMRect used to anchor the toolbox popover.
 * - Slash open with a slash-search pill present: use the pill's own rect so
 *   the popover sits below the pill's visual bottom — the same way plus-button
 *   anchors at the block's bottom. This keeps the popover-to-field gap equal
 *   between plus-search and slash-search.
 * - Slash open without a pill (e.g., nested container where the pill was not
 *   applied): use the caret rect directly.
 * - Plus button (or slash with degenerate caret): build a composite rect from
 *   the block's CONTENT element (horizontal bounds) and the block holder
 *   (vertical bounds). Using the holder's horizontal bounds would snap the
 *   popover to the editor's left viewport edge in layouts where the holder is
 *   wider than the centered content column.
 * @param params - anchor inputs
 * @param params.caretRect - current selection rect, if any
 * @param params.caretRectIsDegenerate - true when the caret rect is {0,0,0,0}
 * @param params.blockRect - the current block holder rect
 * @param params.contentElement - the current block's content element, if any
 * @param params.slashSearchElement - the slash-search pill element, if any
 */
const resolveAnchorRect = (params: {
  caretRect: DOMRect | undefined;
  caretRectIsDegenerate: boolean;
  blockRect: DOMRect | undefined;
  contentElement: HTMLElement | null;
  slashSearchElement: HTMLElement | null;
}): DOMRect | undefined => {
  const { caretRect, caretRectIsDegenerate, blockRect, contentElement, slashSearchElement } = params;

  if (slashSearchElement !== null) {
    const pillRect = paintedPillRect(slashSearchElement);

    if (pillRect.width > 0 || pillRect.height > 0) {
      /**
       * Tighten the visual gap below the pill without changing the popover's
       * own offset constant. The popover anchors at rect.bottom + 8; shrinking
       * the anchor height by this inset pulls the popover a few pixels closer
       * to the pill. Affects both slash-search and plus-search (same anchor).
       */
      const PILL_BOTTOM_INSET = 2;

      return new DOMRect(
        pillRect.left,
        pillRect.top,
        pillRect.width,
        Math.max(0, pillRect.height - PILL_BOTTOM_INSET)
      );
    }
  }

  if (caretRect !== undefined && !caretRectIsDegenerate) {
    return caretRect;
  }

  if (blockRect === undefined) {
    return undefined;
  }

  const contentRect = contentElement?.getBoundingClientRect();

  if (contentRect === undefined) {
    return blockRect;
  }

  return new DOMRect(contentRect.left, blockRect.top, contentRect.width, blockRect.height);
};

/**
 * Toolbox
 * This UI element contains list of Block Tools available to be inserted
 * It appears after click on the Plus Button
 * @implements {EventsDispatcher} with some events, see {@link ToolboxEvent}
 */
export class Toolbox extends EventsDispatcher<ToolboxEventMap> {
  /**
   * Returns True if Toolbox is Empty and nothing to show
   * @returns {boolean}
   */
  public get isEmpty(): boolean {
    return this.toolsToBeDisplayed.length === 0;
  }

  /**
   * Opening state
   * @type {boolean}
   */
  public opened = false;

  /**
   * Listeners util instance
   */
  protected listeners: Listeners = new Listeners();

  /**
   * Blok API
   */
  private api: API;

  /**
   * Popover instance. There is a util for vertical lists.
   * Null until initialized
   */
  private popover: Popover | null = null;

  /**
   * Hover card beside the popover; desktop only.
   */
  private preview: ToolboxPreview | null = null;

  private stopPreviewTracking: (() => void) | null = null;

  /**
   * Entry previews by popover item name, rebuilt with the item list.
   */
  private previewConfigs = new Map<string, ToolboxPreviewConfig>();

  /**
   * List of Tools available. Some of them will be shown in the Toolbox
   */
  private tools: ToolsCollection<BlockToolAdapter>;

  /**
   * Cache for tools to be displayed
   */
  private _toolsToBeDisplayed: BlockToolAdapter[] | undefined;

  /**
   * Cache for toolbox items to be displayed
   */
  private _toolboxItemsToBeDisplayed: PopoverItemParams[] | undefined;

  /**
   * Text labels used in the Toolbox. Should be passed from the i18n module
   */
  private i18nLabels: Record<ToolboxTextLabelsKeys, string>;

  /**
   * I18n instance for translations
   */
  private i18n: I18nInstance & { getLocale?(): string };

  /**
   * Current module HTML Elements
   */
  private nodes: {
    toolbox: HTMLElement;
  } ;

  /**
   * CSS styles
   * @deprecated Use data attributes for identification instead
   */
  private static get CSS(): {
    toolbox: string;
    } {
    return {
      toolbox: '',
    };
  }

  /**
   * Element relative to which the popover should be positioned
   */
  private triggerElement?: HTMLElement;

  /**
   * Optional element whose left edge is used for horizontal popover alignment.
   */
  private leftAlignElement?: HTMLElement;

  /**
   * Stable id applied to the popover's listbox (items) container so the block's
   * combobox contentEditable can reference it via `aria-controls`.
   */
  private listboxId?: string;

  /**
   * The block element currently being listened to for inline slash search
   */
  private currentBlockForSearch: HTMLElement | null = null;

  /**
   * Cached contentEditable element for the current block being searched.
   * Avoids repeated DOM queries on each input event.
   */
  private currentContentEditable: Element | null = null;

  /**
   * Accessible name replaced while the contentEditable owns the listbox.
   */
  private previousContentEditableAriaLabel: string | null = null;

  /**
   * Tool names hidden for the duration of this opening because the block being
   * inserted would land somewhere that does not permit them — a table cell
   * (the Table tool's `restrictedTools`) or a container declaring
   * `static childTools`. Kept so close() restores exactly what open() hid.
   */
  private restrictedToolNames: string[] = [];

  /**
   * Whether the toolbox was opened in slash-search mode (via "/" key or existing slash paragraph).
   * When false (opened via plus button), the input filter uses the full block text as the query
   * instead of requiring a leading "/" and does not close on missing slash.
   */
  private openedWithSlash = true;

  /**
   * Whether the menu is open for a "/" search (not opened by the + button).
   */
  public get openedBySlash(): boolean {
    return this.opened && this.openedWithSlash;
  }

  /**
   * Plain-text offsets of the most recently typed "/query" within the searched
   * block (slash mode only): `start` is the slash position, `end` is the caret.
   * Tracked on every input so that — when a tool is picked, even via a mouse
   * click that has since moved the caret — the toolbox knows exactly which span
   * to strip and whether any real content remains around it. Null until the
   * first slash-mode input event after opening.
   */
  private slashQuerySpan: { start: number; end: number } | null = null;

  /**
   * Plain-text offset of the "/" that opened the menu. Later slashes are part
   * of the query, so the query starts here, not at the last "/".
   */
  private openingSlashIndex: number | null = null;

  /**
   * Inline span around the typed "/query" when the block has other text.
   * The pill and its placeholder must sit at the "/", not at the block's end,
   * so they live on this span instead of the whole contentEditable.
   * Null when the "/query" is the whole block (the contentEditable is the pill).
   */
  private slashPill: HTMLElement | null = null;

  /**
   * Names of the block-color command items appended to the toolbox. Tracked so
   * they can be shown/hidden per-open depending on whether the current block
   * supports block-level color.
   */
  private colorCommandNames: string[] = [];

  /**
   * Entry names per rendered section, in section render order. Populated only
   * when sectioning is active (some entry declared a `section`). Used to hide
   * a section header once every entry under it is hidden.
   */
  private sectionEntryNames = new Map<string, string[]>();

  /**
   * Entry names currently hidden via toggleItemHiddenByName (table-cell
   * restrictions, color gating). Basis for section header visibility.
   */
  private hiddenEntryNames = new Set<string>();

  /**
   * Section header item names currently hidden. Tracked so header visibility
   * is only toggled on transitions — toggleItemHiddenByName must not fire
   * when nothing changed.
   */
  private hiddenSectionHeaders = new Set<string>();

  /**
   * Tools whose entry gets a second "<Tool> · Turn into" row while searching.
   * Notion has one for every type; Blok has it for the callout so far.
   * With such a row, the plain row always inserts and the Turn into row converts.
   */
  private static readonly TURN_INTO_ROW_TOOLS: ReadonlySet<string> = new Set(['callout']);

  /** Selects a block, as a whole, the way the block menu's Turn into leaves it. */
  private readonly selectBlock: ((block: BlockAPI) => void) | undefined;

  /** Holds the undo step while a pick waits on its picker; returns the release. */
  private readonly holdStep: (() => () => void) | undefined;

  /** Popover names of the "· Turn into" rows. */
  private turnIntoEntryNames: string[] = [];

  /** Entries that only a typed query shows (`searchOnly`). */
  private searchOnlyEntries: Array<{ name: string; toolName: string }> = [];

  /** Rows of the suggested group. A query hides them: their entries are found in the list. */
  private suggestedEntries: Array<{ name: string; toolName: string }> = [];

  /** Where the last picks are kept; null turns the suggested group off. */
  private readonly recentsKey: string | null;

  /** Entries a suggested group can show. Empty when the menu has no groups. */
  private suggestableNames = new Set<string>();

  /** Whether the block the menu opened in can be turned into another type. */
  private canTurnIntoHere = false;

  /**
   * Toolbox constructor
   * @param options - available parameters
   * @param options.api - Blok API methods
   * @param options.tools - Tools available to check whether some of them should be displayed at the Toolbox or not
   * @param options.i18n - I18n instance for translations
   * @param options.triggerElement - Element relative to which the popover should be positioned
   * @param options.leftAlignElement - Element whose left edge is used for horizontal popover alignment
   */
  constructor({ api, tools, i18nLabels, i18n, triggerElement, leftAlignElement, listboxId, selectBlock, holdStep, recentsKey = recentsKeyOf(undefined) }: {
    api: API;
    tools: ToolsCollection<BlockToolAdapter>;
    i18nLabels: Record<ToolboxTextLabelsKeys, string>;
    i18n: I18nInstance & { getLocale?(): string };
    triggerElement?: HTMLElement;
    leftAlignElement?: HTMLElement;
    listboxId?: string;
    selectBlock?: (block: BlockAPI) => void;
    holdStep?: () => () => void;
    recentsKey?: string | null;
  }) {
    super();

    this.selectBlock = selectBlock;
    this.holdStep = holdStep;

    this.api = api;
    this.tools = tools;
    this.i18nLabels = i18nLabels;
    this.i18n = i18n;
    this.triggerElement = triggerElement;
    this.leftAlignElement = leftAlignElement;
    this.listboxId = listboxId;
    this.recentsKey = recentsKey;

    this.enableShortcuts();

    this.nodes = {
      toolbox: Dom.make('div'),
    };
    this.nodes.toolbox.setAttribute('data-blok-testid', 'toolbox');

    this.initPopover();

    this.api.events.on(BlokMobileLayoutToggled, this.handleMobileLayoutToggle);
  }

  /**
   * Updates the element used for horizontal popover alignment.
   * Called when the toolbar moves to a new block so the popover
   * aligns with the block's content element rather than the toolbar's own wrapper.
   * @param element - block content element to align against
   */
  public updateLeftAlignElement(element: HTMLElement | undefined): void {
    this.leftAlignElement = element;

    if (this.popover !== null && 'setLeftAlignElement' in this.popover) {
      (this.popover as { setLeftAlignElement: (el: HTMLElement | undefined) => void }).setLeftAlignElement(element);
    }
  }

  /**
   * Applies or clears callout background color on the popover's search input.
   * When the toolbox opens inside a callout with a custom background, the search
   * input container should match the callout background instead of its default.
   *
   * @param color - the callout background CSS value, or null to clear
   */
  public setCalloutBackground(color: string | null): void {
    const popoverEl = this.popover?.getElement();

    if (!popoverEl) {
      return;
    }

    if (color) {
      popoverEl.style.setProperty('--_blok-search-input-bg', `light-dark(color-mix(in srgb, ${color} 70%, white), color-mix(in srgb, ${color} 85%, white))`);
    } else {
      popoverEl.style.removeProperty('--_blok-search-input-bg');
    }
  }

  /**
   * Returns root block settings element
   */
  public getElement(): HTMLElement | null {
    return this.nodes.toolbox;
  }

  /**
   * Checks if the element is contained in the Toolbox or its Popover
   * @param element - element to check
   */
  public contains(element: HTMLElement): boolean {
    if (this.nodes.toolbox.contains(element)) {
      return true;
    }

    if (this.popover?.getElement().contains(element)) {
      return true;
    }

    return false;
  }

  /**
   * Returns true if the Toolbox has the Flipper activated and the Flipper has selected button
   */
  public hasFocus(): boolean | undefined {
    if (this.popover === null) {
      return;
    }

    return 'hasFocus' in this.popover ? this.popover.hasFocus() : undefined;
  }

  /**
   * Destroy Module
   */
  public destroy(): void {
    super.destroy();
    this.pickAbort?.abort();
    this.filterResetHandle?.cancel();
    this.filterResetHandle = null;

    if (this.nodes && this.nodes.toolbox) {
      this.nodes.toolbox.remove();
    }

    this.removeAllShortcuts();
    this.popover?.off(PopoverEvent.Closed, this.onPopoverClose);
    // The closed menu stays in the body from idle on.
    this.popover?.destroy();
    this.popover = null;
    this.listeners.destroy();
    this.api.events.off(BlokMobileLayoutToggled, this.handleMobileLayoutToggle);
  }

  /**
   * Toolbox Tool's button click handler
   * @param toolName - tool type to be activated
   * @param blockDataOverrides - Block data predefined by the activated Toolbox item
   */
  public async toolButtonActivated(toolName: string, blockDataOverrides?: BlockToolData): Promise<void> {
    await this.insertNewBlock(toolName, blockDataOverrides);
  }

  /**
   * Open Toolbox with Tools
   * @param withSlash - When true (default), inline search requires "/" and closes on its removal.
   *                    When false (plus button), the full block text is used as the filter query.
   */
  public open(withSlash = true): void {
    if (this.isEmpty) {
      return;
    }

    this.flushFilterReset();
    // Before anything below touches the menu's rows.
    this.syncPhoneForm(withSlash);

    const currentBlock = this.api.blocks.getBlockByIndex(this.api.blocks.getCurrentBlockIndex());

    /**
     * Hide tools the insertion target does not permit: the Table tool's
     * cell restrictions (headers, nested tables) and any container's own
     * `static childTools` allow/deny list.
     */
    this.restrictedToolNames = this.resolveRestrictedToolNames(currentBlock);

    if (this.restrictedToolNames.length > 0) {
      this.toggleRestrictedToolsHidden(this.restrictedToolNames, true);
    }

    /**
     * Block-color commands only make sense for blocks that render block-level
     * color (paragraph, header, …). Show them just for those; hide otherwise.
     */
    this.toggleColorCommandsHidden(!this.blockSupportsBlockColor(currentBlock));

    /**
     * "· Turn into" rows show only for a typed query, and only where the block
     * can become another type (a text block, not an image or a table).
     */
    this.canTurnIntoHere = this.blockTurnsIntoOthers(currentBlock);
    this.syncSearchOnlyRows('');

    /**
     * Always anchor the popover to a rect derived from the current context,
     * never from the trigger element (plus button). The trigger rect is fragile:
     * it can be hidden, offscreen, misaligned with the caret in nested containers
     * (table cells, toggles, callouts), or detached from the block when the plus
     * button sits at the block's top edge while the caret is elsewhere.
     *
     * - Slash open ("/"): anchor at the caret rect so the menu appears next to
     *   what the user is typing, in any block type at any nesting depth.
     * - Plus button open: build a composite rect that uses the block's CONTENT
     *   element for horizontal bounds (so the menu aligns with the visible
     *   content column) and the block holder for vertical bounds (so the menu
     *   sits below the block). Using the holder rect for horizontal bounds
     *   snapped the menu to the editor's left viewport edge whenever the holder
     *   was wider than the centered content column.
     *
     * Set the position BEFORE show() so the first paint is already correct —
     * popover.show() reads `params.position` via calculatePosition() and uses
     * it instead of the trigger rect when present.
     */
    /**
     * Attach the slash-search pill styling BEFORE computing the anchor rect so
     * getBoundingClientRect reflects the pill's applied margin/padding — the
     * popover gap is calculated from that rect and must not predate the class
     * application.
     */
    /**
     * A second open while open (the toolbar is hidden, so nothing closed us
     * first) must undo the first one's pill and ARIA, or close() can only
     * undo the last one.
     */
    if (this.opened) {
      this.stopListeningToBlockInput();
    }

    this.startListeningToBlockInput(withSlash);

    if (this.popover instanceof PopoverDesktop) {
      const blockRect = currentBlock?.holder.getBoundingClientRect();
      const caretRect = withSlash ? SelectionUtils.rect : undefined;
      const caretRectIsDegenerate = caretRect !== undefined
        && caretRect.width === 0
        && caretRect.height === 0
        && caretRect.x === 0
        && caretRect.y === 0;

      const anchorRect = resolveAnchorRect({
        caretRect,
        caretRectIsDegenerate,
        blockRect,
        contentElement: currentBlock?.holder
          .querySelector<HTMLElement>(`[${DATA_ATTR.elementContent}]`) ?? null,
        slashSearchElement: currentBlock?.holder
          .querySelector<HTMLElement>(`[${DATA_ATTR.slashSearch}]`) ?? null,
      });

      if (anchorRect !== undefined) {
        const positionUpdate: PopoverPositionUpdate = currentBlock === undefined
          ? { positionLifecycle: 'dismiss-on-nested-scroll' }
          : { positionContext: currentBlock.holder };

        this.popover.updatePosition(anchorRect, positionUpdate);
      }
    }

    this.popover?.show();

    this.openedWithSlash = withSlash;
    this.slashQuerySpan = null;
    this.opened = true;
    this.emit(ToolboxEvent.Opened);
  }

  /**
   * Close Toolbox
   */
  public close(): void {
    if (this.restrictedToolNames.length > 0) {
      this.toggleRestrictedToolsHidden(this.restrictedToolNames, false);
      this.restrictedToolNames = [];
    }

    this.stopListeningToBlockInput({ deferFilterReset: true });
    this.popover?.hide();

    /**
     * Only emit Closed event when the toolbox was actually open.
     * This prevents spurious Closed events (and their side-effects such as
     * caret restoration) when close() is called as routine cleanup (e.g.
     * during cross-block selection, block deletion, or toolbar dismissal)
     * even though the toolbox was never shown.
     */
    if (!this.opened) {
      return;
    }

    this.opened = false;
    this.emit(ToolboxEvent.Closed);
    this.refreshSuggestions();
  }

  /**
   * Close Toolbox
   */
  public toggle(): void {
    if (!this.opened) {
      this.open();
    } else {
      this.close();
    }
  }

  /**
   * Destroys existing popover instance and contructs the new one.
   */
  public handleMobileLayoutToggle = (): void  => {
    this.destroyPopover();
    this.initPopover();
  };

  /**
   * Replaces the snapshotted label set.
   *
   * `i18nLabels` is resolved by the Toolbar and handed over as strings, so it
   * survives a runtime locale change unchanged. Pair it with
   * {@link refreshItems} to rebuild the popover against the new labels.
   * @param labels - freshly translated labels
   */
  public setI18nLabels(labels: Record<ToolboxTextLabelsKeys, string>): void {
    this.i18nLabels = labels;
  }

  /**
   * Drops the cached tool/item lists and rebuilds the popover so runtime
   * changes to a tool's `toolbox` setting (via `tools.update`) become visible
   * without recreating the editor.
   */
  public refreshItems(): void {
    // Shortcuts are registered per displayed tool, so they must be re-synced
    // with the recomputed list: a gated tool's insertion shortcut is removed,
    // a re-enabled tool's shortcut is registered.
    this.removeAllShortcuts();
    this._toolsToBeDisplayed = undefined;
    this._toolboxItemsToBeDisplayed = undefined;
    this.destroyPopover();
    this.initPopover();
    this.enableShortcuts();
  }

  /**
   * A phone has two forms: a sheet for the plus button, and a card at the caret for a typed "/".
   * The sheet takes the focus, so nothing could be typed after the slash.
   */
  private syncPhoneForm(withSlash: boolean): void {
    if (!isMobileScreen() || withSlash === this.popover instanceof PopoverDesktop) {
      return;
    }
    this.destroyPopover();
    this.initPopover(withSlash);
  }

  /**
   * Creates toolbox popover and appends it inside wrapper element
   * @param phoneCard - on a phone, the card of a typed slash instead of the sheet
   */
  private initPopover(phoneCard = false): void {
    // A new menu shows every row until it is told to hide some.
    this.hiddenEntryNames = new Set();
    this.hiddenSectionHeaders = new Set();
    const onPhone = isMobileScreen();
    const PopoverClass = onPhone && !phoneCard ? PopoverMobile : PopoverDesktop;
    const width = onPhone ? 'min(var(--blok-phone-card), 100vw - 24px)' : menuWidthPx('toolbox', this.i18n.getLocale?.());

    this.popover = new PopoverClass({
      trigger: this.triggerElement || this.nodes.toolbox,
      leftAlignElement: this.leftAlignElement,
      messages: {
        back: this.i18n.t('a11y.back'),
        nothingFound: this.i18nLabels.nothingFound,
        search: this.i18nLabels.filter,
        actions: this.i18n.t(PopoverClass === PopoverMobile ? 'a11y.insertBlock' : 'popover.actions'),
        close: this.i18n.t('find.close'),
        filteredResults: this.i18n.t('popover.filteredResults'),
        searchResults: this.i18n.t('a11y.searchResults'),
      },
      items: this.toolboxItemsToBeDisplayed,
      handleContentEditableNavigation: true,
      // A phone shows a full-width sheet.
      ...(PopoverClass === PopoverDesktop ? { width } : {}),
      // The Toolbox is a searchable combobox surface: render the items as an
      // ARIA listbox (options), not a menu, and give it a stable id so the
      // block's combobox contentEditable can point aria-controls at it.
      listbox: true,
      listboxId: this.listboxId,
    });

    this.popover.on(PopoverEvent.Closed, this.onPopoverClose);
    this.popover.getElement().setAttribute('data-blok-testid', 'toolbox-popover');

    if (this.popover instanceof PopoverMobile) {
      this.popover.getElement().setAttribute(DATA_ATTR.popoverSheetTiles, '');
    }
    if (this.popover instanceof PopoverDesktop) {
      if (onPhone) {
        this.popover.getElement().setAttribute('data-blok-phone-card', '');
        this.popover.getElement().style.setProperty('--max-height', 'var(--blok-phone-card-height)');
      }
      // Its live height matched the size clone on every filter keystroke tried.
      this.popover.readsLiveSizeWhileFiltering = true;
      this.initPreview(this.popover);
      // research/30 §B7c. "esc" names the key, so it is not translated.
      this.popover.setFooter({ label: this.i18n.t('toolbox.closeMenu'), shortcut: 'esc', onActivate: () => this.close() });

      const popover = this.popover;

      // Measured as every open shows it: no query, so no "Turn into" rows.
      // A rebuilt or destroyed menu drops this one.
      whenIdle(() => {
        if (this.popover === popover && !this.opened) {
          this.syncSearchOnlyRows('');
          popover.prewarmSize();
          // Its own idle task: each of the two styles the whole menu.
          whenIdle(() => {
            if (this.popover === popover && !this.opened) {
              popover.premountClosed?.();
            }
          });
        }
      });
    }
  }

  /**
   * Shows the entry's hover card for the row under the pointer.
   * @param popover - the desktop toolbox popover
   */
  private initPreview(popover: PopoverDesktop): void {
    const preview = new ToolboxPreview({ translate: (key, params) => this.i18n.t(key, params) });
    const surface = popover.getElement().querySelector<HTMLElement>(`[${DATA_ATTR.popoverContainer}]`) ?? popover.getElement();

    this.preview = preview;
    this.stopPreviewTracking = popover.onCurrentItemChange((current) => {
      const config = current?.name === undefined ? undefined : this.previewConfigs.get(current.name);

      // A section label sits between two entries: the pointer is passing through, so keep the card.
      if (current?.source === 'pointer' && current.name?.startsWith(Toolbox.sectionHeaderName('')) === true) {
        return;
      }

      // Pointer only: typing a query and arrow keys also move the current row.
      if (current === null || current.source !== 'pointer' || config === undefined) {
        preview.hide();

        return;
      }

      preview.show({ item: current.element, surface, config });
    });
  }

  /**
   * Destroys popover instance and removes it from DOM
   */
  private destroyPopover(): void {
    this.stopPreviewTracking?.();
    this.stopPreviewTracking = null;
    this.preview?.destroy();
    this.preview = null;

    if (this.popover !== null) {
      this.popover.hide();
      this.popover.off(PopoverEvent.Closed, this.onPopoverClose);
      this.popover.destroy();
      this.popover = null;
    }

    if (this.nodes.toolbox !== null) {
      this.nodes.toolbox.innerHTML = '';
    }
  }

  /**
   * Handles popover close event
   */
  private onPopoverClose = (): void => {
    /**
     * Only handle the Closed event when the toolbox was actually open.
     * The popover can fire Closed during routine cleanup (e.g. when Toolbar.close()
     * is called unconditionally as part of CBS, block deletion, etc.), even though
     * the toolbox was never shown. Emitting ToolboxEvent.Closed in those cases
     * triggers side-effects (like caret restoration) that break cross-block selection.
     */
    if (!this.opened) {
      return;
    }

    if (this.restrictedToolNames.length > 0) {
      this.toggleRestrictedToolsHidden(this.restrictedToolNames, false);
      this.restrictedToolNames = [];
    }

    this.stopListeningToBlockInput({ deferFilterReset: true });
    this.opened = false;
    this.emit(ToolboxEvent.Closed);
    this.refreshSuggestions();
  };

  /**
   * Tool names the block about to be inserted may not use, given where it would
   * land. Two independent sources, unioned:
   *
   * - the Table tool's `restrictedTools` registry, scoped by the ANCESTOR test
   *   `isInsideTableCell` (a cell's content is nested arbitrarily deep);
   * - the DIRECT parent container's own `static childTools` allow/deny list —
   *   the generic mechanism any tool can declare.
   * @param currentBlock - the block the toolbox was opened on
   */
  private resolveRestrictedToolNames(currentBlock: BlockAPI | undefined): string[] {
    const insideTableCell = currentBlock !== undefined
      && currentBlock.holder.closest('[data-blok-table-cell-blocks]') !== null;

    const fromTableCell = insideTableCell ? getRestrictedTools() : [];

    const parentId = currentBlock?.parentId ?? null;
    const parentName = parentId === null ? undefined : this.api.blocks.getById(parentId)?.name;
    const parentAdapter = parentName === undefined
      ? undefined
      : this.api.tools.getBlockTools().find((tool) => tool.name === parentName);

    const fromContainer = restrictedChildToolNames(
      parentAdapter?.childTools,
      this.toolsToBeDisplayed.map((tool) => tool.name)
    );

    return [...new Set([...fromTableCell, ...fromContainer])];
  }

  /**
   * Toggles hidden state for all popover items belonging to restricted tools.
   * Matches by tool registration name so that tools with custom entry names
   * (e.g., list tool with entries named bulleted-list, numbered-list, check-list)
   * are correctly restricted.
   * @param restrictedTools - tool names to toggle
   * @param isHidden - true to hide their toolbox entries, false to show them
   */
  private toggleRestrictedToolsHidden(restrictedTools: string[], isHidden: boolean): void {
    for (const tool of this.toolsToBeDisplayed) {
      if (!restrictedTools.includes(tool.name)) {
        continue;
      }

      const toolboxEntries = tool.toolbox;

      if (!toolboxEntries) {
        continue;
      }

      const entries = Array.isArray(toolboxEntries) ? toolboxEntries : [toolboxEntries];

      for (const entry of entries) {
        const entryName = entry.name ?? tool.name;

        this.toggleEntryHidden(entryName, isHidden);
      }
    }

    this.syncSectionHeadersHidden();
  }

  /**
   * Shows or hides every block-color command item in one pass.
   * @param isHidden - true to hide the color commands, false to show them
   */
  private toggleColorCommandsHidden(isHidden: boolean): void {
    for (const name of this.colorCommandNames) {
      this.toggleEntryHidden(name, isHidden);
    }

    this.syncSectionHeadersHidden();
  }

  /**
   * Toggles one entry's hidden state in the popover and records it, so
   * section header visibility can be derived from the hidden set.
   * @param entryName - popover item name to toggle
   * @param isHidden - true to hide the entry, false to show it
   */
  private toggleEntryHidden(entryName: string, isHidden: boolean): void {
    this.popover?.toggleItemHiddenByName(entryName, isHidden);

    if (isHidden) {
      this.hiddenEntryNames.add(entryName);
    } else {
      this.hiddenEntryNames.delete(entryName);
    }
  }

  /**
   * Hides a section header once EVERY entry under it is hidden, and restores
   * it when any entry comes back. Toggles only on transitions so no popover
   * call is made when nothing changed.
   */
  private syncSectionHeadersHidden(): void {
    for (const [section, entryNames] of this.sectionEntryNames) {
      const headerName = Toolbox.sectionHeaderName(section);
      const shouldHide = entryNames.length > 0 && entryNames.every((name) => this.hiddenEntryNames.has(name));
      const isHidden = this.hiddenSectionHeaders.has(headerName);

      if (shouldHide === isHidden) {
        continue;
      }

      if (shouldHide) {
        this.hiddenSectionHeaders.add(headerName);
      } else {
        this.hiddenSectionHeaders.delete(headerName);
      }

      this.popover?.toggleItemHiddenByName(headerName, shouldHide);
    }
  }

  /**
   * Whether the given block renders block-level color, i.e. its tool opts into
   * the color data fields via the shared block-color sanitize config. Used to
   * gate the block-color slash commands so they only appear where they apply.
   * @param block - the block to test (typically the current block)
   */
  private blockSupportsBlockColor(block: BlockAPI | undefined): boolean {
    if (block === undefined) {
      return false;
    }

    return this.toolSupportsBlockColor(this.tools.get(block.name));
  }

  /**
   * Whether a tool opts into block-level color, detected by the color data
   * fields appearing in its sanitize config (spread in via BLOCK_COLOR_SANITIZE).
   * @param tool - tool adapter to test (may be undefined)
   */
  private toolSupportsBlockColor(tool: BlockToolAdapter | undefined): boolean {
    const sanitize = tool?.sanitizeConfig;

    if (sanitize === undefined || sanitize === null) {
      return false;
    }

    return 'textColor' in sanitize || 'backgroundColor' in sanitize;
  }

  /**
   * Recolors the CURRENT block (text or background) in response to a block-color
   * slash command, instead of inserting a new block. The typed "/query" is
   * stripped first so it is not persisted, then the color field is merged into
   * the block's data (undefined clears it), which re-renders with the color
   * applied. The caret is restored and the toolbar closed.
   * @param field - which color field to set
   * @param value - preset name to apply, or undefined to clear it
   */
  private async applyBlockColorCommand(field: keyof BlockColorData, value: string | undefined): Promise<void> {
    const currentBlockIndex = this.api.blocks.getCurrentBlockIndex();
    const currentBlock = this.api.blocks.getBlockByIndex(currentBlockIndex);

    if (!currentBlock) {
      return;
    }

    if (this.openedWithSlash) {
      const contentEditable = currentBlock.holder.querySelector<HTMLElement>('[contenteditable="true"]:not([data-blok-mutation-free])');

      if (contentEditable !== null) {
        this.stripSlashQuery(contentEditable, this.resolveSlashQuerySpan(contentEditable));
      }
    }

    await this.api.blocks.update(currentBlock.id, { [field]: value });

    this.api.caret.setToBlock(currentBlockIndex);
    this.api.toolbar.close({ setExplicitlyClosed: false });
  }

  /**
   * Returns list of tools that enables the Toolbox (by specifying the 'toolbox' getter)
   */
  private get toolsToBeDisplayed(): BlockToolAdapter[] {
    if (this._toolsToBeDisplayed) {
      return this._toolsToBeDisplayed;
    }

    const result: BlockToolAdapter[] = [];

    this.tools.forEach((tool) => {
      const toolToolboxSettings = tool.toolbox;

      if (toolToolboxSettings) {
        result.push(tool);
      }
    });

    this._toolsToBeDisplayed = result;

    return result;
  }

  /**
   * Returns list of items that will be displayed in toolbox
   */
  private get toolboxItemsToBeDisplayed(): PopoverItemParams[] {
    if (this._toolboxItemsToBeDisplayed) {
      return this._toolboxItemsToBeDisplayed;
    }

    /**
     * Maps tool data to popover item structure
     */
    const toPopoverItem = (toolboxItem: ToolboxConfigEntry, tool: BlockToolAdapter, displaySecondaryLabel = true): PopoverItemDefaultBaseParams => {
      // Get English title for search fallback
      const titleKey = toolboxItem.titleKey;
      const resolvedTitleKey = titleKey?.includes('.') ? titleKey : `toolNames.${titleKey}`;
      const englishTitleKey = titleKey ? resolvedTitleKey : undefined;
      const englishTitle = englishTitleKey
        ? this.api.i18n.getEnglishTranslation(englishTitleKey)
        : toolboxItem.title;

      // Merge library searchTerms with user-provided searchTerms
      const librarySearchTerms = toolboxItem.searchTerms ?? [];
      const userSearchTerms = tool.searchTerms ?? [];
      const mergedSearchTerms = [...new Set([...librarySearchTerms, ...userSearchTerms])];

      // Resolve translated search aliases from searchTermKeys
      for (const key of toolboxItem.searchTermKeys ?? []) {
        const fullKey = `searchTerms.${key}`;

        if (this.i18n.has(fullKey)) {
          mergedSearchTerms.push(this.i18n.t(fullKey));
        }
      }

      // Use entry-level shortcut if available, otherwise fall back to tool-level shortcut (for first entry only)
      const shortcut = toolboxItem.shortcut ?? (displaySecondaryLabel ? tool.shortcut : undefined);
      const name = toolboxItem.name ?? tool.name;

      if (toolboxItem.preview !== undefined) {
        this.previewConfigs.set(name, toolboxItem.preview);
      }

      return {
        icon: toolboxItem.icon,
        title: translateToolTitle(this.i18n, toolboxItem, tool.name),
        // A live host element (a portal target the adapter owns) renders in
        // place of the string title, tracking the host's own i18n.
        titleEl: toolboxItem.titleEl,
        name,
        onActivate: (): void => {
          if (this.recentsKey !== null) {
            recordRecentEntry(this.recentsKey, name);
          }
          void this.toolButtonActivated(tool.name, toolboxItem.data);
        },
        secondaryLabel: shortcut ? beautifyShortcut(shortcut) : '',
        englishTitle,
        searchTerms: mergedSearchTerms,
      };
    };

    const turnIntoNames: string[] = [];
    const searchOnlyEntries: Array<{ name: string; toolName: string }> = [];
    const entriesWithSections = this.toolsToBeDisplayed
      .reduce<SectionedToolboxEntry[]>((acc, tool) => {
        const { toolbox } = tool;

        if (toolbox === undefined) {
          return acc;
        }

        const items = Array.isArray(toolbox) ? toolbox : [ toolbox ];

        items.forEach((item, index) => {
          // Unknown section values (possible from untyped JS configs) fall
          // back to the trailing unlabeled group instead of breaking order.
          const section = item.section !== undefined && Toolbox.SECTION_ORDER.includes(item.section) ? item.section : undefined;
          const params = toPopoverItem(item, tool, index === 0);

          acc.push({
            params: section !== undefined && Toolbox.SEARCH_SUFFIX_SECTIONS.has(section)
              ? { ...params, searchSuffix: this.i18n.t(Toolbox.SECTION_TITLE_KEYS[section]) }
              : params,
            name: item.name ?? tool.name,
            toolName: tool.name,
            section,
          });

          if (item.searchOnly === true) {
            searchOnlyEntries.push({ name: item.name ?? tool.name, toolName: tool.name });
          }

          if (index === 0 && Toolbox.TURN_INTO_ROW_TOOLS.has(tool.name)) {
            const name = `${tool.name}-turn-into`;

            turnIntoNames.push(name);
            acc.push({
              params: {
                ...params,
                name,
                secondaryLabel: '',
                searchSuffix: this.i18n.t('popover.convertTo'),
                onActivate: (): void => {
                  void this.turnCurrentBlockInto(tool.name);
                },
              },
              name,
              toolName: tool.name,
              section,
            });
          }
        });

        return acc;
      }, []);

    this.sectionEntryNames = new Map();
    this.hiddenEntryNames = new Set();
    this.hiddenSectionHeaders = new Set();
    this.turnIntoEntryNames = turnIntoNames;
    this.searchOnlyEntries = searchOnlyEntries;
    this.suggestedEntries = [];
    this.suggestableNames = new Set();

    /**
     * Sectioning is opt-in per entry: with no declared sections the toolbox
     * stays a flat list (back-compat for hosts registering only custom tools).
     */
    const sectioningActive = entriesWithSections.some((entry) => entry.section !== undefined);
    const result: PopoverItemParams[] = sectioningActive
      ? this.buildSectionedItems(entriesWithSections)
      : entriesWithSections.map((entry) => entry.params);

    /**
     * Append flat block-color commands ("Red Background", "Orange Text color", …)
     * so the slash menu can recolor the CURRENT block. Unlike tool entries these
     * do not insert a block — their onActivate recolors in place. Only added when
     * a color-capable tool is registered, and only shown when the current block
     * itself supports block color (gated on open).
     */
    const anyToolSupportsColor = Array.from(this.tools.values()).some((tool) => this.toolSupportsBlockColor(tool));

    if (anyToolSupportsColor) {
      const colorEntries = getBlockColorToolboxEntries(this.api.i18n);

      this.colorCommandNames = colorEntries.map((entry) => entry.name);

      if (sectioningActive) {
        result.push(this.buildSectionHeaderItem('color'));
        this.sectionEntryNames.set('color', [ ...this.colorCommandNames ]);
      }

      colorEntries.forEach((entry) => {
        result.push({
          icon: entry.icon,
          title: entry.title,
          name: entry.name,
          onActivate: (): void => {
            void this.applyBlockColorCommand(entry.field, entry.value);
          },
          secondaryLabel: '',
          englishTitle: entry.englishTitle,
          searchTerms: entry.searchTerms,
        });
      });
    }

    this._toolboxItemsToBeDisplayed = result;

    return result;
  }

  /** Rows in the suggested group. */
  private static readonly SUGGESTED_LIMIT = 4;

  /**
   * Fixed render order of the labeled toolbox sections.
   */
  private static readonly SECTION_ORDER: string[] = ['basic', 'media', 'database', 'advanced'];

  /**
   * Sections whose entries read "· <section>" in search results. Notion
   * suffixes its Database rows but not Basic blocks or Media (research/28 §1b, §2).
   */
  private static readonly SEARCH_SUFFIX_SECTIONS: ReadonlySet<string> = new Set(['database']);

  /**
   * i18n keys of the section header labels. 'color' is toolbox-internal: it
   * labels the block-color commands and is not part of the public
   * ToolboxSection union.
   */
  private static readonly SECTION_TITLE_KEYS: Record<string, string> = {
    suggested: 'toolbox.sectionSuggested',
    basic: 'toolbox.sectionBasic',
    media: 'toolbox.sectionMedia',
    database: 'toolbox.sectionDatabase',
    advanced: 'toolbox.sectionAdvanced',
    color: 'toolbox.sectionColor',
  };

  /**
   * Popover item name of a section's header, used to toggle its visibility.
   * @param section - section id
   */
  private static sectionHeaderName(section: string): string {
    return `toolbox-section-${section}`;
  }

  /**
   * Assembles the grouped list: labeled known sections in fixed order, then
   * unsectioned entries behind a plain separator. Also records each section's
   * entry names for header-visibility syncing.
   * @param entries - flat toolbox entries with their resolved section
   */
  private buildSectionedItems(entries: SectionedToolboxEntry[]): PopoverItemParams[] {
    const result: PopoverItemParams[] = this.buildSuggestedItems(entries);

    for (const section of Toolbox.SECTION_ORDER) {
      const sectionEntries = entries.filter((entry) => entry.section === section);

      if (sectionEntries.length === 0) {
        continue;
      }

      result.push(this.buildSectionHeaderItem(section, result.length === 0));
      this.sectionEntryNames.set(section, sectionEntries.map((entry) => entry.name));
      result.push(...sectionEntries.map((entry) => entry.params));
    }

    const unsectioned = entries.filter((entry) => entry.section === undefined);

    if (unsectioned.length > 0) {
      result.push({ type: PopoverItemType.Separator });
      result.push(...unsectioned.map((entry) => entry.params));
    }

    return result;
  }

  /**
   * The group of last picks on top of the menu, empty before the first pick.
   * @param entries - flat toolbox entries
   */
  private buildSuggestedItems(entries: SectionedToolboxEntry[]): PopoverItemParams[] {
    this.suggestableNames = new Set(entries.map(({ name }) => name));

    const picked = this.lastPicks().flatMap((recent) => entries.find(({ name }) => name === recent) ?? []);

    if (picked.length === 0) {
      return [];
    }

    this.suggestedEntries = picked.map(({ name, toolName }) => ({ name: `suggested-${name}`, toolName }));
    this.sectionEntryNames.set('suggested', this.suggestedEntries.map(({ name }) => name));

    return [
      this.buildSectionHeaderItem('suggested', true),
      ...picked.map(({ params, name }) => {
        const preview = this.previewConfigs.get(name);

        if (preview !== undefined) {
          this.previewConfigs.set(`suggested-${name}`, preview);
        }

        // A live title is one element, so it stays with the row in its own group.
        return { ...params, name: `suggested-${name}`, titleEl: undefined };
      }),
    ];
  }

  /** The picks this menu can show, newest first. */
  private lastPicks(): string[] {
    return this.recentsKey === null
      ? []
      : recentEntryNames(this.recentsKey).filter((name) => this.suggestableNames.has(name)).slice(0, Toolbox.SUGGESTED_LIMIT);
  }

  /**
   * Rebuilds the closed menu when the browser is idle, if the last picks
   * changed, here or in another editor.
   */
  private refreshSuggestions(): void {
    if (this.recentsKey === null) {
      return;
    }

    // Later than the longest closing motion, which a rebuild would cut off.
    setTimeout(() => {
      whenIdle(() => {
        const shown = this.suggestedEntries.map(({ name }) => name.slice('suggested-'.length));

        if (this.opened || this.popover === null || this.lastPicks().join() === shown.join()) {
          return;
        }

        this._toolboxItemsToBeDisplayed = undefined;
        this.destroyPopover();
        this.initPopover();
      });
    }, 400);
  }

  /**
   * Builds the labeled header rendered above a section's entries. An Html
   * popover item: skipped by keyboard navigation because the popover derives
   * focus stops from an Html item's inner controls only (see
   * PopoverDesktop#getFlippableElementsForItem) and a header has none, so it
   * must stay control-less. It is also hidden automatically while a search
   * query is active — during search the list is re-ranked flat, so static
   * group labels would mislabel it.
   * @param section - section id the header labels
   * @param isFirst - true for the topmost header, which sits right under the
   * popover's own top padding and so needs less of its own
   */
  private buildSectionHeaderItem(section: string, isFirst = false): PopoverItemParams {
    const element = document.createElement('div');

    // Same visual language as the search-time group labels in PopoverDesktop.
    // No opacity modifier: the label gray sits just above 4.5:1 (4.82:1 light,
    // 5.45:1 dark), so any fade drops it below AA.
    element.className = `pl-2 pr-3 ${isFirst ? 'pt-0.5' : 'pt-2.5'} pb-2 text-xs font-medium text-text-soft cursor-default`;
    // The toolbox popover renders its items container as role="listbox", which
    // may only own `option` and `group` — a role="separator" header is an
    // invalid owned child (axe: aria-required-children). role="presentation"
    // makes the header transparent to that ownership walk while its text stays
    // readable; the label cannot become a real `group` instead, because search
    // re-ranking (PopoverDesktop#reorderItemsByRank) reparents every option
    // straight back into the flat items container.
    element.setAttribute('role', 'presentation');
    element.setAttribute('data-blok-testid', 'toolbox-section-title');
    element.setAttribute(DATA_ATTR.menuLabel, '');
    // In a span, so the text's own box leaves out the line above it.
    const name = document.createElement('span');

    name.textContent = this.i18n.t(Toolbox.SECTION_TITLE_KEYS[section]);
    element.append(name);

    if (!isFirst) {
      // A line inside the header, not a Separator item: role="separator" is an
      // invalid owned child of the listbox, and it hides with the header.
      const divider = document.createElement('div');

      divider.className = 'h-px -mr-1 mb-2 bg-line-soft-overlay';
      divider.setAttribute('aria-hidden', 'true');
      divider.setAttribute('data-blok-testid', 'toolbox-section-divider');
      divider.setAttribute(DATA_ATTR.menuLine, '');
      element.prepend(divider);
    }

    return {
      type: PopoverItemType.Html,
      element,
      name: Toolbox.sectionHeaderName(section),
    };
  }

  /**
   * Shortcuts actually registered on the redactor. Tracked explicitly so
   * removal never depends on re-deriving `toolsToBeDisplayed` — after a
   * runtime `toolbox` flip the derived list no longer matches what was
   * registered, which would leak the gated tool's shortcut.
   */
  private registeredShortcuts: string[] = [];

  /** A pick that waits on `prepareInsert`; a second one would ask the host twice. */
  private insertPending = false;

  /** Cancels a running `pickInsert` when the toolbox is destroyed. */
  private pickAbort: AbortController | null = null;

  /**
   * Iterate all tools and enable theirs shortcuts if specified
   */
  private enableShortcuts(): void {
    this.toolsToBeDisplayed.forEach((tool: BlockToolAdapter) => {
      const shortcut = tool.shortcut;

      if (shortcut) {
        this.enableShortcutForTool(tool.name, shortcut);
      }
    });
  }

  /**
   * Enable shortcut Block Tool implemented shortcut
   * @param {string} toolName - Tool name
   * @param {string} shortcut - shortcut according to the ShortcutData Module format
   */
  private enableShortcutForTool(toolName: string, shortcut: string): void {
    this.registeredShortcuts.push(shortcut);
    Shortcuts.add({
      name: shortcut,
      on: this.api.ui.nodes.redactor,
      handler: async (event: KeyboardEvent) => {
        event.preventDefault();

        const currentBlockIndex = this.api.blocks.getCurrentBlockIndex();
        const currentBlock = this.api.blocks.getBlockByIndex(currentBlockIndex);

        /**
         * Try to convert current Block to shortcut's tool
         * If conversion is not possible, insert a new Block below
         */
        if (currentBlock) {
          try {
            // Preserve the caret offset across the in-place conversion (Notion
            // parity) instead of forcing it to the end of the new block.
            const caretOffset = getCaretOffset();
            const newBlock = await this.api.blocks.convert(currentBlock.id, toolName);

            this.api.caret.setToBlock(newBlock, 'default', caretOffset);

            return;
          } catch (_error) {}
        }

        await this.insertNewBlock(toolName);
      },
    });
  }

  /**
   * Removes all added shortcuts
   * Fired when the Read-Only mode is activated
   */
  private removeAllShortcuts(): void {
    for (const shortcut of this.registeredShortcuts) {
      Shortcuts.remove(this.api.ui.nodes.redactor, shortcut);
    }

    this.registeredShortcuts = [];
  }

  /**
   * Inserts new block
   * Can be called when button clicked on Toolbox or by ShortcutData
   * @param {string} toolName - Tool name
   * @param blockDataOverrides - predefined Block data
   */
  private async insertNewBlock(toolName: string, blockDataOverrides?: BlockToolData): Promise<void> {
    if (this.insertPending) {
      return;
    }

    if (this.tools.get(toolName)?.picksInsert === true) {
      await this.pickAndInsert(toolName, blockDataOverrides);

      return;
    }

    const prepared = this.tools.get(toolName)?.prepareInsert(blockDataOverrides);

    if (prepared === undefined) {
      await this.insertBlock(toolName, blockDataOverrides);

      return;
    }

    const blockId = this.api.blocks.getBlockByIndex(this.api.blocks.getCurrentBlockIndex())?.id;

    this.insertPending = true;
    this.popover?.setItemBusyByName(toolName, true);

    const data = await prepared.then(
      (answer) => answer,
      // The host shows its own error; the "/query" stays as typed.
      () => null
    );

    this.insertPending = false;
    this.popover?.setItemBusyByName(toolName, false);

    const block = blockId === undefined || data === null ? null : this.api.blocks.getById(blockId);

    if (block === null) {
      return;
    }
    // The menu may have closed and the caret moved while the host answered.
    if (this.api.blocks.getBlockByIndex(this.api.blocks.getCurrentBlockIndex())?.id !== block.id) {
      this.api.caret.setToBlock(block, 'end');
    }

    await this.insertBlock(toolName, { ...blockDataOverrides, ...data });
  }

  /**
   * Closes the menu, lets the tool ask the user for its data, then inserts it
   * where "/" was typed. A cancel inserts nothing and leaves the "/query".
   * A tool that calls `search` gets its query typed in the block instead: the
   * "/query" goes at once, and a cancel leaves the typed text.
   * @param toolName - the picked tool
   * @param blockDataOverrides - the picked entry's data
   */
  private async pickAndInsert(toolName: string, blockDataOverrides?: BlockToolData): Promise<void> {
    const tool = this.tools.get(toolName);
    const block = this.api.blocks.getBlockByIndex(this.api.blocks.getCurrentBlockIndex());

    if (tool === undefined || block === undefined) {
      return;
    }

    const field = findOwn(block.holder, '[contenteditable="true"]:not([data-blok-mutation-free])');
    const anchor = field instanceof HTMLElement ? field : block.holder;
    const selection = window.getSelection();
    const caretInAnchor = selection !== null && selection.rangeCount > 0 && anchor.contains(selection.getRangeAt(0).startContainer);
    const offset = caretInAnchor ? getCaretOffset(anchor) : (anchor.textContent ?? '').length;
    // Closing resets the span, and the insert needs it to strip only the "/query".
    const slashQuerySpan = this.openedWithSlash ? this.resolveSlashQuerySpan(anchor) : null;
    const abort = new AbortController();
    // With no "/" (the + button) the whole text is the query.
    const querySpan = slashQuerySpan ?? { start: 0, end: (anchor.textContent ?? '').length };
    const typed = { on: false, before: '', after: '', length: 0, read: (): void => undefined };
    const search = !(field instanceof HTMLElement) ? undefined : (placeholder: string, onQuery: (query: string) => void): void => {
      if (typed.on || abort.signal.aborted) {
        return;
      }
      this.stripSlashQuery(field, querySpan);
      typed.on = true;
      typed.before = (field.textContent ?? '').slice(0, querySpan.start);
      typed.after = (field.textContent ?? '').slice(querySpan.start);
      this.api.caret.setToBlock(block, 'default', querySpan.start);

      const paint = (): void => {
        // Only an otherwise empty block has room for the placeholder.
        if (typed.before === '' && typed.after === '') {
          field.setAttribute(DATA_ATTR.slashSearch, typed.length === 0 ? placeholder : '');
        }
      };

      typed.read = (): void => {
        // The browser's filler <br> would break the line before the placeholder.
        if (field.childNodes.length === 1 && field.firstChild instanceof HTMLBRElement) {
          field.firstChild.remove();
        }

        const text = field.textContent ?? '';
        const length = text.length - typed.before.length - typed.after.length;

        // The user edits the block's own text now, not the search.
        if (length < 0 || !text.startsWith(typed.before) || !text.endsWith(typed.after)) {
          abort.abort();

          return;
        }
        typed.length = length;
        paint();
        onQuery(text.slice(typed.before.length, typed.before.length + length).replace(/\u00a0/g, ' '));
      };
      paint();
      this.listeners.on(field, 'input', typed.read);
    };

    // The "/query", the search typed in the block and the pick are one undo
    // step. Taken before close(): closing lets go of the menu's own hold.
    const releaseStep = this.holdStep?.();

    try {
      this.insertPending = true;
      this.pickAbort = abort;
      this.close();

      const data = await tool.pickInsert({ api: this.api, anchor, signal: abort.signal, search }, blockDataOverrides)
        .then((answer) => answer, () => null);

      this.insertPending = false;
      this.pickAbort = null;
      if (typed.on) {
        this.listeners.off(anchor, 'input', typed.read);
        anchor.removeAttribute(DATA_ATTR.slashSearch);
      }

      const live = abort.signal.aborted ? null : this.api.blocks.getById(block.id);

      if (live === null) {
        return;
      }
      // A picker with its own field held focus. A search in the block left the caret where the user typed.
      if (data === null && !typed.on) {
        this.api.caret.setToBlock(live, 'default', offset);
      }
      if (data === null) {
        return;
      }
      if (typed.on) {
        this.stripSlashQuery(anchor, { start: typed.before.length, end: typed.before.length + typed.length });
      }
      this.api.caret.setToBlock(live, 'default', typed.on ? typed.before.length : offset);

      // The search already took the "/query" out, so nothing is left to strip.
      this.slashQuerySpan = typed.on ? { start: typed.before.length, end: typed.before.length } : slashQuerySpan;
      try {
        await this.insertBlock(toolName, { ...blockDataOverrides, ...data });
      } finally {
        this.slashQuerySpan = null;
      }
    } finally {
      releaseStep?.();
    }
  }

  private async insertBlock(toolName: string, blockDataOverrides?: BlockToolData): Promise<void> {
    const currentBlockIndex = this.api.blocks.getCurrentBlockIndex();
    const currentBlock = this.api.blocks.getBlockByIndex(currentBlockIndex);

    if (!currentBlock) {
      return;
    }

    const currentBlockParentId: string | null = currentBlock.parentId ?? null;

    const contentEditable = currentBlock.holder.querySelector<HTMLElement>('[contenteditable="true"]:not([data-blok-mutation-free])');

    // The pill must not be stripped into an empty span or carried into converted data.
    this.unwrapSlashPill();

    /**
     * The slash query span (slash→caret) the user typed before picking a tool.
     * In slash mode this is the only text that gets removed; everything around
     * it is real block content.
     */
    const slashQuerySpan = this.openedWithSlash && contentEditable !== null
      ? this.resolveSlashQuerySpan(contentEditable)
      : null;

    /**
     * Replace the current block in place only when nothing but the slash query
     * remains. Otherwise (real content sits before and/or after the "/query")
     * the new block is inserted as the next sibling — the current block keeps
     * its content with just the "/query" stripped (Notion parity).
     *
     * When opened without slash (via plus button), any text in the block is a
     * search query, not user content — always replace.
     */
    const blockText = contentEditable?.textContent ?? '';
    const blockHasOnlySlashQuery = slashQuerySpan !== null
      && blockText.charAt(slashQuerySpan.start) === '/'
      && this.removeSpan(blockText, slashQuerySpan).trim() === '';

    /**
     * Whether the user actually typed a "/query" span (a leading "/" with at
     * least one character) somewhere in the block. Distinguishes a real slash
     * command surrounded by content (→ in-place convert) from a non-empty block
     * with no slash query, where there is nothing to fold in.
     */
    const hasTypedSlashQuery = slashQuerySpan !== null
      && slashQuerySpan.end > slashQuerySpan.start
      && blockText.charAt(slashQuerySpan.start) === '/';

    const shouldReplaceBlock = currentBlock.isEmpty
      || !this.openedWithSlash
      || blockHasOnlySlashQuery;

    /**
     * On mobile version, we see the Plus Button even near non-empty blocks,
     * so if current block is not empty, add the new block below the current
     */
    const index = shouldReplaceBlock ? currentBlockIndex : currentBlockIndex + 1;

    /**
     * When inserting after a non-empty block (Notion parity: "/" pressed before,
     * mid- or end-of-text), only the literal "/query" the user typed is removed
     * from the current block — text before AND after it stays. When replacing in
     * place the whole block is discarded, so no stripping is needed there.
     */
    if (!shouldReplaceBlock && contentEditable !== null && slashQuerySpan !== null) {
      this.stripSlashQuery(contentEditable, slashQuerySpan);

      /**
       * Notion parity (M-1): with real content surrounding the "/query", TURN
       * the current block into the chosen tool in place — folding the leading
       * text into it — instead of inserting an empty sibling (which left an
       * orphan paragraph + empty block). The "/query" was just stripped above so
       * it is not carried into the converted data. Tools that cannot accept the
       * current text (no conversionConfig) make convert() throw; those fall
       * through to the insert-sibling path below so the tool is still created.
       */
      // A tool with its own Turn into row converts only from that row.
      const convertedBlock = hasTypedSlashQuery && !Toolbox.TURN_INTO_ROW_TOOLS.has(toolName)
        ? await this.convertCurrentBlockInPlace(
          currentBlock.id,
          toolName,
          blockDataOverrides,
          slashQuerySpan.start
        )
        : null;

      if (convertedBlock !== null && convertedBlock !== undefined) {
        return;
      }
    }

    const hasBlockDataOverrides = blockDataOverrides !== undefined && Object.keys(blockDataOverrides).length > 0;

    /**
     * Merge into a FRESH object: the composed data comes from the tool's own
     * save(), which adapter-authored tools return frozen. Assigning into it
     * throws "object is not extensible" and no block gets inserted at all.
     */
    const blockData: BlockToolData | undefined = hasBlockDataOverrides
      ? { ...(await this.api.blocks.composeBlockData(toolName)),
        ...blockDataOverrides }
      : undefined;

    /**
     * Inside a container the insert and the reparent must be one undo entry.
     * A replace keeps the replaced block's parent and children by itself;
     * detaching it to the root first would leave its children out of place.
     */
    const performInsert = (): BlockAPI => {
      const inserted = this.api.blocks.insert(
        toolName,
        blockData,
        undefined,
        index,
        undefined,
        shouldReplaceBlock,
        undefined,
        undefined,
        // The slash menu / plus menu IS the user gesture: a container tool has
        // to seed its default children here (a column_list its columns), which
        // it must not do for a load, a replay or a programmatic refetch.
        'user'
      );

      if (!shouldReplaceBlock && currentBlockParentId !== null) {
        this.api.blocks.setBlockParent(inserted.id, currentBlockParentId);
      }

      return inserted;
    };

    const newBlock = this.insertWithTransaction(performInsert, currentBlockParentId);

    this.api.caret.setToBlock(index);

    this.emit(ToolboxEvent.BlockAdded, {
      block: newBlock,
    });

    /**
     * close toolbar when node is changed
     * Pass setExplicitlyClosed: false so the toolbar can show again on hover after toolbox insertion
     */
    this.api.toolbar.close({ setExplicitlyClosed: false });
  }

  /**
   * The "<Tool> · Turn into" row: the block the menu opened in becomes the
   * tool, keeping its text without the "/query", and ends selected, as in Notion.
   * A block that cannot convert gets the plain row's insert instead.
   * @param toolName - the tool to turn the block into
   */
  private async turnCurrentBlockInto(toolName: string): Promise<void> {
    const currentBlock = this.api.blocks.getBlockByIndex(this.api.blocks.getCurrentBlockIndex());

    if (currentBlock === undefined) {
      return;
    }

    const contentEditable = currentBlock.holder.querySelector<HTMLElement>('[contenteditable="true"]:not([data-blok-mutation-free])');

    if (contentEditable !== null) {
      // With no "/" (the + button) the whole text is the query.
      const span = this.openedWithSlash
        ? this.resolveSlashQuerySpan(contentEditable)
        : { start: 0, end: (contentEditable.textContent ?? '').length };

      this.stripSlashQuery(contentEditable, span);
    }

    try {
      const converted = await this.api.blocks.convert(currentBlock.id, toolName);

      this.emit(ToolboxEvent.BlockAdded, { block: converted });
      this.api.toolbar.close({ setExplicitlyClosed: false });
      this.selectBlock?.(converted);
    } catch (_error) {
      await this.insertBlock(toolName);
    }
  }

  /**
   * Notion-parity in-place "turn into" for a slash command typed after real
   * content (M-1). Converts the block to the chosen tool, keeping its surrounding
   * text, restores the caret where the "/query" was, announces the result so the
   * toolbar clears its cancel context, and closes the toolbar. Returns the
   * converted block, or null when the conversion is not possible — the caller
   * then falls back to inserting a sibling.
   * @param blockId - id of the block to convert
   * @param toolName - target tool name
   * @param blockDataOverrides - predefined data for the target tool (from the toolbox entry)
   * @param caretOffset - plain-text offset to place the caret at after conversion
   */
  private async convertCurrentBlockInPlace(
    blockId: string,
    toolName: string,
    blockDataOverrides: BlockToolData | undefined,
    caretOffset: number
  ): Promise<BlockAPI | null> {
    try {
      const convertedBlock = await this.api.blocks.convert(blockId, toolName, blockDataOverrides);

      this.api.caret.setToBlock(convertedBlock, 'default', caretOffset);

      this.emit(ToolboxEvent.BlockAdded, {
        block: convertedBlock,
      });

      this.api.toolbar.close({ setExplicitlyClosed: false });

      return convertedBlock;
    } catch (_error) {
      return null;
    }
  }

  /**
   * Runs a block-insert callback inside a transaction when the block has a parent,
   * so that parent-clear + insert + parent-restore form a single undo entry.
   * When there is no parent (or transact is unavailable), runs the callback directly.
   *
   * @param fn - synchronous callback that performs the insert and returns the new BlockAPI
   * @param parentId - the current block's parentId, or null if none
   * @returns the BlockAPI returned by fn
   */
  private insertWithTransaction(fn: () => BlockAPI, parentId: string | null): BlockAPI {
    const result: { block: BlockAPI | undefined } = { block: undefined };

    if (parentId !== null && this.api.blocks.transact !== undefined) {
      this.api.blocks.transact(() => {
        result.block = fn();
      });
    } else {
      result.block = fn();
    }

    return result.block as BlockAPI;
  }

  /**
   * Starts listening to input events on the current block for inline slash search.
   * When the user types after "/", the toolbox filters based on the typed text.
   */
  private startListeningToBlockInput(withSlash: boolean): void {
    const currentBlockIndex = this.api.blocks.getCurrentBlockIndex();
    const currentBlock = this.api.blocks.getBlockByIndex(currentBlockIndex);

    if (!currentBlock) {
      return;
    }

    this.currentBlockForSearch = currentBlock.holder;

    const activeEl = document.activeElement;

    this.currentContentEditable = activeEl instanceof HTMLElement && activeEl.isContentEditable && this.currentBlockForSearch.contains(activeEl)
      ? activeEl
      : this.currentBlockForSearch.querySelector('[contenteditable="true"]:not([data-blok-mutation-free])');

    /**
     * An emptied editable keeps the browser's placeholder <br>. Inside the pill
     * it breaks the line before "Type to search". The "/" path drops it on
     * insert (Caret.insertContentAtCaretPosition); the + button inserts nothing.
     */
    const placeholderBreak = this.currentContentEditable?.childNodes.length === 1
      ? this.currentContentEditable.firstChild
      : null;

    if (placeholderBreak instanceof HTMLBRElement) {
      placeholderBreak.remove();
    }

    if (this.currentContentEditable instanceof HTMLElement) {
      this.slashPill = withSlash ? this.wrapSlashBeforeCaret(this.currentContentEditable) : null;
      this.openingSlashIndex = withSlash ? this.getCaretOffsetWithinSearchBlock(0) - 1 : null;
      (this.slashPill ?? this.currentContentEditable).setAttribute(DATA_ATTR.slashSearch, this.i18nLabels.slashSearchPlaceholder);
      this.applyComboboxRoles(this.currentContentEditable);
      this.setPopoverActiveDescendantHost(this.currentContentEditable);
    }
    this.listeners.on(this.currentBlockForSearch, 'input', this.handleBlockInput);
  }

  /**
   * Exposes the block's focused contentEditable as the ARIA combobox that owns
   * the open Toolbox listbox. The contentEditable keeps DOM focus in both slash
   * and plus-button modes, so aria-activedescendant on it lets screen readers
   * track the highlighted option while the caret stays in the editor.
   * Block watching skips these writes by name (utils/mutations.ts); a new one
   * must be added there too, or opening the menu reports a block change.
   * @param host - the block's contentEditable element
   */
  private applyComboboxRoles(host: HTMLElement): void {
    host.setAttribute('role', 'combobox');
    host.setAttribute('aria-expanded', 'true');
    host.setAttribute('aria-autocomplete', 'list');
    host.setAttribute('aria-haspopup', 'listbox');
    this.previousContentEditableAriaLabel = host.getAttribute('aria-label');
    host.setAttribute('aria-label', this.i18nLabels.slashSearchPlaceholder);

    if (this.listboxId !== undefined) {
      host.setAttribute('aria-controls', this.listboxId);
    }
  }

  /**
   * Removes the combobox ARIA attributes previously applied to the block's
   * contentEditable so it returns to a plain editor element once the Toolbox closes.
   * @param host - the block's contentEditable element
   */
  private removeComboboxRoles(host: HTMLElement): void {
    host.removeAttribute('role');
    host.removeAttribute('aria-expanded');
    host.removeAttribute('aria-autocomplete');
    host.removeAttribute('aria-haspopup');
    if (this.previousContentEditableAriaLabel === null) {
      host.removeAttribute('aria-label');
    } else {
      host.setAttribute('aria-label', this.previousContentEditableAriaLabel);
    }
    this.previousContentEditableAriaLabel = null;
    host.removeAttribute('aria-controls');
    host.removeAttribute('aria-activedescendant');
  }

  /**
   * Forwards the active-descendant host to the popover's flipper when supported
   * (desktop). Mobile popovers do not expose this and are skipped.
   * @param host - focus-owning element, or null to clear
   */
  private setPopoverActiveDescendantHost(host: HTMLElement | null): void {
    if (this.popover !== null && 'setActiveDescendantHost' in this.popover) {
      (this.popover as { setActiveDescendantHost: (h: HTMLElement | null) => void }).setActiveDescendantHost(host);
    }
  }

  /**
   * Stops listening to block input events and resets the filter.
   * @param options - deferFilterReset: for a closing menu, reset the filter
   *   when the page is idle or at the next open, whichever comes first. The
   *   closed card is still styled and laid out (max-height 0), so restoring
   *   the rows in the key event restyles them there.
   */
  private stopListeningToBlockInput({ deferFilterReset = false } = {}): void {
    if (this.currentBlockForSearch !== null) {
      this.listeners.off(this.currentBlockForSearch, 'input', this.handleBlockInput);
      this.unwrapSlashPill();
      if (this.currentContentEditable instanceof HTMLElement) {
        this.currentContentEditable.removeAttribute(DATA_ATTR.slashSearch);
        this.removeComboboxRoles(this.currentContentEditable);
      }
      this.setPopoverActiveDescendantHost(null);
      this.currentBlockForSearch = null;
      this.currentContentEditable = null;
    }

    this.slashQuerySpan = null;
    this.openingSlashIndex = null;

    if (deferFilterReset) {
      this.scheduleFilterReset();

      return;
    }
    this.flushFilterReset();
    this.popover?.filterItems('');
  }

  /** Pending idle callback from {@link scheduleFilterReset}. */
  private filterResetHandle: { cancel: () => void } | null = null;

  private scheduleFilterReset(): void {
    if (this.filterResetHandle !== null) {
      return;
    }

    const run = (): void => {
      this.filterResetHandle = null;
      this.popover?.filterItems('');
    };

    // jsdom has no requestIdleCallback.
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(run);

      this.filterResetHandle = { cancel: () => window.cancelIdleCallback(id) };

      return;
    }

    const id = window.setTimeout(run, 0);

    this.filterResetHandle = { cancel: () => window.clearTimeout(id) };
  }

  /** Runs a pending filter reset now, so an opening menu starts unfiltered. */
  private flushFilterReset(): void {
    if (this.filterResetHandle === null) {
      return;
    }
    this.filterResetHandle.cancel();
    this.filterResetHandle = null;
    this.popover?.filterItems('');
  }

  /**
   * Handles input events on the block to filter the toolbox.
   *
   * In slash mode (default): extracts text after "/" and filters by it.
   * Closes if "/" is removed.
   *
   * In no-slash mode (opened via plus button): uses full block text as the
   * filter query and does not close on missing "/".
   */
  private handleBlockInput = (): void => {
    if (this.currentContentEditable === null) {
      return;
    }

    const text = this.currentContentEditable.textContent || '';

    /**
     * The query is the text between the slash and the CARET — never the text
     * after the caret (Notion parity). When "/" is typed mid-block, everything
     * following the caret is the block's own content and must not pollute the
     * filter. Fall back to the end of the block when no live caret sits inside
     * this element (so behavior is unchanged for end-of-block typing).
     */
    const caretOffset = this.getCaretOffsetWithinSearchBlock(text.length);

    const slashIndex = this.openedWithSlash ? this.findOpeningSlash(text, caretOffset) : -1;

    if (this.openedWithSlash) {

      if (slashIndex === -1) {
        this.close();

        return;
      }

      /**
       * Notion parity: a space typed immediately after "/" cancels the menu and
       * leaves a literal "/ " in the block. Without this the query would become
       * a lone space and the toolbox would stay open filtering by whitespace
       * until the "/" itself is deleted.
       *
       * A contenteditable inserts a non-breaking space ( ) for the trailing
       * space after "/" (a regular trailing space would collapse), so accept
       * either form — otherwise the menu never dismisses.
       */
      const charAfterSlash = text.charAt(slashIndex + 1);

      if (charAfterSlash === ' ' || charAfterSlash === ' ') {
        this.close();

        return;
      }

      // Remember the slash→caret span so a later tool pick strips exactly this
      // range (and can tell whether any real content surrounds it).
      this.slashQuerySpan = { start: slashIndex, end: caretOffset };
    }

    const query = this.openedWithSlash
      ? text.slice(slashIndex + 1, caretOffset)
      : text;

    const pillHost = this.slashPill ?? this.currentContentEditable;

    if (pillHost instanceof HTMLElement) {
      pillHost.setAttribute(
        DATA_ATTR.slashSearch,
        query.length === 0 ? this.i18nLabels.slashSearchPlaceholder : ''
      );
    }

    this.syncSearchOnlyRows(query);
    this.popover?.filterItems(query);
  };

  /**
   * Shows the "· Turn into" rows and the search-only entries only while a
   * query is typed, and never for a tool the menu hides here.
   * @param query - the text typed after "/"
   */
  private syncSearchOnlyRows(query: string): void {
    for (const name of this.turnIntoEntryNames) {
      const toolName = name.slice(0, -'-turn-into'.length);
      const hidden = query.trim() === '' || !this.canTurnIntoHere || this.restrictedToolNames.includes(toolName);

      if (hidden !== this.hiddenEntryNames.has(name)) {
        this.toggleEntryHidden(name, hidden);
      }
    }
    for (const { name, toolName } of this.searchOnlyEntries) {
      const hidden = query.trim() === '' || this.restrictedToolNames.includes(toolName);

      if (hidden !== this.hiddenEntryNames.has(name)) {
        this.toggleEntryHidden(name, hidden);
      }
    }
    for (const { name, toolName } of this.suggestedEntries) {
      const hidden = query.trim() !== '' || this.restrictedToolNames.includes(toolName);

      if (hidden !== this.hiddenEntryNames.has(name)) {
        this.toggleEntryHidden(name, hidden);
      }
    }
    this.syncSectionHeadersHidden();
  }

  /**
   * Whether a block can be turned into another type: its tool exports text.
   * @param block - the block the menu opened in
   */
  private blockTurnsIntoOthers(block: BlockAPI | undefined): boolean {
    const tool = block === undefined ? undefined : this.tools.get(block.name);

    return tool?.conversionConfig?.export !== undefined;
  }

  /**
   * Wraps the "/" right before the caret in a pill span, when the block holds
   * other text too. Returns null when the "/" is the block's only text: then
   * the contentEditable itself is the pill.
   * @param host - the block's contentEditable
   */
  private wrapSlashBeforeCaret(host: HTMLElement): HTMLElement | null {
    const selection = window.getSelection();
    const range = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

    if (range === null || !range.collapsed || (host.textContent ?? '').trim() === '/') {
      return null;
    }

    const { startContainer, startOffset } = range;

    if (!(startContainer instanceof Text) || !host.contains(startContainer) || startContainer.data.charAt(startOffset - 1) !== '/') {
      return null;
    }

    const pill = document.createElement('span');
    const slashRange = document.createRange();

    slashRange.setStart(startContainer, startOffset - 1);
    slashRange.setEnd(startContainer, startOffset);
    slashRange.surroundContents(pill);

    // Park the caret INSIDE the pill so the typed query lands in it.
    const caret = document.createRange();

    caret.setStart(pill.firstChild ?? pill, pill.firstChild instanceof Text ? pill.firstChild.length : 0);
    caret.collapse(true);
    selection?.removeAllRanges();
    selection?.addRange(caret);

    return pill;
  }

  /**
   * Removes the pill span and keeps its text in place. It must never reach
   * saved data, so this runs before any save-bound edit of the block.
   * Moving a node resets a caret inside it, so the caret is put back after.
   */
  private unwrapSlashPill(): void {
    const pill = this.slashPill;

    this.slashPill = null;

    if (pill === null || pill.parentNode === null) {
      return;
    }

    const parent = pill.parentNode;
    const selection = window.getSelection();
    const range = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    const caret = range !== null && range.collapsed && pill.contains(range.startContainer) && range.startContainer !== pill
      ? { node: range.startContainer, offset: range.startOffset }
      : null;

    while (pill.firstChild !== null) {
      parent.insertBefore(pill.firstChild, pill);
    }
    pill.remove();

    if (caret !== null && caret.node.isConnected) {
      const restored = document.createRange();

      restored.setStart(caret.node, caret.offset);
      restored.collapse(true);
      selection?.removeAllRanges();
      selection?.addRange(restored);
    }
  }

  /**
   * Plain-text offset of the caret within the block being searched. Returns the
   * given fallback (typically the block's text length, i.e. "caret at end") when
   * the live selection is not collapsed inside the searched contentEditable —
   * keeping end-of-block typing behavior unchanged while letting mid-block "/"
   * bound its query at the caret.
   * @param fallback - offset to use when no caret sits inside the search block
   */
  private getCaretOffsetWithinSearchBlock(fallback: number): number {
    if (!(this.currentContentEditable instanceof HTMLElement)) {
      return fallback;
    }

    const selection = window.getSelection();

    if (selection === null || selection.rangeCount === 0) {
      return fallback;
    }

    const { startContainer } = selection.getRangeAt(0);

    if (!this.currentContentEditable.contains(startContainer)) {
      return fallback;
    }

    return getCaretOffset(this.currentContentEditable);
  }

  /**
   * Resolves the plain-text span (slash→caret) of the "/query" the user typed
   * in the current block. Prefers the span tracked on the last input event (so
   * a tool picked by mouse click — which has since moved the caret — still maps
   * to the right range). Falls back to the live caret, then to the last "/" and
   * end-of-text, so behavior is unchanged for end-of-block slash typing.
   * @param contentEditable - the current block's contentEditable element
   * @returns the slash-query span as plain-text offsets
   */
  private resolveSlashQuerySpan(contentEditable: HTMLElement): { start: number; end: number } {
    if (this.slashQuerySpan !== null) {
      return this.slashQuerySpan;
    }

    const text = contentEditable.textContent ?? '';
    const end = this.getCaretOffsetWithinSearchBlock(text.length);
    const start = this.findOpeningSlash(text, end);

    return { start: start === -1 ? text.length : start,
      end };
  }

  /**
   * Offset of the "/" that starts the query: the one that opened the menu while
   * it is still there before the caret, else the last "/" before the caret.
   * @param text - the block's plain text
   * @param caretOffset - plain-text caret offset
   */
  private findOpeningSlash(text: string, caretOffset: number): number {
    const opening = this.openingSlashIndex;

    if (opening !== null && opening >= 0 && opening < caretOffset && text.charAt(opening) === '/') {
      return opening;
    }

    return text.lastIndexOf('/', Math.max(0, caretOffset - 1));
  }

  /**
   * Returns `text` with the given plain-text [start, end) span removed.
   * @param text - source text
   * @param span - span to remove
   */
  private removeSpan(text: string, span: { start: number; end: number }): string {
    return text.slice(0, span.start) + text.slice(span.end);
  }

  /**
   * Removes the "/query" the user typed — exactly the plain-text [start, end)
   * span — from the current block's contentEditable, leaving any text BEFORE the
   * slash and AFTER the caret untouched. Used when the toolbox inserts a NEW
   * block after a non-empty block, so the literal slash command is not left
   * behind (Notion parity) and no surrounding content is lost.
   * @param contentEditable - the block's contentEditable element
   * @param span - plain-text offsets of the slash query to remove
   */
  private stripSlashQuery(contentEditable: HTMLElement, span: { start: number; end: number }): void {
    if (span.end - span.start <= 0) {
      return;
    }

    // Walk text nodes in document order, tracking each node's plain-text offset
    // and the characters left to remove, deleting the portion overlapping
    // [start, end). Threading the running totals through reduce keeps them
    // immutable while removing emptied nodes without disturbing the walk.
    this.collectTextNodes(contentEditable).reduce(
      ({ offset, charsToRemove }, textNode) => {
        const length = textNode.data.length;
        const nodeStart = offset;
        const nodeEnd = offset + length;

        if (charsToRemove <= 0 || nodeEnd <= span.start || nodeStart >= span.end) {
          return { offset: nodeEnd, charsToRemove };
        }

        const from = Math.max(0, span.start - nodeStart);
        const to = Math.min(length, span.end - nodeStart);
        const count = to - from;

        if (from === 0 && to === length) {
          textNode.remove();
        } else {
          textNode.deleteData(from, count);
        }

        return { offset: nodeEnd, charsToRemove: charsToRemove - count };
      },
      { offset: 0, charsToRemove: span.end - span.start }
    );
  }

  /**
   * Collects all descendant text nodes of a node in document order.
   * @param node - the root node to walk
   * @returns text nodes in order
   */
  private collectTextNodes(node: Node): Text[] {
    if (node.nodeType === Node.TEXT_NODE) {
      return [node as Text];
    }

    return Array.from(node.childNodes).flatMap((child) => this.collectTextNodes(child));
  }
}
