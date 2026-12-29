import type { InlineTool as IInlineTool } from '../../../../../types';
import type { BlokModules } from '../../../../types-internal/blok-modules';
import type { ModuleConfig } from '../../../../types-internal/module-config';
import { Module } from '../../../__module';
import { DATA_ATTR, INLINE_TOOLBAR_INTERFACE_VALUE } from '../../../constants';
import { Dom as $ } from '../../../dom';
import { IconDotsHorizontal20 } from '../../../icons';
import { InlineToolEventManager } from '../../../inline-tools/services/inline-tool-event-manager';
import { getEditingHost, shareOfHost } from '../../../selection/cross-block-range';
import { SelectionUtils } from '../../../selection/index';
import { setupSlicesOf } from '../../../utils/slices';
import type { InlineToolAdapter } from '../../../tools/inline';
import { isMobileScreen } from '../../../utils';
import { phoneToolPlace } from '../../../../shared/inline-tool-order';
import { standOnKeyboard } from '../../../utils/stand-on-keyboard';
import { isPhoneTouch } from '../../../utils/touch-hold';
import { getElementDirection } from '../../../utils/direction';
import type { Popover, PopoverItemParams } from '../../../utils/popover';
import { PopoverInline } from '../../../utils/popover/popover-inline';
import { PopoverItemType } from '../../../utils/popover/components/popover-item';
import { PopoverEvent } from '@/types/utils/popover/popover-event';
import { twMerge } from '../../../utils/tw';
import { isPromotedToTopLayer, promoteToTopLayer, removeFromTopLayer, TOP_LAYER_MARKER_ATTR } from '../../../utils/top-layer';

/**
 * Refactored InlineToolbar components
 */
import { INLINE_TOOLBAR_COLUMN_OUTSET } from './constants';
import { InlineKeyboardHandler } from './keyboard-handler';
import { InlineLifecycleManager } from './lifecycle-manager';
import { groupIntoMoreMenu } from './more-menu';
import { menuWidthPx } from '../../../utils/popover/menu-width';
import { InlinePopoverBuilder } from './popover-builder';
import { InlinePositioner } from './positioner';
import { InlineSelectionValidator } from './selection-validator';
import { InlineShortcutManager } from './shortcuts-manager';
import { InlineToolsManager } from './tools-manager';
import { mountToolbarGhost } from './toolbar-ghost';
import type { InlineToolbarNodes } from './types';


/**
 * Inline tool that applies its effect directly on its keyboard shortcut
 * (e.g. Marker re-applies the last-used color) instead of opening its popover.
 */
interface ShortcutApplicableTool {
  applyShortcut(): void;
}

/**
 * Type guard: whether an inline tool instance exposes a direct keyboard-apply hook.
 * @param tool - inline tool instance
 */
function hasApplyShortcut(tool: unknown): tool is ShortcutApplicableTool {
  return typeof tool === 'object'
    && tool !== null
    && 'applyShortcut' in tool
    && typeof (tool).applyShortcut === 'function';
}

/**
 * Destroy an inline tool instance, tolerating tools without a destroy hook
 * and tools whose destroy throws — a broken tool must never break toolbar
 * teardown (or leak its siblings' resources by aborting the loop).
 * @param instance - inline tool instance to tear down
 */
function destroyToolInstance(instance: IInlineTool): void {
  try {
    instance.destroy?.();
  } catch {
    // Swallowed: teardown must complete for the remaining instances.
  }
}

type RangePoints = Pick<Range, 'startContainer' | 'startOffset' | 'endContainer' | 'endOffset'>;

/**
 * Inline toolbar with actions that modifies selected text fragment
 *
 * |¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯¯|
 * |   B  i [link] [mark]   |
 * |________________________|
 */
export class InlineToolbar extends Module<InlineToolbarNodes> {

  /**
   * State of inline toolbar
   */
  public opened = false;

  /** Called when the tools take or leave the place of the bar over the keyboard. */
  public onStandsInBar: (() => void) | null = null;

  /** Leaves the place of the bar; null while the tools are a card. */
  private leaveBar: (() => void) | null = null;

  /**
   * Boundary points of the selection the user dismissed the toolbar for.
   * Cleared as soon as the selection becomes anything else.
   */
  private dismissedRange: RangePoints | null = null;

  /** The range an undo or redo put back under the open toolbar. */
  private restoredRange: RangePoints | null = null;

  /**
   * Returns true if a nested popover (like convert-to dropdown) is currently open
   */
  public get hasNestedPopoverOpen(): boolean {
    return this.keyboardHandler.hasNestedPopoverOpen;
  }

  /**
   * Closes only the nested popover if one is open.
   * Returns true if a nested popover was closed, false otherwise.
   */
  public closeNestedPopover(): boolean {
    return this.keyboardHandler.closeNestedPopover();
  }

  /**
   * Returns true if a flipper item is focused (user is navigating with keyboard)
   */
  public get hasFlipperFocus(): boolean {
    return this.keyboardHandler.hasFlipperFocus;
  }

  /**
   * Returns true while a shortcut-opened direct menu (Link/Equation/Marker) is
   * showing. Such a menu deliberately moves focus into its own input, which
   * collapses the document selection — the SelectionController uses this to
   * avoid tearing the menu down on the resulting selectionchange (mirrors the
   * fake-background guard used when a range is selected).
   */
  public get hasDirectMenuOpen(): boolean {
    return this.directMenuChildren !== null;
  }

  /**
   * Popover instance reference
   */
  private popover: Popover | null = null;

  /**
   * Promise that resolves when the toolbar is fully opened
   * Used to ensure shortcuts wait for popover initialization
   */
  private openingPromise: Promise<void> | null = null;

