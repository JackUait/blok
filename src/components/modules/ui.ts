
/**
 * Module UI
 * @type {UI}
 */
import type { EditorWidth } from '../../../types/api/width';
import type { Block } from '../block';
import { Module } from '../__module';
import {
  DATA_ATTR,
  BLOK_INTERFACE_VALUE,
} from '../constants';
import { Dom as $, toggleEmptyMark } from '../dom';
import { BlokMobileLayoutToggled } from '../events';
import { Flipper } from '../flipper';
import { SelectionUtils as Selection } from '../selection/index';
import { debounce, getBlokVersion, getValidUrl, isEmpty, openSameWindow, openTab, mobileScreenBreakpoint } from '../utils';
import { destroyAnnouncer, registerAnnouncer } from '../utils/announcer';
import { buildFontSizeVarLines } from '../utils/font-size-tokens';
import { ensureBlokStyles } from '../utils/blok-styles';
import { AnnotationCard } from '../utils/annotation-card';
import { LinkHoverCard } from '../utils/link-hover-card';
import { resolveLoaderConfig } from '../utils/loader-config';
import { LoadingController } from '../utils/loading-controller';
import { log, logLabeled } from '../utils/logger';
import { resyncPortalDirections } from '../utils/portal-direction';
import { decodeHashFragment, resolveHashTarget } from '../utils/hash-target';
import { hasUnsafeScheme } from '../utils/sanitize-url';
import { isSamePageLink } from '../../tools/link/registry';

// Controllers and handlers
import { editingKit } from './editing';
import { BlockHoverController } from './uiControllers/controllers/blockHover';
import type { GestureController } from './uiControllers/controllers/gesture';
import type { KeyboardController } from './uiControllers/controllers/keyboard';
import { SelectionController } from './uiControllers/controllers/selection';
import { createDocumentClickedHandler } from './uiControllers/handlers/click';
import { placeCaretBesideRow } from './uiControllers/handlers/row-click';
import { createRedactorTouchHandler } from './uiControllers/handlers/touch';
import { ToggleShortcuts } from '../../tools/toggle/toggle-shortcuts';
import { ANNOTATION_ATTR } from '../../shared/annotation-mark';
import { EQUATION_SOURCE_ATTR } from '../../shared/equation-mark';
import { watchBlockNeighbors } from '../utils/block-neighbors';
import { setupSlicesOf, type SliceTask } from '../utils/slices';
import { setAttributeIfChanged } from '../utils/write-if-changed';

/**
 * Classes that hide an empty, focused block's placeholder while the toolbox is open.
 *
 * Each rule is gated on the wrapper carrying `data-blok-toolbox-opened=true`, plus a
 * focused editable block, and targets the placeholder attribute the tool ACTUALLY renders:
 *   - paragraph → `data-blok-placeholder-active`
 *   - header    → `data-placeholder`
 *
 * Both attributes must be covered; the historical `[data-blok-placeholder]` selector
 * matched neither and was inert, leaving the placeholder visible behind the + menu.
 * The slash-search editable is skipped: its ::before paints the search pill.
 * The focus mark comes first: on each toolbox open and close, Chrome restyles every
 * descendant with the compound's first attribute, and only the focused field has that one.
 */
export const PLACEHOLDER_HIDE_ON_TOOLBOX_CLASSES: string[] = [
  '[&[data-blok-toolbox-opened=true]_[data-blok-focus-mark][data-blok-placeholder-active][contentEditable=true]:not([data-blok-slash-search]):focus]:before:opacity-0!',
  '[&[data-blok-toolbox-opened=true]_[data-blok-focus-mark][data-placeholder][contentEditable=true]:not([data-blok-slash-search]):focus]:before:opacity-0!',
];

/**
 * HTML Elements used for UI
 */
interface UINodes extends Record<string, unknown> {
  holder: HTMLElement;
  wrapper: HTMLElement;
  redactor: HTMLElement;
  bottomZone: HTMLElement;
}

/**
 * @class
 * @classdesc Makes Blok UI:
 *                <blok-editor>
 *                    <blok-redactor />
 *                    <blok-toolbar />
 *                    <blok-inline-toolbar />
 *                </blok-editor>
 * @typedef {UI} UI
 * @property {BlokConfig} config   - blok configuration {@link Blok#configuration}
 * @property {object} Blok         - available blok modules {@link Blok#moduleInstances}
 * @property {object} nodes          -
 * @property {Element} nodes.holder  - element where we need to append redactor
 * @property {Element} nodes.wrapper  - <blok-editor>
 * @property {Element} nodes.redactor - <blok-redactor>
 */

/**
 * Monotonically increasing suffix for theme-token style tag ids. Two
 * instances can land on the same holderId (e.g. both holders are id-less,
 * so the id falls back to the constant BLOK_INTERFACE_VALUE), so the
 * holderId alone is not enough to keep instances' tags — and destroy()
 * cleanup — independent of each other.
 */
const themeTokenStyleTagCounter = { value: 0 };

/**
 * Monotonically increasing per-editor id, stamped on the wrapper as
 * `data-blok-instance`. Injected stylesheets are page-level (they must also
 * reach body-mounted popovers), so this is the only handle that distinguishes
 * one editor's rules from another's.
 */
const instanceCounter = { value: 0 };

export class UI extends Module<UINodes> {
  /**
   * Controllers for UI state management
   */
  private keyboardController: KeyboardController | null = null;
  /** Stops marking holders by the block above them (block-neighbors.ts). */
  private stopBlockNeighbors: (() => void) | null = null;
  private gestureController: GestureController | null = null;
  private selectionController: SelectionController | null = null;
  private blockHoverController: BlockHoverController | null = null;
  private toggleShortcuts: ToggleShortcuts | null = null;

  private lateRebind: SliceTask | null = null;

  /**
   * Hoverable card shown when the pointer rests on a link while editing —
   * surfaces the destination URL with copy/edit actions, mirroring the
   * read-only "clickable link" affordance. Created lazily once modules (I18n)
   * are ready. Only active in edit mode (its listeners live on
   * {@link readOnlyMutableListeners}).
   */
  private linkHoverCard: LinkHoverCard | null = null;

  /**
   * The card a reader gets for an annotated phrase. Core, not part of the
   * annotation tool: a hint can arrive in an editor that never registered it.
   */
  private annotationCard: AnnotationCard | null = null;

  private loading: LoadingController | null = null;

  /** Whether this editor holds a reference to the shared announcer. */
  private announcerRegistered = false;

  /** The page could be edited since it was opened. */
  private wasEditable = false;

  /**
   * Handlers for simple event behaviors
   */
  private documentClickedHandler: ((event: MouseEvent) => void) | null = null;
  private redactorTouchHandler: ((event: Event) => void) | null = null;

  /** This editor's `data-blok-instance` value — see {@link instanceCounter}. */
  private readonly instanceId = String(instanceCounter.value++);

  /** Unique style tag ID for this instance's font override, derived from the holder element */
  private fontStyleTagId: string | null = null;

  /** Unique style tag ID for this instance's theme token overrides, derived from the holder element */
  private themeTokenStyleTagId: string | null = null;

  /** Theme tokens currently applied, post-validation. Mirrors the live style tag. */
  private appliedThemeTokens: Record<string, string> = {};

  /** Rendered `--name: value;` lines for {@link appliedThemeTokens}. */
  private themeTokenVarLines: string[] = [];

  /**
   * Whether setThemeTokens() was called. Such a call can precede prepare(), and
   * must then win over `config.style.tokens` when prepare() finally injects.
   */
  private themeTokensSetAtRuntime = false;

  /**
   * Reset the block hover state (used after drag cancellation to allow toolbar to show again)
   */
  public resetBlockHoverState(): void {
    this.blockHoverController?.resetHoverState();
  }

  /** Only a new pointer move shows the + and ⋮⋮ again. */
  public forgetBlockHover(): void {
    this.blockHoverController?.forgetHover();
  }

