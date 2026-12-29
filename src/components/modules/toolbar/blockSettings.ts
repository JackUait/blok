import type { MenuConfigItem } from '../../../../types/tools';
import type { ToolbarBlockSettingsOptions } from '../../../../types/api';
import type { BlockTuneRenderContext } from '../../../../types/block-tunes/block-tune';
import type { UserInfo } from '../../../../types/configs/user-info';
import { Module } from '../../__module';
import type { ModuleConfig } from '../../../types-internal/module-config';
import type { Block } from '../../block';
import { BlockAPI } from '../../block/api';
import { Dom as $ } from '../../dom';
import { BlockSettingsClosed, BlockSettingsOpened, BlokMobileLayoutToggled } from '../../events';
import { Flipper } from '../../flipper';
import { IconArrowUp20, IconColumns20, IconCopy20, IconDotsHorizontal20, IconLink20, IconMoveDown20, IconMoveTo20, IconReplace20, IconTrash20 } from '../../icons';
import { columnsToolFor, resolveColumnWrapRoots, turnIntoColumns, wrapBlocksInColumns } from '../../../tools/column-drop';
import { SelectionUtils } from '../../selection/index';
import type { BlockToolAdapter } from '../../tools/block';
import { isMobileScreen, keyCodes } from '../../utils';
import { isKeyboardModality } from '../../utils/input-modality';
import { beautifyShortcut } from '../../utils/string';
import { getCaretOffset } from '../../utils/caret/selection';
import { findCommonNestedContainer, scheduleCaretIntoNestedContainer } from '../../utils/nested-container-caret';
import { getConvertibleToolsForBlock, getConvertibleToolsForBlocks } from '../../utils/blocks';
import { isInsideTableCell, isRestrictedInTableCell } from '../../../tools/table/table-restrictions';
import { buildConvertMenuEntries, buildConvertMenuItems } from '../../utils/convert-menu';
import { announceConversion } from '../../utils/conversion-announcement';
import { announceDeletedRoots, selectionRoots } from '../../utils/selection-roots';
import { holdNoSelection } from '../../utils/page-selection';
import { runConvert } from '../../utils/convert-refusal';
import { inOneUndoStep } from '../../utils/one-undo-step';
import type { PopoverItemParams, Popover } from '../../utils/popover';
import { isPhoneTouch } from '../../utils/touch-hold';
import { PopoverDesktop, PopoverMobile, PopoverItemType } from '../../utils/popover';
import { css as popoverItemCls } from '../../utils/popover/components/popover-item';
import { menuWidthPx } from '../../utils/popover/menu-width';
import { isToolConvertable, translateToolTitle } from '../../utils/tools';
import { prepareImportString } from '../blockManager/block-mutation';
import { isSelfPlacedParent } from '../blockManager/new-block-placement';
import { isBlockReadOnly } from '../../utils/read-only-blocks';
import { deleteWithTrashToast, showTrashToast } from '../../utils/trash-toast';
import { askBeforeDelete } from '../../utils/delete-confirm';
import { assertCanMoveAll, lastChildBefore, type BlockTree } from '../api/block-placement';
import { PagePicker } from '../../../tools/page/page-picker';
import { pageToolFor, turnIntoPage } from '../../../tools/page/turn-into-page';
import { filterMoveTargets, hasMoveTarget, listMoveTargets } from './move-to';
import { copyBlockLinks } from '../../block-tunes/block-tune-copy-link';
import { layoutFirstGroups, takesBlockColor, titleEntryFor } from './block-menu-frame';
import { buildBlockColorTunes } from '../../shared/block-color';
import { createColorPicker } from '../../shared/color-picker';
import { provideColorPicker } from '../../shared/provided-color-picker';

import type { PopoverParams } from '@/types/utils/popover/popover';
import { DATA_ATTR } from '../../constants';
import { PopoverEvent } from '@/types/utils/popover/popover-event';


/**
 * Stable id applied to the block-settings popover element on open.
 * Referenced by the settings toggler's `aria-controls` (wired in Toolbar.make())
 * so assistive tech knows which menu the toggler expands.
 */
export const SETTINGS_POPOVER_ID = 'blok-block-settings-popover';

/**
 * A modal dialog is open: keys belong to it, not to a block selection. A host
 * modal the editor itself sits in does not count.
 * @param blocks - the blocks the menu acted on
 */
const isModalOpen = (blocks: Block[]): boolean => Array.from(document.querySelectorAll('[aria-modal="true"], dialog[open]'))
  .some((modal) => !blocks.some((block) => modal.contains(block.holder)));

/**
 * HTML Elements that used for BlockSettings
 */
interface BlockSettingsNodes {
  /**
   * Block Settings wrapper. Undefined when before "make" method called
   */
  wrapper: HTMLElement | undefined;
  /**
   * Index signature to satisfy ModuleNodes constraint
   */
  [key: string]: unknown;
}

/**
 * Block Settings
 *  @todo Make Block Settings no-module but a standalone class, like Toolbox
 */
export class BlockSettings extends Module<BlockSettingsNodes> {
  /**
   * Module Events
   */
  public get events(): { opened: typeof BlockSettingsOpened; closed: typeof BlockSettingsClosed } {
    return {
      opened: BlockSettingsOpened,
      closed: BlockSettingsClosed,
    };
  }

  /**
   * Block Settings CSS
   * @deprecated Use data attributes for identification instead
   */
  public get CSS(): { [name: string]: string } {
    return {
      settings: '',
    };
  }

  /**
   * Opened state
   */
  public opened = false;

  /**
   * Flag to track if settings menu is in the process of opening
   * Used to prevent toolbar movement during async menu item creation
   */
  public isOpening = false;

  /**
   * Getter for inner popover's flipper instance
   * @todo remove once BlockSettings becomes standalone non-module class
   */
  public get flipper(): Flipper {
    return this.flipperInstance;
  }

  /**
   * Page selection utils
   */
  private selection: SelectionUtils = new SelectionUtils();

  /**
   * Popover instance. There is a util for vertical lists.
   * Null until popover is not initialized
   */
  private popover: Popover | null = null;

  /**
   * Shared flipper instance used for keyboard navigation in block settings popover
   */
  private readonly flipperInstance: Flipper = new Flipper({
    focusedItemClass: popoverItemCls.focused,
    allowedKeys: [
      keyCodes.TAB,
      keyCodes.UP,
      keyCodes.DOWN,
      keyCodes.ENTER,
      keyCodes.RIGHT,
      keyCodes.LEFT,
    ],
  });

  /**
   * Stored keydown handler reference to detach when block tunes are closed
   */
  private flipperKeydownHandler: ((event: KeyboardEvent) => void) | null = null;

  /**
   * Element that listens for keydown events while block tunes are opened
   */
  private flipperKeydownSource: HTMLElement | null = null;

  /**
   * Handler for Delete key shortcut, stored for cleanup
   */
  private deleteKeyHandler: ((event: KeyboardEvent) => void) | null = null;

  /**
   * The element (settings toggler) the popover was opened from. Used to return
   * focus to it when the popover is dismissed and focus would otherwise be lost.
   */
  private settingsTrigger: HTMLElement | null = null;

  /**
   * Blocks a tune that closes the menu acted on. close() leaves them selected.
   */
  private actedBlocks: Block[] | null = null;

  /**
   * True when the last close() left a block selection, which then owns the keyboard.
   */
  private closeKeptSelection = false;

  /** Stops watching for focus that would leave a kept selection under a field. */
  private stopFocusWatch: () => void = () => undefined;

  /** Blocks the open menu acts on. */
  private menuBlocks: Block[] = [];

  /** Opens the open menu again, with the same block and anchor. */
  private reopenMenu: () => void = () => undefined;

  /** The next open puts the cursor on its first row and leaves focus on the page, not in its search. */
  private cursorOnFirstRow = false;

  /** Set by a rebuild: close() keeps the old menu painted, and the next open swaps it with no entrance. */
  private rebuildInPlace = false;

  /** The old menu a rebuild keeps up until the new one shows. */
  private retainedPopover: PopoverDesktop | PopoverMobile | null = null;

  /** True during an Escape press, so its close keeps the block selected (Notion U109). */
  private escapePressed = false;

  /** A key opened the menu. A rebuild keeps the answer of the first open. */
  private openedByKeyboard = false;

  /** Closes the open "Move to" picker. */
  private closeMovePicker: () => void = () => undefined;

  /** True while a click inside the open menu is being handled. */
  private clickInMenu = false;

  /** Stops watching for clicks inside the open menu. */
  private stopClickWatch: () => void = () => undefined;

  /** Here, not in open(): the toolbar reads a block's tunes on the first hover. */
  constructor(options: ModuleConfig) {
    super(options);
    provideColorPicker(createColorPicker);
  }

  /**
   * Panel with block settings with 2 sections:
   *  - Tool's Settings
   *  - Default Settings [Move, Remove, etc]
   */
  public make(): void {
    this.nodes.wrapper = $.make('div');
    this.nodes.wrapper.setAttribute('data-blok-testid', 'block-tunes-wrapper');

    this.eventsDispatcher.on(BlokMobileLayoutToggled, this.close);
  }

  /**
   * Destroys module
   */
  public destroy(): void {
    this.closeMovePicker();
    // An open popover holds the page scroll lock until it is destroyed.
    this.popover?.destroy();
    this.popover = null;
    this.detachFlipperKeydownListener();
    this.removeAllNodes();
    this.stopClickWatch();
    this.stopFocusWatch();
    this.listeners.destroy();
    this.eventsDispatcher.off(BlokMobileLayoutToggled, this.close);
  }