  /**
   * Bumped by every close(). An open() that awaited across a close() must not
   * mount its card; checking `opened` alone fails when a newer open() started.
   */
  private closeCount = 0;

  /**
   * When a popover-entry tool (Link, Equation, Marker — any tool whose render
   * config carries `children`) is triggered by its keyboard shortcut we skip the
   * format-button row entirely and present only that tool's dedicated menu. This
   * holds the tool name for the next `open()` call.
   */
  private directToolName: string | null = null;

  /**
   * The active direct menu's open/close hooks, captured from the tool's
   * `render().children` config so they can be driven without a parent popover.
   */
  private directMenuChildren: {
    onOpen?: () => void;
    onClose?: () => void;
    width?: string;
  } | null = null;

  /** Releases the undo step a `replacesToolbar` menu holds while it is open. */
  private releaseDirectMenuStep: (() => void) | null = null;

  /**
   * How the next direct menu is being opened, for its entrance animation:
   * from the toolbar's button (it grows from `originX`, a viewport x) or from
   * a shortcut or click elsewhere (it grows from its own corner).
   */
  private directMenuEntrance: { from: 'toolbar' | 'shortcut'; originX: number | null } = {
    from: 'shortcut',
    originX: null,
  };

  /**
   * Helper instances
   */
  private shortcutManager: InlineShortcutManager;
  private positioner: InlinePositioner;
  /** Ends the pointer pass-through when the drag ends without a mouseup. */
  private passThroughEnd: AbortController | null = null;
  private toolsManager: InlineToolsManager;
  private selectionValidator: InlineSelectionValidator;
  private popoverBuilder: InlinePopoverBuilder;
  private keyboardHandler: InlineKeyboardHandler;
  private lifecycleManager: InlineLifecycleManager;

  /**
   * SelectionUtils instance for fake background cleanup
   */
  private selection: SelectionUtils = new SelectionUtils();

  /**
   * Currently visible tools instances
   */
  private tools: Map<InlineToolAdapter, IInlineTool> = new Map();


  /**
   * @param moduleConfiguration - Module Configuration
   * @param moduleConfiguration.config - Blok's config
   * @param moduleConfiguration.eventsDispatcher - Blok's event dispatcher
   */
  constructor({ config, eventsDispatcher }: ModuleConfig) {
    super({
      config,
      eventsDispatcher,
    });

    // Initialize positioner (doesn't need Blok modules)
    this.positioner = new InlinePositioner(isMobileScreen());

    const getBlok = () => this.Blok;

    // Initialize helpers that need Blok modules
    this.shortcutManager = new InlineShortcutManager(
      getBlok,
      (toolName) => this.activateToolByShortcut(toolName),
      () => this.opened,
      (toolName) => this.toolNeedsSelection(toolName)
    );
    this.toolsManager = new InlineToolsManager(getBlok);
    this.selectionValidator = new InlineSelectionValidator(getBlok);
    this.popoverBuilder = new InlinePopoverBuilder(getBlok, () => this.Blok.I18n);
    this.keyboardHandler = new InlineKeyboardHandler(
      () => this.popover as PopoverInline | null,
      () => this.close(),
      () => this.Blok.CrossBlockSelection.textSelection !== null
    );
    this.lifecycleManager = new InlineLifecycleManager(getBlok, () => this.initialize(), setupSlicesOf(this.eventsDispatcher));

    /**
     * Handle arrow key events for inline toolbar
     * - Close toolbar when Up/Down arrow key is pressed without Shift (allows cursor movement)
     *   but only if no toolbar item is focused (user hasn't started keyboard navigation via Tab)
     * - Left/Right arrow keys move focus between toolbar items (WAI-ARIA horizontal
     *   toolbar) when the flipper has focus and no nested submenu is open
     * - Show toolbar when Shift+Arrow is pressed (extends selection)
     *
     * Note: We listen on window with capture=true to ensure this runs before
     * the Flipper's keydown handler which also uses capture phase
     */
    this.listeners.on(window, 'keydown', (event: Event) => {
      const keyboardEvent = event as KeyboardEvent;

      this.keyboardHandler.handle(keyboardEvent, this.opened);

      if (this.keyboardHandler.isShiftArrow(keyboardEvent)) {
        void this.tryToShow();
      }
    }, true);

    // A turned device or a split screen: the card must follow its text into the new window.
    this.listeners.on(window, 'resize', () => {
      this.positioner = new InlinePositioner(isMobileScreen());
      if (this.opened && !this.hasDirectMenuOpen && this.standsInBar !== isPhoneTouch()) {
        this.close();
        void this.tryToShow();

        return;
      }
      if (!this.hasDirectMenuOpen) {
        this.placeCard();
      }
    });

    InlineToolEventManager.acquire(this);

    // Schedule initialization
    this.lifecycleManager.schedule();
    this.shortcutManager.tryRegisterShortcuts();
  }

  /**
   * Setter for Blok modules that ensures shortcuts registration is retried once dependencies are available
   */
  public override set state(Blok: BlokModules) {
    super.state = Blok;
    this.shortcutManager.tryRegisterShortcuts();
  }

  /**
   * Ensures toolbar DOM and shortcuts are created
   */
  private initialize(): void {
    if (this.lifecycleManager.isInitialized) {
      return;
    }

    this.make();
    this.shortcutManager.tryRegisterShortcuts();
    this.lifecycleManager.markInitialized();
  }

  /**
   *  Moving / appearance
   *  ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
   */

