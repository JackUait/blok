import { DATA_ATTR } from '../../constants/data-attributes';
import { isSheetLoaded, loadSheet } from '../lazy-styles';
import { EventsDispatcher } from '../events';
import { Listeners } from '../listeners';
import { syncPortalDirection } from '../portal-direction';
import { prefersReducedMotion } from '../reduced-motion';
import { hideTopLayerKeepingPaint, isPromotedToTopLayer, promoteToTopLayer, removeFromTopLayer, supportsPopoverAPI } from '../top-layer';
import { twMerge } from '../tw';

import { PopoverItemDefault, PopoverItemSeparator, PopoverItemType } from './components/popover-item';
import type { PopoverItem, PopoverItemRenderParamsMap , PopoverItemParams } from './components/popover-item';
import { PopoverItemHtml } from './components/popover-item/popover-item-html/popover-item-html';
import { searchPreviewSvg } from '../media-preview-art';
import { leanPreview } from '../media-preview-3d';
import type { SearchInput } from './components/search-input';
import { PopoverRegistry } from './popover-registry';
import { ScrollLocker } from '../scroll-locker';
import { css } from './popover.const';

import type { PopoverEventMap, PopoverMessages, PopoverParams, PopoverNodes } from '@/types/utils/popover/popover';
import { PopoverEvent } from '@/types/utils/popover/popover-event';

/**
 * Class responsible for rendering popover and handling its behaviour.
 * Uses vanilla DOM manipulation for rendering.
 */
export abstract class PopoverAbstract<Nodes extends PopoverNodes = PopoverNodes> extends EventsDispatcher<PopoverEventMap> {
  /**
   * List of popover items
   */
  protected items: Array<PopoverItem>;

  /**
   * Listeners util instance
   */
  protected listeners: Listeners = new Listeners();

  /**
   * Refs to created HTML elements.
   */
  protected nodes: Nodes;

  /**
   * The `[data-blok-popover-tabs]` strip of the popover, when one of the items
   * carries it. Mounted above the items container, NOT inside it: the items
   * container is role="menu" and a menu may own only menuitem/-checkbox/-radio,
   * group and separator children (ARIA 1.2 "Required Owned Elements"), so a
   * `role="tablist"` living there is an invalid child (axe: aria-required-children).
   * The strip is chrome that filters the menu, not an entry of it.
   */
  private tabs: HTMLElement | null = null;

  /**
   * Holds the page scroll lock while this menu is open. The count is shared,
   * so nested menus and menu-to-menu handoffs keep the page locked.
   */
  private readonly scrollLocker = new ScrollLocker();

  /**
   * Whether an open popover locks page scroll
   */
  protected get locksPageScroll(): boolean {
    return true;
  }

  /**
   * List of default popover items that are searchable and may have confirmation state
   */
  protected get itemsDefault(): PopoverItemDefault[] {
    return this.items.filter(item => item instanceof PopoverItemDefault);
  }

  /**
   * Instance of the Search Input
   */
  protected search: SearchInput | undefined;

  /**
   * Messages that will be displayed in popover
   */
  protected messages: PopoverMessages = {
    back: 'Back',
    nothingFound: 'Nothing found',
    search: 'Search',
    actions: 'Actions',
  };

  /**
   * Constructs the instance
   * @param params - popover construction params
   * @param itemsRenderParams - popover item render params.
   * The parameters that are not set by user via popover api but rather depend on technical implementation
   */
  constructor(
    protected readonly params: PopoverParams,
    protected readonly itemsRenderParams: PopoverItemRenderParamsMap = {}
  ) {
    super();

    this.items = this.buildItems(params.items);

    if (params.messages) {
      this.messages = {
        ...this.messages,
        ...params.messages,
        back: params.messages.back ?? this.messages.back,
      };
    }

    // Initialize nodes object and create DOM elements
    this.nodes = this.createPopoverDOM() as Nodes;

    // Append item elements to the items container
    this.appendItemElements();

    // Promote members of exclusive (string-key) toggle groups to
    // role="menuitemradio" now that every sibling is known.
    this.assignExclusiveToggleRoles();

    // Set up click listener on the container
    if (this.nodes.popoverContainer) {
      this.listeners.on(this.nodes.popoverContainer, 'click', (event: Event) => this.handleClick(event));
    }

    // The tab strip lives outside the items container, so its change event is
    // caught on the shared ancestor and matched by identity: a strip belonging
    // to a nested (or unrelated) popover must not refilter this one.
    if (this.nodes.popoverContainer) {
      this.listeners.on(this.nodes.popoverContainer, 'blok-popover-tabs-change', (event: Event) => {
        if (event.target === this.tabs) {
          this.onTabsChange();
        }
      });
    }

    // Scroll moves the custom scrollbar and marks activity to reveal it.
    // Captured: scroll does not bubble, and an item may declare its own scroller.
    if (this.nodes.items) {
      this.listeners.on(this.nodes.items, 'scroll', () => {
        this.updateScrollbar();
        this.markScrollActivity();
      }, true);
    }

    // An item can show or hide its own list (the link field does), which no
    // scroll or filter reports. The list's box changes size, so measure then.
    if (this.nodes.items && typeof ResizeObserver !== 'undefined') {
      this.itemsResizeObserver = new ResizeObserver(() => this.updateScrollbar());
      this.itemsResizeObserver.observe(this.nodes.items);
    }

    // Drag-to-scroll on the custom scrollbar thumb (parity with a native bar).
    if (this.nodes.scrollbarThumb) {
      this.listeners.on(this.nodes.scrollbarThumb, 'pointerdown', (event: Event) => {
        this.startScrollbarDrag(event as PointerEvent);
      });
    }
  }

  /**
   * Returns HTML element corresponding to the popover
   */
  public getElement(): HTMLElement {
    return this.nodes.popover;
  }

  /**
   * Returns DOM element that should be attached to the document.
   */
  public getMountElement(): HTMLElement {
    return this.nodes.popover;
  }

  /**
   * Whether the popover is currently shown
   */
  public get isShown(): boolean {
    return this.nodes.popover.hasAttribute(DATA_ATTR.popoverOpened);
  }