  /**
   * Open Block Settings pane
   * @param targetBlock - near which Block we should open BlockSettings
   * @param anchor - element to position the popover relative to, OR a virtual
   *   DOMRect (e.g. the cursor position for a right-click context menu, or the
   *   block holder rect for the Shift+F10 keyboard shortcut). A rect is
   *   forwarded to the popover as an explicit `position`, which
   *   {@link PopoverDesktop.calculatePosition} prefers over the trigger.
   * @param options - popover placement overrides
   */
  public async open(
    targetBlock?: Block,
    anchor?: HTMLElement | DOMRect,
    options?: ToolbarBlockSettingsOptions
  ): Promise<void> {
    // Read first: an early return below must not leave it set for a later open.
    const cursorOnFirstRow = this.cursorOnFirstRow;
    const inPlace = this.rebuildInPlace;

    this.cursorOnFirstRow = false;
    this.rebuildInPlace = false;

    /**
     * readOnly: { hideControls: true } — no block settings popover at all
     * (covers keyboard shortcut paths; the settings toggler is already gone)
     */
    if (this.Blok.ReadOnly.isControlsHidden) {
      this.dropRetainedPopover();

      return;
    }

    /**
     * Split the anchor: an element is used as the trigger (and, on dismissal,
     * the focus return target); anything else is a virtual DOMRect that
     * positions the popover at an explicit point. We branch on `HTMLElement`
     * rather than `DOMRect` because a rect from `getBoundingClientRect()` is
     * not always a `DOMRect` instance across environments. When a rect is given
     * there is no trigger element, so the popover falls back to the settings
     * wrapper for mounting.
     */
    const trigger = anchor instanceof HTMLElement ? anchor : undefined;
    const at = options?.at;
    const pointRect = at === undefined ? undefined : new DOMRect(at.x, at.y + 1, 0, 0);
    const providedAnchorRect = pointRect ?? (anchor instanceof HTMLElement ? undefined : anchor);

    const selectedBlocks = this.Blok.BlockSelection.selectedBlocks;
    const hasMultipleBlocksSelected = selectedBlocks.length > 1;

    /**
     * When multiple blocks are selected, use the first selected block as the anchor
     * Otherwise, use the target block or current block
     */
    const block = hasMultipleBlocksSelected
      ? selectedBlocks[0]
      : (targetBlock ?? this.Blok.BlockManager.currentBlock);

    if (block === undefined) {
      this.dropRetainedPopover();

      return;
    }

    this.reopenMenu = () => void this.open(block, anchor, options);

    /**
     * Set isOpening flag BEFORE async operations to prevent toolbar from moving
     * while menu items are being created. This fixes a bug where hovering over a different
     * block during async getTunesItems() causes the toolbar to reposition incorrectly.
     *
     * Wrapped in try/catch to guarantee isOpening is always reset — if any step
     * (getTunes, getTunesItems, PopoverClass constructor) throws, without cleanup
     * the flag stays true and the toolbar permanently stops appearing on hover.
     */
    this.isOpening = true;
    this.openedByKeyboard = inPlace ? this.openedByKeyboard : isKeyboardModality();
    this.stopFocusWatch();

    try {
      /**
       * If block settings contains any inputs, focus will be set there,
       * so we need to save current selection to restore it after block settings is closed
       */
      this.selection.save();

      /**
       * Capture the caret offset within the block BEFORE selectBlock highlights
       * the whole block content (which clears the collapsed caret). Turn-into
       * restores the caret to this offset rather than forcing it to the end.
       */
      const caretOffset = getCaretOffset();

      /**
       * Highlight content of a Block we are working with
       * For multiple blocks, they should already be selected
       */
      if (!hasMultipleBlocksSelected) {
        // A block an earlier Escape left selected gives way, like Notion.
        selectedBlocks.filter((selected) => selected !== block).forEach((selected) => this.Blok.BlockSelection.unselectBlock(selected));
        this.Blok.BlockSelection.selectBlock(block);
        this.Blok.BlockSelection.clearCache();
      }

      /**
       * Expose the (not-yet-created) tune popover element to custom tunes via
       * their render context. The popover is built further down, so the element
       * is filled in after construction; tunes capturing the context resolve it
       * lazily (e.g. when opening a sub-menu) instead of reaching into the DOM.
       */
      const popoverRef: { current: HTMLElement | null } = { current: null };
      const renderContext: BlockTuneRenderContext = {
        getPopoverElement: () => popoverRef.current,
      };

      /** Get tool-specific tunes and common tunes (delete, move, etc.) */
      const tunes = block.getTunes(renderContext);
      const actedOn = hasMultipleBlocksSelected ? [...selectedBlocks] : [block];
      const commonTunes = this.noteActions(tunes.commonTunes, actedOn);
      const toolTunes = tunes.toolTunes === undefined ? undefined : this.noteActions(tunes.toolTunes, actedOn);

      this.actedBlocks = null;
      this.menuBlocks = actedOn;
      this.watchMenuClicks();

      const items = await this.getTunesItems(block, commonTunes, toolTunes, caretOffset);

      /**
       * Without any anchor (keyboard ⌘+/ or API paths), anchor to the block
       * holder rect — same contract as the Shift+F10 context-menu path. The
       * previous fallback (the settings wrapper element) is an empty 0x0 div
       * whose rect collapses to all zeros whenever the toolbar is hidden,
       * which rendered the menu pinned at the viewport's top-left corner.
       */
      const anchorRect = providedAnchorRect
        ?? (trigger === undefined ? block.holder.getBoundingClientRect() : undefined);

      const PopoverClass = isMobileScreen() ? PopoverMobile : PopoverDesktop;
      const popoverBaseParams = {
        searchable: true,
        trigger: trigger || this.nodes.wrapper,
        items,
        messages: {
          back: this.Blok.I18n.t('a11y.back'),
          close: this.Blok.I18n.t('find.close'),
          nothingFound: this.Blok.I18n.t('popover.nothingFound'),
          search: this.Blok.I18n.t('popover.search'),
          actions: this.Blok.I18n.t('popover.actions'),
          // Plumb the result-count announcement template so the search field
          // announces matches to screen readers (parity with the Toolbox).
          searchResults: this.Blok.I18n.t('a11y.searchResults'),
        },
        autoFocusFirstItem: false,
        // A phone shows a full-width sheet. A tool's minWidth is a floor under the table width.
        ...(PopoverClass === PopoverDesktop ? { width: this.menuWidth(block.tool?.blockMenu?.minWidth) } : {}),
        ...(block.tool?.blockMenu?.class === undefined ? {} : { class: block.tool.blockMenu.class }),
        /**
         * A cursor/holder-anchored menu (context menu, Shift+F10) opens AT the
         * anchor going down/right; the dots-button menu opens to the LEFT of
         * the toggler. Default accordingly when the caller doesn't override.
         */
        placeLeftOfAnchor: options?.placeLeftOfAnchor ?? (anchorRect === undefined),
        /**
         * ...and which side of the toggler that is: away from the content.
         * Controls on the physical right (`toolbarPosition: 'right'` in LTR,
         * the default in RTL) have the content on their LEFT, so the menu
         * mirrors — otherwise it would open straight over its own block.
         */
        asideSide: this.Blok.Toolbar.isDockedPhysicallyRight ? 'right' as const : 'left' as const,
        /**
         * The menu hugs the six-dots handle and yields only to the actual
         * screen edge: a small aesthetic gap. A larger margin visibly
         * detaches the menu from the handle near the viewport top/bottom.
         */
        viewportMargin: 8,
        /**
         * The block holder is the anchor's movement reference. For a trigger
         * (dots button) it backs the hidden-trigger snapshot: the toggler's
         * own ancestors shift when the plus button hides on open, which must
         * not be misread as anchor movement. For a virtual rect it supplies
         * motion deltas through nested scrolling.
         */
        positionContext: block.holder,
        // A pointer point: the top 1px under it, else the bottom on it (coverFlipOffset 1 from the rect's y + 1).
        ...(at === undefined ? {} : { cover: true, coverFlipOffset: 1, viewportMargin: 12 }),
      };
      const popoverParams: PopoverParams & { flipper?: Flipper } = anchorRect === undefined
        ? popoverBaseParams
        : {
          ...popoverBaseParams,
          position: anchorRect,
        };

      if (PopoverClass === PopoverDesktop) {
        popoverParams.flipper = this.flipperInstance;
      }

      this.popover = new PopoverClass(popoverParams);
      popoverRef.current = this.popover.getElement();
      popoverRef.current.setAttribute('data-blok-testid', 'block-tunes-popover');
      popoverRef.current.id = SETTINGS_POPOVER_ID;
      // The block menu grows with its rows; popover-animation.css still caps it at the window.
      popoverRef.current.style.setProperty('--max-height', '100dvh');

      /**
       * Remember the trigger (settings toggler) so focus can be returned to it
       * when the popover is dismissed via Escape — keyboard users land back on
       * the control they opened, not on document.body.
       */
      this.settingsTrigger = trigger ?? null;

      this.popover.on(PopoverEvent.Closed, this.onPopoverClose);
      this.popover.escapeClosesSubmenuFirst = true;
      // Notion's backdrop: a press away does nothing; its release closes, the block kept.
      this.popover.closesOnRelease = (): void => this.closeKeepingSelection();
      // Window capture runs before the popover registry's document capture.
      window.addEventListener('keydown', this.noteEscape, true);

      this.attachDeleteKeyListener(items);

      /**
       * Set opened flag AFTER popover is created to prevent race conditions
       * where close() is called during the async getTunesItems() call
       * when opened=true but popover is still null
       */
      this.opened = true;
      this.isOpening = false;

      /**
       * Show the popover BEFORE dispatching the `opened` event.
       *
       * Listeners of that event toggle a data attribute on the UI wrapper
       * (`data-blok-block-settings-opened=true`) whose Tailwind rules restyle
       * the toolbar (the plus button hides; the toggler shows its active
       * state). If we emit first, layout can shift before `show()` measures
       * the trigger. Measure + place the popover while the toolbar is still
       * in its pre-open state, then announce the state change.
       */
      // Same task as show(): no frame paints without a menu.
      this.dropRetainedPopover();
      this.presentMenu(this.popover, inPlace);
      if (cursorOnFirstRow) {
        // Queued after show()'s own microtask, which focuses the search.
        const popover = this.popover;

        queueMicrotask(() => this.putCursorOnFirstRow(popover));
      }
      this.attachFlipperKeydownListener(block);

      /** Tell to subscribers that block settings is opened */
      this.eventsDispatcher.emit(this.events.opened);
    } catch {
      this.isOpening = false;
      this.dropRetainedPopover();
    }
  }

  /**
   * Shows the menu. In place, it skips the entrance fade and scale: Notion's
   * rebuilt menu is at full size from its first frame (notion-motion.md Round 70 §2).
   * @param popover - the menu to show
   * @param inPlace - true when it replaces a menu that was already up
   */
  private presentMenu(popover: PopoverDesktop | PopoverMobile, inPlace: boolean): void {
    const container = inPlace ? popover.getElement().querySelector<HTMLElement>(`[${DATA_ATTR.popoverContainer}]`) : null;

    container?.style.setProperty('transition', 'none');
    popover.show();
    if (container !== null) {
      // Style must settle in the open state before the transition comes back, or it plays.
      container.getBoundingClientRect();
      container.style.removeProperty('transition');
    }
  }