  /**
   * Shows Inline Toolbar if something is selected
   * @param [needToClose] - pass true to close toolbar if it is not allowed.
   */
  public async tryToShow(needToClose = false): Promise<void> {
    if (needToClose) {
      this.close();
    }

    if (this.isDismissedRange(SelectionUtils.range)) {
      return;
    }

    this.dismissedRange = null;

    this.initialize();

    const { allowed } = this.selectionValidator.canShow();

    if (!allowed) {
      return;
    }

    this.openingPromise = this.open();

    try {
      await this.openingPromise;
    } catch {
      this.destroyToolsInstances();
      this.opened = false;

      if (this.popover) {
        this.popover.hide?.();
        this.popover.destroy?.();
        this.popover = null;
      }

      return;
    } finally {
      this.openingPromise = null;
    }

    // Notion keeps the + and ⋮⋮ beside the block under the pointer over a range across blocks.
    if (this.Blok.CrossBlockSelection.textSelection === null) {
      this.Blok.Toolbar.hideBlockActions();
    }
  }

  /**
   * While a drag from the selected text runs, the open toolbar lets the pointer
   * through, so the new range can reach the text under it.
   * @param on - true while the drag runs
   */
  public passPointerThrough(on: boolean): void {
    const dragEnded = !on && this.passThroughEnd !== null;

    this.passThroughEnd?.abort();
    this.passThroughEnd = null;

    // The drag kept the card where it opened; on release it takes its place for the new range.
    if (dragEnded) {
      this.placeCard();
    }

    const wrapper = this.nodes.wrapper;
    const pass = on && this.opened && wrapper !== undefined;

    wrapper?.toggleAttribute('inert', pass);

    if (!pass) {
      return;
    }

    // A gesture can end with no mouseup (a lost window, a context menu, a cancelled
    // pointer): the toolbar must not stay unclickable then.
    const end = new AbortController();
    const release = (): void => this.passPointerThrough(false);

    this.passThroughEnd = end;
    window.addEventListener('blur', release, { signal: end.signal });
    document.addEventListener('contextmenu', release, { capture: true, signal: end.signal });
    document.addEventListener('pointercancel', release, { capture: true, signal: end.signal });
    document.addEventListener('mouseup', release, { capture: true, signal: end.signal });
  }

  /**
   * Move the open card under the selection without rebuilding it.
   */
  private placeCard(): void {
    const element = this.opened ? this.popover?.getElement?.() : undefined;
    const rect = element?.getBoundingClientRect();

    if (rect !== undefined && rect.width > 0) {
      // The popover's root keeps the height of the old layout after a turn; its card does not.
      const card = element?.querySelector<HTMLElement>(`[${DATA_ATTR.popoverContainer}]`);

      this.applyPosition(rect.width, card?.offsetHeight ?? rect.height);
    }
  }

  /**
   * Stay open over a range an undo or redo put back, with an open sub-menu,
   * and read the pressed states again: the marks under them changed.
   */
  public followRestoredRange(): void {
    const range = SelectionUtils.range;

    this.restoredRange = range === null
      ? null
      : {
        startContainer: range.startContainer,
        startOffset: range.startOffset,
        endContainer: range.endContainer,
        endOffset: range.endOffset,
      };
    this.popover?.refreshActiveStates();
  }

  /**
   * Whether `range` is the one {@link followRestoredRange} kept the toolbar
   * open for. Its selectionchange must not close and rebuild the toolbar.
   * @param range - the live range
   */
  public isRestoredRange(range: Range | null): boolean {
    return range !== null && this.restoredRange !== null && InlineToolbar.samePoints(range, this.restoredRange);
  }

  /**
   * Open the Link tool's editing menu for a given anchor, prefilled with its
   * href. Selects the anchor contents first so the Link tool resolves the
   * existing <a> and mirrors the CMD+K shortcut path. Used by the link hover
   * card's "Edit" action.
   * @param anchor - the anchor whose href should be edited
   */
  public async editLink(anchor: HTMLAnchorElement): Promise<void> {
    new SelectionUtils().expandToTag(anchor);

    await this.activateToolByShortcut('link');
  }

  /**
   * Open the Equation tool's menu for an equation chip: select the chip so the
   * tool edits it, then open the menu the way Cmd+Shift+E does.
   * @param chip - the `span[data-latex]` that was clicked
   */
  public async editEquation(chip: HTMLElement): Promise<void> {
    // Without the tool this would fall through to the plain inline toolbar.
    if (!this.Blok.Tools.inlineTools.has('equation')) {
      return;
    }

    new SelectionUtils().expandToTag(chip);

    await this.activateToolByShortcut('equation');
  }

  /**
   * Open the Annotation tool's card for a hint: select the phrase so the tool
   * edits it, then open its menu directly.
   * @param hint - the annotated phrase that was clicked
   */
  public async editAnnotation(hint: HTMLElement): Promise<void> {
    // Without the tool this would fall through to the plain inline toolbar.
    if (!this.Blok.Tools.inlineTools.has('annotation')) {
      return;
    }

    new SelectionUtils().expandToTag(hint);

    await this.activateToolByShortcut('annotation');
  }

  /**
   * Closes the toolbar and remembers the selection it was closed for, so a
   * selectionchange still queued from the drag cannot bring it straight back.
   * The debounce is 180ms and the engines re-clamp a cross-host range on
   * mouseup, so on a loaded runner that stale event lands after the Escape.
   * A reopen is only ever legitimate for a DIFFERENT selection.
   */
  public dismiss(): void {
    const range = SelectionUtils.range;

    this.dismissedRange = range === null
      ? null
      : {
        startContainer: range.startContainer,
        startOffset: range.startOffset,
        endContainer: range.endContainer,
        endOffset: range.endOffset,
      };

    this.close();
  }