  /**
   * Carries the owner's direction onto the popover root. Safe to call more
   * than once; placement math calls it first so it reads the right direction.
   */
  protected syncDirection(): void {
    const mountTarget = this.nodes.popover;
    const connectedParent = mountTarget.isConnected
      && mountTarget.parentElement !== document.body
      && mountTarget.parentElement !== document.documentElement
      ? mountTarget.parentElement
      : null;
    const scopeElement = this.params.scopeElement !== document.body
      && this.params.scopeElement !== document.documentElement
      ? this.params.scopeElement
      : undefined;
    const directionSource = this.params.trigger
      ?? this.params.positionContext
      ?? this.params.leftAlignElement
      ?? scopeElement
      ?? connectedParent;

    syncPortalDirection(mountTarget, {
      direction: this.params.direction,
      source: directionSource,
      onResync: () => this.onDirectionResync(),
    });
  }

  /**
   * Runs after a runtime direction flip re-stamped this popover's `dir`.
   * Base implementation is a no-op.
   */
  protected onDirectionResync(): void {
    // No-op in base class.
  }

  /**
   * Open popover
   */
  public show(): void {
    const mountTarget = this.nodes.popover;

    this.settleClose();
    this.syncDirection();

    if (mountTarget !== null && !mountTarget.isConnected) {
      document.body.appendChild(mountTarget);
    }

    // Promote ROOT, body-mounted popovers into the CSS Top Layer so they
    // render above every other element on the page (site headers, drawers,
    // consumer overlays). Skipped when:
    //   - the popover is nested inside another popover (descendants render
    //     inside the same top layer automatically; promoting them would
    //     change their containing block to the viewport and break
    //     positioning math that assumes the nested root sits at the
    //     parent's coordinates);
    //   - the popover has no `trigger` (inline-toolbar popovers mount
    //     inside their owning wrapper rather than `<body>`; promotion
    //     would leave that wrapper empty and zero-sized).
    const isRoot = (this.params.nestingLevel ?? 0) === 0;
    const isBodyMounted = this.params.trigger !== undefined || this.params.position !== undefined;

    if (mountTarget !== null && isRoot && isBodyMounted && supportsPopoverAPI()) {
      promoteToTopLayer(mountTarget);
    }

    // Update DOM state
    this.nodes.popover.setAttribute(DATA_ATTR.popoverOpened, 'true');
    this.nodes.popover.setAttribute('data-state', 'open');
    this.nodes.popoverContainer.className = twMerge(
      this.nodes.popoverContainer.className,
      css.popoverContainerOpened
    );

    /**
     * Refresh active states for all items.
     * This ensures items with dynamic isActive() callbacks reflect the current state.
     */
    this.itemsDefault.forEach(item => this.refreshItemActiveState(item));

    if (this.search !== undefined) {
      this.search.focus();
    }

    // Measure again next frame, once the items container reports its real height.
    this.updateScrollbar();
    requestAnimationFrame(() => this.updateScrollbar());

    // Lock before register(): it hides the sibling menu, and that unlock must
    // not drop the shared count to zero mid-handoff.
    if (this.locksPageScroll) {
      this.scrollLocker.lock();
    }

    const { trigger } = this.params;
    const isRootWithTrigger = (this.params.nestingLevel ?? 0) === 0 && trigger !== undefined;

    if (isRootWithTrigger) {
      PopoverRegistry.instance.register(this, trigger);
    }

    this.onShow();
  }

  /**
   * Subclass hook invoked at the end of {@link show}. Base implementation is a
   * no-op; subclasses override to run show-time setup while inheriting the base
   * open sequence (template-method pattern).
   */
  protected onShow(): void {
    // No-op in base class.
  }

  /**
   * Opt-in, set on a root menu: Escape closes the deepest open submenu first,
   * one level per press. Off by default, where Escape closes the whole menu.
   */
  public escapeClosesSubmenuFirst = false;

  /**
   * Opt-out, set on a root menu before a submenu opens: false makes ArrowLeft
   * leave its submenus open (only Escape closes them). Submenus inherit it.
   */
  public arrowLeftClosesSubmenu = true;

  /** Opt-in, with animateClose: an Escape close skips the close motion; other closes keep it. */
  public escapeClosesAtOnce = false;

  /** Opt-in, with animateClose: every close skips the close motion. */
  public closesAtOnce = false;

  /**
   * Opt-in: a left or right click away acts like a click on a full-window backdrop.
   * It only closes the popover, reaches nothing under it, and leaves focus on the body.
   * A right click still opens the browser's own menu.
   */
  public swallowsOutsideClick = false;

  /**
   * Opt-in: when the popover was opened from the mouse, Escape gives its trigger focus
   * back without a focus ring. The Escape press itself would otherwise turn the ring on.
   */
  public escapeRestoresPointerModality = false;

  /** Opt-in, with swallowsOutsideClick: a middle click away keeps the popover open and reaches nothing under it. */
  public holdsOnMiddleClick = false;

  /** True only inside {@link hideOnEscape}. */
  private hidingOnEscape = false;

  /** Closes for an Escape press: at once when {@link escapeClosesAtOnce} is set. */
  public hideOnEscape(): void {
    this.hidingOnEscape = this.escapeClosesAtOnce;
    try {
      this.hide();
    } finally {
      this.hidingOnEscape = false;
    }
  }

  /**
   * Escape's first step: closes the deepest open submenu when opted in.
   * @returns true when a submenu was closed
   */
  public closeSubmenuOnEscape(): boolean {
    return false;
  }

  /**
   * Closes popover
   */
  public hide(): void {
    const mountTarget = this.nodes.popover;
    const alreadyClosing = this.closing !== null;
    const isPromoted = mountTarget !== null && supportsPopoverAPI() && isPromotedToTopLayer(mountTarget);
    const animates = isPromoted && !alreadyClosing && this.params.animateClose === true && !this.closesAtOnce && !this.hidingOnEscape && !prefersReducedMotion();

    if (animates) {
      // Hide now, so the UA's own close steps run at once; the attribute and
      // marker stay until the motion ends (settleClose).
      hideTopLayerKeepingPaint(mountTarget);
    } else if (isPromoted && !alreadyClosing) {
      // Centralized helper hides the popover, strips the `popover` attribute
      // (so UA `[popover]:not(:popover-open)` display:none no longer applies)
      // and removes the `data-blok-top-layer` marker so the CSS reset rule
      // turns off too.
      removeFromTopLayer(mountTarget);
    }

    // Update DOM state
    this.nodes.popover.removeAttribute(DATA_ATTR.popoverOpened);
    // The open corner sets transform-origin: a fading card keeps it until settle.
    if (!animates && !alreadyClosing) {
      this.clearOpenCorner();
    }
    this.nodes.popover.setAttribute('data-state', 'closed');
    // Resetting the container collapses it (max-h-0), so a closing card keeps
    // its open classes; popover-animation.css fades it out instead.
    if (!animates && !alreadyClosing) {
      this.nodes.popoverContainer.className = css.popoverContainer;
    }

    this.itemsDefault.forEach(item => item.reset());

    if (this.search !== undefined) {
      this.search.clear();
    }

    this.onHide();

    this.scrollLocker.unlock();

    PopoverRegistry.instance.unregister(this);

    // Before Closed: its handlers may destroy() or reopen this popover, and
    // must see the close motion already in place.
    if (animates) {
      this.playCloseMotion();
    } else if (!alreadyClosing) {
      this.onCloseSettled();
    }

    this.emit(PopoverEvent.Closed);
  }