  /**
   * The block beside which the + and ⋮⋮ belong for a pointer that rests.
   * @param point - the resting pointer
   */
  public ownerAtRest(point: { x: number; y: number }): { block: Block; target: Element } | null {
    return this.blockHoverController?.ownerAtRest(point.x, point.y) ?? null;
  }

  /** Where the last pointer move was. */
  public get lastPointer(): { x: number; y: number } | null {
    return this.blockHoverController?.lastPointer ?? null;
  }

  /**
   * Temporarily disable hover detection for a cooldown period.
   * Used after cross-block selection to prevent spurious hover events.
   */
  public disableHoverForCooldown(): void {
    this.blockHoverController?.disableHoverForCooldown();
  }

  /**
   * Return Width of center column of Blok
   * @returns {DOMRect}
   */
  public get contentRect(): DOMRect {
    if (this.contentRectCache !== null) {
      return this.contentRectCache;
    }

    const someBlock = this.nodes.wrapper.querySelector('[data-blok-testid="block-content"]');

    /**
     * When Blok is not ready, there is no Blocks, so return the default value
     */
    if (!someBlock) {
      return {
        width: 650,
        left: 0,
        right: 0,
      } as DOMRect;
    }

    this.contentRectCache = someBlock.getBoundingClientRect();

    return this.contentRectCache;
  }

  /**
   * Flag that became true on mobile viewport
   * @type {boolean}
   */
  public isMobile = false;


  /**
   * Cache for center column rectangle info
   * Invalidates on window resize
   * @type {DOMRect}
   */
  private contentRectCache: DOMRect | null = null;

  /**
   * Handle window resize only when it finished
   * @type {() => void}
   */
  private resizeDebouncer = debounce(() => {
    this.windowResize();

  }, 200);

  /**
   * Making main interface
   */
  public async prepare(): Promise<void> {
    /**
     * Detect mobile version
     */
    this.setIsMobile();

    /**
     * Make main UI elements
     */
    this.make();

    /**
     * Load and append CSS
     */
    this.loadStyles();
    this.loadFontStyles();
    this.loadThemeTokenStyles();

    /**
     * Register this Blok instance with the accessibility announcer
     * for proper multi-instance cleanup
     */
    registerAnnouncer();
    this.announcerRegistered = true;

    /**
     * Initialize controllers after Blok modules are ready
     */
    this.initializeControllers();

    /**
     * Enable selection controller after initialization.
     * This is needed because bindReadOnlyInsensitiveListeners() is called in make()
     * before initializeControllers(), so the selectionController doesn't exist yet.
     * Must happen before toggleShortcuts.register() so that a shortcut registration
     * error cannot prevent the selectionchange listener from being set up.
     */
    this.selectionController?.enable();

    /**
     * Register toggle shortcuts (CMD+ALT+T) for collapsing/expanding all toggle blocks.
     * Each editor keeps its own listeners. The try-catch stays: the editor works
     * fine without toggle shortcuts, so a failure here must not stop it.
     */
    this.toggleShortcuts = new ToggleShortcuts(
      this.Blok.API.methods,
      this.nodes.wrapper
    );

    try {
      this.toggleShortcuts.register();
    } catch (error) {
      console.warn('Blok: Failed to register toggle shortcuts:', error);
    }
  }

  /**
   * Initialize controllers with their dependencies
   */
  private initializeControllers(): void {
    this.stopBlockNeighbors = watchBlockNeighbors(this.nodes.redactor);

    /**
     * Selection controller needs wrapper element for click detection
     */
    this.selectionController = new SelectionController({
      config: this.config,
      eventsDispatcher: this.eventsDispatcher,
    });
    this.selectionController.state = this.Blok;
    this.selectionController.setWrapperElement(this.nodes.wrapper);

    /**
     * Block hover controller detects hover over blocks and finds nearest block
     */
    this.blockHoverController = new BlockHoverController({
      config: this.config,
      eventsDispatcher: this.eventsDispatcher,
    });
    this.blockHoverController.state = this.Blok;
    this.blockHoverController.setWrapperElement(this.nodes.wrapper);

    /**
     * Create handlers for click and touch events
     */
    this.documentClickedHandler = createDocumentClickedHandler({
      Blok: this.Blok,
      nodes: {
        holder: this.nodes.holder,
        redactor: this.nodes.redactor,
      },
    });

    this.redactorTouchHandler = createRedactorTouchHandler({
      Blok: this.Blok,
      redactorElement: this.nodes.redactor,
    });
  }

  /** The controllers only editing needs. Their code is in the editing kit. */
  private ensureEditingControllers(): void {
    const kit = editingKit.loaded;

    if (kit === null || this.keyboardController !== null) {
      return;
    }

    /**
     * Keyboard controller needs someToolbarOpened callback to avoid circular dependencies
     */
    this.keyboardController = new kit.KeyboardController({
      config: this.config,
      eventsDispatcher: this.eventsDispatcher,
      someToolbarOpened: () => this.someToolbarOpened,
    });
    this.keyboardController.state = this.Blok;
    this.keyboardController.setRedactorElement(this.nodes.redactor);
    this.keyboardController.setWrapperElement(this.nodes.wrapper);

    this.gestureController = new kit.GestureController({
      config: this.config,
      eventsDispatcher: this.eventsDispatcher,
    });
    this.gestureController.state = this.Blok;
    this.gestureController.setWrapperElement(this.nodes.wrapper);
  }

  /**
   * Toggle read-only state
   *
   * If readOnly is true:
   * - removes all listeners from main UI module elements
   * - sets contenteditable="false" on all block content elements
   *
   * if readOnly is false:
   * - enables all listeners to UI module elements
   * - sets contenteditable="true" on all block content elements
   * @param {boolean} readOnlyEnabled - "read only" state
   */
  public toggleReadOnly(readOnlyEnabled: boolean): void {
    // A rebind still queued for editing must not run in read-only mode.
    this.lateRebind?.cancel();

    /**
     * Expose the read-only state in the DOM as a public styling hook.
     */
    this.nodes.wrapper?.toggleAttribute(DATA_ATTR.readonly, readOnlyEnabled);

    /**
     * Chromeless read-only (readOnly: { hideControls: true }) is the state
     * that collapses the gutter — plain read-only keeps it, both for the
     * block-hover copy-link control that lives there and so in-place
     * readOnly.set() mode flips never shift the document sideways.
     * Re-stamped on every toggle because set(state, { hideControls })
     * rewrites config.readOnly before delegating here.
     */
    this.nodes.wrapper?.toggleAttribute(
      DATA_ATTR.controlsHidden,
      readOnlyEnabled && this.Blok.ReadOnly.isControlsHidden
    );
    this.Blok.PageTitle?.syncLayoutAttributes();

    if (!readOnlyEnabled) {
      this.wasEditable = true;
    }

    // A reader has no use for the bottom zone. Once it was there it stays:
    // without it the page gets shorter and moves whoever is at its end.
    if (this.nodes.bottomZone) {
      this.nodes.bottomZone.style.minHeight = this.wasEditable ? `${this.config.minHeight}px` : '0px';
      this.nodes.bottomZone.classList.toggle('cursor-text', !readOnlyEnabled);
    }

    /**
     * Prepare components based on read-only state
     */
    if (readOnlyEnabled) {
      /**
       * Unbind editing-only events but keep block hover active so the toolbar
       * can still appear on hover (used by the read-only "copy link to block"
       * popover; see Toolbar.toggleReadOnly).
       */
      this.unbindReadOnlySensitiveListeners({ keepBlockHover: true });

      /**
       * Ensure block hover detection is active even when the editor starts in
       * read-only mode — bindReadOnlySensitiveListeners() was never called in
       * that path.
       */
      this.blockHoverController?.enable();

      /**
       * Set contenteditable="false" on all block content elements
       */
      this.updateBlocksContentEditable(false);

      return;
    }

    const bindListeners = (): void => {
      /**
       * Bind events for the UI elements
       */
      this.bindReadOnlySensitiveListeners();
    };

    /**
     * Ensure listeners are attached immediately for interactive use.
     */
    bindListeners();

    /**
     * Set contenteditable="true" on all block content elements
     */
    this.updateBlocksContentEditable(true);

    /**
     * Re-bind on idle to preserve historical behavior when additional nodes appear later.
     */
    this.lateRebind = setupSlicesOf(this.eventsDispatcher).add(() => {
      // destroy() can come first: listeners bound after it are never removed.
      if (!this.isDestroyed) {
        bindListeners();
      }
    });
  }