  /**
   * Forgets a dismissal, so the toolbar may open for that selection again.
   * Called wherever the user asks for it back: a new pointer gesture, or a
   * formatting shortcut on the selection they just dismissed it for.
   */
  public clearDismissal(): void {
    this.dismissedRange = null;
  }

  /**
   * Whether the given range is the one the toolbar was dismissed for.
   * @param range - the range to compare against the dismissed one
   */
  private isDismissedRange(range: Range | null): boolean {
    const dismissed = this.dismissedRange;

    if (dismissed === null || range === null) {
      return false;
    }

    return InlineToolbar.samePoints(range, dismissed);
  }

  private static samePoints(range: RangePoints, other: RangePoints): boolean {
    return range.startContainer === other.startContainer
      && range.startOffset === other.startOffset
      && range.endContainer === other.endContainer
      && range.endOffset === other.endOffset;
  }

  /**
   * Hides Inline Toolbar at once
   */
  public close(): void {
    if (!this.opened) {
      return;
    }

    /**
     * Direct menus (Link/Equation opened via shortcut) have no parent popover to
     * fire their nested onClose, so run the tool's cleanup here before tearing
     * down the popover.
     */
    if (this.directMenuChildren) {
      this.directMenuChildren.onClose?.();
      this.directMenuChildren = null;
    }
    this.releaseDirectMenuStep?.();
    this.releaseDirectMenuStep = null;
    this.directToolName = null;
    this.restoredRange = null;

    this.destroyToolsInstances();
    this.opened = false;
    this.openingPromise = null;
    this.closeCount++;
    this.passPointerThrough(false);

    // Clean up any orphaned fake background elements left by inline tools (Link, Marker, Convert)
    this.selection.clearFakeBackground();

    // Hide and destroy popover
    if (this.popover) {
      this.popover.hide?.();
      // Out before destroy(): the wrapper is emptied below anyway, and a
      // connected card makes destroy() measure it for an exit motion.
      if (this.nodes.wrapper) {
        this.nodes.wrapper.innerHTML = '';
      }
      this.popover.destroy?.();
      this.popover = null;
    }

    // Clear wrapper content
    if (this.nodes.wrapper) {
      this.nodes.wrapper.innerHTML = '';
      this.leaveTopLayer();
    }
    if (this.leaveBar !== null) {
      this.leaveBar();
      this.leaveBar = null;
      this.onStandsInBar?.();
    }

    // Handle test mocks for PopoverInline
    const popoverMockInfo = (PopoverInline as unknown as { mock?: { results?: Array<{ value?: Popover | undefined }> } }).mock;
    const lastPopover = popoverMockInfo?.results?.at(-1)?.value;

    if (lastPopover) {
      lastPopover.hide?.();
      lastPopover.destroy?.();
    }
  }

  /**
   * Check if node is contained by Inline Toolbar
   * @param {Node} node — node to check
   */
  public containsNode(node: Node): boolean {
    if (this.nodes.wrapper === undefined) {
      return false;
    }

    if (this.nodes.wrapper.contains(node)) {
      return true;
    }

    // Also check if node is inside the popover (including nested popovers)
    if (this.popover !== null && this.popover.hasNode(node)) {
      return true;
    }

    return false;
  }

  /**
   * The start failed and the host may never call destroy(): stop waiting for the other modules
   */
  public stopRetries(): void {
    this.lifecycleManager.stopRetries();
    this.shortcutManager.stopRetries();
  }

  /**
   * Removes UI and its components
   */
  public destroy(): void {
    this.passThroughEnd?.abort();
    this.passThroughEnd = null;
    // Destroy tool instances still alive (toolbar destroyed while open):
    // close() empties this.tools after destroying, so this never double-fires.
    this.destroyToolsInstances();
    this.releaseDirectMenuStep?.();
    this.releaseDirectMenuStep = null;

    // Detach the reference before hiding: hide() emits Closed synchronously and
    // the handler subscribed in open() calls close() on identity match, which
    // would null this.popover mid-teardown and tear it down a second time.
    if (this.popover) {
      const openPopover = this.popover;

      this.popover = null;
      openPopover.hide?.();
      openPopover.destroy?.();
    }

    this.lifecycleManager.destroy();
    this.shortcutManager.destroy();
    this.removeAllNodes();
    InlineToolEventManager.release(this);
  }

  /**
   * Destroys every currently visible tool instance and empties this.tools.
   * Inline tool instances are created fresh per toolbar open, so this is the
   * only teardown signal they ever get (e.g. a React inline tool unmounts its
   * portaled icon here).
   */
  private destroyToolsInstances(): void {
    this.tools.forEach((instance) => destroyToolInstance(instance));
    this.tools = new Map();
  }


  /**
   * Making DOM - creates wrapper element for the inline toolbar
   */
  private make(): void {
    this.nodes.wrapper = $.make('div', twMerge(
      'absolute top-0 left-0 z-3 opacity-100 visible',
      'transition-opacity duration-250 ease-out',
      'will-change-[opacity,left,top]',
      '**:[[hidden]]:hidden!'
    ));
    this.nodes.wrapper.setAttribute(DATA_ATTR.interface, INLINE_TOOLBAR_INTERFACE_VALUE);
    this.nodes.wrapper.setAttribute('data-blok-testid', 'inline-toolbar');

    /**
     * Accessibility: expose the inline toolbar as a horizontal ARIA toolbar
     * with a descriptive label for the text-formatting controls it hosts.
     */
    this.nodes.wrapper.setAttribute('role', 'toolbar');
    this.nodes.wrapper.setAttribute('aria-label', this.Blok.I18n.t('a11y.textFormatting'));
    this.nodes.wrapper.setAttribute('aria-orientation', 'horizontal');

    const editor = this.Blok.UI.nodes.wrapper;
    const hoverToolbar = this.Blok.Toolbar.nodes?.wrapper;

    // The hover toolbar stays last: each time it leaves for a block from between
    // two others, the browser looks for siblings to restyle in the whole page.
    editor.insertBefore(this.nodes.wrapper, hoverToolbar?.parentElement === editor ? hoverToolbar : null);
  }