  /**
   * The close motion still playing after {@link hide}, if any. While it is set
   * the card is closed for every purpose but paint.
   */
  private closing: { settle: () => void; removeWhenSettled: boolean } | null = null;

  /** True while a close motion still plays after {@link hide}. */
  public get isClosing(): boolean {
    return this.closing !== null;
  }

  /**
   * Waits for the card's close transitions, then takes it out of the top layer.
   * A card with no running transition (no CSS for it, reduced motion, jsdom)
   * settles at once.
   */
  private playCloseMotion(): void {
    const popover = this.nodes.popover;
    const container = this.nodes.popoverContainer;
    const timer: { id?: number } = {};
    const closing = {
      removeWhenSettled: false,
      settle: (): void => {
        if (this.closing !== closing) {
          return;
        }
        this.closing = null;
        window.clearTimeout(timer.id);
        popover.removeAttribute('inert');
        removeFromTopLayer(popover);
        container.className = css.popoverContainer;
        this.clearOpenCorner();
        this.onCloseSettled();

        if (closing.removeWhenSettled) {
          popover.remove();
        }
      },
    };

    this.closing = closing;
    // A fading card is closed: its items must not take clicks or show in the accessibility tree.
    popover.setAttribute('inert', '');

    // The card stays in the DOM while it fades; focus must not stay on it.
    if (document.activeElement instanceof HTMLElement && popover.contains(document.activeElement)) {
      document.activeElement.blur();
    }

    const animations = container.getAnimations?.() ?? [];

    if (animations.length === 0) {
      closing.settle();

      return;
    }

    timer.id = window.setTimeout(closing.settle, PopoverAbstract.EXIT_ANIMATION_TIMEOUT_MS);

    // A reopen cancels the transitions; settle() then sees a stale token and stops.
    void Promise.all(animations.map(animation => animation.finished)).then(closing.settle, closing.settle);
  }

  private clearOpenCorner(): void {
    this.nodes.popover.removeAttribute(DATA_ATTR.popoverOpenTop);
    this.nodes.popover.removeAttribute(DATA_ATTR.popoverOpenLeft);
  }

  /**
   * Ends a close motion now. Called before any reopen, so the next open starts
   * from a clean, closed card.
   */
  protected settleClose(): void {
    this.closing?.settle();
  }

  /**
   * Subclass hook run once the card has left the top layer: right after
   * {@link hide}, or when its close motion ends. Undo placement here, not in
   * {@link onHide}, or the card jumps while it fades.
   */
  protected onCloseSettled(): void {
    // No-op in base class.
  }

  /**
   * Subclass hook invoked by {@link hide} after the base close sequence and
   * before the registry unregister + Closed emit. Base implementation is a
   * no-op. Subclasses override this instead of re-implementing hide(), so the
   * base cleanup (removing the opened attribute, clearing search) is never
   * forgotten (template-method pattern).
   */
  protected onHide(): void {
    // No-op in base class.
  }

  /**
   * Timeout fallback (ms) for removing the popover element if no
   * transitionend/animationend fires (e.g. reduced-motion, no transition).
   */
  private static readonly EXIT_ANIMATION_TIMEOUT_MS = 400;

  /**
   * How long (ms) the scroll-activity marker outlives the last scroll event —
   * mirrors the system scrollbar lingering briefly after scrolling stops.
   */
  private static readonly SCROLL_ACTIVITY_TIMEOUT_MS = 600;

  /**
   * Pending removal of the scroll-activity marker.
   */
  private scrollActivityTimeout: ReturnType<typeof setTimeout> | null = null;

  /**
   * Stamps the items container with the scrolling attribute while scroll
   * events keep arriving. CSS uses it to reveal the otherwise-transparent
   * scrollbar thumb during keyboard-driven scrolling, when there is no hover.
   */
  private markScrollActivity(): void {
    this.nodes.items.setAttribute(DATA_ATTR.scrolling, '');

    if (this.scrollActivityTimeout !== null) {
      clearTimeout(this.scrollActivityTimeout);
    }

    this.scrollActivityTimeout = setTimeout(() => {
      this.nodes.items.removeAttribute(DATA_ATTR.scrolling);
      this.scrollActivityTimeout = null;
    }, PopoverAbstract.SCROLL_ACTIVITY_TIMEOUT_MS);
  }

  /**
   * Clears memory.
   *
   * Instead of cloning the popover into a throwaway "ghost" (which duplicated
   * the element's `aria-live` announcer region — a second live region in the
   * AT tree), the real element is kept in the DOM, stamped `data-state="closed"`
   * with the open attribute removed so `popover-animation.css` plays the exit
   * transition, and removed once that transition ends (with a timeout fallback).
   */
  public destroy(): void {
    this.scrollLocker.unlock();
    this.items.forEach(item => item.destroy());
    this.listeners.removeAll();
    this.search?.destroy();
    this.itemsResizeObserver?.disconnect();
    this.itemsResizeObserver = null;

    if (this.scrollActivityTimeout !== null) {
      clearTimeout(this.scrollActivityTimeout);
      this.scrollActivityTimeout = null;
    }

    const popover = this.nodes.popover;

    if (popover === null) {
      return;
    }

    popover.setAttribute('data-state', 'closed');
    popover.removeAttribute(DATA_ATTR.popoverOpened);

    if (this.closing !== null) {
      this.closing.removeWhenSettled = true;

      return;
    }

    if (!this.hasVisibleExitBox(popover)) {
      popover.remove();

      return;
    }

    // Drop the opened container styling so the exit transform plays.
    this.nodes.popoverContainer.className = css.popoverContainer;

    const container = this.nodes.popoverContainer;
    const state = { removed: false };
    const remove = (): void => {
      if (state.removed) {
        return;
      }
      state.removed = true;
      popover.remove();
    };

    // Raw listeners (not via this.listeners, which was just torn down) so they
    // survive the destroy and fire once the exit transition completes.
    container.addEventListener('transitionend', remove, { once: true });
    container.addEventListener('animationend', remove, { once: true });
    window.setTimeout(remove, PopoverAbstract.EXIT_ANIMATION_TIMEOUT_MS);
  }