  /**
   * Update contenteditable attribute on all block content elements
   * @param editable - whether blocks should be editable
   */
  private updateBlocksContentEditable(editable: boolean): void {
    const { BlockManager } = this.Blok;

    for (const block of BlockManager.blocks) {
      // Exclude mutation-free decorations (e.g. a list item's bullet/number
      // marker, which is deliberately contenteditable="false"). Without this,
      // querySelector('[contenteditable]') would grab the marker — the first
      // `[contenteditable]` in the holder — and flip it editable, later letting
      // a block split overwrite the bullet glyph with the item's own text.
      const contentEditable = block.holder.querySelector<HTMLElement>(
        '[contenteditable]:not([data-blok-mutation-free])'
      );

      if (contentEditable) {
        contentEditable.contentEditable = editable ? 'true' : 'false';
      }
    }
  }

  /**
   * Check if Blok is empty and set data attribute on wrapper
   */
  public checkEmptiness(): void {
    const { BlockManager } = this.Blok;

    setAttributeIfChanged(this.nodes.wrapper, DATA_ATTR.empty, BlockManager.isBlokEmpty ? 'true' : 'false');
  }

  /**
   * Current editor content width mode. Defaults to 'narrow'.
   */
  private widthMode: EditorWidth = 'narrow';

  /**
   * Returns the current editor content width mode.
   */
  public getWidthMode(): EditorWidth {
    return this.widthMode;
  }

  /**
   * Sets the editor content width mode by writing the width data attribute on
   * the editor wrapper. 'narrow' (the default) leaves the attribute absent so
   * the content keeps its `--max-width-content` constraint; 'full' adds it so
   * the dedicated CSS rule removes the constraint.
   * @param mode - the width mode to apply
   */
  public setWidthMode(mode: EditorWidth): void {
    this.widthMode = mode;

    // Called before prepare(): Blok sets the buffered mode again once ready.
    if (this.nodes?.wrapper === undefined) {
      return;
    }

    if (mode === 'full') {
      this.nodes.wrapper.setAttribute(DATA_ATTR.width, 'full');
    } else {
      this.nodes.wrapper.removeAttribute(DATA_ATTR.width);
    }
    this.Blok.PageTitle?.syncWidth(mode);
  }

  /**
   * Re-stamps the wrapper's text direction.
   *
   * Direction was applied only while the wrapper was being built, so an
   * already-mounted editor could not follow a locale change from an LTR to an
   * RTL language. Every hook is toggled here: the `[direction:rtl]` utility
   * that drives layout, `dir` for assistive tech and `[dir]` selectors, and the
   * `data-blok-rtl` attribute that scoped CSS reads.
   * @param direction - the direction to apply
   */
  public setDirection(direction: 'ltr' | 'rtl'): void {
    const isRtl = direction === 'rtl';
    const flipped = this.nodes.wrapper.getAttribute('dir') !== direction;

    // These menus were placed for the old side and do not re-place
    // themselves (block menu side, inline toolbar anchor). The slash menu is
    // rebuilt on every i18n update anyway.
    if (flipped) {
      this.closeAllToolbars();
    }

    this.nodes.wrapper.classList.toggle('[direction:rtl]', isRtl);
    // Chrome styles every block again on a dir write, even an unchanged one.
    if (flipped) {
      this.nodes.wrapper.setAttribute('dir', direction);
    }
    // The content column mirrors, so the cached rect is on the old side.
    this.contentRectCache = null;

    if (isRtl) {
      this.nodes.wrapper.setAttribute(DATA_ATTR.rtl, 'true');
    } else {
      this.nodes.wrapper.removeAttribute(DATA_ATTR.rtl);
    }
    this.Blok.PageTitle?.syncDirection();

    // Open menus, the find bar and toasts live outside the wrapper.
    resyncPortalDirections(this.nodes.wrapper);
    // Before relayout: the toolbar reads its own dir to pick a side.
    this.Blok.Toolbar.syncDirection();

    if (flipped) {
      this.Blok.Toolbar.relayout();
    }
  }

  /**
   * Check if one of Toolbar is opened
   * Used to prevent global keydowns (for example, Enter) conflicts with Enter-on-toolbar
   * @returns {boolean}
   */
  public get someToolbarOpened(): boolean {
    const { Toolbar, BlockSettings, InlineToolbar } = this.Blok;

    return Boolean(BlockSettings.opened || InlineToolbar.opened || Toolbar.toolbox.opened);
  }

  /**
   * Check for some Flipper-buttons is under focus
   */
  public get someFlipperButtonFocused(): boolean {
    /**
     * Toolbar has internal module (Toolbox) that has own Flipper,
     * so we check it manually
     */
    if (this.Blok.Toolbar.toolbox.hasFocus()) {
      return true;
    }

    /**
     * Type guard to check if a module has a flipper property
     */
    const hasFlipper = (module: unknown): module is { flipper: Flipper } => {
      return typeof module === 'object' && module !== null && 'flipper' in module && module.flipper instanceof Flipper;
    };

    return Object.values(this.Blok).some((moduleClass) => {
      return hasFlipper(moduleClass) && moduleClass.flipper.hasFocus();
    });
  }

  /**
   * Starts the boot skeleton; it appears only if the wait outlasts `loader.delay`.
   */
  public showLoading(): void {
    // A destroy() that lands before render() must not start a skeleton nobody will hide.
    if (this.isDestroyed) {
      return;
    }

    this.loading ??= new LoadingController({
      wrapper: this.nodes.wrapper,
      content: this.nodes.redactor,
      config: resolveLoaderConfig(this.config.loader),
      label: this.Blok.I18n.t('a11y.loadingContent'),
    });
    this.loading.show();
  }

  /**
   * Hands the skeleton off to the blocks now in the redactor.
   * @param options - `live`: edits already reach the host, so the blocks take input while the skeleton fades
   */
  public async hideLoading(options: { live?: boolean } = {}): Promise<void> {
    const { loading } = this;

    // destroy() may call this before BlockManager is prepared, when blocks cannot be read yet.
    if (loading === null) {
      return;
    }

    if (this.isDestroyed) {
      loading.destroy();

      return;
    }

    // Never rejects: collaboration and a pre-ready destroy() call this without awaiting it.
    const targets = ((): HTMLElement[] => {
      try {
        // Bar i must land on block i's visible content box. Direct child only, so a nested block's box is never picked.
        return this.Blok.BlockManager.blocks.slice(0, loading.barCount).map(({ holder }) =>
          holder.querySelector<HTMLElement>(`:scope > [${DATA_ATTR.elementContent}]`) ?? holder
        );
      } catch (error) {
        logLabeled('The loading skeleton could not read the blocks', 'warn', error);

        return [];
      }
    })();

    await loading.hide(targets, options);
  }