  /**
   * Shows Inline Toolbar
   */
  private async open(): Promise<void> {
    if (this.opened) {
      return;
    }

    this.initialize();
    this.opened = true;

    // Cleanup existing popover. Detach the reference first so the Closed
    // handler subscribed below (bound to the old instance) sees the identity
    // mismatch and does not tear down this very open() call.
    if (this.popover) {
      const previousPopover = this.popover;

      this.popover = null;
      previousPopover.hide?.();
      previousPopover.destroy?.();
    }

    this.createToolsInstances();

    if (!this.nodes.wrapper) {
      return;
    }

    // Clear wrapper
    this.nodes.wrapper.innerHTML = '';

    /**
     * Direct mode (shortcut-triggered Link/Equation): render only the tool's
     * dedicated menu. Otherwise render the full format-button row.
     */
    const directName = this.directToolName;

    this.directToolName = null;

    const closeCountAtStart = this.closeCount;
    const popoverItems = directName !== null
      ? await this.buildDirectMenuItems(directName)
      : await this.buildPopoverItems();

    if (this.closeCount !== closeCountAtStart) {
      return;
    }

    // Create popover
    this.popover = new PopoverInline({
      items: popoverItems,
      messages: {
        nothingFound: this.Blok.I18n.t('popover.nothingFound'),
        search: this.Blok.I18n.t('popover.search'),
        actions: this.Blok.I18n.t('popover.actions'),
      },
    });

    /**
     * A nested closeOnActivate item (e.g. superscript/subscript) hides this
     * popover directly, bypassing the module. Without syncing here, `opened`
     * stays true and the selection controller refuses to reopen the toolbar
     * until the selection collapses. The identity guard skips events from a
     * popover this module has already replaced or detached; close() is
     * re-entrancy-safe because it flips `opened` before hiding.
     */
    const createdPopover = this.popover;

    createdPopover.on?.(PopoverEvent.Closed, () => {
      if (this.popover === createdPopover) {
        this.close();
      }
    });

    // Get popover element and calculate position
    const popoverMountElement = this.popover.getMountElement?.() ?? this.popover.getElement?.();
    const popoverElement = this.popover.getElement?.();
    const popoverSize = this.popover.size;

    // Read now, while nothing is dirty: show() would read it after the card went in.
    this.popover.useKnownDirection?.(getElementDirection(this.Blok.UI.nodes.wrapper));
    const popoverWidth = popoverSize?.width
      ?? popoverElement?.getBoundingClientRect().width
      ?? 0;

    if (directName === null && isPhoneTouch()) {
      this.takeBar();
    } else {
      this.followSelectionIntoTopLayer();
    }

    // Read once: over a long selection each read takes the browser milliseconds.
    const anchor = this.standsInBar ? undefined : this.readAnchor();

    this.applyPosition(popoverWidth, popoverSize?.height ?? 0, anchor);

    // Mount popover
    if (popoverMountElement && this.nodes.wrapper) {
      this.nodes.wrapper.appendChild(popoverMountElement);
    }

    this.popover.show?.();

    // Opened styles and inherited fonts can change the measured size.
    const renderedRect = popoverElement?.getBoundingClientRect();

    if (renderedRect && renderedRect.width > 0) {
      this.applyPosition(renderedRect.width, renderedRect.height, anchor);
    }

    if (directName !== null) {
      // The menu is one undo step with what it writes on open (the equation
      // chip made from the selection) and on confirm.
      if (this.Blok.Tools.inlineTools.get(directName)?.replacesToolbar === true) {
        this.releaseDirectMenuStep?.();
        this.releaseDirectMenuStep = this.Blok.YjsManager.holdStep();
      }

      const tethered = this.Blok.Tools.inlineTools.get(directName)?.tetheredMenu ?? false;
      // Read before onOpen: the tool moves focus into its menu, and the selection goes with it.
      const tetherTo = tethered ? SelectionUtils.rect : null;

      // A tethered menu is centred on the text, so the tool fills it in first: its width must be final.
      if (tethered) {
        this.directMenuChildren?.onOpen?.();
      }

      this.applyDirectMenuLook(tetherTo);

      if (!tethered) {
        this.directMenuChildren?.onOpen?.();
      }
    }
  }

  /**
   * Build popover items from tools map
   */
  private async buildPopoverItems(): Promise<PopoverItemParams[]> {
    const items = await this.popoverBuilder.build(this.tools);

    const swapped = items.map((item): PopoverItemParams => {
      const name = 'name' in item ? item.name : undefined;

      if (name === undefined || !('children' in item) || !this.Blok.Tools.inlineTools.get(name)?.replacesToolbar) {
        return item;
      }

      // Swap the fly-out for the same standalone menu the shortcut opens.
      const { children: _children, ...button } = item;

      return {
        ...button,
        onActivate: () => {
          void this.openToolMenuDirect(name, 'toolbar');
        },
      };
    });

    const grouped = groupIntoMoreMenu(swapped, {
      title: this.Blok.I18n.t('a11y.moreOptions'),
      icon: IconDotsHorizontal20,
      width: menuWidthPx('inline-more', this.Blok.I18n.getLocale()),
    });
    const nameOf = (item: PopoverItemParams): string | undefined => 'name' in item ? item.name : undefined;

    return isPhoneTouch()
      ? grouped
        .filter((item) => item.type !== PopoverItemType.Separator)
        .sort((one, other) => phoneToolPlace(nameOf(one)) - phoneToolPlace(nameOf(other)))
      : grouped;
  }