  /**
   * Returns true when the popover has a visible box worth animating out. When
   * detached or zero-sized (e.g. never opened, or under jsdom), the element is
   * removed immediately with no exit transition.
   * @param popover - the popover root element
   */
  private hasVisibleExitBox(popover: HTMLElement): boolean {
    if (!popover.isConnected) {
      return false;
    }

    const rect = popover.getBoundingClientRect();

    return rect.width > 0 || rect.height > 0;
  }

  /**
   * Filters popover items by query string.
   * Base implementation is a no-op. Override in subclasses that support filtering.
   * @param _query - search query text
   */
  public filterItems(_query: string): void {
    // No-op in base class. PopoverDesktop overrides this.
  }

  /**
   * Names of items that have been explicitly hidden via toggleItemHiddenByName.
   * These items must stay hidden even when filterItems would normally show them.
   */
  private readonly permanentlyHiddenNames = new Set<string>();

  /**
   * Toggles hidden state of all items matching the given name
   * @param name - name of the items to toggle
   * @param isHidden - true to hide, false to show
   */
  public toggleItemHiddenByName(name: string, isHidden: boolean): void {
    this.items
      .filter(item => item.name === name)
      .forEach(item => item.toggleHidden(isHidden));

    if (isHidden) {
      this.permanentlyHiddenNames.add(name);
    } else {
      this.permanentlyHiddenNames.delete(name);
    }
  }

  /**
   * Shows or hides the busy spinner on all items matching the given name
   * @param name - name of the items
   * @param isBusy - true while their action waits
   */
  public setItemBusyByName(name: string, isBusy: boolean): void {
    this.itemsDefault
      .filter(item => item.name === name)
      .forEach(item => item.setBusy(isBusy));
  }

  /**
   * Returns true if the given item name was explicitly hidden via toggleItemHiddenByName.
   * Used by subclasses to prevent filter logic from un-hiding restricted items.
   * @param name - item name to check
   */
  protected isNamePermanentlyHidden(name: string): boolean {
    return this.permanentlyHiddenNames.has(name);
  }

  protected isItemHiddenByTab(item: PopoverItem): boolean {
    const family = item.getElement()?.getAttribute('data-blok-popover-tab');

    if (family === null || family === undefined) {
      return false;
    }

    const selected = this.tabs?.querySelector(
      '[role="tab"][aria-selected="true"]'
    )?.getAttribute('data-blok-popover-tab');

    return selected !== null && selected !== undefined && family !== selected;
  }

  protected onTabsChange(): void {
    this.updateTabVisibility();
  }

  private updateTabVisibility(): void {
    if (this.tabs === null) {
      return;
    }

    for (const item of this.items) {
      if (!item.getElement()?.hasAttribute('data-blok-popover-tab')) {
        continue;
      }

      item.toggleHidden(this.isItemHiddenByTab(item)
        || (item.name !== undefined && this.isNamePermanentlyHidden(item.name)));
    }

    this.nodes.items.scrollTop = 0;
    this.updateScrollbar();
  }

  /**
   * Looks for the item by name and imitates click on it
   * @param name - name of the item to activate
   */
  public activateItemByName(name: string): void {
    const foundItem = this.items.find(item => item.name === name);

    if (foundItem === undefined) {
      return;
    }

    this.handleItemClick(foundItem);
  }

  /**
   * Promotes items belonging to an exclusive toggle group to `menuitemradio`.
   *
   * A string `toggle` value declares group membership; when two or more items
   * share a key, selecting one deselects the rest (radiogroup semantics — see
   * {@link toggleItemActivenessIfNeeded}). Such items are the accessible
   * equivalent of radio buttons, not independent checkboxes. Single-member
   * groups (and boolean toggles) behave like a lone checkbox and are left as
   * `menuitemcheckbox`.
   */
  private assignExclusiveToggleRoles(): void {
    const groups = new Map<string, PopoverItemDefault[]>();

    for (const item of this.itemsDefault) {
      if (typeof item.toggle !== 'string') {
        continue;
      }

      const members = groups.get(item.toggle) ?? [];

      members.push(item);
      groups.set(item.toggle, members);
    }

    for (const members of groups.values()) {
      if (members.length < 2) {
        continue;
      }

      members.forEach(member => member.useRadioRole());
    }
  }

  /**
   * Factory method for creating popover items
   * @param items - list of items params
   */
  protected buildItems(items: PopoverItemParams[]): Array<PopoverItem> {
    const menuItemRole = this.params.listbox === true ? 'option' : 'menuitem';

    return items.map(item => {
      switch (item.type) {
        case PopoverItemType.Separator: {
          const separator = new PopoverItemSeparator(this.itemsRenderParams[PopoverItemType.Separator]);

          if (this.params.listbox === true) {
            separator.getElement().setAttribute('role', 'presentation');
          }

          return separator;
        }
        case PopoverItemType.Html:
          return new PopoverItemHtml(item, this.itemsRenderParams[PopoverItemType.Html]);
        case PopoverItemType.Default:
        case undefined:
          return new PopoverItemDefault(item, {
            ...this.itemsRenderParams[PopoverItemType.Default],
            menuItemRole,
          });
      }
    });
  }

  /**
   * Retrieves popover item that is the target of the specified event
   * @param event - event to retrieve popover item from
   */
  protected getTargetItem(event: Event): PopoverItemDefault | PopoverItemHtml | undefined {
    return this.items
      .filter(item => item instanceof PopoverItemDefault || item instanceof PopoverItemHtml)
      .find(item => {
        const itemEl = item.getElement();

        if (itemEl === null) {
          return false;
        }

        return event.composedPath().includes(itemEl);
      });
  }