  private dropRetainedPopover(): void {
    const retained = this.retainedPopover;

    if (retained === null) {
      return;
    }
    this.retainedPopover = null;
    retained.destroy();
    retained.getElement().remove();
  }

  /**
   * Returns root block settings element
   */
  public getElement(): HTMLElement | undefined {
    return this.nodes.wrapper;
  }

  /**
   * Checks if the element is contained in the BlockSettings or its Popover
   * @param element - element to check
   */
  public contains(element: HTMLElement): boolean {
    if (this.nodes.wrapper?.contains(element)) {
      return true;
    }

    if (this.popover?.hasNode(element)) {
      return true;
    }

    return false;
  }

  /**
   * Close Block Settings pane
   */
  public close = (): void => {
    if (!this.opened) {
      return;
    }

    this.opened = false;
    this.isOpening = false; // Clear isOpening flag when closing
    this.stopClickWatch();
    window.removeEventListener('keydown', this.noteEscape, true);

    if (this.escapePressed && this.actedBlocks === null) {
      this.actedBlocks = this.menuBlocks;
    }
    this.escapePressed = false;

    // Read before keepActedSelection: a menu Delete leaves no caret (Notion U104, U163).
    const menuBlocksRemoved = this.menuBlocks.length > 0 && this.menuBlocks.every((block) => !block.holder.isConnected);
    const kept = this.keepActedSelection();

    this.closeKeptSelection = kept;

    /**
     * If selection is at blok on Block Settings closing,
     * it means that caret placed at some editable element inside the Block Settings.
     * Previously we have saved the selection, then open the Block Settings and set caret to the input
     *
     * So, we need to restore selection back to Block after closing the Block Settings
     */
    if (!kept && !menuBlocksRemoved && !SelectionUtils.isAtBlok) {
      this.selection.restore();
    }

    this.selection.clearSaved();
    this.detachDeleteKeyListener();
    this.detachFlipperKeydownListener();

    /**
     * Remove highlighted content of Blocks we are working with
     * Handle both single and multiple block selection
     */
    if (!kept) {
      this.clearBlockSelectionOnClose();
    }

    /** Tell to subscribers that block settings is closed */
    this.eventsDispatcher.emit(this.events.closed);

    if (this.popover) {
      this.popover.off(PopoverEvent.Closed, this.onPopoverClose);
      if (this.rebuildInPlace) {
        this.retainedPopover = this.popover;
      } else {
        this.discard(this.popover);
      }
      this.popover = null;
    }
  };

  private discard(popover: PopoverDesktop | PopoverMobile): void {
    popover.destroy();
    // A sheet still slides out, and leaves the page itself.
    if (!popover.isClosing) {
      popover.getElement().remove();
    }
  }

  /**
   * Close on a tool's request (`api.toolbar.toggleBlockSettings(false)`). A
   * tool that closes its menu from a click inside it, like a callout colour
   * pick, acted on the block, so the block stays selected (Notion U140). A
   * close from anywhere else clears the selection as before.
   */
  public closeByTool(): void {
    if (this.opened && this.clickInMenu && this.actedBlocks === null) {
      this.actedBlocks = this.menuBlocks;
    }

    this.close();
  }

  /**
   * Close and leave the menu's blocks selected. Notion's press on the handle
   * under its open menu, dragged away, closes the menu and keeps the block.
   */
  public closeKeepingSelection(): void {
    if (this.opened && this.actedBlocks === null) {
      this.actedBlocks = this.menuBlocks;
    }

    this.close();
    // Notion shows no + and ⋮⋮ after the menu until the pointer moves.
    this.Blok.Toolbar.hideUntilPointerMoves();
  }