  /**
   * A top-layer panel (a full-screen table) paints over the page, so a
   * selection inside it needs the toolbar in the top layer too, shown after
   * the panel. Fixed, because applyPosition then measures from the viewport.
   */
  private followSelectionIntoTopLayer(): void {
    const wrapper = this.nodes.wrapper;
    const anchor = SelectionUtils.get()?.anchorNode ?? null;
    const anchorElement = anchor instanceof Element ? anchor : anchor?.parentElement ?? null;

    if (!wrapper || anchorElement?.closest(`[${TOP_LAYER_MARKER_ATTR}]`) == null) {
      return;
    }
    wrapper.style.position = 'fixed';
    promoteToTopLayer(wrapper);
  }

  /** Whether the tools stand in the place of the bar over the keyboard of a phone. */
  public get standsInBar(): boolean {
    return this.leaveBar !== null;
  }

  private takeBar(): void {
    const { wrapper } = this.nodes;

    if (wrapper === undefined) {
      return;
    }
    wrapper.setAttribute(DATA_ATTR.inlineToolbarBar, '');
    wrapper.style.removeProperty('left');
    wrapper.style.removeProperty('top');
    const stopFollowing = standOnKeyboard(wrapper);

    this.leaveBar = () => {
      stopFollowing();
      wrapper.removeAttribute(DATA_ATTR.inlineToolbarBar);
    };
    this.onStandsInBar?.();
  }

  private leaveTopLayer(): void {
    const wrapper = this.nodes.wrapper;

    if (!wrapper || !isPromotedToTopLayer(wrapper)) {
      return;
    }
    removeFromTopLayer(wrapper);
    wrapper.style.position = '';
  }

  /**
   * The page column now: the first block's content box, the box UI.contentRect caches.
   */
  private columnRect(): DOMRect | undefined {
    return this.Blok.UI.nodes.wrapper.querySelector(`[${DATA_ATTR.elementContent}]`)?.getBoundingClientRect();
  }

  /**
   * The range's last line box, where the selection ends. Read right after the
   * selection's own rect, so layout is already clean. Asks only the last block
   * when it can: the browser makes a rect for every line of the range.
   */
  private lastLineRect(): DOMRect | undefined {
    const selection = SelectionUtils.get();

    if ((selection?.rangeCount ?? 0) === 0) {
      return undefined;
    }

    const range = (selection as Selection).getRangeAt(0);
    const lastHost = getEditingHost(range.endContainer);
    const inLastHost = lastHost === null || lastHost.contains(range.startContainer) ? null : shareOfHost(range, lastHost);
    const lastRectOf = (part: Range): DOMRect | undefined => [...part.getClientRects()].reverse().find((rect) => rect.width > 0);

    return (inLastHost === null ? undefined : lastRectOf(inLastHost.range)) ?? lastRectOf(range);
  }

  /** Where the selection is on the screen. */
  private readAnchor(): { selectionRect: DOMRect; endRect: DOMRect | undefined } {
    return { selectionRect: SelectionUtils.rect, endRect: this.lastLineRect() };
  }

  /**
   * Calculate and apply position to wrapper
   */
  private applyPosition(popoverWidth: number, popoverHeight = 0, anchor?: ReturnType<InlineToolbar['readAnchor']>): void {
    if (!this.nodes.wrapper || this.standsInBar) {
      return;
    }

    const { selectionRect, endRect } = anchor ?? this.readAnchor();
    const uiWrapper = this.Blok.UI.nodes.wrapper;
    const offsetParent = this.nodes.wrapper.offsetParent as HTMLElement | null;
    const isContainedByUiWrapper = offsetParent === uiWrapper;
    const wrapperOffset = isContainedByUiWrapper
      ? uiWrapper.getBoundingClientRect()
      : new DOMRect(0, 0, 0, 0);
    const contentRect = this.Blok.UI.contentRect;
    // The toolbar follows the editor's direction, not the selected block's own `dir`.
    const direction = getElementDirection(uiWrapper);

    const across = this.Blok.CrossBlockSelection.textSelection !== null;
    // Read fresh: UI.contentRect is cached until a resize, and the column can move without one.
    const column = across ? this.columnRect() ?? contentRect : null;

    const side = this.positioner.apply({
      wrapper: this.nodes.wrapper,
      selectionRect,
      endRect,
      column: column === null
        ? null
        : { left: column.left - INLINE_TOOLBAR_COLUMN_OUTSET, right: column.right + INLINE_TOOLBAR_COLUMN_OUTSET },
      wrapperOffset,
      contentRect,
      popoverWidth,
      popoverHeight,
      direction,
      underSelection: this.hasDirectMenuOpen,
    });

    // The entrance grows out of the card's top or bottom start corner.
    const originX = direction === 'rtl' ? 'right' : 'left';

    this.nodes.wrapper.style.setProperty('--_blok-inline-toolbar-origin', `${originX} ${side === 'above' ? 'bottom' : 'top'}`);
  }


  /**
   *  Working with Tools
   *  ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
   */

  /**
   * Constructs tools instances and saves them to this.tools
   */
  private createToolsInstances(): void {
    const tools = this.toolsManager.getAvailableTools();
    this.tools = this.toolsManager.createInstances(tools);
  }