  /**
   * Handles popover item click
   * @param item - item to handle click of
   */
  protected handleItemClick(item: PopoverItem): void {
    if (item instanceof PopoverItemDefault && item.isDisabled) {
      return;
    }

    if (item.hasChildren && !this.clickRunsParentAction(item)) {
      this.showNestedItems(item as PopoverItemDefault | PopoverItemHtml);
      this.callHandleClickIfPresent(item);

      return;
    }

    /** Cleanup other items state */
    this.itemsDefault.filter(x => x !== item).forEach(x => x.reset());

    this.callHandleClickIfPresent(item);

    this.toggleItemActivenessIfNeeded(item);

    /**
     * Refresh item's active state based on isActive() callback.
     * This is needed for inline tools that dynamically determine their active state.
     */
    this.refreshItemActiveState(item);

    /**
     * Siblings can depend on the same document state the activated item just
     * changed (clearing formatting drops the marks bold/italic/code report on),
     * so their dynamic isActive() callbacks have to be re-read too.
     */
    this.itemsDefault
      .filter(x => x !== item && x.hasDynamicActiveState)
      .forEach(x => this.refreshItemActiveState(x));

    // A destructive item swaps its content to a "click again to confirm" prompt
    // silently; announce that mode change so screen readers learn the click did
    // not act immediately. Reuses the existing results-announcer live region.
    if (item instanceof PopoverItemDefault && item.isConfirmationStateEnabled) {
      this.announceConfirmationMode(item);
    }

    if (item.closeOnActivate === true) {
      this.hide();

      this.emit(PopoverEvent.ClosedOnActivate);
    }
  }

  /**
   * Writes the confirmation prompt into the visually-hidden live region so
   * screen readers announce that the destructive item is now awaiting a second
   * click to confirm.
   * @param item - the item that just entered confirmation mode
   */
  private announceConfirmationMode(item: PopoverItemDefault): void {
    const announcer = this.nodes.resultsAnnouncer;
    const title = item.confirmationTitle;

    if (announcer === undefined || title === undefined) {
      return;
    }

    /**
     * Clear-then-set: re-arming an item with the same confirmation text must
     * still be announced. Setting identical textContent is a no-op for live
     * regions, so clear synchronously and set on the next macrotask.
     */
    announcer.textContent = '';
    window.setTimeout(() => {
      announcer.textContent = title;
    }, 0);
  }

  /**
   * Handles clicks inside popover
   * @param event - item to handle click of
   */
  private handleClick(event: Event): void {
    const item = this.getTargetItem(event);

    if (item === undefined) {
      return;
    }

    const more = item.getElement()?.querySelector(`[${DATA_ATTR.popoverItemMore}]`);

    if (more instanceof Node && event.composedPath().includes(more)) {
      if (!(item instanceof PopoverItemDefault && item.isDisabled)) {
        this.showNestedItems(item);
      }

      return;
    }

    this.handleItemClick(item);
  }


  /**
   * - Toggles item active state, if clicked popover item has property 'toggle' set to true.
   *
   * - Performs radiobutton-like behavior if the item has property 'toggle' set to string key.
   * (All the other items with the same key get inactive, and the item gets active)
   * @param clickedItem - popover item that was clicked
   */
  private toggleItemActivenessIfNeeded(clickedItem: PopoverItem): void {
    if (!(clickedItem instanceof PopoverItemDefault)) {
      return;
    }

    if (clickedItem.toggle === true) {
      clickedItem.toggleActive();
    }

    if (typeof clickedItem.toggle !== 'string') {
      return;
    }

    const itemsInToggleGroup = this.itemsDefault.filter(item => item.toggle === clickedItem.toggle);

    /** If there's only one item in toggle group, toggle it */
    if (itemsInToggleGroup.length === 1) {
      clickedItem.toggleActive();

      return;
    }

    /** Set clicked item as active and the rest items with same toggle key value as inactive */
    itemsInToggleGroup.forEach(item => {
      item.toggleActive(item === clickedItem);
    });
  }

  /** Read every item's active state again, after the document changed under it. */
  public refreshActiveStates(): void {
    this.itemsDefault.forEach(item => this.refreshItemActiveState(item));
  }

  /**
   * Refreshes the item's active state based on its isActive callback.
   * This is useful for items that determine their active state dynamically (e.g., inline tools).
   * @param item - popover item to refresh
   */
  protected refreshItemActiveState(item: PopoverItem): void {
    if (!(item instanceof PopoverItemDefault)) {
      return;
    }

    /**
     * Only refresh if the item doesn't use toggle (which is handled by toggleItemActivenessIfNeeded)
     */
    if (item.toggle !== undefined) {
      return;
    }

    /**
     * Update the visual state based on the isActive callback
     */
    item.toggleActive(item.isActive);
  }

  /**
   * Executes handleClick if it is present on item.
   * @param item - popover item whose handler should be executed
   */
  private callHandleClickIfPresent(item: PopoverItem): void {
    if ('handleClick' in item && typeof item.handleClick === 'function') {
      item.handleClick();
    }
  }

  /**
   * Handles displaying nested items for the item. Behaviour differs depending on platform.
   * @param item – item to show nested popover for
   */
  protected abstract showNestedItems(item: PopoverItemDefault | PopoverItemHtml): void;

  /**
   * True when a click on a row with a submenu runs the row's own action
   * instead of opening the submenu. Only a popover with another way in
   * (hover, ArrowRight) says yes; otherwise a click opens it and runs the action.
   * @param _item - the clicked row
   */
  protected clickRunsParentAction(item: PopoverItem): boolean {
    // "…" is the other way in, on every platform.
    return item.hasActivateHandler && item.moreButtonLabel !== undefined;
  }

  /**
   * Toggles nothing found message visibility
   * @param isDisplayed - true if the message should be displayed
   */
  protected toggleNothingFoundMessage(isDisplayed: boolean): void {
    if (isDisplayed) {
      const wasHidden = !this.nodes.nothingFoundMessage.hasAttribute(DATA_ATTR.nothingFoundDisplayed);

      this.nodes.nothingFoundMessage.classList.remove('hidden');
      this.nodes.nothingFoundMessage.setAttribute(DATA_ATTR.nothingFoundDisplayed, 'true');
      this.nodes.items?.classList.remove('pb-(--blok-space-1)');
      this.nodes.popoverContainer?.classList.remove('px-(--blok-space-1)');

      // Only on entry: replaying on every unmatched keystroke would flicker.
      if (wasHidden) {
        this.revealNothingFoundArt();
      }
    } else {
      this.nodes.nothingFoundMessage.classList.add('hidden');
      this.nodes.nothingFoundMessage.removeAttribute(DATA_ATTR.nothingFoundDisplayed);
      this.nodes.items?.classList.add('pb-(--blok-space-1)');
      if (this.isShown) {
        this.nodes.popoverContainer?.classList.add('px-(--blok-space-1)');
      }
    }
  }