  /**
   * Clean blok`s UI
   */
  public destroy(): void {
    this.toggleShortcuts?.unregister();
    this.stopBlockNeighbors?.();
    this.stopBlockNeighbors = null;
    this.loading?.destroy();
    this.loading = null;
    // Undefined when the editor's start failed before the UI was made.
    const holder: HTMLElement | undefined = this.nodes.holder;

    if (holder !== undefined) {
      holder.innerHTML = '';
    }

    this.unbindReadOnlyInsensitiveListeners();
    this.unbindReadOnlySensitiveListeners();

    this.linkHoverCard?.destroy();
    this.linkHoverCard = null;
    this.annotationCard?.destroy();
    this.annotationCard = null;

    // Remove the per-instance font style tag to prevent leaks in SPAs
    if (this.fontStyleTagId !== null) {
      const fontStyleTag = $.get(this.fontStyleTagId);
      if (fontStyleTag) {
        fontStyleTag.remove();
      }
    }

    // Remove the per-instance theme token style tag to prevent leaks in SPAs
    this.removeThemeTokenStyleTag();

    // The count is shared by every editor on the page: give back only what this one took.
    if (this.announcerRegistered) {
      this.announcerRegistered = false;
      destroyAnnouncer();
    }
  }

  /**
   * Close all Blok's toolbars
   */
  public closeAllToolbars(): void {
    const { Toolbar, BlockSettings, InlineToolbar } = this.Blok;

    BlockSettings.close();
    InlineToolbar.close();
    Toolbar.toolbox.close();
  }

  /**
   * Event listener for 'mousedown' and 'touchstart' events
   * @param event - TouchEvent or MouseEvent
   */
  private documentTouchedListener = (event: Event): void => {
    if (this.redactorTouchHandler) {
      this.redactorTouchHandler(event);
    }
  };

  /**
   * Link hover card show/hide handlers. Kept as stable references (not inline
   * wrappers) so they can be bound to the read-only-insensitive listener set:
   * the card must appear on hover in both edit and read-only modes.
   */
  private anchorMouseMoveListener = (event: Event): void => {
    if (event instanceof MouseEvent) {
      this.handleAnchorMouseMove(event);
      this.handleAnnotationMouseMove(event);
    }
  };

  private anchorMouseOutListener = (event: Event): void => {
    if (event instanceof MouseEvent) {
      this.handleAnchorMouseOut(event);
      this.handleAnnotationMouseOut(event);
    }
  };

  /**
   * Anchor navigation. Read-only-insensitive like the hover card above:
   * following a link is reading, not editing, and a same-page link that falls
   * through to the browser in read-only mode moves the URL without moving the
   * page — block ids live in `data-blok-id`, not `id`.
   */
  private redactorClickListener = (event: Event): void => {
    if (event instanceof MouseEvent) {
      this.redactorClicked(event);
    }
  };

  /** A reader opens a hint from the keyboard; in edit mode the keys type. */
  private annotationKeydownListener = (event: Event): void => {
    if (!(event instanceof KeyboardEvent) || !this.Blok.ReadOnly.isEnabled || (event.key !== 'Enter' && event.key !== ' ')) {
      return;
    }

    const hint = this.annotationOf(event.target);

    if (hint === null || event.target !== hint) {
      return;
    }

    event.preventDefault();
    this.ensureAnnotationCard().toggle(hint);
  };

  private redactorContextMenu = (event: Event): void => {
    if (!(event instanceof MouseEvent)) {
      return;
    }

    const target = event.target;

    if (!(target instanceof Element)) {
      return;
    }

    if (!(target instanceof HTMLElement) && target.closest(`[${DATA_ATTR.blockContextMenu}]`) === null) {
      return;
    }

    if (target.closest(`[${DATA_ATTR.contextMenuOwner}]`) !== null) {
      return;
    }

    if (target.closest(`[${DATA_ATTR.blockContextMenu}]`) === null && this.isTextTarget(target)) {
      return;
    }

    const nativeTarget = target.closest('a, input, textarea, select, img, video, audio');

    if (nativeTarget !== null && (
      this.Blok.ReadOnly.isEnabled ||
      !nativeTarget.matches('a, img, video') ||
      nativeTarget.closest(`[${DATA_ATTR.blockContextMenu}]`) === null
    )) {
      return;
    }

    const block = this.Blok.BlockManager.setCurrentBlockByChildNode(target);

    if (block === undefined) {
      return;
    }

    event.preventDefault();

    const { BlockSettings, Toolbar } = this.Blok;

    /**
     * Anchor the toolbar to the right-clicked block (moveAndOpen also closes any
     * already-open settings menu, so a second right-click repositions cleanly),
     * then open Block Settings at the cursor via a zero-size virtual rect.
     */
    Toolbar.moveAndOpen(block);

    void BlockSettings.open(block, new DOMRect(event.clientX, event.clientY, 0, 0));
  };