  /**
   * Activates inline tool triggered by keyboard shortcut
   */
  private async activateToolByShortcut(toolName: string): Promise<void> {
    /**
     * Some popover-entry tools expose a direct keyboard-apply hook (e.g. Marker
     * re-applies the last-used color). Their shortcut applies instantly rather
     * than opening the picker — the picker stays reachable via the toolbar button.
     */
    if (this.tryApplyToolShortcut(toolName)) {
      return;
    }

    /**
     * Popover-entry tools (Link, Equation, Marker) present their own menu.
     * Triggered by shortcut they replace the inline toolbar with just that menu
     * — never the full format-button row flanking a fly-out input.
     */
    if (this.toolOpensPopover(toolName)) {
      await this.openToolMenuDirect(toolName);

      return;
    }

    if (!this.opened) {
      // Pressing a formatting shortcut asks for the toolbar, even on a
      // selection the user had dismissed it for.
      this.clearDismissal();
      await this.tryToShow();
    }

    /**
     * Wait for any pending opening operation to complete.
     * This handles the race condition where the toolbar is being opened
     * asynchronously (e.g., from a selectionchange event) and the shortcut
     * is pressed before the popover is fully initialized.
     */
    if (this.openingPromise !== null) {
      await this.openingPromise;
    }

    if (this.popover) {
      this.popover.activateItemByName(toolName);

      return;
    }

    this.invokeToolActionDirectly(toolName);
  }

  /**
   * Invoke a tool's direct keyboard-apply hook when it exposes one. Such tools
   * (e.g. Marker) act on the current selection immediately on their shortcut
   * instead of opening their popover. Returns true when the shortcut was handled.
   * @param toolName - inline tool name
   */
  private tryApplyToolShortcut(toolName: string): boolean {
    const tool = this.Blok.Tools.inlineTools.get(toolName);

    if (!tool) {
      return false;
    }

    const instance = tool.create();

    if (!hasApplyShortcut(instance)) {
      destroyToolInstance(instance);

      return false;
    }

    instance.applyShortcut();
    destroyToolInstance(instance);

    return true;
  }

  /**
   * Whether the named tool can do nothing at a plain caret: it says so itself,
   * or its shortcut opens a menu that `openToolMenuDirect` refuses there.
   * @param toolName - inline tool name
   */
  private toolNeedsSelection(toolName: string): boolean {
    const tool = this.Blok.Tools.inlineTools.get(toolName);

    if (tool === undefined) {
      return false;
    }

    if (tool.needsSelection) {
      return true;
    }

    if (tool.allowCaretShortcut) {
      return false;
    }

    const instance = tool.create();
    const appliesDirectly = hasApplyShortcut(instance);

    destroyToolInstance(instance);

    return !appliesDirectly && this.toolOpensPopover(toolName);
  }

  /**
   * Whether the named inline tool renders as a nested popover (e.g. Link,
   * Equation) — i.e. its render config carries `children` rather than a direct
   * `onActivate`. Such tools open an input/menu when activated.
   * @param toolName - inline tool name
   */
  private toolOpensPopover(toolName: string): boolean {
    const tool = this.Blok.Tools.inlineTools.get(toolName);

    if (!tool) {
      return false;
    }

    const instance = tool.create();

    try {
      const rendered = instance.render();
      const items = Array.isArray(rendered) ? rendered : [rendered];

      return items.some((item) => 'children' in item && Boolean(item.children));
    } finally {
      // The instance was a render probe only — release whatever render() allocated.
      destroyToolInstance(instance);
    }
  }

  /**
   * Opens just the named tool's dedicated menu (Link/Equation/Marker) at the
   * caret, replacing any open inline toolbar. The collapsed-caret gate is
   * relaxed so the shortcut works with nothing selected (the user types a fresh
   * value); all other validity checks still apply.
   * @param toolName - inline tool whose menu should open
   */
  private async openToolMenuDirect(toolName: string, from: 'toolbar' | 'shortcut' = 'shortcut'): Promise<void> {
    this.directMenuEntrance = { from, originX: from === 'toolbar' ? this.leaveToolbarGhost(toolName) : null };

    // Tear down whatever is open (full toolbar or a previous menu) first.
    // From the toolbar the hand-off ghost above covers the cut.
    this.close();
    this.initialize();

    /**
     * Only caret-insert tools (Equation) may open with nothing selected; a
     * selection-wrapping tool (Link, Marker) needs a range to act on, so its
     * shortcut is a no-op at a collapsed caret.
     */
    const allowCollapsed = this.Blok.Tools.inlineTools.get(toolName)?.allowCaretShortcut ?? false;
    const { allowed } = this.selectionValidator.canShow({ allowCollapsed });

    if (!allowed) {
      return;
    }

    this.directToolName = toolName;
    this.openingPromise = this.open();

    try {
      await this.openingPromise;
    } catch {
      this.destroyToolsInstances();
      this.opened = false;
      this.directToolName = null;
      this.directMenuChildren = null;
      this.releaseDirectMenuStep?.();
      this.releaseDirectMenuStep = null;

      if (this.popover) {
        this.popover.hide?.();
        this.popover.destroy?.();
        this.popover = null;
      }

      return;
    } finally {
      this.openingPromise = null;
    }

    this.Blok.Toolbar.hideBlockActions();
  }