  /**
   * The drawing is styled by the media sheet. Unstyled, its SVG paints at full
   * size, so it stays hidden until the sheet is in; the label shows at once.
   */
  private revealNothingFoundArt(): void {
    const message = this.nodes.nothingFoundMessage;
    const art = message.querySelector('[data-blok-media-preview]')?.parentElement;

    if (isSheetLoaded('media') || art === null || art === undefined) {
      this.animateNothingFoundEntrance();

      return;
    }
    if (art.hidden) {
      return;
    }
    art.hidden = true;
    void loadSheet('media').then(() => {
      art.hidden = false;
      if (message.hasAttribute(DATA_ATTR.nothingFoundDisplayed)) {
        this.animateNothingFoundEntrance();
      }
    });
  }

  /**
   * The back menu fans out from behind the front one, the loupe drops in and
   * lands on the empty slot, then the label rises.
   */
  private animateNothingFoundEntrance(): void {
    const message = this.nodes.nothingFoundMessage;

    if (typeof message.animate !== 'function' || prefersReducedMotion()) {
      return;
    }

    const settle = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
    // The media previews' spring fallback: lands with a small overshoot.
    const spring = 'cubic-bezier(0.34, 1.56, 0.64, 1)';

    // `rotate`/`translate`, not `transform`: CSS already sets the sheet's resting
    // transform, and the individual properties stack on top of it.
    message.querySelector('.blok-media-preview__sheet--back')?.animate(
      [
        { rotate: '8deg', translate: '6px 0', opacity: 0 },
        { rotate: '0deg', translate: '0 0', opacity: 0.55 },
      ],
      { duration: 520, delay: 80, easing: spring, fill: 'backwards' }
    );
    // The drop shadow is a <use> copy of the loupe and does not inherit its
    // animation, so it gets the same flight or it waits on the slot alone.
    const flight = { duration: 640, delay: 160, easing: spring, fill: 'backwards' } as const;

    message.querySelector('.blok-media-preview__loupe')?.animate(
      [
        { translate: '-46px -30px', rotate: '-14deg', opacity: 0 },
        { opacity: 1, offset: 0.3 },
        { translate: '0 0', rotate: '0deg', opacity: 1 },
      ],
      flight
    );
    message.querySelector('.blok-media-preview__drop')?.animate(
      [
        { translate: '-46px -30px', rotate: '-14deg', opacity: 0 },
        { opacity: 0, offset: 0.3 },
        { translate: '0 0', rotate: '0deg' },
      ],
      flight
    );
    message.querySelectorAll('[data-blok-nothing-found-text]').forEach((text, index) => {
      text.animate(
        [
          { opacity: 0, transform: 'translateY(4px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 260, delay: 200 + index * 60, easing: settle, fill: 'backwards' }
      );
    });
  }

  /**
   * Sets the open-top state for the popover
   * @param openTop - true if popover should open above trigger
   */
  protected setOpenTop(openTop: boolean): void {
    if (openTop) {
      this.nodes.popover.setAttribute(DATA_ATTR.popoverOpenTop, 'true');
    } else {
      this.nodes.popover.removeAttribute(DATA_ATTR.popoverOpenTop);
    }
  }

  /**
   * Sets the open-left state for the popover
   * @param openLeft - true if popover should open to the left
   */
  protected setOpenLeft(openLeft: boolean): void {
    if (openLeft) {
      this.nodes.popover.setAttribute(DATA_ATTR.popoverOpenLeft, 'true');
    } else {
      this.nodes.popover.removeAttribute(DATA_ATTR.popoverOpenLeft);
    }
  }

  /**
   * Minimum rendered height (px) of the custom scrollbar thumb, so it stays
   * grabbable even when the list is very long.
   */
  private static readonly MIN_SCROLLBAR_THUMB_HEIGHT = 24;

  /**
   * Active scrollbar-thumb drag session, or null when not dragging.
   */
  private scrollbarDrag: { pointerId: number; startY: number; startScrollTop: number } | null = null;

  private itemsResizeObserver: ResizeObserver | null = null;

  /**
   * Sizes and positions the custom scrollbar thumb from the items' scroll
   * metrics. Because Blok draws the thumb itself (the native scrollbar is
   * hidden in every engine), the result is identical on Chromium, WebKit and
   * Firefox, on classic and overlay scrollbar settings alike. Hidden entirely
   * when the content does not overflow.
   */
  protected updateScrollbar(): void {
    const { scrollbarThumb } = this.nodes;
    const items = this.scroller;

    if (!items || !scrollbarThumb) {
      return;
    }

    const viewportHeight = items.clientHeight;
    const contentHeight = items.scrollHeight;

    if (contentHeight <= viewportHeight || viewportHeight === 0) {
      scrollbarThumb.hidden = true;

      return;
    }

    scrollbarThumb.hidden = false;

    const track = this.scrollbarTrack(items);
    const thumbHeight = this.scrollbarThumbHeight(items, track.height);
    const maxScrollTop = contentHeight - viewportHeight;
    const maxThumbTravel = track.height - thumbHeight;
    const thumbTop = maxScrollTop > 0
      ? (items.scrollTop / maxScrollTop) * maxThumbTravel
      : 0;

    scrollbarThumb.style.height = `${thumbHeight}px`;
    scrollbarThumb.style.transform = `translateY(${Math.round(track.top + thumbTop)}px)`;
  }

  /**
   * Where the thumb may travel, from the container's top: the scroller's box
   * (below the search input / context label, if any), cut short where it
   * reaches into the card's rounded corners. The thumb sits at the card's
   * edge, so there it would be clipped by the curve.
   * @param scroller - the element that scrolls
   */
  private scrollbarTrack(scroller: HTMLElement): { top: number; height: number } {
    const { popoverContainer } = this.nodes;
    const top = this.scrollerTop(scroller);
    const height = scroller.clientHeight;
    const style = popoverContainer === null ? null : getComputedStyle(popoverContainer);
    const radius = (value: string | undefined): number => parseFloat(value ?? '') || 0;
    const start = Math.max(0, radius(style?.borderTopRightRadius) - top);
    const below = popoverContainer === null ? 0 : popoverContainer.clientHeight - top - height;
    // A card not laid out yet reports no height: nothing to clear.
    const end = below < 0 ? 0 : Math.max(0, radius(style?.borderBottomRightRadius) - below);

    return { top: top + start,
      height: Math.max(0, height - start - end) };
  }

  /**
   * The thumb covers the same share of its track as the viewport does of the content.
   * @param scroller - the element that scrolls
   * @param trackHeight - the height the thumb may travel in
   */
  private scrollbarThumbHeight(scroller: HTMLElement, trackHeight: number): number {
    return Math.max(
      PopoverAbstract.MIN_SCROLLBAR_THUMB_HEIGHT,
      Math.round((trackHeight * scroller.clientHeight) / scroller.scrollHeight)
    );
  }

  /**
   * The element that scrolls. An item may declare a scroll area of its own
   * (`data-blok-popover-scroller`) so that what sits above it, such as a
   * field, stays put. A hidden one does not count.
   */
  private get scroller(): HTMLElement | null {
    const { items } = this.nodes;
    const declared = Array.from(items?.querySelectorAll<HTMLElement>(`[${DATA_ATTR.popoverScroller}]`) ?? [])
      .find((element) => !element.hidden);

    return declared ?? items ?? null;
  }

  /**
   * Distance from the container's top to the scroller's top, walking the
   * offset parents in between.
   * @param scroller - the items list or a scroller declared inside it
   */
  private scrollerTop(scroller: HTMLElement): number {
    const { items } = this.nodes;
    const parent = scroller === items ? null : scroller.offsetParent;

    return scroller.offsetTop + (parent instanceof HTMLElement && items.contains(parent) ? this.scrollerTop(parent) : 0);
  }

  /**
   * Begins a drag-to-scroll session on the custom scrollbar thumb: pointer
   * movement is mapped back to `items.scrollTop` through the content/viewport
   * ratio, mirroring how dragging a native scrollbar behaves.
   * @param event - the pointerdown event on the thumb
   */
  private startScrollbarDrag(event: PointerEvent): void {
    const { scrollbarThumb } = this.nodes;
    const items = this.scroller;

    if (!items || !scrollbarThumb) {
      return;
    }

    event.preventDefault();

    this.scrollbarDrag = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startScrollTop: items.scrollTop,
    };
    scrollbarThumb.setAttribute(DATA_ATTR.popoverScrollbarDragging, '');
    scrollbarThumb.setPointerCapture?.(event.pointerId);

    this.listeners.on(scrollbarThumb, 'pointermove', this.handleScrollbarDragMove);
    this.listeners.on(scrollbarThumb, 'pointerup', this.handleScrollbarDragEnd);
    this.listeners.on(scrollbarThumb, 'pointercancel', this.handleScrollbarDragEnd);
  }

  /**
   * Maps thumb pointer movement to a scroll offset while dragging.
   */
  private handleScrollbarDragMove = (event: Event): void => {
    const pointerEvent = event as PointerEvent;
    const items = this.scroller;

    if (this.scrollbarDrag === null || !items) {
      return;
    }

    const viewportHeight = items.clientHeight;
    const contentHeight = items.scrollHeight;
    const trackHeight = this.scrollbarTrack(items).height;
    const maxThumbTravel = trackHeight - this.scrollbarThumbHeight(items, trackHeight);

    if (maxThumbTravel <= 0) {
      return;
    }

    const deltaY = pointerEvent.clientY - this.scrollbarDrag.startY;
    const scrollRatio = (contentHeight - viewportHeight) / maxThumbTravel;

    items.scrollTop = this.scrollbarDrag.startScrollTop + deltaY * scrollRatio;
  };

  /**
   * Ends a scrollbar drag session and tears down its transient listeners.
   */
  private handleScrollbarDragEnd = (event: Event): void => {
    const pointerEvent = event as PointerEvent;
    const { scrollbarThumb } = this.nodes;

    this.scrollbarDrag = null;

    if (scrollbarThumb) {
      scrollbarThumb.removeAttribute(DATA_ATTR.popoverScrollbarDragging);
      scrollbarThumb.releasePointerCapture?.(pointerEvent.pointerId);
      this.listeners.off(scrollbarThumb, 'pointermove', this.handleScrollbarDragMove);
      this.listeners.off(scrollbarThumb, 'pointerup', this.handleScrollbarDragEnd);
      this.listeners.off(scrollbarThumb, 'pointercancel', this.handleScrollbarDragEnd);
    }
  };

  /**
   * Checks if popover contains the node
   * @param node - node to check
   */
  public hasNode(node: Node): boolean {
    return this.nodes.popover.contains(node);
  }

  /**
   * Returns the element that owns DOM focus while this popover is open, when
   * focus is intentionally kept outside the popover subtree (e.g. the combobox
   * contentEditable that drives the Toolbox via aria-activedescendant). The
   * registry treats focus landing on this host as "inside" so its focus-out
   * dismissal does not close a popover that is working as designed. Base
   * popovers keep focus inside themselves and return null.
   */
  public getFocusHost(): HTMLElement | null {
    return null;
  }

  /**
   * Creates the popover DOM structure
   * @returns PopoverNodes object with all required elements
   */
  private createPopoverDOM(): PopoverNodes {
    // Create root popover element
    const popover = document.createElement('div');

    if (this.params.class) {
      popover.className = this.params.class;
    }
    popover.setAttribute(DATA_ATTR.popover, '');
    if (this.params.class) {
      popover.setAttribute('data-blok-popover-custom-class', this.params.class);
    }
    popover.setAttribute('data-blok-testid', 'popover');

    // Popover attribute is added lazily on show() — adding it at creation
    // time would invoke UA `[popover]:not(:popover-open)` display:none
    // styles and, in Chromium, fire synthesized pointer events when the
    // element is promoted to the top layer (matching the mouse position
    // left over from the trigger click). Adding it only around the show()
    // call avoids those synthetic events.

    // Set CSS variables
    popover.style.setProperty('--width', this.params.width ?? 'auto');
    popover.style.setProperty('--item-padding', '4px');
    popover.style.setProperty('--item-height', 'calc(1.75rem + 2 * var(--item-padding))');
    popover.style.setProperty('--popover-top', 'calc(100% + 0.5rem)');
    popover.style.setProperty('--popover-left', '0');
    popover.style.setProperty('--nested-popover-overlap', '0.25rem');
    popover.style.setProperty('--max-height', '400px');

    // Create popover container
    const popoverContainer = document.createElement('div');
    popoverContainer.className = css.popoverContainer;
    popoverContainer.style.boxShadow = 'var(--blok-popover-box-shadow)';
    popoverContainer.setAttribute(DATA_ATTR.popoverContainer, '');
    popoverContainer.setAttribute('data-blok-testid', 'popover-container');

    // Create nothing found message
    const nothingFoundMessage = document.createElement('div');
    nothingFoundMessage.className = twMerge(
      'cursor-default px-4 pt-6 pb-5 text-center text-gray-text',
      'hidden'
    );
    nothingFoundMessage.setAttribute('data-blok-testid', 'popover-nothing-found');

    const nothingFoundArt = document.createElement('div');

    nothingFoundArt.className = 'mx-auto mb-2 w-[168px]';

    const nothingFoundStage = document.createElement('span');

    nothingFoundStage.className = 'blok-media-preview';
    nothingFoundStage.setAttribute('data-blok-media-preview', 'search');
    nothingFoundStage.setAttribute('aria-hidden', 'true');
    nothingFoundStage.innerHTML = searchPreviewSvg();
    nothingFoundArt.append(nothingFoundStage);

    // Same pointer tilt as the media previews: -1..1 from edge to edge.
    nothingFoundMessage.addEventListener('pointermove', (event) => {
      if (prefersReducedMotion()) {
        return;
      }

      const box = nothingFoundMessage.getBoundingClientRect();

      if (box.width === 0 || box.height === 0) {
        return;
      }

      leanPreview(
        nothingFoundStage,
        ((event.clientX - box.left) / box.width) * 2 - 1,
        ((event.clientY - box.top) / box.height) * 2 - 1
      );
    });
    nothingFoundMessage.addEventListener('pointerleave', () => {
      leanPreview(nothingFoundStage, 0, 0);
    });

    const nothingFoundLabel = document.createElement('div');

    nothingFoundLabel.className = 'text-sm leading-5 font-medium text-text-primary';
    nothingFoundLabel.setAttribute('data-blok-nothing-found-text', '');
    nothingFoundLabel.textContent = this.messages.nothingFound ?? 'Nothing found';

    nothingFoundMessage.append(nothingFoundArt, nothingFoundLabel);

    // Create items container
    const items = document.createElement('div');
    items.className = css.items;
    items.setAttribute(DATA_ATTR.popoverItems, '');
    items.setAttribute('data-blok-testid', 'popover-items');
    // Expose the container as a listbox (search/combobox surfaces) or a menu —
    // but ONLY when it actually owns selectable items. A popover built purely
    // from custom HTML (the inline link tool's edit form) has none, and both
    // roles require option/menuitem children, so stamping one there declares a
    // menu with zero menuitems (axe: aria-required-children). Left role-less it
    // is a plain container for the form it wraps.
    if (this.itemsDefault.length > 0) {
      items.setAttribute('role', this.params.listbox === true ? 'listbox' : 'menu');
      items.setAttribute('aria-label', this.messages.actions ?? 'Actions');
      // The container scrolls (overflow-y-auto) but its items are all
      // tabindex="-1" — arrow keys are the Flipper's, not the browser's — so
      // without a tab stop of its own a keyboard-only user cannot reach the
      // overflowing options at all (axe: scrollable-region-focusable).
      items.setAttribute('tabindex', '0');
    }
    if (this.params.listboxId !== undefined) {
      items.id = this.params.listboxId;
    }

    // Visually-hidden polite live region: announces search result counts / the
    // empty state to screen readers as items are filtered.
    const resultsAnnouncer = document.createElement('div');

    resultsAnnouncer.setAttribute('aria-live', 'polite');
    resultsAnnouncer.setAttribute('role', 'status');
    resultsAnnouncer.setAttribute('data-blok-testid', 'popover-results-announcer');
    resultsAnnouncer.style.position = 'absolute';
    resultsAnnouncer.style.width = '1px';
    resultsAnnouncer.style.height = '1px';
    resultsAnnouncer.style.padding = '0';
    resultsAnnouncer.style.margin = '-1px';
    resultsAnnouncer.style.overflow = 'hidden';
    resultsAnnouncer.style.clipPath = 'inset(50%)';
    resultsAnnouncer.style.whiteSpace = 'nowrap';
    resultsAnnouncer.style.border = '0';

    const contextLabel = this.params.contextLabel !== undefined
      ? (() => {
        const el = document.createElement('div');

        // Same no-/50 contrast rule as the toolbox section headers.
        el.className = 'shrink-0 pl-2 pr-3 pt-2 pb-1.5 text-xs font-medium text-gray-text cursor-default bg-popover-bg';
        el.setAttribute('role', 'status');
        el.setAttribute('data-blok-testid', 'popover-context-label');
        el.textContent = this.params.contextLabel;

        return el;
      })()
      : undefined;

    // Custom, engine-independent scrollbar thumb. Lives in the (non-scrolling)
    // container, not inside the scrolling `items`, and is positioned in JS from the items' scroll metrics (updateScrollbar).
    // Hidden until the list overflows.
    const scrollbarThumb = document.createElement('div');

    scrollbarThumb.setAttribute(DATA_ATTR.popoverScrollbar, '');
    scrollbarThumb.hidden = true;

    // Assemble DOM structure
    popoverContainer.appendChild(nothingFoundMessage);
    if (contextLabel !== undefined) {
      popoverContainer.appendChild(contextLabel);
    }
    popoverContainer.appendChild(items);
    popoverContainer.appendChild(resultsAnnouncer);
    popoverContainer.appendChild(scrollbarThumb);
    popover.appendChild(popoverContainer);

    return {
      popover,
      popoverContainer,
      nothingFoundMessage,
      resultsAnnouncer,
      contextLabel,
      items,
      scrollbarThumb,
    };
  }

  /**
   * Appends item elements to the items container
   */
  protected appendItemElements(): void {
    this.items.forEach(item => {
      const itemEl = item.getMountElement?.() ?? item.getElement();

      if (itemEl === null) {
        return;
      }

      const tabs = itemEl.querySelector<HTMLElement>('[data-blok-popover-tabs]');

      if (tabs !== null) {
        this.mountTabStrip(itemEl, tabs);

        return;
      }

      this.nodes.items?.appendChild(itemEl);
    });
    this.updateTabVisibility();
  }

  /**
   * Mounts a tab strip above the items container instead of inside it, keeping
   * the role="menu" container free of the invalid `role="tablist"` child.
   * The item stays in {@link items}, so search, hiding and the flipper's focus
   * order are unchanged.
   * @param itemEl - the popover item element wrapping the strip
   * @param tabs - the `[data-blok-popover-tabs]` element itself
   */
  private mountTabStrip(itemEl: HTMLElement, tabs: HTMLElement): void {
    this.tabs = tabs;
    // The container is a flex column whose items pane takes the free space.
    itemEl.classList.add('shrink-0');
    this.nodes.popoverContainer.insertBefore(itemEl, this.nodes.items);
  }

  /**
   * The mounted tab strip, if this popover has one.
   */
  protected get tabStrip(): HTMLElement | null {
    return this.tabs;
  }
}