  private readonly noteEscape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') {
      return;
    }
    this.escapePressed = true;
    // An Escape that closes only a submenu leaves the menu open: forget it after the press.
    window.setTimeout(() => {
      this.escapePressed = false;
    }, 0);
  };

  /**
   * Makes the menu's Move to Trash show the Trash toast once the block is gone.
   * @param tune - the delete tune, renamed Move to Trash
   * @param block - the block it trashes
   */
  private withTrashToast(tune: MenuConfigItem, block: Block): MenuConfigItem {
    if (!('onActivate' in tune) || typeof tune.onActivate !== 'function') {
      return tune;
    }
    const run = tune.onActivate;

    return {
      ...tune,
      onActivate: (item: PopoverItemParams, event?: PointerEvent): void => {
        const stepBefore = this.Blok.HistoryAPI.latestStep();

        // DeleteTune returns its delete's promise; the block is gone once it settles.
        void Promise.resolve(run(item, event)).then(() => {
          if (this.Blok.BlockManager.getBlockById(block.id) === undefined) {
            showTrashToast(this.Blok, stepBefore);
          }
        });
      },
    };
  }

  /**
   * For a block that asks before it goes: the menu closes, the block asks,
   * and only a yes runs the delete, on this block. A no leaves it selected.
   * @param tune - the delete tune
   * @param block - the block it deletes
   */
  private withDeleteConfirm(tune: MenuConfigItem, block: Block): MenuConfigItem {
    if (!block.asksBeforeDelete || !('onActivate' in tune) || typeof tune.onActivate !== 'function') {
      return tune;
    }
    const run = tune.onActivate;

    return {
      ...tune,
      // Returns the delete's promise, like the tune, so the Trash toast can wait for it.
      onActivate: (item: PopoverItemParams, event?: PointerEvent): Promise<void> => {
        this.Blok.Toolbar.close();
        // Closing the menu unselected it; Notion keeps it selected through the question.
        this.Blok.BlockSelection.selectBlock(block);

        return askBeforeDelete(this.Blok, block, [block]).then(async (confirmed) => {
          if (!confirmed || this.Blok.BlockManager.getBlockById(block.id) === undefined) {
            return;
          }
          // The delete tune removes the current block, and the dialog may have moved it.
          this.Blok.BlockManager.currentBlock = block;
          await run(item, event);
        });
      },
    };
  }

  /**
   * Notes clicks inside the open menu, for {@link closeByTool}.
   */
  private watchMenuClicks(): void {
    this.stopClickWatch();

    const onClick = (event: MouseEvent): void => {
      if (!(event.target instanceof HTMLElement) || !this.contains(event.target)) {
        return;
      }

      this.clickInMenu = true;
      // The click's own handlers run before this timer.
      window.setTimeout(() => {
        this.clickInMenu = false;
      }, 0);
    };

    window.addEventListener('click', onClick, true);
    this.stopClickWatch = () => {
      window.removeEventListener('click', onClick, true);
      this.clickInMenu = false;
      this.stopClickWatch = () => undefined;
    };
  }

  /**
   * Returns list of items to be displayed in block tunes menu.
   * Merges conversion menu, tool-specific tunes, and common tunes in one list in predefined order
   * @param currentBlock –  block we are about to open block tunes for
   * @param commonTunes – common tunes
   * @param toolTunes – tool-specific tunes from renderSettings()
   * @param caretOffset – caret offset captured before the block was highlighted, restored after a turn-into conversion
   */
  private async getTunesItems(currentBlock: Block, commonTunes: MenuConfigItem[], toolTunes?: MenuConfigItem[], caretOffset = 0): Promise<PopoverItemParams[]> {
    const items = [] as MenuConfigItem[];
    const selectedBlocks = this.Blok.BlockSelection.selectedBlocks;
    const hasMultipleBlocksSelected = selectedBlocks.length > 1;
    const getById = (id: string): Block | undefined => this.Blok.BlockManager.getBlockById(id);
    const isReadOnly = this.Blok.ReadOnly.isEnabled
      || [currentBlock, ...selectedBlocks].some((block) => isBlockReadOnly(block, getById));

    const allBlockTools = Array.from(this.Blok.Tools.blockTools.values());

    /**
     * Read-only (Notion-style): expose only the copy-link tune, plus the
     * edit-metadata footer if present. No convert-to, no delete, no moves,
     * no tool-specific tunes.
     */
    if (isReadOnly) {
      const copyLinkItems = commonTunes.filter(
        (tune): tune is MenuConfigItem & { name: string } => 'name' in tune && tune.name === 'copy-link'
      );

      items.push(...copyLinkItems);

      items.push({ type: PopoverItemType.Separator });
      items.push({
        type: PopoverItemType.Html,
        element: this.createEditMetadataFooter(currentBlock),
        name: 'edit-metadata',
      });

      return items;
    }

    const hasToolTunes = !hasMultipleBlocksSelected && toolTunes !== undefined && toolTunes.length > 0;
    const blockMenu = hasMultipleBlocksSelected ? undefined : currentBlock.tool?.blockMenu;
    const selectedRoots = hasMultipleBlocksSelected ? selectionRoots(selectedBlocks) : [];
    const roots = selectedRoots.length > 0 ? selectedRoots : [currentBlock];

    // Every menu is headed by the block's kind, or "N blocks" (RULES M3).
    items.push({
      type: PopoverItemType.Html,
      element: await this.createMenuTitle(roots),
      name: 'block-menu-title',
    });

    /**
     * Get convertible tools based on selection:
     * - For single block: use existing single-block conversion logic
     * - For multiple blocks: find tools that ALL selected blocks can convert to
     */
    const convertSources = hasMultipleBlocksSelected ? selectedBlocks : [currentBlock];
    // A table cell refuses these tools; a conversion to one would change nothing.
    const cellTools = convertSources.some((block) => isInsideTableCell(block))
      ? allBlockTools.filter((tool) => !isRestrictedInTableCell(tool.name))
      : allBlockTools;
    // A selection turns only when every root can (RULES M14): text + image has no Turn into.
    // A layout block (columns) rides along, as before. One block: getConvertibleToolsForBlock checks its export.
    const everyRootTurns = !hasMultipleBlocksSelected || roots.every((root) => {
      const rootTool = this.Blok.Tools.blockTools.get(root.name);

      return rootTool === undefined || rootTool.isLayout || isToolConvertable(rootTool, 'export');
    });
    const findConvertibleTools = (): Promise<BlockToolAdapter[]> => (hasMultipleBlocksSelected
      ? getConvertibleToolsForBlocks(selectedBlocks.map((block) => new BlockAPI(block, this.Blok.API)), cellTools, { keepCurrentVariant: true })
      : getConvertibleToolsForBlock(new BlockAPI(currentBlock, this.Blok.API), cellTools, { keepCurrentVariant: true }));
    const convertibleTools = everyRootTurns ? await findConvertibleTools() : [];

    const pageTool = hasMultipleBlocksSelected ? null : pageToolFor(this.Blok.API.methods, allBlockTools, currentBlock.id);

    // Only where Turn into has other rows: a picture has none.
    const columnsTool = hasMultipleBlocksSelected || convertibleTools.length === 0
      ? null
      : columnsToolFor(this.Blok.API.methods, allBlockTools, currentBlock.id);

    const convertToItems = buildConvertMenuItems(
      buildConvertMenuEntries(columnsTool === null ? convertibleTools : [...convertibleTools, columnsTool], this.Blok.I18n, pageTool),
      async (entry) => {
        const { BlockManager, Caret, Toolbar } = this.Blok;

        // Several blocks: the check is only the first block's kind, so the rest still turn.
        if (entry.isCurrent && !hasMultipleBlocksSelected) {
          Toolbar.close();

          return;
        }

        if (pageTool !== null && entry.toolName === pageTool.name) {
          const turned = await runConvert(this.Blok.API.methods, () => turnIntoPage(this.Blok.API.methods, pageTool, currentBlock.id));

          Toolbar.close();
          if (turned === true) {
            announceConversion(this.Blok.I18n, pageTool, {});
          }

          return;
        }

        if (columnsTool !== null && entry.toolName === columnsTool.name) {
          turnIntoColumns(this.Blok.API.methods, currentBlock.id, Number(entry.data?.columnCount));
          Toolbar.close();
          this.selectResult([currentBlock]);
          announceConversion(this.Blok.I18n, columnsTool, entry.data ?? {});

          return;
        }

        // The builder returns a tool NAME; convertBlock needs the adapter.
        const tool = convertibleTools.find((candidate) => candidate.name === entry.toolName);

        if (tool === undefined) {
          return;
        }

        // Child-bearing blocks outdent their children during conversion.
        // runConvert never rejects: the popover invokes this handler inside a
        // SYNCHRONOUS try/catch, so a rejection would escape unhandled and
        // Toolbar.close() below would never run.
        const converted = await runConvert(
          this.Blok.API.methods,
          // Each block converts in a write of its own, with waits between them.
          () => inOneUndoStep(BlockManager, () => this.convertBlock(
            currentBlock,
            selectedBlocks,
            hasMultipleBlocksSelected,
            tool,
            entry.data
          ))
        );
        const newBlock = converted?.block ?? null;

        Toolbar.close();

        if (converted !== null && newBlock !== null) {
          announceConversion(this.Blok.I18n, tool, entry.data ?? {}, converted.count);

          // Notion leaves the result selected. A list exploded into separate
          // blocks has no Notion measurement, so it keeps the caret.
          if (converted.selected.length > 0) {
            this.selectResult(converted.selected);
          } else {
            Caret.setToBlock(newBlock, Caret.positions.DEFAULT, caretOffset);
          }
        }
      }
    );

    /**
     * For a multi-block selection, "Turn into columns" belongs in the same
     * "Turn into" submenu as the other tool conversions. The selected ids are
     * captured HERE, at build time — reading BlockSelection.selectedBlocks
     * inside onActivate returns an empty list, because the document mousedown
     * that fires when the popover item is clicked clears the block selection
     * before onActivate runs.
     */
    const selectedBlockIds = selectedBlocks.map((selected) => selected.id);

    if (hasMultipleBlocksSelected && everyRootTurns && resolveColumnWrapRoots(this.Blok.API.methods, selectedBlockIds) !== null) {
      convertToItems.push({
        icon: IconColumns20,
        title: this.Blok.I18n.t('toolNames.columns'),
        name: 'turn-into-columns',
        dataset: { 'blok-convert-item': 'true' },
        closeOnActivate: true,
        onActivate: () => {
          const { Caret, Toolbar, BlockManager } = this.Blok;
          const api = this.Blok.API.methods;

          const listId = wrapBlocksInColumns(api, selectedBlockIds);

          if (listId === null) {
            Toolbar.close();

            return;
          }

          const firstColumn = api.blocks.getChildren(listId)[0];
          const firstChild = firstColumn !== undefined
            ? api.blocks.getChildren(firstColumn.id)[0]
            : undefined;
          const block = firstChild !== undefined
            ? BlockManager.getBlockById(firstChild.id)
            : undefined;

          if (block !== undefined) {
            Caret.setToBlock(block, Caret.positions.START);
          }

          Toolbar.close();
        },
      });
    }

    // The current type alone is not a choice.
    const hasConvert = convertToItems.some(item => !('isActive' in item && item.isActive === true));

    const turnInto: MenuConfigItem | null = hasConvert
      ? {
        icon: IconReplace20,
        name: 'convert-to',
        title: this.Blok.I18n.t('popover.convertTo'),
        children: {
          items: convertToItems,
          width: menuWidthPx('block-menu-turn-into', this.Blok.I18n.getLocale()),
        },
      }
      : null;
    const firstGroups = layoutFirstGroups({
      turnInto,
      color: hasMultipleBlocksSelected && roots.every((root) => root.tool !== undefined && takesBlockColor(root)) ? await this.createSelectionColorItem(roots) : null,
      toolTunes: hasToolTunes ? toolTunes : [],
      rows: blockMenu?.rows,
      lead: blockMenu?.lead,
      moreOptions: (folded) => ({
        icon: IconDotsHorizontal20,
        name: 'more-options',
        title: this.Blok.I18n.t('tools.image.moreOptions'),
        children: { items: folded },
      }),
    });

    items.push(...firstGroups);

    // A line before the manage rows, unless the block has nothing of its own (divider).
    if (firstGroups.length > 0) {
      items.push({
        type: PopoverItemType.Separator,
      });
    }

    /**
     * Explicit "Duplicate" item (Notion parity) — sits beside delete and runs
     * the SAME pipeline as Cmd/Ctrl+D (DragManager.duplicateBlocksInPlace), so
     * nested children/colors/flat-indent followers are carried into the copy.
     *
     * The target blocks are captured HERE, at build time: the document mousedown
     * that fires when the popover item is clicked clears the block selection
     * before onActivate runs (same caveat as "turn-into-columns" above). For a
     * multi-block selection we re-select the captured blocks so the whole group
     * is duplicated; for a single block we duplicate the menu's own block.
     */
    const duplicateSelected = hasMultipleBlocksSelected ? [...selectedBlocks] : [];
    const duplicate = (leaveOut: string[]): void => {
      const { BlockSelection, DragManager, Toolbar } = this.Blok;

      // A selected source makes the duplicate select its copies, as in Notion.
      if (duplicateSelected.length > 1) {
        BlockSelection.clearSelection();
        duplicateSelected.forEach((selected) => BlockSelection.selectBlock(selected));
      } else {
        BlockSelection.selectBlock(currentBlock);
      }

      // The menu's restored caret can leave its field focused under the selected copy.
      void DragManager?.duplicateBlocksInPlace(currentBlock, { leaveOut, numberCopies: true })?.then((copies) => {
        if (copies.some((copy) => copy.selected)) {
          this.releaseFocus();
          this.letGoOnFocus(copies);
        }
      });

      Toolbar.close();
    };
    // A block with content (a database's rows) gets Notion's two-row submenu, without icons.
    const content = hasMultipleBlocksSelected ? [] : currentBlock.contentBlockIds();
    const duplicateItem: MenuConfigItem = content.length === 0
      ? {
        icon: IconCopy20,
        title: this.Blok.I18n.t('blockSettings.duplicate'),
        name: 'duplicate',
        secondaryLabel: beautifyShortcut('CMD+D'),
        closeOnActivate: true,
        onActivate: () => duplicate([]),
      }
      : {
        icon: IconCopy20,
        title: this.Blok.I18n.t('blockSettings.duplicate'),
        name: 'duplicate',
        children: {
          width: menuWidthPx('block-menu-duplicate', this.Blok.I18n.getLocale()),
          // Notion fills the first row even on a hover open. A microtask: the submenu shows after onOpen.
          onOpen: () => queueMicrotask(() => {
            if (this.popover instanceof PopoverDesktop) this.popover.focusItemByName('duplicate-with-content');
          }),
          items: [
            {
              title: this.Blok.I18n.t('blockSettings.duplicateWithContent'),
              name: 'duplicate-with-content',
              secondaryLabel: beautifyShortcut('CMD+D'),
              closeOnActivate: true,
              onActivate: () => duplicate([]),
            },
            {
              title: this.Blok.I18n.t('blockSettings.duplicateWithoutContent'),
              name: 'duplicate-without-content',
              secondaryLabel: beautifyShortcut('CMD+SHIFT+D'),
              closeOnActivate: true,
              onActivate: () => duplicate(content),
            },
          ],
        },
      };

    // A block standing for something else (a page) copies that thing's link.
    // Decided from the declaration alone: asking for the link calls the host's
    // href, which must not run for a page this user cannot open.
    const actionTunes = !hasMultipleBlocksSelected && currentBlock.tool?.hasCopyAsLink
      ? commonTunes.map((tune) => 'name' in tune && tune.name === 'copy-link'
        ? { ...tune, title: this.Blok.I18n.t('blockSettings.copyPageLink') } as MenuConfigItem
        : tune)
      : commonTunes;

    const insert = (above: boolean): void => {
      this.Blok.BlockManager.currentBlock = currentBlock;
      this.Blok.Toolbar.insertBesideCurrent(above);
    };
    // Only where no plus stands beside the block.
    const insertBeside: MenuConfigItem[] = isPhoneTouch()
      ? [{
        icon: IconArrowUp20,
        title: this.Blok.I18n.t('tools.table.insertRowAbove'),
        name: 'insert-above',
        closeOnActivate: true,
        onActivate: () => insert(true),
      }, {
        icon: IconMoveDown20,
        title: this.Blok.I18n.t('tools.table.insertRowBelow'),
        name: 'insert-below',
        closeOnActivate: true,
        onActivate: () => insert(false),
      }]
      : [];

    const columns = isPhoneTouch() ? this.columnsAround(currentBlock) : undefined;
    // A finger finds no room to touch the columns themselves.
    const columnsMenu: MenuConfigItem[] = columns === undefined ? [] : [{
      icon: IconColumns20,
      title: this.Blok.I18n.t('toolNames.columns'),
      name: 'columns-menu',
      closeOnActivate: true,
      onActivate: () => {
        // This menu must be gone first: one that is open is not opened again.
        queueMicrotask(() => {
          // The delete row takes the current block, not the one the menu is for.
          this.Blok.BlockManager.currentBlock = columns;
          void this.open(columns, columns.holder);
        });
      },
    }];

    // A locked block keeps Copy link and its own items, as Notion's locked database (notion-motion.md Round 67 §1).
    const locked = !hasMultipleBlocksSelected && currentBlock.toolLocked;
    const moveToItem = locked ? null : this.createMoveToItem(hasMultipleBlocksSelected ? selectionRoots(selectedBlocks) : [currentBlock]);
    const moveTo = moveToItem === null ? [] : [moveToItem];

    // Keep custom actions in registration order, with deletion isolated last.
    if (!hasMultipleBlocksSelected) {
      const deleteIndex = actionTunes.findIndex(
        (tune) => 'name' in tune && tune.name === 'delete'
      );

      if (locked) {
        // A new block beside it leaves the locked one as it is.
        items.push(...actionTunes.filter((_tune, index) => index !== deleteIndex), ...insertBeside);
      } else if (deleteIndex === -1) {
        items.push(...actionTunes);
      } else if (blockMenu?.trash === true) {
        // Trashing is an ordinary action beside Duplicate, as in Notion's page menu.
        const trash = this.withDeleteConfirm({ ...actionTunes[deleteIndex], title: this.Blok.I18n.t('blockSettings.moveToTrash') } as MenuConfigItem, currentBlock);

        items.push(
          ...actionTunes.filter((_tune, index) => index !== deleteIndex),
          duplicateItem,
          ...insertBeside,
          ...columnsMenu,
          ...moveTo,
          blockMenu.trashToast === false ? trash : this.withTrashToast(trash, currentBlock)
        );
      } else {
        items.push(
          ...actionTunes.filter((_tune, index) => index !== deleteIndex),
          duplicateItem,
          ...insertBeside,
          ...columnsMenu,
          ...moveTo,
          { type: PopoverItemType.Separator },
          this.withDeleteConfirm(actionTunes[deleteIndex], currentBlock)
        );
      }
    } else {
      // Captured now: the press on the menu row clears the block selection
      // before the item runs (same as duplicateSelected above).
      const deleteSelected = [...selectedBlocks];

      items.push(this.createCopyLinksItem(roots), duplicateItem, ...moveTo, { type: PopoverItemType.Separator });
      items.push({
        icon: IconTrash20,
        title: this.Blok.I18n.t('blockSettings.delete'),
        name: 'delete',
        isDestructive: true,
        secondaryLabel: beautifyShortcut('DELETE'),
        closeOnActivate: true,
        onActivate: () => {
          const { BlockManager, BlockSelection, Caret, Toolbar } = this.Blok;

          if (!BlockManager.blocks.some((block) => block.selected)) {
            deleteSelected.forEach((block) => BlockSelection.selectBlock(block));
          }

          const selected = BlockManager.blocks.filter((block) => block.selected);
          const nestedContainer = findCommonNestedContainer(selected);
          const roots = selectionRoots(selected);

          const insertedBlock = deleteWithTrashToast(this.Blok, roots, () => BlockManager.deleteSelectedBlocksAndInsertReplacement());

          announceDeletedRoots(this.Blok.I18n, roots, (id) => BlockManager.getBlockById(id) !== undefined);

          if (insertedBlock) {
            Caret.setToBlock(insertedBlock, Caret.positions.END);
          } else {
            /**
             * A partial multi-block delete inserts no replacement and sets no
             * caret. When the deleted blocks all lived in one nested-blocks
             * container (e.g. a table cell), restore the caret there so focus
             * does not fall to <body>.
             */
            scheduleCaretIntoNestedContainer(nestedContainer, {
              getBlock: (holder) => BlockManager.getBlock(holder),
              setCaretToBlockStart: (block) => Caret.setToBlock(block, Caret.positions.START),
            });
          }

          Toolbar.close();
        },
      });
    }

    items.push({
      type: PopoverItemType.Separator,
    });
    items.push({
      type: PopoverItemType.Html,
      element: this.createEditMetadataFooter(currentBlock),
      name: 'edit-metadata',
    });

    return items;
  }

  /**
   * "Move to": a page picker over the pages this document holds, like Notion's.
   * Null when no page can take every block in `sources`.
   * @param sources - the blocks to move, without their descendants
   */
  private createMoveToItem(sources: Block[]): MenuConfigItem | null {
    const { BlockManager, I18n, Tools } = this.Blok;

    // Only a database row holds a page body in this document.
    if (!Tools.blockTools.has('database-row')) {
      return null;
    }
    const tree: BlockTree = { blocks: BlockManager.blocks, getBlockById: (id) => BlockManager.getBlockById(id) };
    const canMoveInto = (roots: readonly Block[], rowId: string): boolean => {
      try {
        // The same moves moveInto makes, in its order, so a pick never throws.
        assertCanMoveAll(tree, [...roots], { parentId: rowId, position: 'end' });

        return true;
      } catch {
        return false;
      }
    };
    const rules = { canMoveInto, isReadOnly: (block: Block): boolean => isBlockReadOnly(block, tree.getBlockById) };
    const roots = [...sources].sort((left, right) => BlockManager.getBlockIndex(left) - BlockManager.getBlockIndex(right));

    if (!hasMoveTarget(tree.blocks, roots, rules)) {
      return null;
    }

    // Captured now: the click that opens the picker clears the block selection.
    const rootIds = roots.map((root) => root.id);
    const anchor = roots[0].holder;

    return {
      icon: IconMoveTo20,
      title: I18n.t('blockSettings.moveTo'),
      name: 'move-to',
      secondaryLabel: beautifyShortcut('CMD+SHIFT+P'),
      closeOnActivate: true,
      onActivate: () => {
        // Built at the pick, not at open: each page costs a walk of the whole document.
        const targets = listMoveTargets(tree.blocks, roots, rules);

        this.Blok.Toolbar.close();
        this.openMovePicker(rootIds, targets, anchor, rules);
      },
    };
  }

  /**
   * Goes on to the page of one row of the open menu. Does nothing when the block has no such row.
   * @param name - the row's name
   */
  public openPage(name: string): void {
    this.popover?.activateItemByName(name);
  }

  /**
   * Cmd+Shift+P (RULES K41): opens "Move to" for the selected blocks, or the
   * caret's block. False when no page can take them.
   */
  public openMoveTo(): boolean {
    const { BlockManager, BlockSelection } = this.Blok;
    const selected = BlockSelection.selectedBlocks;
    const current = BlockManager.currentBlock;
    const caretBlock = current === undefined ? [] : [current];
    const sources = selected.length > 0 ? selectionRoots(selected) : caretBlock;
    const item = sources.length === 0 || this.Blok.ReadOnly.isEnabled ? null : this.createMoveToItem(sources);

    if (item === null || !('onActivate' in item) || typeof item.onActivate !== 'function') {
      return false;
    }
    if (this.opened) {
      this.close();
    }
    item.onActivate({} as PopoverItemParams);

    return true;
  }

  /**
   * The block menu's width in the editor's locale.
   * @param floor - a tool's `blockMenu.minWidth`; the menu is never narrower
   */
  private menuWidth(floor: string | undefined): string {
    const width = menuWidthPx('block-menu', this.Blok.I18n.getLocale());

    return floor === undefined ? width : `max(${width}, ${floor})`;
  }

  /**
   * Opens the page picker for "Move to" and moves `rootIds` under the picked page.
   * @param rootIds - the blocks to move, in document order
   * @param targets - the pages offered
   * @param anchor - the element the picker opens under
   * @param rules - core's checks, asked again at the pick
   */
  private openMovePicker(
    rootIds: string[],
    targets: ReturnType<typeof listMoveTargets>,
    anchor: HTMLElement,
    rules: { canMoveInto: (roots: readonly Block[], rowId: string) => boolean; isReadOnly: (block: Block) => boolean }
  ): void {
    const t = (key: string, vars?: Record<string, string | number>): string => this.Blok.I18n.t(key, vars);
    const untitled = t('tools.database.relationUntitled');
    const picker = new PagePicker(t('blockSettings.moveTo'), untitled, t('tools.page.draft'), t('popover.nothingFound'), t);
    const { BlockManager, BlockSelection } = this.Blok;
    const movingBlocks = (): Block[] => rootIds.map((id) => BlockManager.getBlockById(id)).filter((block): block is Block => block !== undefined);
    const stop = (): void => {
      movingBlocks().filter((block) => block.selected).forEach((block) => BlockSelection.unselectBlock(block));
      this.closeMovePicker = () => undefined;
    };

    picker.open('', anchor, (rowId) => {
      stop();
      this.moveInto(rootIds, rowId, rules);
    }, {
      searchField: {
        placeholder: t('tools.page.search'),
        onQuery: (query) => picker.setResults(filterMoveTargets(targets, query, untitled)),
      },
      popover: { width: `min(${menuWidthPx('move-to', this.Blok.I18n.getLocale())}, calc(100vw - 32px))` },
      onClose: stop,
    });

    // After open(): the click that opened the picker cleared the selection.
    // It shows which blocks are about to move.
    movingBlocks().forEach((block) => BlockSelection.selectBlock(block));
    if (picker.getElement() !== null) {
      this.closeMovePicker = () => picker.close();
    }
    picker.setResults(targets);
  }

  /**
   * Moves the blocks, with their children, to the end of the page's body as
   * one undo step. Does nothing when the document changed so that one of them
   * may no longer go there.
   * @param rootIds - the blocks to move, in document order
   * @param rowId - the page's block
   * @param rules - core's checks
   */
  private moveInto(
    rootIds: string[],
    rowId: string,
    rules: { canMoveInto: (roots: readonly Block[], rowId: string) => boolean; isReadOnly: (block: Block) => boolean }
  ): void {
    const { BlockManager, BlockSelection } = this.Blok;
    const blocks = this.Blok.API.methods.blocks;
    const row = BlockManager.getBlockById(rowId);
    const roots = rootIds.map((id) => BlockManager.getBlockById(id)).filter((block): block is Block => block !== undefined);

    if (row === undefined || rules.isReadOnly(row) || roots.length !== rootIds.length || !rules.canMoveInto(roots, rowId)) {
      return;
    }

    BlockSelection.clearSelection();
    // A move group, not blocks.transact: transact records the moves as tracked
    // writes, and undo refuses to reverse those on a block another client wrote,
    // which is every block of a reopened document.
    this.Blok.YjsManager.transactMoves(() => {
      roots.forEach((root) => blocks.moveTo(root.id, { parentId: rowId, position: 'end' }));
    });
  }

  /**
   * The section label heading the block menu (RULES M3): the block's kind,
   * as its toolbox names it. Several blocks of one kind show that kind;
   * mixed kinds show "N blocks".
   * @param roots - the blocks the menu is for, without their descendants
   */
  private async createMenuTitle(roots: Block[]): Promise<HTMLElement> {
    const element = document.createElement('div');
    const titleOf = async (block: Block): Promise<string> => {
      const titleKey = block.tool?.blockMenu?.titleKey;

      if (titleKey !== undefined) {
        return this.Blok.I18n.t(titleKey);
      }
      // A block whose data cannot be read still gets a menu, titled by its first entry.
      const data: Record<string, unknown> | undefined = await Promise.resolve(block.data).catch(() => undefined);
      const entry = titleEntryFor(block.tool?.nameEntries ?? block.tool?.toolbox, data ?? {});

      return entry === undefined ? block.name : translateToolTitle(this.Blok.I18n, entry, block.name);
    };
    const first = roots[0];
    const sameTool = roots.every((root) => root.name === first.name);
    // Reading data saves the block: only a tool with several kinds (heading levels, list styles) needs it per block.
    const kindsOfTool = first.tool?.blockMenu?.titleKey === undefined ? (first.tool?.nameEntries ?? first.tool?.toolbox ?? []).length : 1;
    const titles = await Promise.all((sameTool && kindsOfTool > 1 ? roots : [first]).map(titleOf));
    const oneKind = sameTool && titles.every((title) => title === titles[0]);

    // Same look as the toolbox section labels. Presentation, not separator:
    // the menu's list may only own items and groups.
    element.className = 'pl-2 pr-3 pt-0.5 pb-1 text-xs font-medium text-text-soft cursor-default select-none';
    element.setAttribute('role', 'presentation');
    element.setAttribute('data-blok-testid', 'block-menu-title');
    element.setAttribute(DATA_ATTR.menuLabel, '');
    element.textContent = oneKind ? titles[0] : this.Blok.I18n.t('blockSettings.blocksSelected', { count: roots.length });

    return element;
  }

  private columnsAround(block: Block): Block | undefined {
    const parent = block.parentId === null ? undefined : this.Blok.BlockManager.getBlockById(block.parentId);

    return parent === undefined || parent.name === 'column_list' ? parent : this.columnsAround(parent);
  }

  /**
   * "Copy links to all" (RULES M15): the links of the selected blocks, a blank
   * line apart. The selection stays (RULES M16a).
   * @param roots - the selected blocks, without their descendants
   */
  private createCopyLinksItem(roots: Block[]): MenuConfigItem {
    // Asked at the press: a page's link calls the host.
    const links = roots.map((root) => ({
      id: root.id,
      get copyLink(): string | null {
        return root.tool?.copyAsLink(root.preservedData)?.url ?? null;
      },
    }));
    const [ item ] = this.noteActions([ {
      icon: IconLink20,
      title: this.Blok.I18n.t('blockSettings.copyLinks'),
      name: 'copy-links',
      closeOnActivate: true,
      onActivate: (): Promise<void> => copyBlockLinks(this.Blok.API.methods, links),
    } ], roots);

    return item;
  }

  /**
   * "Color ›" for several selected blocks: a pick colours every one of them in
   * one undo step. The swatches show the first block's colours.
   * @param roots - the selected blocks, without their descendants
   */
  private async createSelectionColorItem(roots: Block[]): Promise<MenuConfigItem> {
    const { BlockManager, YjsManager } = this.Blok;
    const ids = roots.map((root) => root.id);
    const saved: Record<string, unknown> = (await roots[0].data) ?? {};
    const data = {
      textColor: typeof saved.textColor === 'string' ? saved.textColor : undefined,
      backgroundColor: typeof saved.backgroundColor === 'string' ? saved.backgroundColor : undefined,
    };

    const tunes = buildBlockColorTunes({
      data,
      i18n: this.Blok.API.methods.i18n,
      onPick: (field, value) => {
        const blocks = ids.map((id) => BlockManager.getBlockById(id)).filter((block): block is Block => block !== undefined);

        // The updates await tool code; the hold keeps them in one undo step.
        YjsManager.holdCapture();
        void Promise.all(blocks.map((block) => BlockManager.update(block, value === undefined ? {} : { [field]: value }, undefined, undefined, value === undefined ? [ field ] : [])))
          .finally(() => YjsManager.releaseCapture())
          .then(() => this.selectResult(ids.map((id) => BlockManager.getBlockById(id)).filter((block): block is Block => block !== undefined)));
      },
    });

    return Array.isArray(tunes) ? tunes[0] : tunes;
  }

  /**
   * Creates the "Last edited" footer element for block settings.
   * If a resolveUser callback is configured, resolves the user ID to a display name.
   * @param block - the block whose metadata to display
   * @returns the footer DOM element
   */
  private createEditMetadataFooter(block: Block): HTMLElement {
    const container = document.createElement('div');

    container.classList.add(
      'px-2', 'py-1.5', 'text-[11px]', 'leading-relaxed',
      'text-text-faint',
      'select-none'
    );

    const label = document.createElement('div');

    label.setAttribute('data-edit-meta-label', '');

    // Matches the row's empty "Last edited by" cell.
    const editorId = block.lastEditedBy != null && !this.Blok.YjsManager.isInAnonymousAnswer(block.id) ? block.lastEditedBy : null;
    const directory = this.Blok.UserDirectory;
    const paint = (userInfo: UserInfo | null): void => {
      label.textContent = userInfo === null
        ? this.Blok.I18n.t('blockSettings.lastEdited')
        : this.Blok.I18n.t('blockSettings.lastEditedBy', { name: userInfo.name });
    };

    // Paint what is known before the popover mounts, so a name the directory
    // already holds never arrives as a swap the reader can see.
    paint(editorId != null ? directory.known(editorId) : null);

    if (editorId != null) {
      // The directory absorbs a host callback that throws or rejects, so this
      // can neither break the menu nor leak an unhandled rejection.
      void directory.resolve(editorId).then(paint);
    }

    container.appendChild(label);

    const dateEl = document.createElement('div');

    dateEl.classList.add('mt-0.5');
    const locale = this.Blok.I18n.getLocale();
    /**
     * A block that has never been edited carries no persisted stamp (a load is
     * not an edit — see Block.lastEditedAt), so fall back to when this Block
     * instance was created, which is what the footer used to show.
     */
    const timestamp = block.lastEditedAt ?? block.createdAt;
    const date = new Date(Number.isFinite(timestamp) ? timestamp : Date.now());

    const now = new Date();
    // Calendar days, not 24-hour spans: 23:30 last night is "yesterday".
    const daysAgo = Math.round(
      (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
        - new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) / 86_400_000
    );
    // "today" / "yesterday" in the reader's language; never trimmed below.
    const nearDay = daysAgo === 0 || daysAgo === 1
      ? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-daysAgo, 'day')
      : null;
    const dateParts = nearDay !== null
      ? []
      : new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'short',
        ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' as const }),
      }).formatToParts(date);

    /**
     * Strip trailing literal parts that are abbreviations (contain a period),
     * e.g. " г." in Russian or " р." in Ukrainian, while preserving essential
     * trailing literals like "日" in Japanese/Chinese.
     */
    while (dateParts.length > 0
      && dateParts[dateParts.length - 1].type === 'literal'
      && dateParts[dateParts.length - 1].value.includes('.')) {
      dateParts.pop();
    }

    const dateStr = nearDay ?? dateParts.map(p => p.value).join('');
    const timeStr = new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(date);

    dateEl.textContent = `${dateStr}, ${timeStr}`;
    container.appendChild(dateEl);

    return container;
  }

  /**
   * Handles popover close event
   */
  private onPopoverClose = (): void => {
    const trigger = this.settingsTrigger;
    // Read before close(), which forgets it.
    const escaped = this.escapePressed;

    this.closeKeptSelection = false;
    this.close();

    /**
     * On dismissal (Escape / click-outside) focus can fall to document.body,
     * stranding keyboard users. Return focus to the settings toggler that
     * opened the menu — but only when focus was actually lost, so we never
     * steal it from a caret an activated item just placed inside a block.
     */
    if (trigger !== null && !this.closeKeptSelection && document.activeElement === document.body) {
      trigger.focus();
    }

    // As after a press outside. Opened by a key it stays in sight: the popover
    // registry focuses the ⋮⋮ after this.
    if (escaped && !this.openedByKeyboard) {
      this.Blok.Toolbar.hideUntilPointerMoves({ keepFocusable: true });
    }
  };

  /**
   * Makes each tune that closes the menu note the blocks it acted on, and
   * each switch that keeps it open take the menu cursor.
   * @param tunes - tunes to wrap
   * @param blocks - blocks the menu acts on
   */
  private noteActions(tunes: MenuConfigItem[], blocks: Block[]): MenuConfigItem[] {
    type ClosingTune = MenuConfigItem & { closeOnActivate: true; onActivate: (item: PopoverItemParams, event?: PointerEvent) => void };
    type SwitchTune = MenuConfigItem & { name: string; isActive: () => boolean; onActivate: (item: PopoverItemParams, event?: PointerEvent) => void };
    const isClosing = (tune: MenuConfigItem): tune is ClosingTune =>
      'closeOnActivate' in tune && tune.closeOnActivate === true && 'onActivate' in tune && typeof tune.onActivate === 'function';
    const isSwitch = (tune: MenuConfigItem): tune is SwitchTune =>
      !isClosing(tune) && 'onActivate' in tune && typeof tune.onActivate === 'function'
      && 'isActive' in tune && typeof tune.isActive === 'function' && typeof tune.name === 'string';

    return tunes.map((tune) => {
      if (isSwitch(tune)) {
        const toggle = tune.onActivate;

        return {
          ...tune,
          // The press cleared the block selection and left no cursor in the menu.
          // Notion keeps the block selected and moves focus to the switch (U161).
          onActivate: (item: PopoverItemParams, event?: PointerEvent): void => {
            const lockedBefore = blocks.length === 1 && blocks[0].toolLocked;

            toggle(item, event);
            blocks.filter((block) => block.holder.isConnected).forEach((block) => this.Blok.BlockSelection.selectBlock(block));
            // A lock changes which rows the menu has: Notion rebuilds it at once (notion-motion.md Round 68 §1).
            if (blocks.length === 1 && blocks[0].toolLocked !== lockedBefore) {
              this.rebuildSoon();

              return;
            }
            if (this.popover instanceof PopoverDesktop) {
              this.popover.focusItemByName(tune.name);
            }
          },
        };
      }

      if (!isClosing(tune)) {
        return tune;
      }

      const run = tune.onActivate;

      return {
        ...tune,
        onActivate: (item: PopoverItemParams, event?: PointerEvent): void => {
          this.actedBlocks = blocks;
          run(item, event);
        },
      };
    });
  }

  /**
   * Rebuilds the open menu a task later: the popover still refreshes the
   * pressed row after its handler returns, and the key that pressed it is
   * still on its way.
   */
  private rebuildSoon(): void {
    const popover = this.popover;
    const reopen = this.reopenMenu;

    window.setTimeout(() => {
      if (this.popover !== popover || popover === null) {
        return;
      }
      this.rebuildInPlace = true;
      this.close();
      // notion-motion.md Round 69 §1: Notion's rebuilt menu has focus on the page and its first row filled.
      this.cursorOnFirstRow = true;
      reopen();
    }, 0);
  }

  /**
   * Leaves the search and puts the keyboard cursor on the menu's first row.
   * @param popover - the menu this was asked for; a later one is left alone
   */
  private putCursorOnFirstRow(popover: PopoverDesktop | PopoverMobile): void {
    if (this.popover !== popover || !(popover instanceof PopoverDesktop)) {
      return;
    }
    const element = popover.getElement();
    const active = document.activeElement;

    if (active instanceof HTMLElement && element.contains(active)) {
      active.blur();
    }
    // The title line is a label, not a row.
    const first = element.querySelector(`[${DATA_ATTR.popoverItems}] > [${DATA_ATTR.itemName}]:not([${DATA_ATTR.hidden}]):not([${DATA_ATTR.itemName}="block-menu-title"])`)?.getAttribute(DATA_ATTR.itemName);

    if (first !== null && first !== undefined) {
      popover.focusItemByName(first);
    }
  }

  /**
   * After a tune closes the menu, Notion leaves its block selected. Not when
   * the tune removed the block or opened another UI: a key typed there would
   * otherwise delete the selected block.
   * @returns true when the blocks were left selected
   */
  private keepActedSelection(): boolean {
    const blocks = (this.actedBlocks ?? []).filter((block) => block.holder.isConnected);
    const active = document.activeElement;
    const focusFree = active === null
      || active === document.body
      || active === this.settingsTrigger
      || this.popover?.getElement().contains(active) === true;

    this.actedBlocks = null;

    if (blocks.length === 0 || !focusFree || isModalOpen(blocks)) {
      return false;
    }

    blocks.forEach((block) => this.Blok.BlockSelection.selectBlock(block));
    this.releaseFocus();
    this.letGoOnFocus(blocks);

    // Some UIs open a modal a frame after the tune ran.
    requestAnimationFrame(() => {
      const active = document.activeElement;

      if ((active === document.body || (active !== null && active === this.settingsTrigger)) && !isModalOpen(blocks)) {
        return;
      }

      blocks.filter((block) => block.selected).forEach((block) => this.Blok.BlockSelection.unselectBlock(block));
    });

    return true;
  }

  /**
   * Leaves `blocks` block-selected with no caret, as Notion does after a menu action.
   * @param blocks - blocks to select
   */
  private selectResult(blocks: Block[]): void {
    const { BlockSelection } = this.Blok;

    BlockSelection.clearSelection();
    blocks.forEach((block) => BlockSelection.selectBlock(block));
    this.releaseFocus();
    this.letGoOnFocus(blocks);
  }

  /**
   * Unselects `blocks` when focus next lands anywhere, at any delay. A key
   * typed in a field focused under the selection would replace the blocks.
   * @param blocks - the blocks left selected
   */
  private letGoOnFocus(blocks: Block[]): void {
    this.stopFocusWatch();

    const onFocus = (event: FocusEvent): void => {
      // The popover registry gives focus back to the menu button after a close.
      // Keys typed there type no text, so the selection stays (keyboard users keep their place).
      if (this.settingsTrigger !== null && event.target === this.settingsTrigger) {
        return;
      }
      this.stopFocusWatch();
      blocks.filter((block) => block.selected).forEach((block) => this.Blok.BlockSelection.unselectBlock(block));
    };

    document.addEventListener('focusin', onFocus, true);
    this.stopFocusWatch = () => {
      document.removeEventListener('focusin', onFocus, true);
      this.stopFocusWatch = () => undefined;
    };
  }

  /**
   * Blurs what the editor holds focused, like navigation mode, so the next
   * key reaches the block selection instead of a field or the menu button.
   */
  private releaseFocus(): void {
    const active = document.activeElement;

    if (active instanceof HTMLElement && active.closest(`[${DATA_ATTR.editor}]`) !== null) {
      active.blur();
    }
  }

  /**
   * Clears block selection when block settings is closed
   * Handles both single and multiple block selection scenarios
   */
  private clearBlockSelectionOnClose(): void {
    if (this.Blok.CrossBlockSelection.isCrossBlockSelectionStarted) {
      return;
    }

    const selectedBlocks = this.Blok.BlockSelection.selectedBlocks;
    const hasMultipleBlocksSelected = selectedBlocks.length > 1;

    if (hasMultipleBlocksSelected) {
      this.Blok.BlockSelection.allBlocksSelected = false;

      return;
    }

    const currentBlock = this.Blok.BlockManager.currentBlock;

    if (currentBlock) {
      this.Blok.BlockSelection.unselectBlock(currentBlock);
    }
  }

  /**
   * Converts multiple selected blocks to a target tool type.
   * For tools that support multi-item data (like lists), all blocks are combined into a single block.
   * Otherwise, each block is converted individually and remains as a separate block.
   * @param blocks - array of blocks to convert
   * @param targetToolName - name of the tool to convert to
   * @param toolboxData - optional data overrides for the new blocks
   * @returns the resulting block (merged or last converted) or null if all conversions failed, how many selected blocks converted, and the blocks to leave selected
   */
  private async convertBlock(
    currentBlock: Block,
    selectedBlocks: Block[],
    hasMultipleBlocksSelected: boolean,
    tool: BlockToolAdapter,
    toolboxData?: Record<string, unknown>
  ): Promise<{ block: Block | null; count: number; selected: Block[] }> {
    const { BlockManager } = this.Blok;

    if (hasMultipleBlocksSelected) {
      return this.convertMultipleBlocks(selectedBlocks, tool.name, toolboxData);
    }

    /**
     * Check if we should explode a multi-item block (like List) into separate blocks
     * This happens when converting to a tool that doesn't support multiple items
     */
    const explodableItems = await this.getExplodableItems(currentBlock);
    const shouldExplode = !this.canToolMergeMultipleItems(tool) && explodableItems !== null;

    const block = shouldExplode
      ? await this.convertMultiItemBlockToSeparateBlocks(currentBlock, tool.name, toolboxData)
      : await BlockManager.convert(currentBlock, tool.name, toolboxData);

    return { block, count: 1, selected: block === null || shouldExplode ? [] : [block] };
  }

  /**
   * Converts multiple selected blocks to a target tool type.
   * For tools that support multi-item data (like lists), all blocks are combined into a single block.
   * Otherwise, each block is converted individually and remains as a separate block.
   * @param blocks - array of blocks to convert
   * @param targetToolName - name of the tool to convert to
   * @param toolboxData - optional data overrides for the new blocks
   * @returns the resulting block (merged or last converted) or null if all conversions failed, how many blocks converted, and the blocks to leave selected
   */
  private async convertMultipleBlocks(
    blocks: Block[],
    targetToolName: string,
    toolboxData?: Record<string, unknown>
  ): Promise<{ block: Block | null; count: number; selected: Block[] }> {
    const { Tools } = this.Blok;

    if (blocks.length === 0) {
      return { block: null, count: 0, selected: [] };
    }

    /**
     * Convert only the "roots" of the selection that can actually convert.
     * Mirrors {@link getConvertibleToolsForBlocks}: a block nested under another
     * selected block (e.g. the contents of a selected column_list) rides with
     * its container and must be left intact, and a non-convertible container
     * block (no «export» rule) is skipped. Without this filter the merge path
     * would pull a columns block's inner paragraphs out into the merged block,
     * tearing the columns apart.
     */
    const selectedIds = new Set(blocks.map((block) => block.id));
    const convertibleBlocks = blocks.filter((block) => {
      if (block.parentId !== null && selectedIds.has(block.parentId)) {
        return false;
      }

      const blockTool = Tools.blockTools.get(block.name);

      return blockTool === undefined || isToolConvertable(blockTool, 'export');
    });

    if (convertibleBlocks.length === 0) {
      return { block: null, count: 0, selected: [] };
    }

    /**
     * Check if the target tool's conversion config import function can handle
     * newline-separated content to create multiple items (like lists do).
     * We detect this by checking if the import function returns data with an 'items' array.
     */
    const targetTool = Tools.blockTools.get(targetToolName);
    const shouldMergeIntoSingleBlock = targetTool && this.canToolMergeMultipleItems(targetTool);

    if (shouldMergeIntoSingleBlock) {
      const merged = await this.convertBlocksToSingleMergedBlock(convertibleBlocks, targetToolName, toolboxData);

      return merged === null
        ? { block: null, count: 0, selected: [] }
        : { block: merged, count: convertibleBlocks.length, selected: [merged] };
    }

    /**
     * Convert each block individually, maintaining them as separate blocks
     */
    const converted = await holdNoSelection(() => this.convertBlocksIndividually(convertibleBlocks, targetToolName, toolboxData));

    return { block: converted.at(-1) ?? null, count: converted.length, selected: converted };
  }

  /**
   * Checks if a tool can merge multiple items into a single block.
   * This is determined by testing if the tool's import function creates an 'items' array.
   * @param tool - the target tool adapter
   * @returns true if the tool supports merging multiple items
   */
  private canToolMergeMultipleItems(tool: BlockToolAdapter): boolean {
    const conversionConfig = tool.conversionConfig;

    if (!conversionConfig?.import) {
      return false;
    }

    /**
     * Test the import function with a sample multi-line string
     * to see if it creates multiple items
     */
    try {
      const testResult = typeof conversionConfig.import === 'function'
        ? conversionConfig.import('line1\nline2', tool.settings)
        : { [conversionConfig.import]: 'line1\nline2' };

      return Array.isArray(testResult?.items) && testResult.items.length > 1;
    } catch {
      return false;
    }
  }

  /**
   * Converts multiple blocks into a single merged block by combining their exported content.
   * Used for tools like lists that can hold multiple items.
   * @param blocks - blocks to convert and merge
   * @param targetToolName - name of the tool to convert to
   * @param toolboxData - optional data overrides
   * @returns the merged block or null if conversion failed
   */
  private async convertBlocksToSingleMergedBlock(
    blocks: Block[],
    targetToolName: string,
    toolboxData?: Record<string, unknown>
  ): Promise<Block | null> {
    const { BlockManager } = this.Blok;
    const targetTool = this.Blok.Tools.blockTools.get(targetToolName);

    if (!targetTool) {
      return null;
    }

    /**
     * Each block goes through the same translation and sanitizer as a single
     * convert BEFORE the join. After it a rich item holds its line breaks as
     * <br>, so "\n" only separates blocks.
     */
    const exportedContents: string[] = [];

    for (const block of blocks) {
      try {
        const content = await block.exportDataAsString();

        exportedContents.push(prepareImportString(content, block.tool, targetTool, this.config.sanitizer));
      } catch {
        // Skip blocks that fail to export
      }
    }

    if (exportedContents.length === 0) {
      return null;
    }

    const firstBlock = blocks[0];
    const combinedContent = exportedContents.join('\n');

    /**
     * Import the combined content using the target tool's conversion config
     */
    const importedData = typeof targetTool.conversionConfig?.import === 'function'
      ? targetTool.conversionConfig.import(combinedContent, targetTool.settings)
      : { [targetTool.conversionConfig?.import as string]: combinedContent };

    /**
     * `importedData` belongs to the target tool's `import()` — it may be frozen,
     * so merge into a fresh object instead of writing into it.
     */
    const newBlockData = { ...importedData,
      ...toolboxData };

    /**
     * Replace the first block with the new merged block
     */
    const newBlock = BlockManager.replace(firstBlock, targetToolName, newBlockData);

    /**
     * Remove the remaining blocks (they've been merged into the first one)
     */
    const remainingBlocks = blocks.slice(1);

    for (const block of remainingBlocks) {
      await BlockManager.removeBlock(block, false);
    }

    return newBlock;
  }

  /**
   * Converts blocks individually, keeping them as separate blocks.
   * @param blocks - blocks to convert
   * @param targetToolName - name of the tool to convert to
   * @param toolboxData - optional data overrides
   * @returns the converted blocks, in order; a block that failed to convert is left out
   */
  private async convertBlocksIndividually(
    blocks: Block[],
    targetToolName: string,
    toolboxData?: Record<string, unknown>
  ): Promise<Block[]> {
    const { BlockManager } = this.Blok;
    const convertedBlocks: Block[] = [];

    // A multi-select "turn into toggle heading" makes each block its OWN
    // toggle heading; letting every conversion adopt its following section
    // would nest the later selected blocks under the earlier ones.
    const skipSectionAdoption = blocks.length > 1;

    for (const block of blocks) {
      const convertedBlock = await this.convertBlockSafely(BlockManager, block, targetToolName, toolboxData, skipSectionAdoption);

      if (convertedBlock) {
        convertedBlocks.push(convertedBlock);
      }
    }

    return convertedBlocks;
  }

  /**
   * Safely converts a single block, catching any errors
   * @param blockManager - the block manager instance
   * @param block - block to convert
   * @param targetToolName - name of the tool to convert to
   * @param toolboxData - optional data overrides
   * @returns the converted block or null if conversion failed
   */
  private async convertBlockSafely(
    blockManager: typeof this.Blok.BlockManager,
    block: Block,
    targetToolName: string,
    toolboxData?: Record<string, unknown>,
    skipSectionAdoption = false
  ): Promise<Block | null> {
    try {
      return await blockManager.convert(block, targetToolName, toolboxData, { skipSectionAdoption });
    } catch (e) {
      console.warn(`Failed to convert block ${block.id}:`, e);

      return null;
    }
  }

  /**
   * Checks if a block contains multiple items that should be exploded into separate blocks
   * when converting to a single-item tool.
   * @param block - block to check
   * @returns array of content strings if block should be exploded, null otherwise
   */
  private async getExplodableItems(block: Block): Promise<string[] | null> {
    try {
      const blockData = await block.data;

      /**
       * Check if block has an 'items' array with multiple items (like List tool)
       */
      if (!Array.isArray(blockData?.items) || blockData.items.length <= 1) {
        return null;
      }

      /**
       * Type guard to check if an item is a valid list item with content and nested items
       */
      const isValidListItem = (item: unknown): item is { content?: string; items?: unknown[] } => {
        return typeof item === 'object' && item !== null;
      };

      /**
       * Extract content from each item, handling nested items recursively
       */
      const extractContent = (items: unknown[]): string[] => {
        const contents: string[] = [];

        for (const item of items) {
          if (!isValidListItem(item)) {
            continue;
          }
          if (item.content !== undefined && item.content !== '') {
            contents.push(item.content);
          }
          if (Array.isArray(item.items) && item.items.length > 0) {
            contents.push(...extractContent(item.items));
          }
        }

        return contents;
      };

      return extractContent(blockData.items);
    } catch {
      return null;
    }
  }

  /**
   * Converts a multi-item block (like List) into multiple single-item blocks.
   * Each item becomes a separate block of the target type.
   * @param block - block to convert
   * @param targetToolName - name of the tool to convert to
   * @param toolboxData - optional data overrides
   * @returns the last created block or null if conversion failed
   */
  private async convertMultiItemBlockToSeparateBlocks(
    block: Block,
    targetToolName: string,
    toolboxData?: Record<string, unknown>
  ): Promise<Block | null> {
    const { BlockManager, Tools } = this.Blok;
    const items = await this.getExplodableItems(block);

    if (!items || items.length === 0) {
      return null;
    }

    const targetTool = Tools.blockTools.get(targetToolName);
    const conversionImport = targetTool?.conversionConfig?.import;

    if (!conversionImport) {
      return null;
    }

    const blockIndex = BlockManager.getBlockIndex(block);
    const parent = block.parentId === null ? undefined : BlockManager.getBlockById(block.parentId);
    // The index alone names no parent. A table or database places its children itself.
    const place = parent !== undefined && !isSelfPlacedParent(parent, id => BlockManager.getBlockById(id))
      ? { parentId: parent.id, afterId: lastChildBefore(BlockManager, parent.id, blockIndex) }
      : undefined;

    /**
     * Remove the original block first
     */
    await BlockManager.removeBlock(block, false);

    /**
     * Create a new block for each item
     */
    const createdBlocks = items.reduce<Block[]>((created, content, index) => {
      /**
       * Import the content using the target tool's conversion config
       */
      const importedData = typeof conversionImport === 'function'
        ? conversionImport(content, targetTool?.settings)
        : { [conversionImport]: content };

      /**
       * `importedData` belongs to the target tool's `import()` — it may be
       * frozen, so merge into a fresh object instead of writing into it.
       */
      const newBlockData = { ...importedData,
        ...toolboxData };

      created.push(BlockManager.insert({
        tool: targetToolName,
        data: newBlockData,
        needToFocus: false,
        ...(place === undefined
          ? { index: blockIndex + index }
          : { placement: { parentId: place.parentId, afterId: created.at(-1)?.id ?? place.afterId } }),
      }));

      return created;
    }, []);

    return createdBlocks.length > 0 ? createdBlocks[createdBlocks.length - 1] : null;
  }

  /**
   * Attaches keydown listener to delegate navigation events to the shared flipper
   * @param block - block that owns the currently focused content
   */
  private attachFlipperKeydownListener(block: Block): void {
    this.detachFlipperKeydownListener();

    const pluginsContent = block?.pluginsContent;

    if (!(pluginsContent instanceof HTMLElement)) {
      return;
    }

    this.flipperInstance.setHandleContentEditableTargets(true);

    this.flipperKeydownHandler = (event: KeyboardEvent) => {
      this.flipperInstance.handleExternalKeydown(event);
    };

    pluginsContent.addEventListener('keydown', this.flipperKeydownHandler, true);
    this.flipperKeydownSource = pluginsContent;
  }

  /**
   * Removes keydown listener from the previously active block
   */
  private detachFlipperKeydownListener(): void {
    if (this.flipperKeydownSource !== null && this.flipperKeydownHandler !== null) {
      this.flipperKeydownSource.removeEventListener('keydown', this.flipperKeydownHandler, true);
    }

    this.flipperInstance.setHandleContentEditableTargets(false);

    this.flipperKeydownSource = null;
    this.flipperKeydownHandler = null;
  }

  /**
   * Attaches a keydown listener on the popover element to handle the Delete key shortcut
   * @param items - popover items to search for the delete action
   */
  private attachDeleteKeyListener(items: PopoverItemParams[]): void {
    this.detachDeleteKeyListener();

    if (this.popover === null) {
      return;
    }

    const deleteItem = items.find(
      (item): item is PopoverItemParams & { name: string; onActivate: () => void } =>
        'name' in item && item.name === 'delete' && 'onActivate' in item
    );

    if (deleteItem === undefined) {
      return;
    }

    this.deleteKeyHandler = (event: KeyboardEvent) => {
      if (event.key !== 'Delete') {
        return;
      }

      /**
       * Inside a field the menu owns (its search, a tool's own input) Delete
       * edits text. Deleting the block there would destroy the document while
       * the user is typing.
       */
      const target = event.target;

      if (target instanceof HTMLElement && ($.isNativeInput(target) || $.isContentEditable(target))) {
        return;
      }

      event.preventDefault();
      deleteItem.onActivate(deleteItem);
      this.close();
    };

    this.popover.getElement().addEventListener('keydown', this.deleteKeyHandler);
  }

  /**
   * Removes the Delete key shortcut listener from the popover element
   */
  private detachDeleteKeyListener(): void {
    if (this.popover !== null && this.deleteKeyHandler !== null) {
      this.popover.getElement().removeEventListener('keydown', this.deleteKeyHandler);
    }

    this.deleteKeyHandler = null;
  }
}