  /**
   * Text keeps the browser menu (copy, paste, spelling). Read-only text is not
   * contenteditable, so an element that holds text itself counts too.
   * @param target - the right-clicked element
   */
  private isTextTarget(target: Element): boolean {
    const editable = target.closest('[contenteditable]');

    if (editable !== null && editable.getAttribute('contenteditable') !== 'false') {
      return true;
    }

    return Array.from(target.childNodes).some(
      (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== ''
    );
  }

  /**
   * Check for mobile mode and save the result
   */
  private setIsMobile(): void {
    const isMobile = window.innerWidth <= mobileScreenBreakpoint;

    if (isMobile !== this.isMobile) {
      /**
       * Dispatch global event
       */
      this.eventsDispatcher.emit(BlokMobileLayoutToggled, {
        isEnabled: this.isMobile,
      });
    }

    this.isMobile = isMobile;
  }

  /**
   * Makes Blok interface
   */
  private make(): void {
    /**
     * Element where we need to append Blok
     * @type {Element}
     */
    const holder = this.config.holder;

    if (!holder) {
      throw new Error('Blok holder is not specified in the configuration.');
    }

    this.nodes.holder = $.getHolder(holder);

    /**
     * Create and save main UI elements
     */
    this.nodes.wrapper = $.make('div', [
      'group',
      'relative',
      'box-border',
      'z-1',
      'data-[blok-dragging=true]:cursor-grabbing',
      // SVG defaults.
      //
      // NOTE: no ambient `stroke: currentColor` here. Broadcasting it over the
      // whole subtree also hits HOST-authored glyphs rendered inside blocks —
      // author CSS beats an SVG presentation attribute, so a solid icon's own
      // `stroke="none"` lost and the glyph came out rimmed and fattened. Every
      // Blok icon declares its own stroke instead (guarded by
      // test/unit/architecture/icon-self-stroke-law.test.ts).
      '[&_svg]:max-h-full',
      // Native selection color (omitted when the host opts out via style.nativeSelection)
      ...(this.config.style?.nativeSelection === true ? [] : [ '[&_::selection]:bg-blue-fill-text-selection-overlay' ]),
      // Hide placeholder when toolbox is opened
      ...PLACEHOLDER_HIDE_ON_TOOLBOX_CLASSES,
      ...(this.isRtl ? [ '[direction:rtl]' ] : []),
    ]);
    this.nodes.wrapper.setAttribute(DATA_ATTR.interface, BLOK_INTERFACE_VALUE);
    this.nodes.wrapper.setAttribute(DATA_ATTR.editor, '');
    this.nodes.wrapper.setAttribute(DATA_ATTR.instance, this.instanceId);
    this.nodes.wrapper.setAttribute(DATA_ATTR.version, getBlokVersion());
    this.nodes.wrapper.setAttribute('data-blok-testid', 'blok-editor');
    this.nodes.wrapper.setAttribute(DATA_ATTR.contentAlign, this.config.style?.contentAlign ?? 'left');
    this.nodes.wrapper.setAttribute(DATA_ATTR.toolbarPosition, this.config.toolbarPosition ?? 'left');
    this.nodes.wrapper.setAttribute('dir', this.isRtl ? 'rtl' : 'ltr');
    if (this.isRtl) {
      this.nodes.wrapper.setAttribute(DATA_ATTR.rtl, 'true');
    }
    if (this.config.hideToolbar === true) {
      /**
       * Public styling hook: collapses the editor gutter (see main.css) —
       * with the hover toolbar disabled there are no +/⠿ controls to house.
       */
      this.nodes.wrapper.setAttribute(DATA_ATTR.toolbarHidden, '');
    }
    if (this.config.style?.nativeSelection === true) {
      /**
       * Public styling hook: opts out of Blok's ::selection repaint. Gates the
       * preflight.css selection rule and re-points --blok-blue-fill-text-selection-overlay at
       * the UA Highlight color (colors.css).
       */
      this.nodes.wrapper.setAttribute(DATA_ATTR.nativeSelection, '');
    }
    this.nodes.redactor = $.make('div');
    this.nodes.redactor.setAttribute(DATA_ATTR.redactor, '');
    this.nodes.redactor.setAttribute('data-blok-testid', 'redactor');

    /**
     * Create dedicated bottom zone element
     */
    this.nodes.bottomZone = $.make('div', ['cursor-text']);
    this.nodes.bottomZone.setAttribute('data-blok-bottom-zone', '');
    this.nodes.bottomZone.setAttribute('data-blok-testid', 'bottom-zone');
    this.nodes.bottomZone.style.minHeight = this.config.minHeight + 'px';

    this.nodes.wrapper.appendChild(this.nodes.redactor);
    this.nodes.wrapper.appendChild(this.nodes.bottomZone);
    this.nodes.holder.appendChild(this.nodes.wrapper);

    this.bindReadOnlyInsensitiveListeners();
  }

  /**
   * Appends CSS
   */
  private loadStyles(): void {
    /**
     * If user enabled Content Security Policy, he can pass nonce through the config
     * @see https://developer.mozilla.org/en-US/docs/Web/HTML/Global_attributes/nonce
     */
    const nonce = this.config.style && !isEmpty(this.config.style) ? this.config.style.nonce : undefined;

    ensureBlokStyles(nonce);
  }

  /**
   * Injects font override stylesheets when any config.style font field is set.
   * Handles: --blok-font-family (legacy), --blok-font-sans, --blok-font-serif,
   * --blok-font-mono, --blok-font-handwriting, and the per-block, per-scenario
   * `--blok-*-font-size` tokens built from config.style.fontSize.
   */
  private loadFontStyles(): void {
    const style = this.config.style;

    if (style === undefined) {
      return;
    }

    const fontSizeLines = buildFontSizeVarLines(style.fontSize);
    const hasAnyFont =
      style.fontFamily ||
      style.fontFamilySans ||
      style.fontFamilySerif ||
      style.fontFamilyMono ||
      style.fontFamilyHandwriting ||
      fontSizeLines.length > 0;

    if (!hasAnyFont) {
      return;
    }

    /**
     * The tag id carries the instance id, not just the holder id: two id-less
     * holders resolve to the same holder id, and the old "already injected?"
     * early-out then discarded the SECOND editor's whole font config (and its
     * destroy() removed the FIRST editor's tag).
     */
    const holderId = this.nodes.holder.id !== '' ? this.nodes.holder.id : (this.nodes.wrapper.dataset['blokInterface'] ?? 'default');
    const styleTagId = `blok-font-${holderId}-${this.instanceId}`;

    /**
     * Re-injecting replaces this instance's own tag, so calling twice never
     * stacks duplicates.
     */
    $.get(styleTagId)?.remove();
    this.fontStyleTagId = styleTagId;

    const varLines: string[] = [];

    if (style.fontFamily)            varLines.push(`  --blok-font-family: ${style.fontFamily};`);
    if (style.fontFamilySans)        varLines.push(`  --blok-font-sans: ${style.fontFamilySans};`);
    if (style.fontFamilySerif)       varLines.push(`  --blok-font-serif: ${style.fontFamilySerif};`);
    if (style.fontFamilyMono)        varLines.push(`  --blok-font-mono: ${style.fontFamilyMono};`);
    if (style.fontFamilyHandwriting) varLines.push(`  --blok-font-handwriting: ${style.fontFamilyHandwriting};`);

    for (const line of fontSizeLines) {
      varLines.push(`  ${line}`);
    }

    const vars = varLines.join('\n');
    /**
     * The editor scope is narrowed to THIS instance, so a second editor on the
     * page keeps its own typography instead of inheriting the first one's. The
     * instance selector rides inside `:where()` so it adds no specificity —
     * the rule stays at (0,1,0), exactly where it was, and a runtime
     * `tokens.set()` (same specificity, injected later in <head>) can still
     * override it.
     *
     * The tooltip/popover scopes stay page-level on purpose: that UI mounts to
     * document.body, outside every editor's subtree, so there is nothing to
     * scope it to. With several editors configuring different fonts, the
     * popover rules follow <head> order.
     */
    const css = [
      `[data-blok-interface=blok]:where([data-blok-instance="${this.instanceId}"]), [data-blok-interface=page-title]:where([data-blok-instance="${this.instanceId}"]), [data-blok-interface=tooltip] {`,
      vars,
      `}`,
      `[data-blok-popover]:not([data-blok-popover-inline]) {`,
      vars,
      `}`,
    ].join('\n');

    const tag = $.make('style', null, {
      id: styleTagId,
      textContent: css,
    });

    if (this.config.style?.nonce) {
      tag.setAttribute('nonce', this.config.style.nonce);
    }

    $.prepend(document.head, tag);
  }

  /**
   * Injects a per-instance stylesheet for config.style.tokens overrides.
   * Targets the portal scopes too ([data-blok-popover], [data-blok-top-layer])
   * because body-mounted UI cannot inherit custom properties from the holder.
   * Wins over the built-in palette, which is declared at zero specificity
   * via :where() in colors.css.
   */
  private loadThemeTokenStyles(): void {
    const tokens = this.config.style?.tokens;

    /**
     * A runtime setThemeTokens() can land before prepare() runs (core populates
     * moduleInstances synchronously but awaits prepare() later). Those tokens
     * are already stored but could not be injected yet — flush them now that the
     * nodes exist, and let them win over the construction config.
     */
    if (this.themeTokensSetAtRuntime) {
      this.renderThemeTokenStyleTag();

      return;
    }

    if (tokens === undefined || Object.keys(tokens).length === 0) {
      return;
    }

    this.storeThemeTokens(tokens);
    this.renderThemeTokenStyleTag();
  }

  /**
   * Returns the theme tokens currently applied by {@link setThemeTokens}, after
   * validation — entries rejected as invalid are absent.
   */
  public getThemeTokens(): Record<string, string> {
    return { ...this.appliedThemeTokens };
  }

  /**
   * Replaces the injected theme-token stylesheet at runtime.
   *
   * Replace (not merge) semantics: the argument is the complete token set,
   * mirroring `config.style.tokens`, so a host flipping light/dark passes the
   * whole palette and tokens dropped from it stop applying. Passing `{}`
   * removes the stylesheet.
   *
   * This exists because the injected sheet is the only styling channel that
   * reaches body-mounted UI (popovers, tooltips, top-layer elements), which
   * cannot inherit custom properties from the holder. Without a runtime
   * setter, a host with a live theme toggle had to hand-write that same
   * global stylesheet itself.
   * @param tokens - complete set of `--blok-*` overrides to apply
   */
  public setThemeTokens(tokens: Record<string, string>): void {
    this.themeTokensSetAtRuntime = true;
    this.storeThemeTokens(tokens);
    this.renderThemeTokenStyleTag();
  }

  /**
   * Validates and stores a token set without touching the DOM, so it can be
   * called before the nodes exist.
   * @param tokens - candidate `--blok-*` overrides
   */
  private storeThemeTokens(tokens: Record<string, string>): void {
    const applied: Record<string, string> = {};
    const varLines: string[] = [];

    for (const [name, value] of Object.entries(tokens)) {
      if (!/^--blok-[\w-]+$/.test(name) || /[;{}]|\/\*|\*\//.test(value)) {
        log(`style.tokens entry "${name}" skipped — keys must match --blok-* and values must not contain ; { } /* */`, 'warn');
        continue;
      }

      /**
       * Gutter tokens are read-only-state-dependent: :where([data-blok-readonly])
       * collapses them to 0px in main.css. Injecting them at (0,1,0) specificity
       * on the same wrapper that carries data-blok-readonly would win over that
       * rule and break the automatic collapse. Hosts that need custom gutters
       * must set them via CSS on the wrapper instead.
       */
      if (name.startsWith('--blok-editor-gutter')) {
        log(`style.tokens entry "${name}" skipped — gutter tokens are state-dependent (they collapse in read-only mode) and must be set via CSS on the host wrapper instead of style.tokens`, 'warn');
        continue;
      }

      applied[name] = value;
      varLines.push(`  ${name}: ${value};`);
    }

    this.appliedThemeTokens = applied;
    this.themeTokenVarLines = varLines;
  }

  /**
   * (Re)injects the stylesheet for the stored theme tokens.
   *
   * No-ops while the nodes are absent: the setter is public and reachable
   * between module construction and prepare(), and the tag id is derived from
   * the holder/wrapper. prepare() calls this again once make() has run, so
   * tokens set that early are not lost, just deferred.
   */
  private renderThemeTokenStyleTag(): void {
    this.removeThemeTokenStyleTag();

    if (this.themeTokenVarLines.length === 0 || this.nodes?.wrapper === undefined) {
      return;
    }

    const holderId = this.nodes.holder.id !== '' ? this.nodes.holder.id : this.nodes.wrapper.dataset['blokInterface'];
    const styleTagId = `blok-theme-tokens-${holderId}-${themeTokenStyleTagCounter.value++}`;

    const css = [
      `[data-blok-interface], [data-blok-popover], [data-blok-top-layer] {`,
      this.themeTokenVarLines.join('\n'),
      `}`,
    ].join('\n');

    const tag = $.make('style', null, {
      id: styleTagId,
      textContent: css,
    });

    if (this.config.style?.nonce) {
      tag.setAttribute('nonce', this.config.style.nonce);
    }

    /**
     * Sit directly AFTER this instance's font sheet when there is one. Both
     * sheets declare custom properties at equal specificity, so document order
     * decides — and prepending unconditionally put the token sheet first,
     * making every size declared by `style.fontSize` unbeatable at runtime.
     * `tokens.set()` is the reactive channel; it has to be able to win.
     */
    const fontTag = this.fontStyleTagId !== null ? $.get(this.fontStyleTagId) : null;

    if (fontTag !== null && fontTag.parentNode === document.head) {
      fontTag.after(tag);
    } else {
      $.prepend(document.head, tag);
    }

    this.themeTokenStyleTagId = styleTagId;
  }

  /**
   * Removes this instance's theme-token style tag, if one is currently injected.
   * Shared by {@link setThemeTokens} (which re-injects) and destroy().
   */
  private removeThemeTokenStyleTag(): void {
    if (this.themeTokenStyleTagId === null) {
      return;
    }

    $.get(this.themeTokenStyleTagId)?.remove();
    this.themeTokenStyleTagId = null;
  }

  /**
   * Adds listeners that should work both in read-only and read-write modes
   */
  private bindReadOnlyInsensitiveListeners(): void {
    this.listeners.on(window, 'resize', this.resizeDebouncer, {
      passive: true,
    });

    this.listeners.on(this.nodes.redactor, 'mousedown', this.documentTouchedListener, {
      capture: true,
      passive: true,
    });

    this.listeners.on(this.nodes.redactor, 'touchstart', this.documentTouchedListener, {
      capture: true,
      passive: true,
    });

    this.listeners.on(this.nodes.redactor, 'contextmenu', this.redactorContextMenu);

    /**
     * Link hover card — show it after the pointer genuinely moves over a link,
     * hide it once the pointer leaves both the link and the card. Requiring a
     * mousemove prevents post-layout synthesized mouseover events from opening
     * the card over newly inserted links beneath a stationary pointer. Both
     * events bubble, so one delegated pair covers every anchor in the redactor.
     * Bound here (read-only-insensitive) so the card also appears in read-only
     * mode, where it omits its edit affordance (see the hover card's canEdit).
     */
    this.listeners.on(this.nodes.redactor, 'mousemove', this.anchorMouseMoveListener);
    this.listeners.on(this.nodes.redactor, 'mouseout', this.anchorMouseOutListener);

    this.listeners.on(this.nodes.redactor, 'click', this.redactorClickListener);
    this.listeners.on(this.nodes.redactor, 'keydown', this.annotationKeydownListener);
  }

  /**
   * Removes listeners that should work both in read-only and read-write modes
   */
  private unbindReadOnlyInsensitiveListeners(): void {
    this.listeners.off(window, 'resize', this.resizeDebouncer);
    this.resizeDebouncer.cancel();
    this.listeners.off(this.nodes.redactor, 'mousedown', this.documentTouchedListener);
    this.listeners.off(this.nodes.redactor, 'touchstart', this.documentTouchedListener);
    this.listeners.off(this.nodes.redactor, 'contextmenu', this.redactorContextMenu);
    this.listeners.off(this.nodes.redactor, 'mousemove', this.anchorMouseMoveListener);
    this.listeners.off(this.nodes.redactor, 'mouseout', this.anchorMouseOutListener);
    this.listeners.off(this.nodes.redactor, 'click', this.redactorClickListener);
    this.listeners.off(this.nodes.redactor, 'keydown', this.annotationKeydownListener);

    /**
     * Disable selection controller
     */
    this.selectionController?.disable();
  }


  /**
   * Adds listeners that should work only in read-only mode
   */
  private bindReadOnlySensitiveListeners(): void {
    /**
     * Bottom zone click handler — creates new block when clicking below last block
     */
    this.readOnlyMutableListeners.on(this.nodes.bottomZone, 'click', (event: Event) => {
      if (event instanceof MouseEvent) {
        this.bottomZoneClicked(event);
      }
    }, false);

    /**
     * Opt-in zero-footprint alternative to the bottom zone: clicks on the host
     * page below the editor append a block. Bubble phase, so any host element
     * that stops propagation wins automatically.
     */
    if (this.config.captureClicksBelowEditor === true) {
      this.readOnlyMutableListeners.on(document, 'click', (event: Event) => {
        if (event instanceof MouseEvent) {
          this.documentClickedBelowEditor(event);
        }
      }, false);
    }

    /**
     * Document click handler - uses the click handler from handlers/click.ts
     */
    this.readOnlyMutableListeners.on(document, 'mousedown', (event: Event) => {
      if (event instanceof MouseEvent && this.documentClickedHandler) {
        this.documentClickedHandler(event);
      }
    }, true);

    /**
     * Enable keyboard controller for document keydown handling
     * Keyboard controller also handles beforeinput and caret capture
     */
    this.ensureEditingControllers();
    // Before the keyboard controller: both listen on the document in the
    // capture phase, and a gesture must start before an undo key replays.
    this.gestureController?.enable();
    this.keyboardController?.enable();

    /**
     * Enable block hover controller for block hover detection
     */
    this.blockHoverController?.enable();

    /**
     * We have custom logic for providing placeholders for contenteditable elements.
     * To make it work, we need to have data-blok-empty mark on empty inputs.
     */
    this.enableInputsEmptyMark();
  }


  /**
   * Unbind events that should work only in read-only mode
   * @param options - when keepBlockHover is true, the block-hover controller
   * stays enabled so the toolbar can still appear on hover. Used when entering
   * read-only mode; editor destroy still disables everything.
   */
  private unbindReadOnlySensitiveListeners(options?: { keepBlockHover?: boolean }): void {
    this.readOnlyMutableListeners.clearAll();

    /**
     * Reset any visible hover card when the mode changes: entering read-only
     * must drop the edit-mode card so the next hover re-renders it without the
     * edit affordance. The hover listeners themselves persist (they are
     * read-only-insensitive), so the card still appears in read-only mode.
     */
    this.linkHoverCard?.hide();
    this.annotationCard?.hide();

    /**
     * Disable keyboard controller
     */
    this.keyboardController?.disable();
    this.gestureController?.disable();

    /**
     * Disable block hover controller unless the caller opted to keep it alive.
     */
    if (options?.keepBlockHover !== true) {
      this.blockHoverController?.disable();
    }
  }

  /**
   * Resize window handler
   */
  private windowResize(): void {
    /**
     * Invalidate content zone size cached, because it may be changed
     */
    this.contentRectCache = null;

    /**
     * Detect mobile version
     */
    this.setIsMobile();
  }

  /**
   * Handle click on the bottom zone element below the last block.
   * Creates a new default block if needed, focuses the last block, and opens the toolbar.
   */
  private bottomZoneClicked(event: MouseEvent): void {
    if (this.appendBlockAtBottom()) {
      event.stopImmediatePropagation();
      event.stopPropagation();
    }
  }

  /**
   * Shared append behavior for the bottom zone and the opt-in document-level
   * click capture: insert a default block at the end if needed, focus it and
   * open the toolbar. Returns false when the editor guards reject the action.
   */
  private appendBlockAtBottom(): boolean {
    // The redactor is inert while loading, but the bottom zone is not; onChange is not wired yet.
    if (this.loading?.isBusy === true || !Selection.isCollapsed) {
      return false;
    }

    const { BlockSelection, BlockManager, Caret, Toolbar } = this.Blok;

    if (BlockSelection.anyBlockSelected) {
      return false;
    }

    /**
     * Insert a default-block at the bottom if:
     * - there is no block at all
     * - Or, last-block is not a default-block (Text)
     * - Or, default-block is not empty
     *
     * The no-block case only exists under collaboration: single-player keeps a
     * floor of one block at all times. A collaboration editor legitimately sits
     * at zero — a room nobody has written in yet, seen by someone whose write
     * access arrived late — and refusing here left the only gesture that makes
     * a block doing nothing, with no way out of an empty document.
     */
    if (!BlockManager.lastBlock || !BlockManager.lastBlock.tool.isDefault || !BlockManager.lastBlock.isEmpty) {
      BlockManager.insertAtEnd();
    }

    Caret.setToTheLastBlock();
    Toolbar.moveAndOpen(BlockManager.lastBlock);

    return true;
  }

  /**
   * Opt-in (`captureClicksBelowEditor`) document-level handler: a click on the
   * empty background below the editor appends a block, so hosts can drop the
   * bottom zone (`minHeight: 0`) without losing the affordance.
   *
   * "Empty background" means the click target is the holder or one of its
   * ancestors — clicks on sibling host content never qualify. Propagation is
   * never stopped: hosts keep their own click handling.
   */
  private documentClickedBelowEditor(event: MouseEvent): void {
    const target = event.target;

    if (!(target instanceof Element)) {
      return;
    }

    /**
     * Empty-space test: the click landed on the background of an element that
     * contains the editor (`contains` includes the holder itself).
     */
    if (!target.contains(this.nodes.holder)) {
      return;
    }

    /**
     * Nested-editor guard: when this instance lives inside another editor's
     * surface, clicks on that surface belong to the outer instance.
     */
    if (target.closest(`[${DATA_ATTR.editor}]`) !== null) {
      return;
    }

    const rect = this.nodes.wrapper.getBoundingClientRect();

    if (event.clientY < rect.bottom || event.clientX < rect.left || event.clientX > rect.right) {
      return;
    }

    /**
     * Stacked-editors arbitration: every instance sees the same document
     * click, so each decides standalone — only the instance whose bottom edge
     * is closest above the click acts; document order breaks exact ties.
     */
    const matchingEditors = Array.from(target.querySelectorAll(`[${DATA_ATTR.editor}]`)).filter((editor) => {
      const editorRect = editor.getBoundingClientRect();

      return editorRect.bottom <= event.clientY && event.clientX >= editorRect.left && event.clientX <= editorRect.right;
    });
    const closestBottom = Math.max(...matchingEditors.map((editor) => editor.getBoundingClientRect().bottom));
    const winner = matchingEditors.find((editor) => editor.getBoundingClientRect().bottom === closestBottom);

    if (winner !== this.nodes.wrapper) {
      return;
    }

    this.appendBlockAtBottom();
  }

  /**
   * Open a link on click, mirroring read-only mode where anchors are natively
   * clickable. A plain left-click on a link navigates; a modifier click still
   * works too. Text selection (a non-collapsed range, e.g. drag-selecting the
   * link text) is left untouched so the link stays editable.
   */
  private redactorClicked(event: MouseEvent): void {
    if (placeCaretBesideRow(this.Blok, this.nodes.redactor, event)) {
      return;
    }

    const target = event.target as Element | null;
    const chip = target?.closest?.(`span[${EQUATION_SOURCE_ATTR}]`);

    if (chip instanceof HTMLElement && event.button === 0 && !this.Blok.ReadOnly.isEnabled && this.nodes.redactor.contains(chip)) {
      void this.Blok.InlineToolbar.editEquation(chip);

      return;
    }

    const anchor = target?.closest?.('a');
    const hint = this.annotationOf(target);

    // A link inside a hint keeps its click; anywhere else on the hint pins the card.
    if (hint !== null && event.button === 0 && Selection.isCollapsed && !(anchor instanceof HTMLAnchorElement && hint.contains(anchor))) {
      // A writer with the tool edits the hint; everyone else reads it.
      if (!this.Blok.ReadOnly.isEnabled && this.Blok.Tools.inlineTools.has('annotation')) {
        this.annotationCard?.hide();
        void this.Blok.InlineToolbar.editAnnotation(hint);

        return;
      }

      this.ensureAnnotationCard().toggle(hint);

      return;
    }

    if (!(anchor instanceof HTMLAnchorElement) || !this.nodes.redactor.contains(anchor)) {
      return;
    }

    if (anchor.closest(`[${DATA_ATTR.linkOwner}]`) !== null) {
      return;
    }

    /**
     * Only the primary button navigates. A modifier click always opens; a plain
     * click opens only when the selection is collapsed, so drag-selecting the
     * link's text to edit it does not fire off a navigation.
     */
    const isModifierClick = event.metaKey || event.ctrlKey;

    if (event.button !== 0) {
      return;
    }

    if (!isModifierClick && !Selection.isCollapsed) {
      return;
    }

    const href = anchor.getAttribute('href');

    if (!href) {
      return;
    }

    /**
     * Decided before the click is swallowed: a click this editor will not act
     * on has to reach the browser intact.
     */
    if (!this.handlesLinkClick(href)) {
      this.linkHoverCard?.hide();

      return;
    }

    event.stopImmediatePropagation();
    event.stopPropagation();
    event.preventDefault();

    this.linkHoverCard?.hide();

    this.openLink(href);
  }

  /**
   * Whether this editor acts on a click on `href` itself.
   *
   * The one case it does not is a same-page fragment that answers to nothing
   * here — an imported document linking a heading this editor never rendered.
   * Swallowing that click strands the host: `location.hash` never moves, so the
   * `hashchange` its own fallback waits for never arrives and the click does
   * nothing at all. Letting the browser follow it costs this editor nothing (it
   * had no target to scroll to) and hands the host its signal back.
   *
   * Refusing an unsafe scheme counts as acting: that click must stay swallowed,
   * or handing it back is the click-to-XSS the refusal exists to stop.
   * @param href - the raw anchor href
   */
  private handlesLinkClick(href: string): boolean {
    if (hasUnsafeScheme(href) || !isSamePageLink(href)) {
      return true;
    }

    const resolved = new URL(href.trim(), window.location.href);
    const fragment = decodeHashFragment(resolved.hash.slice(1));

    /**
     * No fragment is still this editor's call — it either navigates on a query
     * difference or deliberately does nothing for the current URL exactly.
     */
    if (fragment === '') {
      return true;
    }

    return resolveHashTarget(fragment, this.nodes.holder) !== null;
  }

  /**
   * Follow a link href, refusing schemes that execute script when
   * followed (`javascript:`, `data:text/html`, …). Anchors can carry such a
   * href when created outside the inline Link tool's creation-time guard (paste,
   * import, programmatic data), so the click path that follows them must
   * re-check — otherwise a plain click is click-to-XSS.
   * @param href - the raw anchor href
   */
  private openLink(href: string): void {
    if (hasUnsafeScheme(href)) {
      return;
    }

    /**
     * Anything addressing the page the user is already on — a bare fragment or
     * the absolute URL "Copy link to block" hands out. Such a link is created
     * with target="_self" (isSamePageLink), so opening it in a tab reopens the
     * whole document instead of moving inside it.
     */
    if (isSamePageLink(href)) {
      this.followSamePageLink(href);

      return;
    }

    openTab(getValidUrl(href));
  }

  /**
   * Follow a link that points at this page.
   *
   * A fragment names a place inside the document that is already open, so it
   * decides on its own: hand it to the blocks API, which resolves both block ids
   * and heading anchors. The query is deliberately not consulted there — only
   * the host knows which of its params identify the document, and reloading to
   * reach a section throws away the reader's position and any unsaved edits.
   * "Copy link to block" stamps the query of the moment it was copied, so
   * weighing the query would break Blok's own deep links.
   *
   * Without a fragment the link can only mean "this page under other query
   * params": navigate to it, in this window. An empty fragment and an equal
   * query means the current URL exactly, and reopening that does nothing.
   * @param href - the raw anchor href, already known to address this page
   */
  private followSamePageLink(href: string): void {
    /**
     * Safe to parse without a guard: isSamePageLink returned true, which it
     * only does for a bare fragment or an href it parsed against this same base.
     */
    const resolved = new URL(href.trim(), window.location.href);
    const fragment = decodeHashFragment(resolved.hash.slice(1));

    if (fragment !== '') {
      this.Blok.BlocksAPI.scrollToBlock(fragment);

      return;
    }

    if (resolved.search !== window.location.search) {
      openSameWindow(resolved.href);
    }
  }

  /**
   * Lazily build the link hover card once modules (I18n / Notifier) are ready.
   */
  private ensureLinkHoverCard(): LinkHoverCard {
    if (this.linkHoverCard === null) {
      this.linkHoverCard = new LinkHoverCard({
        labels: {
          copy: this.Blok.I18n.t('tools.link.copyUrl'),
          edit: this.Blok.I18n.t('tools.link.edit'),
        },
        callbacks: {
          onOpen: (href: string): void => this.openLink(href),
          onCopy: (href: string): void => {
            void this.copyLinkHref(href);
          },
          onEdit: (anchor: HTMLAnchorElement): void => {
            void this.Blok.InlineToolbar.editLink(anchor);
          },
        },
        canEdit: (): boolean => !this.Blok.ReadOnly.isEnabled,
      });
    }

    return this.linkHoverCard;
  }

  private ensureAnnotationCard(): AnnotationCard {
    if (this.annotationCard === null) {
      this.annotationCard = new AnnotationCard({ label: this.Blok.I18n.t('toolNames.annotation') });
    }

    return this.annotationCard;
  }

  /**
   * The annotated phrase an event landed on, if it is inside this editor.
   * @param target - the event target
   */
  private annotationOf(target: EventTarget | null): HTMLElement | null {
    const hint = target instanceof Element ? target.closest(`span[${ANNOTATION_ATTR}]`) : null;

    return hint instanceof HTMLElement && this.nodes.redactor.contains(hint) ? hint : null;
  }

  /**
   * Hover a hint: show its card after the hint delay. mousemove, not mouseover,
   * for the same reason as the link card.
   * @param event - mousemove event delegated from the redactor
   */
  private handleAnnotationMouseMove(event: MouseEvent): void {
    const hint = this.annotationOf(event.target);

    // The hint editor lives in the inline toolbar. While it is open, the phrase is being written, not read.
    if (hint === null || this.Blok.InlineToolbar.opened) {
      return;
    }

    const card = this.ensureAnnotationCard();

    if (card.anchor !== hint) {
      card.show(hint);
    }
  }

  /**
   * @param event - mouseout event delegated from the redactor
   */
  private handleAnnotationMouseOut(event: MouseEvent): void {
    const hint = this.annotationOf(event.target);
    const related = event.relatedTarget;

    if (hint === null) {
      return;
    }

    // Onto a child of the phrase, or straight into the card: not a leave.
    if (related instanceof Node && (hint.contains(related) || this.annotationCard?.contains(related) === true)) {
      return;
    }

    this.annotationCard?.pointerLeft();
  }

  /**
   * Copy a link's destination to the clipboard and notify the user.
   * @param href - the URL to copy
   */
  private async copyLinkHref(href: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(href);
      this.Blok.NotifierAPI.methods.show({
        message: this.Blok.I18n.t('tools.link.urlCopied'),
        style: 'success',
        time: 2000,
      });
    } catch {
      this.Blok.NotifierAPI.methods.show({
        message: this.Blok.I18n.t('tools.link.copyFailed'),
        style: 'error',
        time: 3000,
      });
    }
  }