  /**
   * Build popover items for a direct tool menu: the tool's `render().children`
   * content (its input/menu) with the open/close hooks captured so they can be
   * driven without a parent popover. Returns an empty list when the tool has no
   * nested menu.
   * @param toolName - inline tool whose menu should be built
   */
  private async buildDirectMenuItems(toolName: string): Promise<PopoverItemParams[]> {
    const entry = Array.from(this.tools.entries()).find(([tool]) => tool.name === toolName);

    if (entry === undefined) {
      return [];
    }

    const rendered = await entry[1].render();
    const items = Array.isArray(rendered) ? rendered : [rendered];
    const withChildren = items.find((item) => 'children' in item && Boolean(item.children));

    if (withChildren === undefined || !('children' in withChildren)) {
      return [];
    }

    const { children } = withChildren;

    this.directMenuChildren = {
      onOpen: children.onOpen,
      onClose: children.onClose,
      width: children.width,
    };

    return children.items ?? [];
  }

  /**
   * Restyles the direct menu's popover from the horizontal toolbar shape into a
   * vertical menu box (matching the nested-popover look), so it reads as a
   * standalone menu rather than a one-item toolbar.
   */
  private applyDirectMenuLook(tetherTo: DOMRect | null = null): void {
    const popoverEl = this.popover?.getElement?.();

    if (!popoverEl) {
      return;
    }

    // The inline popover pins its root to the horizontal bar size; clear it so
    // the vertical box sizes to its own content.
    popoverEl.style.width = '';
    popoverEl.style.height = '';

    // The root is `inline-block`; once its height collapses to 0 (the absolute
    // container carries the size), default baseline alignment drops it ~one
    // line-height below the wrapper top, placing the menu too low. Align its top
    // to the wrapper so it sits right under the selection like the toolbar does.
    popoverEl.style.verticalAlign = 'top';

    const container = popoverEl.querySelector<HTMLElement>(`[${DATA_ATTR.popoverContainer}]`);

    if (container) {
      // show() pins the container to the 38px toolbar height and zeroes its
      // max-height — both crop a stacked menu (e.g. the equation input +
      // preview). Release the height; keep overflow clipping so KaTeX's hidden
      // MathML stays hidden.
      container.style.height = '';
      container.className = twMerge(container.className, 'h-fit w-max flex-col p-1.5 max-h-none');
      // A menu with a width of its own keeps it here, as it does when nested.
      container.style.width = this.directMenuChildren?.width ?? '';

      const { from, originX } = this.directMenuEntrance;

      if (originX !== null) {
        // Grow from the button that was clicked, kept inside the menu's box.
        const box = container.getBoundingClientRect();
        const x = Math.min(Math.max(originX - box.left, 0), box.width);

        container.style.setProperty('--blok-direct-menu-origin-x', `${x}px`);
      }

      if (tetherTo !== null) {
        this.tetherDirectMenu(popoverEl, container, tetherTo);
      }

      // Set last: the entrance animation starts the moment this matches.
      popoverEl.setAttribute('data-blok-inline-direct-menu', from);
    }

    const items = popoverEl.querySelector<HTMLElement>(`[${DATA_ATTR.popoverItems}]`);

    if (items) {
      items.className = twMerge(items.className, 'block w-full pb-0');
    }
  }

  /**
   * Hangs a tool's menu from the selected text: centred on it, a fixed gap
   * away, with a stem drawn across the gap (popover-animation.css).
   * @param popoverEl - the popover root, which draws the stem
   * @param container - the menu box
   * @param selection - the selected text's box
   */
  private tetherDirectMenu(popoverEl: HTMLElement, container: HTMLElement, selection: DOMRect): void {
    const wrapper = this.nodes.wrapper;

    if (!wrapper || selection.width === 0) {
      return;
    }

    this.positioner.tether({
      wrapper,
      root: popoverEl,
      selectionRect: selection,
      wrapperRect: wrapper.getBoundingClientRect(),
      menuHeight: container.offsetHeight,
    });
  }

  /**
   * Leave a fading copy of the open toolbar behind as it is swapped for a
   * tool's menu. Returns the clicked button's centre x (viewport), which the
   * menu grows from, or null when there is no toolbar to hand off from.
   * @param toolName - the tool whose button was clicked
   */
  private leaveToolbarGhost(toolName: string): number | null {
    const root = this.popover?.getElement?.();

    if (!root || !this.nodes.wrapper) {
      return null;
    }

    const button = root.querySelector(`[${DATA_ATTR.itemName}="${toolName}"]`)?.getBoundingClientRect();
    const originX = button === undefined ? null : button.left + button.width / 2;

    mountToolbarGhost(root, this.nodes.wrapper, originX);

    return originX;
  }

  /**
   * Invokes the tool's action directly without relying on the popover.
   */
  private invokeToolActionDirectly(toolName: string): void {
    const tool = this.Blok.Tools.inlineTools.get(toolName);

    if (!tool) {
      return;
    }

    const instance = tool.create();

    try {
      const rendered = instance.render();
      const items = Array.isArray(rendered) ? rendered : [rendered];
      const activatable = items.find(
        (item) => 'onActivate' in item && typeof item.onActivate === 'function'
      );

      if (activatable !== undefined && 'onActivate' in activatable) {
        activatable.onActivate?.(activatable);
      }
    } finally {
      // Throwaway instance created just for this invocation — tear it down.
      destroyToolInstance(instance);
    }
  }
}

// Re-export helper classes for testing
export { InlineShortcutManager } from './shortcuts-manager';
export { InlinePositioner } from './positioner';
export { InlineToolsManager } from './tools-manager';
export { InlineSelectionValidator } from './selection-validator';
export { InlinePopoverBuilder } from './popover-builder';
export { InlineKeyboardHandler } from './keyboard-handler';
export { InlineLifecycleManager } from './lifecycle-manager';
export type { InlineToolbarNodes } from './types';