  /**
   * Show the link hover card when the pointer genuinely moves over an anchor.
   * Using mousemove instead of mouseover is intentional: Chromium emits a
   * synthesized mouseover when a DOM mutation inserts a link beneath a
   * stationary pointer, which is not hover intent.
   * @param event - mousemove event delegated from the redactor
   */
  private handleAnchorMouseMove(event: MouseEvent): void {
    const target = event.target as Element | null;
    const anchor = target?.closest?.('a');

    if (!(anchor instanceof HTMLAnchorElement) || !this.nodes.redactor.contains(anchor)) {
      return;
    }

    if (!anchor.getAttribute('href') || anchor.closest(`[${DATA_ATTR.linkOwner}]`) !== null) {
      return;
    }

    // A held button is a text selection or a drag, not a hover: no new card.
    if (event.buttons !== 0) {
      if (this.linkHoverCard?.anchor !== anchor) {
        this.linkHoverCard?.hide();
      }

      return;
    }

    const card = this.ensureLinkHoverCard();

    /** Back on the shown link before the grace hide fired: keep the card. */
    if (card.anchor === anchor) {
      card.cancelHide();

      return;
    }

    card.show(anchor, { x: event.clientX, y: event.clientY });
  }

  /**
   * Schedule hiding the link hover card when the pointer leaves an anchor.
   * Movement within the same anchor (to a child node) is ignored; the card's
   * own hover keeps it open when the pointer travels onto it.
   * @param event - mouseout event delegated from the redactor
   */
  private handleAnchorMouseOut(event: MouseEvent): void {
    const target = event.target as Element | null;
    const anchor = target?.closest?.('a');

    if (!(anchor instanceof HTMLAnchorElement)) {
      return;
    }

    const related = event.relatedTarget as Node | null;

    if (related !== null && anchor.contains(related)) {
      return;
    }

    // Under a held button the card would stand in the way of the text selection.
    if (event.buttons !== 0) {
      this.linkHoverCard?.hide();

      return;
    }

    this.linkHoverCard?.scheduleHide();
  }

  /**
   * Blok provides and ability to show placeholders for empty contenteditable elements
   *
   * This method watches for input and focus events and toggles 'data-blok-empty' attribute
   * to workaroud the case, when inputs contains only <br>s and has no visible content
   * Then, CSS could rely on this attribute to show placeholders
   */
  private enableInputsEmptyMark(): void {
    /**
     * Toggle data-blok-empty attribute on input depending on its emptiness
     * @param event - input or focus event
     */
    const handleInputOrFocusChange = (event: Event): void => {
      const input = event.target as HTMLElement;

      toggleEmptyMark(input);
    };

    this.readOnlyMutableListeners.on(this.nodes.wrapper, 'input', handleInputOrFocusChange);
    this.readOnlyMutableListeners.on(this.nodes.wrapper, 'focusin', handleInputOrFocusChange);
    this.readOnlyMutableListeners.on(this.nodes.wrapper, 'focusout', handleInputOrFocusChange);
  }
}
