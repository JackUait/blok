import { DATA_ATTR } from '../../constants/data-attributes';
import { loadSheet } from '../lazy-styles';
import { whenIdle } from '../slices';
import { PopoverRegistry } from './popover-registry';
import { Flipper } from '../../flipper';
import type { ArrowTarget } from '../../flipper';
import { keyCodes } from '../../utils';
import { generateId } from '../id-generator';
import { isKeyboardModality, recordPointerGesture } from '../input-modality';
import { KeyboardEngagement } from './keyboard-engagement';

import type { PopoverItem, PopoverItemRenderParamsMap } from './components/popover-item';
import { PopoverItemSeparator, css as popoverItemCls, PopoverItemDefault, PopoverItemType } from './components/popover-item';
import type { PopoverItemParams } from '@/types/utils/popover/popover-item';
import { PopoverItemHtml } from './components/popover-item/popover-item-html/popover-item-html';
import type { SearchableItem } from './components/search-input';
import { SearchInput, SearchInputEvent, scoreSearchMatch, scoreTitleMatch } from './components/search-input';
import { PopoverAbstract } from './popover-abstract';
import { CSSVariables, css as popoverCss } from './popover.const';
import { clampNestedPopoverTop, NESTED_POPOVER_VIEWPORT_MARGIN, resolveNestedPopoverBelowPlacement } from './popover-nested-position';
import { resolvePosition } from './popover-position';
import { getElementDirection } from '../direction';
import type { TextDirection } from '../direction';
import { gridArrows } from './grid-arrows';
import { createPositionTracker, resolveBoundaryRect, type PositionTracker } from './anchored-position';
import { promoteToTopLayer, removeFromTopLayer, stripPopoverAttribute } from '../top-layer';
import { twMerge } from '../tw';

import type {
  PopoverParams,
  PopoverPositionUpdate,
  Flipper as FlipperHandle,
} from '@/types/utils/popover/popover';
import { PopoverEvent } from '@/types/utils/popover/popover-event';
import { visibleArea } from '../visible-area';


/**
 * Last observed pointer position, tracked globally via a document-level
 * mousemove listener. Used by `PopoverDesktop` to distinguish the
 * synthesized post-paint mouseover (which fires at the same coordinates
 * the pointer was already sitting at) from a genuine mouseover triggered
 * by real pointer motion.
 *
 * Fields are null until the first mousemove is observed in this document.
 */
const pointerTracker: { x: number | null; y: number | null } = { x: null, y: null };

const POINTER_TRACKER_KEY = '__blokPopoverPointerTracker__';

// Install the tracker once per document; installing from multiple
// PopoverDesktop modules is a no-op.
if (typeof document !== 'undefined' && !(document as unknown as Record<string, unknown>)[POINTER_TRACKER_KEY]) {
  document.addEventListener('mousemove', (event: MouseEvent) => {
    pointerTracker.x = event.clientX;
    pointerTracker.y = event.clientY;
  }, { capture: true });
  (document as unknown as Record<string, unknown>)[POINTER_TRACKER_KEY] = true;
}

interface AnchorSnapshot {
  rect: DOMRect;
  scrollOffset: { x: number; y: number };
  contextElement?: Element;
  contextRect?: DOMRect;
}

/** What placement reads from the page. Only `rect` is set when there is no anchor. */
interface AnchorGeometry {
  rect: DOMRect | undefined;
  leftAlignRect?: DOMRect;
  viewportSize?: { width: number; height: number };
  scopeBounds?: ReturnType<typeof resolveBoundaryRect>;
  scrollOffset?: { x: number; y: number };
}

/** An 'under' list's gap to the window edges (notion-spec-2 §16.1: Number format ends at 705 in a 717 window). */
const UNDER_VIEWPORT_MARGIN = 12;

/** What stays free between a card limited to its room and the window's edge: half of the 16px the menus' stylesheet keeps. */
const WINDOW_GAP = 8;

/** A list that opens on a click or a key only, and ignores pointer moves while open. */
const isClickOnly = (item: PopoverItem | null | undefined): item is PopoverItem =>
  item?.childrenPlacement === 'dropdown' || item?.childrenClickOnly === true;

const isMeasurableRect = (rect: DOMRect | undefined): rect is DOMRect =>
  rect !== undefined && (rect.width > 0 || rect.height > 0);

const shiftRect = (rect: DOMRect, deltaX: number, deltaY: number): DOMRect => ({
  x: rect.left + deltaX,
  y: rect.top + deltaY,
  top: rect.top + deltaY,
  bottom: rect.bottom + deltaY,
  left: rect.left + deltaX,
  right: rect.right + deltaX,
  width: rect.width,
  height: rect.height,
  toJSON: () => ({}),
});

const isFixedToViewport = (element: HTMLElement | undefined): boolean => {
  if (element === undefined) {
    return false;
  }

  return window.getComputedStyle(element).position === 'fixed' || isFixedToViewport(element.parentElement ?? undefined);
};

const captureAnchorSnapshot = (rect: DOMRect, contextElement?: Element): AnchorSnapshot => {
  const contextRect = contextElement?.getBoundingClientRect();

  return {
    rect: shiftRect(rect, 0, 0),
    scrollOffset: { x: window.scrollX, y: window.scrollY },
    ...(contextElement !== undefined && isMeasurableRect(contextRect)
      ? { contextElement, contextRect: shiftRect(contextRect, 0, 0) }
      : {}),
  };
};

const resolveAnchorSnapshot = (snapshot: AnchorSnapshot): DOMRect => {
  const liveContextRect = snapshot.contextElement?.getBoundingClientRect();

  if (isMeasurableRect(liveContextRect) && snapshot.contextRect !== undefined) {
    return shiftRect(
      snapshot.rect,
      liveContextRect.left - snapshot.contextRect.left,
      liveContextRect.top - snapshot.contextRect.top
    );
  }

  return shiftRect(
    snapshot.rect,
    snapshot.scrollOffset.x - window.scrollX,
    snapshot.scrollOffset.y - window.scrollY
  );
};

/**
 * The row a popover treats as current: the one under a genuine pointer hover,
 * or the one keyboard focus moved to.
 */
export interface PopoverCurrentItem {
  name: string | undefined;
  element: HTMLElement;
  source: 'pointer' | 'keyboard';
}

/**
 * Desktop popover.
 * On desktop devices popover behaves like a floating element. Nested popovers
 * open toward the inline end (right, or left in RTL), or toward the start when
 * only the start side has room.
 * @internal
 */
/** Params only Blok's own callers pass. */
export type PopoverDesktopParams = PopoverParams & {
  /**
   * With `cover`: open above when the popover does not fit below and fits above, its bottom this far
   * above the virtual position's top. Once above, it stays above while open.
   */
  coverFlipOffset?: number;
  /** With `cover`: the gap to the window's top and bottom edges, when it differs from `viewportMargin`. */
  coverVerticalMargin?: number;
  /** With `placeLeftOfAnchor`: with no room on `asideSide`, stay there, slid in over the anchor to this gap from the window. */
  asideStayMargin?: number;
  /** With `placeLeftOfAnchor`: with no room on `asideSide` but room on the other, open there. */
  asideFlip?: boolean;
  /** With `placeLeftOfAnchor`: the top sits this far below the anchor's top instead of centred on it. */
  asideTopOffset?: number;
  /** Follow the trigger while something around it moves, such as a menu that still scales in. */
  followTrigger?: boolean;
};

export class PopoverDesktop extends PopoverAbstract {
  /**
   * Flipper - module for keyboard iteration between elements.
   * Typed as the published structural handle so a reused flipper passed via
   * params (also the handle type) assigns cleanly; `new Flipper()` is
   * structurally assignable to it.
   */
  public flipper: FlipperHandle | undefined;

  /**
   * Popover nesting level. 0 value means that it is a root popover
   */
  public nestingLevel = 0;

  /**
   * Reference to nested popover if exists.
   * Undefined by default, PopoverDesktop when exists and null after destroyed.
   */
  protected nestedPopover: PopoverDesktop | undefined | null;

  /**
   * Item nested popover is displayed for
   */
  protected nestedPopoverTriggerItem: PopoverItem | null = null;

  /**
   * Re-clamps a below-placement nested popover (the inline toolbar's link
   * field) while it is open: its content-driven width changes as the user
   * types, and unobserved growth would push the card past the viewport edge.
   */
  private nestedBelowResizeObserver: ResizeObserver | null = null;

  /** The layer over this menu while a click-only list is open. */
  private nestedCover: HTMLElement | null = null;

  /**
   * True while the open submenu sits in the Top Layer. Its coordinates are
   * then viewport-based, and it must follow the page on scroll itself.
   */
  private nestedInTopLayer = false;

  private nestedPositionTracker: PositionTracker | null = null;

  /**
   * Whether the user has used the keyboard in the open submenu. Only that may
   * hold a submenu open against the pointer grace; focus alone may not.
   */
  private nestedKeyboard: KeyboardEngagement | null = null;

  /** True when a hover opened the submenu: then Escape does not move focus to its row. */
  private nestedOpenedByHover = false;

  /**
   * Last hovered item inside popover.
   * Is used to determine if cursor is moving inside one item or already moved away to another one.
   * Helps prevent reopening nested popover while cursor is moving inside one item area.
   */
  private previouslyHoveredItem: PopoverItem | null = null;

  private currentItemListeners = new Set<(current: PopoverCurrentItem | null) => void>();

  private currentItemElement: HTMLElement | null = null;
  private currentItemSource: PopoverCurrentItem['source'] = 'pointer';

  /**
   * Suppresses the synthesized mouseover that Chromium fires immediately
   * after the popover enters the CSS Top Layer (via `showPopover()`).
   * Without this guard, the layout-triggered hover would open whatever
   * nested submenu happens to sit under the pointer the moment the parent
   * popover appears (e.g. "Turn into" auto-expands the moment block
   * settings opens).
   *
   * The synthesized hit test fires at the same screen coordinates where
   * the pointer was sitting when the popover opened — it's a pure layout
   * event, with no pointer motion behind it. We capture those coordinates
   * at `show()` time; any mouseover whose clientX/Y matches is discarded
   * as synthesized, while a mouseover at different coordinates is a
   * genuine hover triggered by real pointer motion and passes through.
   *
   * Cleared on the first REAL pointer motion after `show()` — not on a
   * timer. The hit test is not bound to any frame budget: on a slow
   * machine it can arrive long after `show()` and after other hover
   * events, so a time-based window would let it slip through and steal
   * hover state (this made a nested-popover E2E fail CI-only). Only when
   * no pointer position has ever been observed (nothing to compare
   * against) does a short rAF-bounded window apply instead.
   */
  private suppressSyncHover = false;

  /**
   * Pointer coordinates at the moment `show()` was invoked. Any mouseover
   * received while armed whose clientX/Y matches these coordinates is
   * treated as a synthesized post-paint hit test and swallowed. Null when
   * the suppressor is disarmed or no pointer motion has ever been seen.
   */
  private suppressSyncHoverPointer: { x: number; y: number } | null = null;

  /**
   * Handle returned by requestAnimationFrame used to arm the frame that
   * clears `suppressSyncHover` as a safety net. Null when no frame is
   * scheduled.
   */
  private suppressSyncHoverRaf: number | null = null;

  /**
   * Delay (ms) a *pointer hover* waits before opening a nested submenu (Radix
   * SubTrigger "open intent"). Keeps a diagonal pointer path that merely clips
   * a trigger-with-children on the way somewhere else from flashing a submenu
   * open. Keyboard navigation stays synchronous — it never goes through this.
   */
  private static readonly NESTED_OPEN_INTENT_DELAY_MS = 100;

  /**
   * How long a pointer hover waits before opening a submenu. A root menu may
   * set its own before a submenu opens; its submenus inherit it.
   */
  public nestedOpenDelay = PopoverDesktop.NESTED_OPEN_INTENT_DELAY_MS;

  /**
   * Pending pointer open-intent timer (see {@link nestedOpenDelay}).
   * Null when no open is pending.
   */
  private nestedOpenIntentTimer: number | null = null;

  /**
   * Grace period (ms) an open submenu keeps standing after the pointer leaves
   * its trigger item. Without it the submenu is unreachable by an ordinary
   * pointer: the trigger's item box stops short of the popover's own padding,
   * so a straight run at the submenu samples that chrome band first and the
   * menu vanishes from under the pointer. The grace also absorbs a diagonal
   * path that clips sibling rows on the way in. Keyboard closes stay
   * synchronous — they never go through this.
   */
  private static readonly NESTED_CLOSE_INTENT_DELAY_MS = 300;

  /**
   * How long an open submenu stands after the pointer leaves its trigger. A
   * root menu may set its own before a submenu opens; its submenus inherit it.
   */
  public nestedCloseDelay = PopoverDesktop.NESTED_CLOSE_INTENT_DELAY_MS;

  /**
   * Pending pointer close-intent timer (see {@link nestedCloseDelay}).
   * Null when no close is pending.
   */
  private nestedCloseIntentTimer: number | null = null;

  /**
   * Element of the page that creates 'scope' of the popover.
   * If possible, popover will not cross specified element's borders when opening.
   */
  private scopeElement: HTMLElement = document.body;

  /**
   * Element relative to which the popover should be positioned
   */
  private trigger: HTMLElement | undefined;

  /**
   * True when the trigger is fixed to the viewport. The popover is then fixed
   * too: placed in page coordinates it would trail the page on every scroll.
   */
  private anchorIsFixed = false;

  /**
   * Trigger rect captured at construction time. Used as a fallback if the
   * live trigger rect has collapsed to zero size by the time `show()` runs
   * (e.g. because a subscriber to an "opened" event set the trigger to
   * `display:none`). Prevents the popover from rendering at the viewport's
   * top-left corner when the trigger is no longer measurable.
   */
  private capturedTriggerAnchor: AnchorSnapshot | undefined;

  /**
   * Snapshot backing an explicit virtual position. Its dedicated
   * `positionContext` supplies movement deltas so a caret/context rect keeps
   * following its content through nested scrolling and layout movement.
   */
  private explicitPositionAnchor: AnchorSnapshot | undefined;

  /**
   * Live element that owns an explicit virtual position. This is deliberately
   * independent of `trigger`: toolbars often open at a caret/pointer rect while
   * their button remains elsewhere, so trigger movement is not a safe proxy.
   */
  private positionContext: HTMLElement | undefined;

  /**
   * Optional element whose left edge is used for horizontal positioning
   * instead of the trigger's left edge.
   */
  private leftAlignElement: HTMLElement | undefined;

  /** Opt-in, set before show(): the popover's end edge sits on the trigger's end edge. */
  public alignEnd = false;

  /** Opt-in, set before show(): the popover is centred under (or over) the trigger. */
  public alignCenter = false;

  /**
   * When true, places the popover to the left of the trigger, vertically
   * centered on the trigger and shifted only as needed to stay on screen.
   */
  private placeLeftOfAnchor = false;

  /**
   * Which side of the trigger {@link placeLeftOfAnchor} docks to. Mirrors with
   * the gutter the trigger lives in — see `config.toolbarPosition`.
   */
  private asideSide: 'left' | 'right' = 'left';

  /**
   * Minimum gap (px) from viewport top/bottom when placeLeftOfAnchor is active.
   */
  private viewportMargin = 0;

  /** Covers the anchor instead of opening beside it (see `PopoverParams.cover`). */
  private cover = false;

  /** Gap between the trigger and the popover (see `PopoverParams.offset`). */
  private offset = 8;

  /** With `cover`: how far above the anchor the bottom sits when it opens above (see `resolvePosition`). */
  private coverFlipOffset: number | undefined;

  /** It opened above: it stays there while open, so a shrinking list keeps its bottom. */
  private coverAbove = false;
  /** Open holds (holdOpen): while any is on, pointer moves never close the submenu. */
  private holds = 0;

  private coverVerticalMargin: number | undefined;

  private asideStayMargin: number | undefined;

  private asideFlip: boolean | undefined;

  /** See {@link PopoverDesktopParams.followTrigger}. */
  private followTrigger = false;

  private asideTopOffset: number | undefined;

  /**
   * Updates the element whose left edge is used for horizontal positioning.
   * @param element - new element to align against, or undefined to fall back to trigger
   */
  public setLeftAlignElement(element: HTMLElement | undefined): void {
    this.leftAlignElement = element;
  }

  /**
   * Keeps the popover anchored to its trigger while it is open by re-running
   * {@link reposition} on scroll / resize / content-resize. Created on show()
   * for trigger-based (root) popovers and torn down on hide()/destroy().
   * Undefined while the popover is closed.
   */
  private positionTracker: PositionTracker | undefined;

  /**
   * Popover size cache
   */
  private _size: { height: number; width: number } | undefined;

  /** Measure the size again at idle after a font lands. Set by {@link prewarmSize}. */
  private prewarmed = false;
  /** A pending idle measure must not touch a destroyed menu. */
  private destroyed = false;

  /**
   * The card's rendered size and the viewport when placement last measured.
   * A null width is not checked (a fixed width, not set from the measure).
   */
  private cardSize: { width: number | null; height: number; viewport: string } | null = null;

  /**
   * Original order of item elements in the popover container.
   * Cached on first search so we can restore order when query is cleared.
   */
  private originalItemOrder: Element[] | undefined;

  /**
   * Cache of promoted items built from nested children.
   * Built once on first non-empty search, destroyed on clear/hide/destroy.
   */
  private promotedItemCache: {
    items: PopoverItemDefault[];
    parentChains: Map<PopoverItemDefault, string[]>;
  } | null = null;

  /**
   * Temporary group separator elements injected during search.
   */
  private promotedSeparators: HTMLElement[] = [];

  /**
   * Group separator rendered above top-level matches in search results.
   */
  private topLevelSeparator: HTMLElement | null = null;

  private isSearching = false;

  /**
   * Construct the instance
   * @param params - popover params
   * @param itemsRenderParams – popover item render params.
   * The parameters that are not set by user via popover api but rather depend on technical implementation
   */
  constructor(params: PopoverDesktopParams, itemsRenderParams?: PopoverItemRenderParamsMap) {
    super(params, itemsRenderParams);

    this.coverFlipOffset = params.coverFlipOffset;
    this.coverVerticalMargin = params.coverVerticalMargin;
    this.asideStayMargin = params.asideStayMargin;
    this.asideFlip = params.asideFlip;
    this.asideTopOffset = params.asideTopOffset;
    this.followTrigger = params.followTrigger === true;

    if (params.trigger) {
      this.trigger = params.trigger;

      const initialRect = params.trigger.getBoundingClientRect();

      if (isMeasurableRect(initialRect)) {
        /**
         * The snapshot's movement reference must be an element whose geometry
         * is independent of this popover's own open-state side effects. A
         * caller-supplied positionContext (e.g. the block holder) wins over
         * the auto-picked nearest measurable ancestor: the trigger's ancestors
         * (toolbar actions zone) shrink when sibling buttons hide on open,
         * and that layout shift would be misread as anchor movement.
         */
        this.capturedTriggerAnchor = captureAnchorSnapshot(
          initialRect,
          params.positionContext ?? this.findMeasurableAncestor(params.trigger)
        );
      }
    }

    this.positionContext = params.positionContext;

    if (params.position !== undefined) {
      this.explicitPositionAnchor = this.captureExplicitPosition(params.position);
    }

    if (params.leftAlignElement) {
      this.leftAlignElement = params.leftAlignElement;
    }

    if (params.placeLeftOfAnchor === true) {
      this.placeLeftOfAnchor = true;
    }

    if (params.asideSide !== undefined) {
      this.asideSide = params.asideSide;
    }

    if (typeof params.viewportMargin === 'number') {
      this.viewportMargin = params.viewportMargin;
    }

    if (params.cover === true) {
      this.cover = true;
    }

    if (typeof params.offset === 'number') {
      this.offset = params.offset;
    }

    if (params.nestingLevel !== undefined) {
      this.nestingLevel = params.nestingLevel;
    }

    if (this.nestingLevel > 0) {
      this.nodes.popover.setAttribute(DATA_ATTR.nested, 'true');
    }

    if (params.scopeElement !== undefined) {
      this.scopeElement = params.scopeElement;
    }

    // The size is kept across opens, so a font that lands later must drop it.
    if ('fonts' in document) {
      this.listeners.on(document.fonts, 'loadingdone', () => {
        this.invalidateSizeCache();

        if (this.prewarmed) {
          whenIdle(() => this.prewarmSize());
        }
      });
    }

    if (this.nodes.popoverContainer !== null) {
      this.listeners.on(this.nodes.popoverContainer, 'mouseover', (event: Event) => this.handleHover(event));
      this.listeners.on(this.nodes.popoverContainer, 'mouseleave', (event: Event) => this.handleMouseLeave(event));
      this.listeners.on(this.nodes.popoverContainer, 'click', (event: Event) => this.closeDropdownOnClickAway(event));
    }

    if (params.searchable) {
      this.addSearch();
    }

    if (params.flippable === false) {
      return;
    }

    const existingFlipper = params.flipper;
    if (existingFlipper !== undefined) {
      existingFlipper.deactivate();
      existingFlipper.removeOnFlip(this.onFlip);
      this.flipper = existingFlipper;
    } else {
      this.flipper = new Flipper({
        items: this.flippableElements,
        focusedItemClass: popoverItemCls.focused,
        allowedKeys: [
          keyCodes.TAB,
          keyCodes.UP,
          keyCodes.DOWN,
          keyCodes.ENTER,
          keyCodes.RIGHT,
          keyCodes.LEFT,
        ],
        onArrowLeft: params.onNavigateBack,
        onOpenChildren: (element) => this.openChildrenOf(element),
        handleContentEditableTargets: params.handleContentEditableNavigation,
      });
    }

    this.flipper?.onFlip(this.onFlip);

    // The flipper is created after addSearch(), so a search-field host recorded
    // there must be re-applied to the freshly-built flipper.
    if (this.activeDescendantHost !== null) {
      this.flipper?.setActiveDescendantHost(this.activeDescendantHost);
    }
  }

  /**
   * Sets the element that owns DOM focus while this popover is open (e.g. the
   * combobox contentEditable that drives the Toolbox). The flipper reflects the
   * currently-highlighted item on it via `aria-activedescendant`.
   * @param host - focus-owning element, or null to clear
   */
  public setActiveDescendantHost(host: HTMLElement | null): void {
    this.activeDescendantHost = host;
    this.flipper?.setActiveDescendantHost(host);
  }

  /**
   * Element that owns DOM focus while this popover is open when focus is kept
   * outside the popover subtree (combobox contentEditable). Null when focus
   * lives inside the popover.
   */
  private activeDescendantHost: HTMLElement | null = null;

  /**
   * Exposes the active-descendant focus host so the registry's focus-out
   * dismissal treats focus on it as "inside" the popover.
   */
  public override getFocusHost(): HTMLElement | null {
    return this.activeDescendantHost;
  }

  /**
   * Returns true if some item inside popover is focused
   */
  public hasFocus(): boolean {
    if (this.flipper === undefined) {
      return false;
    }

    return this.flipper.hasFocus();
  }

  /**
   * Toggles hidden state of all items matching the given name.
   * Invalidates the cached size so the next access re-measures the popover.
   * @param name - name of the items to toggle
   * @param isHidden - true to hide, false to show
   */
  public override toggleItemHiddenByName(name: string, isHidden: boolean): void {
    const changes = this.watchMenuChanges();

    super.toggleItemHiddenByName(name, isHidden);

    // The toolbox re-sends every hidden state on each open.
    if (changes()) {
      this._size = undefined;
    }
  }

  /**
   * Scroll position inside items container of the popover
   */
  public get scrollTop(): number {
    if (this.nodes.items === null) {
      return 0;
    }

    return this.nodes.items.scrollTop;
  }

  /**
   * Returns visible element offset top
   */
  public get offsetTop(): number {
    if (this.nodes.popoverContainer === null) {
      return 0;
    }

    return this.nodes.popoverContainer.offsetTop;
  }

  /**
   * Root popovers may be anchored by a live element, a virtual DOMRect, or
   * both. Inline/nested popovers have neither and stay in their local wrapper.
   */
  private hasRootAnchor(): boolean {
    return this.trigger !== undefined || this.params.position !== undefined;
  }

  /**
   * Finds the nearest ancestor that remains measurable if a trigger is hidden.
   * Its movement supplies the delta for the captured trigger rect during
   * nested scrolling and layout shifts.
   * @param trigger - trigger whose ancestor chain is inspected
   */
  private findMeasurableAncestor(trigger: HTMLElement): HTMLElement | undefined {
    const parent = trigger.parentElement;

    if (parent === null) {
      return undefined;
    }

    return isMeasurableRect(parent.getBoundingClientRect())
      ? parent
      : this.findMeasurableAncestor(parent);
  }

  /**
   * Captures an explicit virtual rect together with the nearest live movement
   * reference available at that moment.
   * @param position - viewport-relative virtual anchor
   */
  private captureExplicitPosition(position: DOMRect): AnchorSnapshot {
    if (this.positionContext !== undefined) {
      return captureAnchorSnapshot(position, this.positionContext);
    }

    return captureAnchorSnapshot(position);
  }

  /**
   * Whether the current virtual anchor has a live, measurable movement owner.
   * A declared context can later collapse or detach, so checking the parameter
   * alone is insufficient when a nested scroll occurs.
   */
  private hasMeasurablePositionContext(): boolean {
    const context = this.explicitPositionAnchor?.contextElement;

    return context !== undefined && isMeasurableRect(context.getBoundingClientRect());
  }

  /**
   * Open popover
   */
  public show(): void {
    // Before placement: settling a close clears top/left.
    this.settleClose();
    this.coverAbove = false;

    const mountTarget = this.getMountElement();
    const hasAnchor = this.hasRootAnchor();

    // Read everything before the menu is inserted or written to: each style
    // read after a menu write restyles the whole menu.
    const direction = this.readDirection(hasAnchor);
    if (hasAnchor) {
      this.anchorIsFixed = this.params.position === undefined && isFixedToViewport(this.trigger);
    }

    const geometry = hasAnchor ? this.readAnchorGeometry() : undefined;

    // Re-inserting a menu throws away the style of every row, so its first
    // style read restyles the whole menu. The top layer paints in show order,
    // so a top-layer menu need not sit last in the body. A scrolled menu is
    // still re-inserted: that resets its scroll, and setting scrollTop
    // instead would flash the scroll thumb. So is an animating one, since
    // re-inserting restarts its animations.
    const outOfOrder = document.body.lastElementChild !== mountTarget;
    const staysOutOfOrder = hasAnchor && mountTarget !== null && outOfOrder
      && mountTarget.parentElement === document.body
      && this.entersTopLayer()
      && !PopoverDesktop.isAnimating(mountTarget)
      && !PopoverDesktop.isScrolled(mountTarget);
    const insert = hasAnchor && mountTarget !== null && !staysOutOfOrder
      && (outOfOrder || PopoverDesktop.isScrolled(mountTarget));

    this.promotesWithoutTransition = staysOutOfOrder;

    const synced = this.syncDirection(direction, hasAnchor);

    // The clone is measured before the menu goes in, so its style pass
    // does not restyle the menu too.
    const measuredSize = this.size;

    if (insert) {
      document.body.appendChild(mountTarget);
    }

    if (geometry !== undefined) {
      const placementDirection = synced ?? getElementDirection(this.nodes.popover);
      const { top, left, openTop, openLeft } = this.resolvePlacement(geometry, measuredSize, placementDirection);

      this.nodes.popover.style.position = this.anchorIsFixed ? 'fixed' : 'absolute';
      this.nodes.popover.style.top = `${top}px`;
      this.nodes.popover.style.left = `${left}px`;
      this.nodes.popover.style.setProperty(CSSVariables.PopoverTop, '0px');
      this.nodes.popover.style.setProperty(CSSVariables.PopoverLeft, '0px');
      this.applyResolvedSide(openTop, openLeft, placementDirection);
    }

    this.nodes.popover.style.setProperty(CSSVariables.PopoverHeight, measuredSize.height + 'px');
    this.cardSize = { width: null, height: measuredSize.height, viewport: `${window.innerWidth}x${window.innerHeight}` };

    if (this.params.width === undefined || this.params.width === 'auto') {
      const minWidth = this.params.minWidth !== undefined ? parseFloat(this.params.minWidth) : 0;
      const width = Math.max(measuredSize.width, minWidth);

      this.nodes.popover.style.setProperty('--width', width + 'px');
      this.cardSize.width = width;
    }

    if (!hasAnchor) {
      this.applyNonTriggerPosition(measuredSize);
    }

    // Keep the popover anchored to its trigger while it is open: a page scroll,
    // a viewport resize, or the popover's own size changing would otherwise
    // strand it away from the trigger. Root anchors track; virtual roots either
    // follow their declared position context or fail closed on nested scroll.
    // Nested submenus follow their parent, and inline popovers scroll with
    // their owning wrapper.
    if (hasAnchor) {
      this.positionTracker?.detach();
      // Observe the container, not the outer positioning host: the host is a
      // zero-size box, so a ResizeObserver on it never fires when the menu's
      // rendered size settles after placement.
      this.positionTracker = createPositionTracker(this.nodes.popoverContainer ?? this.nodes.popover, (event?: Event) => {
        const nestedScrollerMoved = event?.type === 'scroll' && event.target instanceof Element;
        const hasUntrackableVirtualAnchor = this.params.position !== undefined
          && !this.hasMeasurablePositionContext();

        /**
         * A DOMRect is a snapshot, so nested scrolling is impossible to infer
         * without a declared live owner. Keeping the menu open would silently
         * detach it from its content. Root window/document scrolling remains
         * resolvable from scroll offsets and continues to reposition normally.
         */
        if (nestedScrollerMoved && hasUntrackableVirtualAnchor) {
          this.hide();

          return;
        }

        /**
         * The show()-time size is measured on a detached clone and can settle
         * differently once the menu actually renders (fonts, promoted items,
         * min-width). On size/viewport changes (ResizeObserver and window
         * resize fire without a scroll event) re-measure so the recomputed
         * position uses the real size — a stale width can slide the menu over
         * its own trigger. Scrolls keep the cache: size cannot change there
         * and re-cloning per scroll frame would thrash layout.
         */
        if (event?.type !== 'scroll' && this.cardSizeChanged()) {
          this.invalidateSizeCache();
        }

        this.reposition();
      }, this.followTrigger ? this.trigger : undefined);
      this.positionTracker.attach();
    }

    // Set flag BEFORE super.show() so handleHover can suppress the
    // synthesized mouseover Chromium fires when the element enters the
    // CSS Top Layer. The flag is released as soon as the user moves the
    // mouse (real pointer motion distinguishes a genuine hover from a
    // paint-triggered hit test, which has no motion) or, as a safety net,
    // after two animation frames if nothing arrives.
    this.armSuppressSyncHover();
    // After the reads above, so they stay cheap.
    if (this.premounted) {
      this.premounted = false;
      this.nodes.popover.removeAttribute('aria-hidden');
      if (this.premountedTabIndex === null) {
        this.nodes.items.removeAttribute('tabindex');
      } else {
        this.nodes.items.setAttribute('tabindex', this.premountedTabIndex);
      }
    }
    this.openSynced();
    this.flipper?.activate(this.flippableElements);

    // Focus the first item: search field if present, otherwise first menu item
    queueMicrotask(() => {
      this.focusInitialElement();
    });
  }

  /**
   * Focuses the initial element when popover is shown.
   * When a search field is present, it receives focus so the user can type immediately.
   * When autoFocusFirstItem is false, no item is pre-focused — focus only appears
   * after the user begins keyboard navigation.
   */
  private focusInitialElement(): void {
    if (this.search && this.focusesSearch) {
      this.search.focus();

      return;
    }

    if (this.params.autoFocusFirstItem === false) {
      return;
    }

    /**
     * The cursor is a keyboard affordance, so a menu opened with the mouse
     * starts with no row highlighted. Typing into the search re-places it,
     * because typing is itself a keyboard gesture.
     */
    if (!isKeyboardModality()) {
      return;
    }

    this.flipper?.focusItem(0, { skipNextTab: true });
  }

  /**
   * Updates the popover position dynamically.
   * Used when the trigger position changes or when positioning at caret location.
   * @param position - new DOMRect position for the popover
   * @param update - explicit live context or fail-closed dismissal policy
   */
  public updatePosition(position: DOMRect, update: PopoverPositionUpdate): void {
    this.params.position = position;
    // Optional chaining preserves the runtime fail-closed contract for
    // untyped JavaScript that still calls the old one-argument form.
    this.positionContext = update?.positionContext;
    this.explicitPositionAnchor = this.captureExplicitPosition(position);

    // Recalculate and apply position if already shown
    if (this.nodes.popover.hasAttribute('data-blok-popover-opened')) {
      const { top, left, openTop, openLeft } = this.calculatePosition();

      this.nodes.popover.style.top = `${top}px`;
      this.nodes.popover.style.left = `${left}px`;
      this.applyResolvedSide(openTop, openLeft);
    }
  }

  /**
   * Applies the resolved vertical/horizontal placement flags: keeps the legacy
   * `data-blok-popover-open-top`/`-open-left` attributes (which
   * `popover-animation.css` keys off for transform-origin) in sync AND stamps
   * the Radix-style `data-side`/`data-align` attributes so newer CSS/animation
   * can key off the resolved side.
   * @param openTop - true when the popover opened above the anchor
   * @param openLeft - true when the popover opened to the left of the anchor
   * @param direction - the popover's direction, when already known
   */
  private applyResolvedSide(openTop: boolean, openLeft: boolean, direction = getElementDirection(this.nodes.popover)): void {
    this.setOpenTop(openTop);
    this.setOpenLeft(openLeft);

    // `data-align` is logical: in RTL the start edge is the right one.
    const opensTowardEnd = openLeft === (direction === 'ltr');

    this.nodes.popover.setAttribute('data-side', openTop ? 'top' : 'bottom');
    this.nodes.popover.setAttribute('data-align', opensTowardEnd ? 'end' : 'start');
  }

  /**
   * Positions a non-trigger (inline-mounted) popover via CSS variables so the
   * visual gap stays handled by CSS `calc` rather than pixel math.
   * @param measuredSize - measured popover size
   */
  private applyNonTriggerPosition(measuredSize: { height: number; width: number }): void {
    const containerRect = this.nodes.popoverContainer.getBoundingClientRect();
    const viewportSize = { width: window.innerWidth, height: visibleArea().bottom };
    const scopeBounds = resolveBoundaryRect(this.scopeElement, viewportSize);
    // offset: 0 because the visual gap is handled by CSS calc (0.5rem), not pixel positioning
    const { openTop, openLeft } = resolvePosition({
      anchor: containerRect,
      popoverSize: measuredSize,
      scopeBounds,
      viewportSize,
      scrollOffset: { x: window.scrollX, y: window.scrollY },
      offset: 0,
    });

    this.nodes.popover.style.setProperty(CSSVariables.PopoverTop, openTop
      ? 'calc(-1 * (0.5rem + var(--popover-height)))'
      : '0px');
    this.nodes.popover.style.setProperty(CSSVariables.PopoverLeft, openLeft
      ? 'calc(-1 * var(--width) + 100%)'
      : '0px');

    this.setOpenTop(openTop);
    this.setOpenLeft(openLeft);
  }

  /**
   * Re-computes and re-applies the trigger-based popover position. Invoked by
   * the {@link positionTracker} on scroll / resize / content-resize while the
   * popover is open, so it stays anchored to a trigger that moved.
   */
  private reposition(): void {
    if (!this.hasRootAnchor() || !this.nodes.popover.hasAttribute(DATA_ATTR.popoverOpened)) {
      return;
    }

    const { top, left, openTop, openLeft } = this.calculatePosition();

    this.nodes.popover.style.top = `${top}px`;
    this.nodes.popover.style.left = `${left}px`;
    this.applyResolvedSide(openTop, openLeft);
  }

  /**
   * A submenu was placed for the old side, so it closes; the menu itself
   * re-places for the new direction.
   */
  protected override onDirectionResync(): void {
    this.destroyNestedPopoverIfExists(false);
    this.reposition();
  }

  /**
   * Calculates position for the popover
   */
  private calculatePosition(): { top: number; left: number; openTop: boolean; openLeft: boolean } {
    const geometry = this.readAnchorGeometry();

    if (!geometry.rect) {
      return { top: 0, left: 0, openTop: false, openLeft: false };
    }

    return this.resolvePlacement(geometry, this.size, getElementDirection(this.nodes.popover));
  }

  /**
   * The page measurements placement needs, apart from the popover's own size.
   */
  private readAnchorGeometry(): AnchorGeometry {
    const explicitPosition = this.params.position === undefined
      ? undefined
      : resolveAnchorSnapshot(
        this.explicitPositionAnchor ?? this.captureExplicitPosition(this.params.position)
      );
    const liveRect = this.trigger?.getBoundingClientRect();
    const isLiveRectCollapsed = liveRect !== undefined && !isMeasurableRect(liveRect);
    const fallbackRect = isLiveRectCollapsed && this.capturedTriggerAnchor !== undefined
      ? resolveAnchorSnapshot(this.capturedTriggerAnchor)
      : liveRect;
    const rect = explicitPosition ?? fallbackRect;

    if (!rect) {
      return { rect };
    }

    // leftAlignElement forces horizontal alignment to a block-level content
    // element (e.g. the whole table). When the caller supplies an explicit
    // anchor rect via updatePosition(), that rect already reflects the
    // intended position (a caret rect or a specific cell rect) and must NOT
    // be overridden — otherwise the popover snaps to the block's left edge
    // and drifts hundreds of pixels away from the caret in wide containers
    // like multi-column tables.
    const leftAlignRect = explicitPosition === undefined
      ? this.leftAlignElement?.getBoundingClientRect()
      : undefined;
    const viewportSize = { width: window.innerWidth, height: visibleArea().bottom };
    const scopeBounds = resolveBoundaryRect(this.scopeElement, viewportSize);
    const scrollOffset = this.anchorIsFixed ? { x: 0, y: 0 } : { x: window.scrollX, y: window.scrollY };

    return { rect, leftAlignRect, viewportSize, scopeBounds, scrollOffset };
  }

  /** The card's height limit when neither side of its anchor has room for all of it. */
  private roomLimit: number | null = null;

  /**
   * Limits the card to the roomier side of its anchor when it is taller than both; its list scrolls.
   * A menu beside or over its anchor has its own limits.
   * @param anchor - the anchor in the window
   * @param height - the height of the whole card
   * @param windowHeight - the visible height of the window
   * @returns the height the card gets
   */
  private limitToRoom(anchor: DOMRect, height: number, windowHeight: number): number {
    if (this.cover || this.placeLeftOfAnchor) {
      return height;
    }
    const room = Math.floor(Math.max(windowHeight - anchor.bottom, anchor.top) - this.offset - WINDOW_GAP);
    // A height read from the live card is the limit itself, not the whole card.
    const isLimited = height > room || (this.roomLimit !== null && height === this.roomLimit);

    this.roomLimit = isLimited && room > 0 ? room : null;
    this.nodes.popoverContainer.style.maxHeight = this.roomLimit === null ? '' : `${this.roomLimit}px`;

    return this.roomLimit ?? height;
  }

  /**
   * Places the popover from measurements already read.
   * @param geometry - from {@link readAnchorGeometry}
   * @param popoverSize - the popover's size
   * @param direction - the popover's direction
   */
  private resolvePlacement(
    geometry: AnchorGeometry,
    popoverSize: { height: number; width: number },
    direction: TextDirection
  ): { top: number; left: number; openTop: boolean; openLeft: boolean } {
    const { rect, leftAlignRect, viewportSize, scopeBounds, scrollOffset } = geometry;

    if (!rect || viewportSize === undefined || scopeBounds === undefined || scrollOffset === undefined) {
      return { top: 0, left: 0, openTop: false, openLeft: false };
    }

    const resolved = resolvePosition({
      anchor: rect,
      popoverSize: { ...popoverSize, height: this.limitToRoom(rect, popoverSize.height, viewportSize.height) },
      scopeBounds,
      viewportSize,
      scrollOffset,
      offset: this.offset,
      leftAlignRect,
      alignEnd: this.alignEnd,
      alignCenter: this.alignCenter,
      direction,
      placeLeftOfAnchor: this.placeLeftOfAnchor,
      asideSide: this.asideSide,
      viewportMargin: this.viewportMargin,
      asideStayMargin: this.asideStayMargin,
      asideFlip: this.asideFlip,
      asideTopOffset: this.asideTopOffset,
      cover: this.cover,
      coverFlipOffset: this.coverFlipOffset,
      coverStayAbove: this.coverAbove,
      coverVerticalMargin: this.coverVerticalMargin,
    });

    this.coverAbove = resolved.openTop && this.cover && this.coverFlipOffset !== undefined;

    return resolved;
  }

  /**
   * Desktop close cleanup, run by the base {@link PopoverAbstract.hide} through
   * the template-method `onHide` hook (converted from an arrow-function `hide`
   * override so `PopoverInline` can extend the base close path instead of
   * re-implementing it and forgetting base steps).
   */
  protected override onHide(): void {
    this.positionTracker?.detach();
    this.positionTracker = undefined;
    this.roomLimit = null;
    this.nodes.popoverContainer.style.maxHeight = '';

    this.cancelNestedOpenIntent();

    this.cleanupPromotedItems();

    this.destroyNestedPopoverIfExists();

    this.flipper?.deactivate();
    // After destroyNestedPopoverIfExists: its focus restore flips the cursor.
    this.nodes.popover.removeAttribute(DATA_ATTR.keyboardNavigated);

    this.previouslyHoveredItem = null;
    this.reportCurrentItem(null, 'pointer');

    // Tear down synthesized-hover suppression so a future show() starts
    // from a known state.
    this.disarmSuppressSyncHover();

    // Clear any externally-supplied anchor rect so the next show() falls back
    // to the trigger element unless the caller explicitly sets a new one.
    this.params.position = undefined;
    this.explicitPositionAnchor = undefined;
    this.positionContext = undefined;
  }

  /**
   * Clears the inline position so a stale top/left from a previous open
   * cannot render the popover at an unexpected location if it ever becomes
   * visible before calculatePosition() runs again.
   */
  protected override onCloseSettled(): void {
    this.nodes.popover.style.top = '';
    this.nodes.popover.style.left = '';
  }

  /**
   * Bound wrapper used as the `ClosedOnActivate` event-handler reference for a
   * nested popover — `hide` is a regular method now, so on/off need a stable
   * bound reference to add and remove the same listener.
   */
  protected readonly closeOnNestedActivate = (): void => {
    this.hide();
    // Re-emit so a menu three or more levels deep closes its root too.
    this.emit(PopoverEvent.ClosedOnActivate);
  };

  /** The row under the list (the toolbox's "Close menu  esc"), or null. */
  private footerAction: HTMLElement | null = null;
  private footerDivider: HTMLElement | null = null;

  /**
   * Adds a row under the scrolling list. Keyboard navigation reaches it after
   * the last row; Enter or a click runs `onActivate`. It stays during search.
   * @param params - the label, the shortcut text on its right, and the action
   * @param params.label - visible label, also the accessible name
   * @param params.shortcut - text on the right, hidden from assistive tech
   * @param params.onActivate - runs on Enter and on click
   */
  public setFooter(params: { label: string; shortcut: string; onActivate: () => void }): void {
    const wrapper = document.createElement('div');
    const divider = document.createElement('div');
    const action = document.createElement('div');
    const label = document.createElement('span');
    const shortcut = document.createElement('span');

    wrapper.className = 'shrink-0 bg-popover-fill';
    divider.className = 'h-px -mx-1 mb-1 bg-line-soft-overlay';
    divider.setAttribute('aria-hidden', 'true');
    divider.setAttribute('data-blok-testid', 'popover-footer-divider');
    // Same look and neutral highlight as a row; outside the listbox, so a button, not an option.
    action.className = twMerge(popoverItemCls.item, 'ps-2 pe-2 mb-1 cursor-pointer');
    action.setAttribute('role', 'button');
    action.setAttribute('tabindex', '-1');
    action.setAttribute('data-blok-testid', 'popover-footer-action');
    label.className = 'me-auto whitespace-nowrap text-[13px] font-normal leading-5';
    label.textContent = params.label;
    shortcut.className = 'ms-auto ps-4 text-xs leading-5 text-text-soft';
    shortcut.setAttribute('aria-hidden', 'true');
    shortcut.textContent = params.shortcut;

    action.append(label, shortcut);
    wrapper.append(divider, action);
    this.nodes.popoverContainer.insertBefore(wrapper, this.nodes.items.nextSibling);

    // Keep the caret in the block that opened the menu.
    this.listeners.on(action, 'mousedown', (event: Event) => event.preventDefault());
    this.listeners.on(action, 'click', () => params.onActivate());

    this.footerAction = action;
    this.footerDivider = divider;
    this._size = undefined;

    if (this.flipper?.isActivated) {
      this.flipper.deactivate();
      this.flipper.activate(this.flippableElements);
    }
  }

  /**
   * Clears memory
   */
  /**
   * Subscribes to changes of the current row. Pointer hovers arrive only after
   * the synthesized-hover gate, so a parked pointer never reports a row on open.
   * @param listener - receives the new current row, or null when there is none
   * @returns unsubscribe function
   */
  public onCurrentItemChange(listener: (current: PopoverCurrentItem | null) => void): () => void {
    this.currentItemListeners.add(listener);

    return () => {
      this.currentItemListeners.delete(listener);
    };
  }

  private reportCurrentItem(item: PopoverItem | null, source: PopoverCurrentItem['source']): void {
    const element = item?.getElement() ?? null;

    if (element === this.currentItemElement && source === this.currentItemSource) {
      return;
    }

    this.currentItemElement = element;
    this.currentItemSource = source;

    const current = item !== null && element !== null ? { name: item.name, element, source } : null;

    this.currentItemListeners.forEach(listener => listener(current));
  }

  public override closeSubmenuOnEscape(): boolean {
    return this.escapeClosesSubmenuFirst && this.closeDeepestNested();
  }

  /**
   * Closes the deepest open submenu. Nested levels do not carry the root's opt-in, so this does not check it.
   * @returns true when a submenu was closed
   */
  private closeDeepestNested(): boolean {
    if (this.nestedPopover === undefined || this.nestedPopover === null) {
      return false;
    }

    if (this.nestedPopover.closeDeepestNested()) {
      return true;
    }

    // A list's search field holds DOM focus; removing it would drop focus to <body>.
    const hadFocus = this.nestedPopover.getElement().contains(document.activeElement);
    // Read before the destroy: it clears the trigger.
    const row = this.nestedPopoverTriggerItem?.childrenEscapeFocusesRow === true && !this.nestedOpenedByHover ? this.nestedPopoverTriggerItem.getElement() : null;

    this.destroyNestedPopoverIfExists(true);
    if (row?.isConnected === true) {
      // Rows have no tabindex of their own; without one focus() does nothing.
      row.setAttribute('tabindex', '-1');
      row.focus({ preventScroll: true });
    } else if (hadFocus && this.search !== undefined) {
      this.search.focus();
    } else if (hadFocus) {
      this.nodes.items?.focus({ preventScroll: true });
    }

    return true;
  }

  public destroy(): void {
    this.destroyed = true;
    this.hide();
    super.destroy();
  }

  /**
   * Keeps the menu open under a dialog one of its rows opened (research/30 B3).
   * Presses, focus and keys in the dialog leave it alone until the release,
   * which gives the cursor back to the named row.
   * @param openedBy - the row that opened a panel over the menu: until the release a see-through
   *   layer covers the menu, so its rows take no hover or clicks, and this row keeps its open tint
   * @returns the release; a no-op once the menu has closed
   */
  public holdOpen(openedBy?: string): (focusItemName?: string) => void {
    const trigger = this.params.trigger;
    const hold = { on: true };
    const opener = openedBy === undefined ? undefined : this.itemsDefault.find((item) => item.name === openedBy);
    const cover = openedBy === undefined ? null : document.createElement('div');

    PopoverRegistry.instance.unregister(this);
    this.flipper?.deactivate();
    // The held surface sits outside the submenu too: the pointer leaving for it must not close the submenu.
    this.holds += 1;
    this.cancelNestedCloseIntent();
    opener?.onChildrenOpen();
    if (cover !== null) {
      cover.style.cssText = 'position:absolute;inset:0;z-index:1';
      this.nodes.popoverContainer.appendChild(cover);
    }

    return (focusItemName) => {
      if (hold.on) {
        hold.on = false;
        this.holds -= 1;
        opener?.onChildrenClose();
        cover?.remove();
      }
      if (!this.nodes.popover.hasAttribute(DATA_ATTR.popoverOpened)) {
        return;
      }
      if (trigger !== undefined) {
        PopoverRegistry.instance.register(this, trigger);
      }
      const items = this.flippableElements;
      const index = items.findIndex((item) => item.getAttribute(DATA_ATTR.itemName) === focusItemName);

      this.flipper?.activate(items);
      if (index >= 0) {
        this.flipper?.focusItem(index, { skipNextTab: false });
      }
    };
  }

  /**
   * Lays the items out `columns` across and moves the arrow keys in that grid.
   * @param columns - how many items sit in one row
   */
  public setColumns(columns: number): void {
    this.nodes.items.setAttribute(DATA_ATTR.popoverColumns, String(columns));
    this.nodes.items.style.setProperty('--blok-popover-columns', String(columns));
    this.setArrowTarget(gridArrows(columns));
  }

  /**
   * Lets a grid menu pick where each arrow moves the cursor.
   * @param pick - see Flipper.setArrowTarget
   */
  public setArrowTarget(pick: ArrowTarget | null): void {
    // The published Flipper type has no arrow target; only Blok's own flipper takes one.
    if (this.flipper instanceof Flipper) this.flipper.setArrowTarget(pick);
  }

  /**
   * Puts the cursor on the row named `name`: in the open submenu if it has
   * that row, else in this menu. A menu drawn again after a pick uses it to
   * keep the row the pick came from highlighted. An HTML row carries its name
   * on its wrapper, so the cursor goes to its first control.
   * @param name - the row's `name`
   * @returns false when no shown row has that name
   */
  public focusItemByName(name: string): boolean {
    if (this.nestedPopover?.focusItemByName(name) === true) {
      return true;
    }
    const index = this.flippableElements.findIndex((item) => item.closest(`[${DATA_ATTR.itemName}]`)?.getAttribute(DATA_ATTR.itemName) === name);

    if (index < 0 || this.flipper === undefined) {
      return false;
    }
    this.flipper.focusItem(index, { skipNextTab: false });

    return true;
  }

  /**
   * Puts the cursor on the row named `name`, as focusItemByName does, until the
   * pointer takes another row or leaves the menu; then no row keeps it. An arrow
   * key moves it on as usual.
   * @param name - the row's `name`
   * @returns false when no shown row has that name
   */
  public startCursorOn(name: string): boolean {
    if (this.nestedPopover?.startCursorOn(name) === true) {
      return true;
    }
    const start = this.flippableElements.find((item) => item.closest(`[${DATA_ATTR.itemName}]`)?.getAttribute(DATA_ATTR.itemName) === name);

    if (start === undefined || !this.focusItemByName(name)) {
      return false;
    }
    const stop = this.onCurrentItemChange((current) => {
      if (current?.source === 'keyboard') {
        stop();

        return;
      }
      if (current?.element === start) {
        return;
      }
      stop();
      this.flipper?.focusItem(-1);
    });

    return true;
  }

  /**
   * Arms the synthesized-hover suppression: records the pointer position
   * at the moment `show()` was called and schedules a safety rAF that
   * clears the flag even if no mouseover ever arrives. Idempotent —
   * re-arming tears down any prior armament first.
   */
  private armSuppressSyncHover(): void {
    this.disarmSuppressSyncHover();

    this.suppressSyncHover = true;
    this.suppressSyncHoverPointer = pointerTracker.x !== null && pointerTracker.y !== null
      ? { x: pointerTracker.x, y: pointerTracker.y }
      : null;

    if (this.suppressSyncHoverPointer === null) {
      // No pointer motion has ever been observed, so there is no resting point
      // to compare against — fall back to a short rAF-bounded window, matching
      // the pre-fix behavior for the very first popover in a fresh page.
      this.suppressSyncHoverRaf = window.requestAnimationFrame(() => {
        this.suppressSyncHoverRaf = window.requestAnimationFrame(() => {
          this.disarmSuppressSyncHover();
        });
      });

      return;
    }

    // With a resting point captured, stay armed until the pointer ACTUALLY
    // moves. The post-paint hit test is not bound to any frame budget — on a
    // slow machine it can arrive long after show() (and after other hover
    // events), so a time-based window would let it slip through and steal
    // hover state from whatever item sits under the parked pointer.
    document.addEventListener('mousemove', this.onRealPointerMove, { capture: true, once: true });
  }

  /**
   * Disarms the synthesized-hover suppression on the first real pointer
   * motion after show(). Bound so it can be removed on disarm/hide.
   */
  private readonly onRealPointerMove = (): void => {
    this.disarmSuppressSyncHover();
  };

  /**
   * True when the given mouseover event looks like Chromium's post-paint
   * synthesized hit test — i.e. its clientX/Y match the pointer position
   * snapshot captured at `show()` time. If we have no snapshot (no
   * mousemove has ever fired in the document) we fall back to treating
   * every mouseover received while armed as synthesized, matching the
   * pre-fix behavior for the very first popover opened in a fresh page.
   * @param event - the mouseover event under consideration
   */
  private isLikelySynthesizedHover(event: MouseEvent): boolean {
    if (this.suppressSyncHoverPointer === null) {
      return true;
    }

    return event.clientX === this.suppressSyncHoverPointer.x
      && event.clientY === this.suppressSyncHoverPointer.y;
  }

  /**
   * Tears down the synthesized-hover suppression: clears the flag,
   * forgets the pointer position snapshot, and cancels the safety rAF.
   * Safe to call when nothing is armed.
   */
  private disarmSuppressSyncHover(): void {
    this.suppressSyncHover = false;
    this.suppressSyncHoverPointer = null;

    if (this.suppressSyncHoverRaf !== null) {
      window.cancelAnimationFrame(this.suppressSyncHoverRaf);
      this.suppressSyncHoverRaf = null;
    }

    document.removeEventListener('mousemove', this.onRealPointerMove, true);
  }

  /**
   * Checks if popover contains the node.
   * Overridden to check nested popover as well.
   * @param node - node to check
   */
  public override hasNode(node: Node): boolean {
    if (super.hasNode(node)) {
      return true;
    }

    if (this.nestedPopover !== undefined && this.nestedPopover !== null) {
      return this.nestedPopover.hasNode(node);
    }

    return false;
  }

  /**
   * Handles displaying nested items for the item.
   * @param item – item to show nested popover for
   */
  /**
   * ArrowRight on a row with a submenu: opens it without running the row's own action.
   * @param element - the focused row
   */
  private openChildrenOf(element: HTMLElement): void {
    const item = this.items.find((candidate) => candidate.getElement() === element);

    if (item === undefined || !item.hasChildren || (item instanceof PopoverItemDefault && item.isDisabled)) {
      return;
    }
    this.showNestedItems(item);
  }

  /**
   * A row with a submenu and its own action runs the action on click and
   * Enter; hover and ArrowRight open the submenu.
   * @param item - the clicked row
   */
  protected override clickRunsParentAction(item: PopoverItem): boolean {
    return item.hasActivateHandler;
  }

  protected override showNestedItems(item: PopoverItem): void {
    // Asking for the submenu supersedes the grace close a wandering pointer may
    // have started — cancelled before the early return, or a submenu that is
    // already open would still be torn down under the keyboard a moment later.
    this.cancelNestedCloseIntent();

    if (this.nestedPopover !== null && this.nestedPopover !== undefined) {
      // A click on the row a hover already opened counts as a click open.
      if (this.nestedPopoverTriggerItem === item) {
        this.nestedOpenedByHover = false;
      }

      return;
    }

    // The keyboard path opens synchronously — abandon any pending pointer-driven
    // open intent so a stale hover timer cannot fight the keyboard.
    this.cancelNestedOpenIntent();

    this.nestedPopoverTriggerItem = item;

    this.showNestedPopoverForItem(item);
    // A click records pointer modality before it lands here; a key press keyboard.
    this.trackNestedKeyboard(isKeyboardModality());
  }

  /**
   * Starts tracking keyboard use in the submenu that just opened.
   * @param openedByKeyboard - true when a key press opened it
   */
  private trackNestedKeyboard(openedByKeyboard: boolean): void {
    this.nestedKeyboard?.destroy();
    this.nestedKeyboard = this.nestedPopover === null || this.nestedPopover === undefined
      ? null
      : new KeyboardEngagement(this.nestedPopover.getElement(), openedByKeyboard);
  }

  /**
   * Handles hover events inside popover items container
   * @param event - hover event data
   */
  protected handleHover(event: Event): void {
    // Swallow the synthesized hit test Chromium fires when the element
    // enters the CSS Top Layer (or on any later relayout under a parked
    // pointer). That hit test reports the same clientX/Y the pointer was
    // sitting at when `show()` ran; a genuine hover triggered by real
    // pointer motion reports different coordinates. Matching events are
    // discarded for as long as the pointer has not actually moved;
    // non-matching events pass through. See `suppressSyncHover`.
    if (this.suppressSyncHover) {
      if (event instanceof MouseEvent && this.isLikelySynthesizedHover(event)) {
        // Swallowed WITHOUT disarming: the hit test can fire more than once
        // (any relayout under the parked pointer re-triggers it), and each
        // occurrence must be ignored until the pointer genuinely moves.
        return;
      }

      // A hover at other coordinates is genuine-looking — process it, but stay
      // armed: until a real mousemove arrives, a late post-paint hit test at
      // the resting point can still follow and must not steal hover state
      // (e.g. cancel this event's nested-open intent). Disarming happens on
      // the first real pointer motion (see armSuppressSyncHover).
    }

    /**
     * If the pointer moved into the nested popover (e.g. user is about to click
     * an item in the sub-menu), keep it open.
     */
    if (
      this.nestedPopover !== undefined &&
      this.nestedPopover !== null &&
      event.target instanceof Node &&
      this.nestedPopover.hasNode(event.target)
    ) {
      this.cancelNestedCloseIntent();

      return;
    }

    const item = this.getTargetItem(event);

    /**
     * Pointer is over the popover's own chrome (padding, separators, search
     * field…) — over neither the trigger item nor the submenu, so no submenu
     * may be visible or about to appear.
     */
    if (item === undefined) {
      this.cancelNestedOpenIntent();
      this.scheduleNestedClose();
      this.previouslyHoveredItem = null;

      return;
    }

    if (this.previouslyHoveredItem === item) {
      // The keyboard may have moved the current row away while the pointer rested here.
      this.reportCurrentItem(item, 'pointer');

      return;
    }

    this.previouslyHoveredItem = item;
    this.reportCurrentItem(item, 'pointer');

    // Moving onto a different item abandons a pending open-intent that targeted
    // the item we just left — this is what keeps a diagonal pointer path that
    // merely clips a sibling trigger from opening that sibling's submenu.
    this.cancelNestedOpenIntent();

    /**
     * A nested popover belongs to its trigger item, so moving onto any other
     * row starts its close — but only after the grace period, which is what
     * lets a pointer aimed at the submenu cross the rows and chrome in
     * between. Another trigger item additionally opens its own submenu after
     * the open-intent delay, which supersedes the pending close.
     */
    if (this.nestedPopover !== undefined && this.nestedPopover !== null) {
      if (item === this.nestedPopoverTriggerItem) {
        this.cancelNestedCloseIntent();

        return;
      }

      if (isClickOnly(this.nestedPopoverTriggerItem)) {
        return;
      }

      this.scheduleNestedClose();

      if (item.opensOnHover) {
        this.scheduleNestedOpenIntent(item);
      }

      return;
    }

    if (!item.opensOnHover) {
      return;
    }

    // Fresh open: defer by the intent delay so a quick pass-over does not flash
    // a submenu open.
    this.scheduleNestedOpenIntent(item);
  }

  /**
   * Handles mouse leaving the popover container.
   * Closes the open nested popover unless the mouse moved into it — the
   * submenu overlaps the parent, so entering it fires before this leave
   * resolves to anywhere else.
   * @param event - mouseleave event
   */
  protected handleMouseLeave(event: Event): void {
    const mouseEvent = event as MouseEvent;
    const relatedTarget = mouseEvent.relatedTarget;

    if (
      relatedTarget instanceof Node &&
      this.nestedPopover !== undefined &&
      this.nestedPopover !== null &&
      this.nestedPopover.hasNode(relatedTarget)
    ) {
      return;
    }

    // Leaving the popover abandons any submenu that was about to open.
    this.cancelNestedOpenIntent();

    this.scheduleNestedClose();
    this.previouslyHoveredItem = null;
    this.reportCurrentItem(null, 'pointer');
  }

  /**
   * Schedules a deferred pointer-driven open of the nested submenu for the given
   * item. Any previously-scheduled open is canceled first.
   * @param item - trigger-with-children item to open a submenu for
   */
  private scheduleNestedOpenIntent(item: PopoverItem): void {
    this.cancelNestedOpenIntent();

    this.nestedOpenIntentTimer = window.setTimeout(() => {
      this.nestedOpenIntentTimer = null;
      this.openNestedForHoveredItem(item);
    }, this.nestedOpenDelay);
  }

  /**
   * Cancels a pending pointer open-intent, if any.
   */
  private cancelNestedOpenIntent(): void {
    if (this.nestedOpenIntentTimer !== null) {
      window.clearTimeout(this.nestedOpenIntentTimer);
      this.nestedOpenIntentTimer = null;
    }
  }

  /**
   * Schedules the deferred pointer-driven close of the open submenu. Does
   * nothing when no submenu is open, and keeps the deadline already running:
   * the grace window is measured from the moment the pointer left the
   * submenu's own area, not from the last row it wandered onto.
   */
  private scheduleNestedClose(): void {
    if (this.nestedPopover === undefined || this.nestedPopover === null || this.holds > 0) {
      return;
    }

    // A click-only list closes on a pick, a click outside it, or a key, never on pointer moves.
    if (isClickOnly(this.nestedPopoverTriggerItem)) {
      return;
    }

    if (this.nestedCloseIntentTimer !== null) {
      return;
    }

    this.nestedCloseIntentTimer = window.setTimeout(() => {
      this.nestedCloseIntentTimer = null;

      // Pointer intent must never evict a submenu the keyboard is inside:
      // typing into its search field or stepping through its items is an
      // active interaction that the pointer position says nothing about.
      // Focus alone is not that signal — opening a submenu focuses it by
      // itself — so the user must also have used the keyboard in it.
      if (this.nestedKeyboard?.isEngaged === true && this.isNestedPopoverFocused()) {
        return;
      }

      this.destroyNestedPopoverIfExists(false);
    }, this.nestedCloseDelay);
  }

  /**
   * Whether the keyboard focus currently sits inside the open submenu.
   */
  private isNestedPopoverFocused(): boolean {
    const active = document.activeElement;

    if (active === null || this.nestedPopover === undefined || this.nestedPopover === null) {
      return false;
    }

    return this.nestedPopover.hasNode(active);
  }

  /**
   * Cancels a pending pointer close-intent, if any.
   */
  private cancelNestedCloseIntent(): void {
    if (this.nestedCloseIntentTimer !== null) {
      window.clearTimeout(this.nestedCloseIntentTimer);
      this.nestedCloseIntentTimer = null;
    }
  }

  /**
   * Opens the nested submenu for a pointer-hovered item once its open-intent
   * delay has elapsed, tearing down any submenu currently open for a different
   * item first.
   * @param item - trigger-with-children item to open a submenu for
   */
  private openNestedForHoveredItem(item: PopoverItem): void {
    // No-op when no submenu is open; tears down a submenu open for another item.
    this.destroyNestedPopoverIfExists(false);

    this.nestedPopoverTriggerItem = item;
    this.nestedOpenedByHover = true;
    // The hover is the gesture that opened it: open hooks must see pointer modality.
    recordPointerGesture();
    this.showNestedPopoverForItem(item);
    // Hover never counts as keyboard use, whatever the last modality was.
    this.trackNestedKeyboard(false);
  }

  /**
   * Retrieves popover item that is the target of the specified event.
   * Overridden to include promoted items from recursive search.
   * @param event - event to retrieve popover item from
   */
  protected override getTargetItem(event: Event): PopoverItemDefault | PopoverItemHtml | undefined {
    const allItems = this.promotedItemCache !== null
      ? [...this.items, ...this.promotedItemCache.items]
      : this.items;

    return allItems
      .filter((item): item is PopoverItemDefault | PopoverItemHtml =>
        item instanceof PopoverItemDefault || item instanceof PopoverItemHtml
      )
      .find(item => {
        const itemEl = item.getElement();

        if (itemEl === null) {
          return false;
        }

        return event.composedPath().includes(itemEl);
      });
  }

  /**
   * Sets CSS variable with position of item near which nested popover should be displayed.
   * Is used for correct positioning of the nested popover
   * @param nestedPopoverEl - nested popover element
   * @param item – item near which nested popover should be displayed
   */
  protected setTriggerItemPosition(nestedPopoverEl: HTMLElement, item: PopoverItem): void {
    const itemEl = item.getElement();
    const itemOffsetTop = (itemEl ? itemEl.offsetTop : 0) - this.scrollTop;
    const topOffset = this.offsetTop + itemOffsetTop;

    const queriedPopoverEl = nestedPopoverEl.querySelector(`[${DATA_ATTR.popover}]`);
    const actualPopoverEl: HTMLElement = queriedPopoverEl instanceof HTMLElement ? queriedPopoverEl : nestedPopoverEl;

    actualPopoverEl.style.setProperty(CSSVariables.TriggerItemTop, topOffset + 'px');
  }

  /**
   * Destroys existing nested popover
   * @param restoreFocus - whether to restore keyboard focus to the trigger item after closing.
   * Should be true for keyboard-driven closes (e.g. ArrowLeft/Escape), false for mouse-driven closes
   * to avoid leaving a stale focus highlight on the trigger item.
   */
  protected destroyNestedPopoverIfExists(restoreFocus = true): void {
    // A grace period counting down for the submenu being torn down here must
    // not outlive it and close whatever opens next.
    this.cancelNestedCloseIntent();

    if (this.nestedPopover === undefined || this.nestedPopover === null) {
      return;
    }

    const triggerItemElement = this.nestedPopoverTriggerItem?.getElement();
    const elementToRemove = this.nestedPopover.getElement();

    this.nestedBelowResizeObserver?.disconnect();
    this.nestedBelowResizeObserver = null;

    this.nestedPositionTracker?.detach();
    this.nestedPositionTracker = null;

    this.nestedKeyboard?.destroy();
    this.nestedKeyboard = null;

    this.nestedCover?.remove();
    this.nestedCover = null;

    this.nestedPopover.off(PopoverEvent.ClosedOnActivate, this.closeOnNestedActivate);
    this.nestedPopover.hide();
    this.nestedPopover.destroy();
    // A fading submenu removes itself once its close motion ends.
    if (!this.nestedPopover.isClosing) {
      elementToRemove.remove();
    }
    this.nestedPopover = null;
    this.flipper?.activate(this.flippableElements);

    if (restoreFocus) {
      // Focus the trigger item synchronously to ensure keyboard events work immediately
      this.focusAfterNestedPopoverClose(triggerItemElement);
    }

    this.nestedPopoverTriggerItem?.onChildrenClose();
    // Reset trigger item so clicking the same item again will open the nested popover
    this.nestedPopoverTriggerItem = null;
    this.nestedOpenedByHover = false;
  }

  /**
   * Focuses the appropriate item after nested popover closes.
   * Focuses the item that opened the nested popover, or falls back to first item.
   * @param triggerItemElement - element that triggered the nested popover
   */
  private focusAfterNestedPopoverClose(triggerItemElement: HTMLElement | null | undefined): void {
    if (!triggerItemElement || !this.flipper) {
      this.flipper?.focusFirst();

      return;
    }

    const triggerIndex = this.flippableElements.indexOf(triggerItemElement);

    if (triggerIndex !== -1) {
      // Don't skip next Tab - user expects Tab to move to next item after closing nested popover
      this.flipper.focusItem(triggerIndex, { skipNextTab: false });

      return;
    }

    this.flipper.focusFirst();
  }

  /**
   * Creates and displays nested popover for specified item.
   * Is used only on desktop
   * @param item - item to display nested popover by
   */
  protected showNestedPopoverForItem(item: PopoverItem): PopoverDesktop {
    const handleContentEditable = this.flipper?.getHandleContentEditableTargets();

    this.nestedPopover = new PopoverDesktop({
      searchable: item.isChildrenSearchable,
      items: item.children.filter((child) => !('searchOnly' in child && child.searchOnly === true)),
      nestingLevel: this.nestingLevel + 1,
      flippable: item.isChildrenFlippable,
      messages: item.childrenSearchPlaceholder === undefined ? this.messages : { ...this.messages, search: item.childrenSearchPlaceholder },
      onNavigateBack: this.arrowLeftClosesSubmenu ? this.destroyNestedPopoverIfExists.bind(this) : undefined,
      width: item.childrenWidth,
      minWidth: item.childrenMinWidth,
      class: item.childrenClass,
      handleContentEditableNavigation: handleContentEditable,
      autoFocusFirstItem: this.params.autoFocusFirstItem,
      // A menu that fades out fades its submenus out too.
      ...(this.params.animateClose === true ? { animateClose: true } : {}),
    });

    if (item.childrenColumns !== undefined) {
      this.nestedPopover.setColumns(item.childrenColumns);
    }

    this.nestedPopover.arrowLeftClosesSubmenu = this.arrowLeftClosesSubmenu;
    this.nestedPopover.nestedOpenDelay = this.nestedOpenDelay;
    this.nestedPopover.nestedCloseDelay = this.nestedCloseDelay;
    item.onChildrenOpen();

    /**
     * Close nested popover when item with 'closeOnActivate' property set was clicked
     * parent popover should also be closed
     */
    this.nestedPopover.on(PopoverEvent.ClosedOnActivate, this.closeOnNestedActivate);

    const nestedPopoverEl = this.nestedPopover.getMountElement();

    this.nodes.popover.appendChild(nestedPopoverEl);

    // Submenus always paint above host content, even when this popover is
    // not in the Top Layer (the inline toolbar mounts in its own wrapper).
    // Branch on the return value: promote() tags the element even when the
    // Popover API is missing, and then the old parent-relative layout applies.
    this.nestedInTopLayer = promoteToTopLayer(nestedPopoverEl);

    if (this.nestedInTopLayer) {
      // The top-layer reset sets inset:auto; pin the mount to the viewport
      // origin so the container's coordinates are viewport coordinates.
      nestedPopoverEl.style.top = '0';
      nestedPopoverEl.style.left = '0';
    } else {
      removeFromTopLayer(nestedPopoverEl);
    }

    this.setTriggerItemPosition(nestedPopoverEl, item);

    // Apply nested popover positioning (horizontal offset resolved to explicit
    // pixels; the former nesting-level CSS-var calc has been removed).
    this.applyNestedPopoverPositioning(nestedPopoverEl, item);

    /**
     * Refresh trigger item's active state after any click inside the nested popover.
     * This handles the case where a child action (e.g. color swatch click) changes
     * the trigger tool's active state but the parent popover is not aware of it.
     */
    this.listeners.on(nestedPopoverEl, 'click', () => {
      if (this.nestedPopoverTriggerItem !== null) {
        this.refreshItemActiveState(this.nestedPopoverTriggerItem);
      }
    });

    // Reaching the submenu abandons any pending open-intent for a sibling
    // clipped on the diagonal path in, and calls off the close the pointer
    // started when it left the trigger row.
    this.listeners.on(nestedPopoverEl, 'pointerenter', () => {
      this.cancelNestedOpenIntent();
      this.cancelNestedCloseIntent();
    });

    // The parent's own mouseleave ignores a move INTO the submenu, so a pointer
    // that exits the page THROUGH the submenu must start the close here, or the
    // submenu and its lit trigger row stay forever. A move back into the parent
    // menu is left to its hover handling.
    this.listeners.on(nestedPopoverEl, 'pointerleave', (event: Event) => {
      const to = event instanceof MouseEvent ? event.relatedTarget : null;

      if (to instanceof Node && (this.nodes.popoverContainer.contains(to) || nestedPopoverEl.contains(to))) {
        return;
      }

      this.cancelNestedOpenIntent();
      this.scheduleNestedClose();
      this.previouslyHoveredItem = null;
    });

    this.nestedPopover.show();

    if (item.childrenClickOnly) {
      this.coverWhileNestedOpen();
    }

    // A top-layer submenu is fixed to the viewport while its trigger scrolls
    // with the page, so follow the trigger on scroll and resize. The trigger
    // row is the anchor: a submenu opened while this menu still scales in is
    // placed off the scaled row, so it must follow until the menu stops.
    if (this.nestedInTopLayer) {
      this.nestedPositionTracker = createPositionTracker(nestedPopoverEl, () => {
        if (this.nestedPopover !== null && this.nestedPopover !== undefined) {
          this.applyNestedPopoverPositioning(nestedPopoverEl, item);
        }
      }, item.getElement() ?? undefined);
      this.nestedPositionTracker.attach();
    }

    // A below-placement popover keeps its content-driven width while open, so
    // observe it and re-clamp its position as the content grows or shrinks.
    // The observer's initial fire also settles any drift between the pre-show
    // clone measurement and the real rendered size.
    if (item.childrenPlacement !== 'beside' && typeof ResizeObserver !== 'undefined') {
      const nestedContainerEl = nestedPopoverEl.querySelector(`[${DATA_ATTR.popoverContainer}]`);

      if (nestedContainerEl instanceof HTMLElement) {
        this.nestedBelowResizeObserver = new ResizeObserver(() => {
          // Reposition on the next frame, not inside the observer callback:
          // the callback's own style writes shift layout in the same frame,
          // which makes Firefox drop the follow-up notification as an
          // undelivered resize-observer loop — leaving the card clamped
          // against a stale mid-growth width.
          requestAnimationFrame(() => {
            if (this.nestedPopover === null || this.nestedPopover === undefined) {
              return;
            }

            this.applyNestedPopoverPositioning(nestedPopoverEl, item);
          });
        });
        this.nestedBelowResizeObserver.observe(nestedContainerEl);
      }
    }

    this.flipper?.deactivate();

    return this.nestedPopover;
  }

  /**
   * Lays a transparent layer over this menu's items while a click-only list is
   * open: the rows get no hover, and a click on the layer closes the list.
   * The list mounts outside the container, so the layer never covers it.
   */
  private coverWhileNestedOpen(): void {
    const cover = document.createElement('div');

    cover.setAttribute(DATA_ATTR.popoverCover, '');
    cover.style.position = 'absolute';
    cover.style.inset = '0';
    cover.style.zIndex = '1';
    cover.addEventListener('click', () => this.destroyNestedPopoverIfExists(false));
    this.nodes.popoverContainer.appendChild(cover);
    this.nestedCover = cover;
  }

  /**
   * A click in this menu outside the open dropdown's row closes the dropdown.
   * The list itself mounts outside the container, so its clicks never land here.
   * @param event - click inside the container
   */
  private closeDropdownOnClickAway(event: Event): void {
    const trigger = this.nestedPopoverTriggerItem;

    if (!isClickOnly(trigger)) {
      return;
    }
    const row = trigger.getElement();

    if (row !== null && event.composedPath().includes(row)) {
      return;
    }
    this.destroyNestedPopoverIfExists(false);
  }

  /**
   * The box a dropdown list opens on: Notion's select button around the
   * item's value, 8px past it on each side and 4px past the 28px row
   * (its 36px button, notion-spec-2 §11).
   * @param item - the row whose value opens the list
   */
  private dropdownButtonRect(item: PopoverItem): { left: number; right: number; top: number; bottom: number } | undefined {
    const row = item.getElement();
    const drawn = item.childrenFromButton
      ? row?.querySelector(`[${DATA_ATTR.popoverItemDropdownButton}]`)?.getBoundingClientRect()
      : undefined;

    // Notion's list starts 3px outside its button (R112: 875 vs 878). The value may carry padding the button already holds.
    if (drawn !== undefined && drawn.width > 0) {
      return { left: drawn.left - 3, right: drawn.right + 3, top: drawn.top, bottom: drawn.bottom };
    }
    const valueEl = row?.querySelector(`[${DATA_ATTR.popoverItemValue}]`);
    const chevron = row?.querySelector(`[${DATA_ATTR.popoverItemIconChevronRight}]`)?.getBoundingClientRect();
    const rowRect = row?.getBoundingClientRect();

    if (valueEl === null || valueEl === undefined || rowRect === undefined) {
      return undefined;
    }
    // The button wraps the value's content, not its padding.
    const box = valueEl.getBoundingClientRect();
    const style = window.getComputedStyle(valueEl);
    const value = {
      left: box.left + (parseFloat(style.paddingLeft) || 0),
      right: box.right - (parseFloat(style.paddingRight) || 0),
    };
    const end = chevron !== undefined && chevron.width > 0 ? chevron : value;

    return {
      left: Math.min(value.left, end.left) - 8,
      right: Math.max(value.right, end.right) + 8,
      top: rowRect.top - 4,
      bottom: rowRect.bottom + 4,
    };
  }

  /**
   * Applies positioning styles to nested popover container.
   * This replaces CSS selectors like [data-blok-nested] [data-blok-popover-container]
   * @param nestedPopoverEl - the nested popover element (mount element)
   * @param triggerItem - popover item whose children are rendered as the nested popover
   */
  private applyNestedPopoverPositioning(nestedPopoverEl: HTMLElement, triggerItem: PopoverItem): void {
    const nestedContainerEl = nestedPopoverEl.querySelector(`[${DATA_ATTR.popoverContainer}]`);
    if (!(nestedContainerEl instanceof HTMLElement)) {
      return;
    }
    const nestedContainer = nestedContainerEl;

    const queriedPopoverEl = nestedPopoverEl.querySelector(`[${DATA_ATTR.popover}]`);
    const actualPopoverEl: HTMLElement = queriedPopoverEl instanceof HTMLElement ? queriedPopoverEl : nestedPopoverEl;

    // Apply position: absolute for nested container
    nestedContainer.style.position = 'absolute';

    // The nested container stays positioned relative to its parent popover
    // root (its offset parent), so viewport coordinates are converted into
    // that local coordinate space.
    const parentRect = this.nodes.popoverContainer.getBoundingClientRect();
    const isRtl = getElementDirection(this.nodes.popover) === 'rtl';
    // Coordinates are relative to the container's containing block: the
    // pinned top-layer mount (the viewport origin), or else the parent root.
    const parentRootRect = this.nestedInTopLayer
      ? nestedPopoverEl.getBoundingClientRect()
      : this.nodes.popover.getBoundingClientRect();

    // Items may opt out of the beside-placement and open under the parent
    // popover instead (the inline toolbar's submenus). The card sits under the
    // parent but lines up with its trigger item, flipping above only when the
    // viewport leaves no room below.
    if (triggerItem.childrenPlacement !== 'beside') {
      // A card with no width of its own must not stay frozen at the show()-time
      // --width: the container follows its content live, and the resize
      // observer attached in showNestedPopover re-runs this placement whenever
      // the content grows or shrinks.
      nestedContainer.style.width = triggerItem.childrenWidth ?? 'max-content';
      nestedContainer.style.minWidth = triggerItem.childrenMinWidth ?? '0';

      // Prefer live layout sizes once the popover is rendered; the initial
      // pre-show call falls back to the detached-clone measurement
      // (offsetWidth is 0 until the top-layer popover is shown).
      const nestedWidth = nestedContainer.offsetWidth > 0
        ? nestedContainer.offsetWidth
        : this.nestedPopover?.size.width ?? 0;
      const nestedHeight = nestedContainer.offsetHeight > 0
        ? nestedContainer.offsetHeight
        : this.nestedPopover?.size.height ?? 0;

      // In RTL the card's right edge lines up with the trigger's right edge.
      // A dropdown opens on the item's value instead, flush with it.
      const button = triggerItem.childrenPlacement === 'dropdown' ? this.dropdownButtonRect(triggerItem) : undefined;
      // 'under' drops from the row itself, its end edge on the row's (notion-spec-2 §16.1).
      const under = triggerItem.childrenPlacement === 'under' ? triggerItem.getElement()?.getBoundingClientRect() : undefined;
      // 'over' drops from the item too, start edges together, and covers the parent under it.
      const over = triggerItem.childrenPlacement === 'over' ? triggerItem.getElement()?.getBoundingClientRect() : undefined;
      const flush = button ?? under ?? over;
      const anchor = flush ?? triggerItem.getElement()?.getBoundingClientRect();
      const leftAligned = anchor?.left ?? parentRect.left;
      const rightAligned = (anchor?.right ?? parentRect.right) - nestedWidth;
      // In RTL the edges swap: 'under' then lines up left edges, the others right edges.
      const anchorLeft = isRtl === (under === undefined) ? rightAligned : leftAligned;
      // notion-spec-2 §16.1, §17.3: an 'under' list keeps 12px off the window's edges, so it flips with 11.6 left.
      const margin = under === undefined ? NESTED_POPOVER_VIEWPORT_MARGIN : UNDER_VIEWPORT_MARGIN;
      const { left, top, side } = resolveNestedPopoverBelowPlacement({
        parentRect: { left: anchorLeft, top: flush?.top ?? parentRect.top, bottom: flush?.bottom ?? parentRect.bottom },
        nestedWidth,
        nestedHeight,
        viewportWidth: window.innerWidth,
        viewportHeight: visibleArea().bottom,
        gap: flush === undefined || over !== undefined ? undefined : 0,
        margin,
      });

      // A left below anchorLeft means the right-viewport clamp engaged.
      // Express that clamp as a CSS right-pin instead of a measured left: the
      // browser then keeps the card's right edge exactly on the margin while
      // the content-driven width keeps changing, so a transiently stale width
      // measurement (Firefox settles intrinsic sizes across frames) can never
      // strand the card past the viewport edge.
      if (left < anchorLeft) {
        nestedContainer.style.left = 'auto';
        nestedContainer.style.right = `${parentRootRect.right - (window.innerWidth - margin)}px`;
      } else {
        nestedContainer.style.right = 'auto';
        nestedContainer.style.left = `${left - parentRootRect.left}px`;
      }
      nestedContainer.style.top = `${top - parentRootRect.top}px`;

      actualPopoverEl.setAttribute('data-side', side);
      actualPopoverEl.setAttribute('data-align', 'start');

      return;
    }

    // Overlap (px) the nested submenu is allowed to share with the parent's
    // trailing edge — matches the `--nested-popover-overlap` CSS variable
    // (0.25rem = 4px).
    const overlap = 4;

    // Submenus open toward the inline end of their parent (right, or left in
    // RTL), overlapping its edge by `overlap` px. The side depends only on
    // fit, never on the parent's own side: when the end side has no room the
    // submenu flips to the start side. Flipped from a "…", it covers the parent
    // and ends `flipGap` px before the "…" (research/30 X1: Notion's template
    // submenu ends 12px before the "…" it opened from). Any other row's submenu
    // sits outside the parent's start edge, 4px over it, as Notion's chevron
    // submenus do (notion-spec-2 §17.8). Fitting on neither
    // side, it stays on the end side and slides back inside the viewport;
    // one wider than the viewport keeps its left margin.
    const flipGap = 12;
    const nestedWidth = nestedContainer.offsetWidth > 0
      ? nestedContainer.offsetWidth
      : this.nestedPopover?.size.width ?? 0;
    // A row with a "…" (children.moreButton) anchors on it instead of a chevron.
    const anchorEl = triggerItem.getElement()
      ?.querySelector(`[${DATA_ATTR.popoverItemMore}], [${DATA_ATTR.popoverItemIconChevronRight}]`);
    const chevron = anchorEl?.getBoundingClientRect();
    const chevronRect = chevron !== undefined && chevron.width > 0 ? chevron : undefined;
    // research/35 §1.8: a "…" submenu's top is level with the "…", not centred on the row.
    const moreTop = chevronRect !== undefined && anchorEl?.hasAttribute(DATA_ATTR.popoverItemMore) === true
      ? chevronRect.top
      : undefined;
    const rightSideLeft = parentRect.right - overlap;
    const leftSideLeft = parentRect.left + overlap - nestedWidth;
    const fits = (left: number): boolean => left >= NESTED_POPOVER_VIEWPORT_MARGIN
      && left + nestedWidth <= window.innerWidth - NESTED_POPOVER_VIEWPORT_MARGIN;
    // research/35 §1.8: on the end side a "…" submenu starts 4px past the menu's edge instead.
    const endShift = moreTop === undefined ? 0 : 2 * overlap;
    const endLeft = isRtl ? leftSideLeft - endShift : rightSideLeft + endShift;
    const coveringLeft = isRtl
      ? (chevronRect?.right ?? 0) + flipGap
      : (chevronRect?.left ?? 0) - flipGap - nestedWidth;
    const outsideLeft = isRtl ? rightSideLeft : leftSideLeft;
    const startLeft = moreTop === undefined ? outsideLeft : coveringLeft;
    const flips = nestedWidth > 0 && !fits(endLeft) && fits(startLeft);
    const viewportLeft = flips ? startLeft : endLeft;
    const rightLimit = window.innerWidth - NESTED_POPOVER_VIEWPORT_MARGIN - nestedWidth;
    const clampedLeft = nestedWidth > 0
      ? Math.max(NESTED_POPOVER_VIEWPORT_MARGIN, Math.min(viewportLeft, rightLimit))
      : viewportLeft;

    nestedContainer.style.left = `${clampedLeft - parentRootRect.left}px`;

    // Stamp the resolved side/align so CSS/animation can key off it, mirroring
    // the root popover's data-side/data-align contract.
    actualPopoverEl.setAttribute('data-side', isRtl !== flips ? 'left' : 'right');
    actualPopoverEl.setAttribute('data-align', 'center');

    // Center nested popover vertically on the trigger item (or put it on the item's top), then clamp
    // so the submenu never overflows the viewport top or bottom.
    const triggerItemEl = triggerItem.getElement();
    const triggerItemRect = triggerItemEl?.getBoundingClientRect();
    // The mounted box wins over `size`: its clone sits outside this menu's styles, so its rows can be taller.
    const nestedHeight = nestedContainer.offsetHeight > 0 ? nestedContainer.offsetHeight : this.nestedPopover?.size.height ?? 0;

    if (triggerItemRect && nestedHeight > 0) {
      const triggerCenterY = triggerItemRect.top + triggerItemRect.height / 2;
      const rowTop = triggerItem.childrenAlign === 'start' ? triggerItemRect.top : triggerCenterY - nestedHeight / 2;
      const desiredTop = moreTop ?? rowTop;
      const { top: clampedTop } = clampNestedPopoverTop({
        desiredTop,
        nestedHeight,
        viewportHeight: visibleArea().bottom,
      });

      nestedContainer.style.top = `${clampedTop - parentRootRect.top}px`;
    } else if (this.nestedInTopLayer && triggerItemRect) {
      // The CSS fallback below is parent-relative; a top-layer mount is not.
      nestedContainer.style.top = `${(moreTop ?? triggerItemRect.top) - parentRootRect.top}px`;
    } else {
      nestedContainer.style.top = 'calc(var(--trigger-item-top) - var(--popover-height) / 2 + var(--item-height) / 2)';
    }
  }


  /** The width the last size clone measured. Rows do not change it for a fixed-width menu. */
  private measuredWidth: number | undefined;

  /**
   * Opt-in: while filtering, read the height from the live card instead of
   * the size clone. Only for a menu checked to match the clone (the toolbox).
   */
  public readsLiveSizeWhileFiltering = false;

  /**
   * Helps to calculate size of popover that is only resolved when popover is displayed on screen.
   * Renders invisible clone of popover to get actual values.
   */
  public get size(): { height: number; width: number } {
    if (this._size) {
      return this._size;
    }

    const size = {
      height: 0,
      width: 0,
    };

    if (this.nodes.popover === null) {
      return size;
    }

    const popoverClone = this.nodes.popover.cloneNode(true) as HTMLElement;

    popoverClone.style.visibility = 'hidden';
    popoverClone.style.position = 'absolute';
    popoverClone.style.top = '-1000px';

    // The native `popover` attribute makes the element `display:none` until
    // `showPopover()` is called. Strip it from the measurement clone (via the
    // centralized helper) so the container has a rendered box and
    // offsetHeight/offsetWidth are real.
    stripPopoverAttribute(popoverClone);

    popoverClone.setAttribute(DATA_ATTR.popoverOpened, 'true');
    popoverClone.querySelector(`[${DATA_ATTR.nested}]`)?.remove();

    // A shown thumb adds a gutter to the list (slash-search.css). Placement
    // re-measures while it shows, but --width is set without it, so the
    // gutter would push an end-aligned popover off its edge.
    popoverClone.querySelectorAll(`[${DATA_ATTR.popoverScrollbar}]`).forEach((thumb) => {
      thumb.setAttribute('hidden', '');
    });

    const container = popoverClone.querySelector(`[${DATA_ATTR.popoverContainer}]`) as HTMLElement;

    container.className = twMerge(container.className, popoverCss.popoverContainerOpened);
    // The limit of the present place is not the card's size.
    container.style.maxHeight = '';

    // The clone's host is 0px wide, so an auto container would shrink to its
    // min-content width. A tiled item grid collapses there, and the measured
    // width ends up narrower than the longest row.
    // Placement reads this size, so it must include the minWidth floor that
    // show() applies to --width.
    if (this.params.width === undefined || this.params.width === 'auto') {
      popoverClone.style.setProperty('--width', 'max-content');
      container.style.minWidth = this.params.minWidth ?? '';
    }

    // A submenu is styled through its parent menu (the block menu pads its
    // submenus). Measured alone in the body it loses those rules and --width
    // comes out short by the missing padding.
    const cloneHost = this.nodes.popover.hasAttribute(DATA_ATTR.nested)
      ? this.nodes.popover.parentElement ?? document.body
      : document.body;

    cloneHost.appendChild(popoverClone);

    size.height = container.offsetHeight;
    // offsetWidth rounds to the nearest pixel. Rounding down locks --width a
    // fraction short of the widest row, and its label gets cut off.
    size.width = Math.ceil(container.getBoundingClientRect().width);
    popoverClone.remove();

    this._size = size;
    this.measuredWidth = size.width;

    return size;
  }

  /**
   * Measures the size ahead of the first open, so that open skips the clone
   * and its style pass. Writes the direction first, as show() does, because
   * the clone copies it.
   */
  public prewarmSize(): void {
    this.prewarmed = true;

    if (this.destroyed || this._size !== undefined || this.isShown || !this.hasRootAnchor()) {
      return;
    }

    this.syncDirection(undefined, true);
    this._size = this.size;
  }

  /** True from premountClosed() until the first open. */
  private premounted = false;

  /** The list's tabindex before premountClosed() took it away. */
  private premountedTabIndex: string | null = null;

  /**
   * Puts the closed menu in the body ahead of the first open, as a close
   * leaves it, and styles it now. The first open then restyles only what
   * opening changes, like every later open. Call after {@link prewarmSize}.
   */
  public premountClosed(): void {
    const popover = this.nodes.popover;

    if (this.destroyed || this.isShown || this.isClosing || popover.isConnected || !this.hasRootAnchor()) {
      return;
    }

    // The values show() writes and a close keeps: a change in an inherited
    // value at open would restyle every row again.
    popover.style.position = this.params.position === undefined && isFixedToViewport(this.trigger) ? 'fixed' : 'absolute';
    popover.style.setProperty(CSSVariables.PopoverTop, '0px');
    popover.style.setProperty(CSSVariables.PopoverLeft, '0px');
    popover.style.setProperty(CSSVariables.PopoverHeight, this.size.height + 'px');
    // The usual side. data-side keys rules on every svg in the menu.
    this.applyResolvedSide(false, false);
    popover.setAttribute('data-state', 'closed');
    // Kept out of the accessibility tree until it first opens, as before.
    popover.setAttribute('aria-hidden', 'true');

    // aria-hidden does not stop Tab, and the list may be a tab stop.
    this.premountedTabIndex = this.nodes.items.getAttribute('tabindex');
    this.nodes.items.setAttribute('tabindex', '-1');
    this.premounted = true;
    document.body.appendChild(popover);
    // Style it here, at idle, not at the first keydown.
    popover.getBoundingClientRect();
  }

  /** Whether anything in `root` runs or holds a CSS animation or transition. */
  private static isAnimating(root: HTMLElement): boolean {
    return typeof root.getAnimations === 'function' && root.getAnimations({ subtree: true }).length > 0;
  }

  /**
   * Set by {@link show} for a menu it keeps out of order. A re-inserted menu
   * has no old style, so entering the top layer starts no transition. A kept
   * one would run the popover's `overlay` transition, so it enters with
   * transitions off.
   */
  private promotesWithoutTransition = false;

  protected override promote(mountTarget: HTMLElement): void {
    if (!this.promotesWithoutTransition) {
      super.promote(mountTarget);

      return;
    }
    this.promotesWithoutTransition = false;

    mountTarget.style.setProperty('transition-property', 'none');
    super.promote(mountTarget);
    // The style read settles the top-layer style while transitions are off.
    getComputedStyle(mountTarget).getPropertyValue('overlay');
    mountTarget.style.removeProperty('transition-property');
  }

  /**
   * Whether any element in `root` is scrolled away from its start.
   * @param root - the menu's mount element
   */
  private static isScrolled(root: HTMLElement): boolean {
    return [root, ...root.querySelectorAll('*')].some(element => element.scrollTop !== 0 || element.scrollLeft !== 0);
  }

  /**
   * Whether the card renders at another size, or in another viewport, than
   * when placement last measured. The observer's first report after show()
   * matches and skips the re-measure, which restyles the whole menu.
   */
  private cardSizeChanged(): boolean {
    const card = this.nodes.popoverContainer;
    const before = this.cardSize;
    const now = {
      width: card.offsetWidth,
      height: card.offsetHeight,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
    };

    this.cardSize = now;

    return before === null
      || before.height !== now.height
      || before.viewport !== now.viewport
      || (before.width !== null && before.width !== now.width);
  }

  /**
   * Invalidates the cached popover size so the next access to `size` re-measures.
   */
  public invalidateSizeCache(): void {
    this._size = undefined;
  }

  protected override onTabsChange(): void {
    if (this.isSearching) {
      return;
    }

    super.onTabsChange();
    this.invalidateSizeCache();
    this.reposition();

    if (this.flipper?.isActivated) {
      this.flipper.deactivate();
      this.flipper.activate(this.flippableElements);
    }
  }

  /**
   * Returns list of elements available for keyboard navigation.
   */
  protected get flippableElements(): HTMLElement[] {
    const result = this.items.flatMap(item => {
      return this.getFlippableElementsForItem(item);
    }).filter((item): item is HTMLElement => item !== undefined && item !== null);

    return this.footerAction === null ? result : [...result, this.footerAction];
  }

  /**
   * Gets flippable elements for a single item.
   * @param item - popover item to get elements from
   * @returns array of HTML elements for keyboard navigation
   */
  private getFlippableElementsForItem(item: PopoverItem): HTMLElement[] {
    if (item.getElement()?.hasAttribute(DATA_ATTR.hidden)) {
      return [];
    }

    if (item instanceof PopoverItemHtml) {
      // The wrapper is role="presentation" and non-focusable: only the inner
      // interactive controls are focus stops. A decorative item (section header,
      // metadata footer) contributes none — falling back to the wrapper would
      // put a role="presentation" element under aria-activedescendant and steal
      // index 0 from the first real option.
      return item.getControls().filter(control => {
        return !control.hasAttribute(DATA_ATTR.hidden)
          && (!control.matches('[role="tab"][data-blok-popover-tab]') || control.getAttribute('aria-selected') === 'true');
      });
    }

    if (!(item instanceof PopoverItemDefault)) {
      return [];
    }

    if (item.isDisabled) {
      return [];
    }

    const element = item.getElement();

    return element ? [ element ] : [];
  }

  /**
   * Called on flipper navigation
   */
  private onFlip = (): void => {
    const focusedItem = this.itemsDefault.find(item => item.isFocused);

    this.nodes.popover.setAttribute(DATA_ATTR.keyboardNavigated, '');

    focusedItem?.onFocus();
    this.reportCurrentItem(focusedItem ?? null, 'keyboard');
  };

  /**
   * Builds cache of PopoverItemDefault instances from nested children.
   * Recursively walks the item tree to arbitrary depth.
   * Each cached item is mapped to its parent chain for group labeling.
   */
  private buildPromotedItemCache(): { items: PopoverItemDefault[]; parentChains: Map<PopoverItemDefault, string[]> } {
    const cache = {
      items: [] as PopoverItemDefault[],
      parentChains: new Map<PopoverItemDefault, string[]>(),
    };

    this.collectPromotedChildren(this.items, [], cache);

    return cache;
  }

  /**
   * Recursively collects default child items from items that have children.
   * @param items - items to inspect for children
   * @param parentChain - ancestor label chain accumulated so far
   * @param cache - mutable cache to populate
   */
  private collectPromotedChildren(
    items: PopoverItem[],
    parentChain: string[],
    cache: { items: PopoverItemDefault[]; parentChains: Map<PopoverItemDefault, string[]> }
  ): void {
    for (const item of items) {
      if (!(item instanceof PopoverItemDefault) || !item.hasChildren) {
        continue;
      }

      const label = item.title ?? item.name ?? '';
      const newChain = [...parentChain, label];

      this.collectDefaultChildren(item.children, newChain, cache);
    }
  }

  /**
   * Constructs PopoverItemDefault instances from raw params and adds them to the cache.
   * @param childParams - raw child item params from a parent item
   * @param parentChain - ancestor label chain for this group
   * @param cache - mutable cache to populate
   */
  private collectDefaultChildren(
    childParams: PopoverItemParams[],
    parentChain: string[],
    cache: { items: PopoverItemDefault[]; parentChains: Map<PopoverItemDefault, string[]> }
  ): void {
    for (const childParam of childParams) {
      if (childParam.type !== undefined && childParam.type !== PopoverItemType.Default) {
        continue;
      }

      const childInstance = new PopoverItemDefault(childParam, {
        menuItemRole: this.params.listbox === true ? 'option' : 'menuitem',
      });

      if (childInstance.name !== undefined && this.isNamePermanentlyHidden(childInstance.name)) {
        childInstance.destroy();
        continue;
      }

      cache.items.push(childInstance);
      cache.parentChains.set(childInstance, parentChain);

      if (childInstance.hasChildren) {
        this.collectPromotedChildren([childInstance], parentChain, cache);
      }
    }
  }

  /**
   * Removes promoted items and group separators from DOM and destroys cached instances.
   * Idempotent — safe to call when cache is already null.
   */
  private cleanupPromotedItems(): void {
    for (const separator of this.promotedSeparators) {
      separator.remove();
    }
    this.promotedSeparators = [];

    if (this.topLevelSeparator !== null) {
      this.topLevelSeparator.remove();
      this.topLevelSeparator = null;
    }

    if (this.promotedItemCache !== null) {
      for (const item of this.promotedItemCache.items) {
        item.getElement()?.remove();
        item.destroy();
      }
      this.promotedItemCache = null;
    }
    this.markItemsAfterSeparators();
  }

  /**
   * Creates a group separator element for search results.
   * @param label - group label text
   * @param kind - which data attribute to tag the separator with (top-level vs promoted group)
   */
  private createGroupSeparator(label: string, kind: 'promoted' | 'topLevel' = 'promoted'): HTMLElement {
    const el = document.createElement('div');
    const attr = kind === 'topLevel' ? DATA_ATTR.topLevelGroupLabel : DATA_ATTR.promotedGroupLabel;

    el.setAttribute(attr, '');
    // A listbox may own only options and groups (axe: aria-required-children), as Toolbox#buildSectionHeaderItem notes.
    el.setAttribute('role', this.params.listbox === true ? 'presentation' : 'separator');
    // Same no-/50 contrast rule as Toolbox#buildSectionHeaderItem, whose visual
    // language this shares.
    el.className = 'pl-2 pr-3 pt-2.5 pb-2 text-xs font-medium text-text-soft cursor-default';
    el.textContent = label;

    return el;
  }

  /**
   * Appends DOM elements for a group of promoted items to the items container.
   * @param groupItems - promoted items with their scores
   */
  private appendPromotedGroupElements(groupItems: Array<{ item: PopoverItemDefault; score: number }>): void {
    for (const { item } of groupItems) {
      const el = item.getElement();

      if (el !== null) {
        el.setAttribute(DATA_ATTR.promotedItem, '');
        this.nodes.items?.appendChild(el);
      }
    }
  }

  /**
   * Filters out top-level items whose title duplicates a promoted item's title.
   * Prevents the same entry from appearing both at the top level and under a group
   * like "Turn into" during search.
   * @param topLevel - top-level items matching the search query
   * @param promoted - promoted items from nested children
   */
  private deduplicateAgainstPromoted(
    topLevel: PopoverItemDefault[],
    promoted: Array<{ item: PopoverItemDefault }>
  ): PopoverItemDefault[] {
    const promotedTitles = new Set<string>();

    for (const { item } of promoted) {
      if (item.title !== undefined) {
        promotedTitles.add(item.title.toLowerCase());
      }
    }

    return topLevel.filter(item => {
      // A state control and a same-title nested action can update different data.
      if (!(item instanceof PopoverItemDefault) || item.title === undefined || item.toggle !== undefined) {
        return true;
      }

      return !promotedTitles.has(item.title.toLowerCase());
    });
  }

  /**
   * Adds search to the popover
   */
  private addSearch(): void {
    // The combobox input needs a results container to point aria-controls at.
    // The listbox surfaces (e.g. Toolbox) supply a stable id via listboxId; for
    // menu surfaces (e.g. BlockSettings) generate one so the link still holds.
    if (this.nodes.items !== null && this.nodes.items.id === '') {
      this.nodes.items.id = generateId('blok-popover-items-');
    }

    this.search = new SearchInput({
      items: this.itemsDefault,
      placeholder: this.messages.search,
      label: this.messages.search,
      controlsId: this.nodes.items?.id,
    });

    // Wire the search input as the aria-activedescendant host so the flipper
    // mirrors the virtually-focused result onto it while the caret stays in the
    // field. The Toolbox drives its own contentEditable host instead (it has no
    // search field), so this only applies to search-field popovers.
    this.setActiveDescendantHost(this.search.getInput());

    this.search.on(SearchInputEvent.Search, (searchData: { query: string; items: SearchableItem[] }) => {
      const isEmptyQuery = searchData.query === '';

      if (isEmptyQuery) {
        this.cleanupPromotedItems();
        this.onSearch({
          query: searchData.query,
          topLevelItems: searchData.items,
          promotedItems: [],
        });

        return;
      }

      // Build cache on first non-empty search
      if (this.promotedItemCache === null) {
        this.promotedItemCache = this.buildPromotedItemCache();
      }

      // Score promoted items against the query
      const { parentChains } = this.promotedItemCache;
      const promotedScored = this.promotedItemCache.items
        .map(item => ({
          item,
          score: scoreSearchMatch(item, searchData.query),
          chain: parentChains.get(item) ?? [],
        }))
        .filter(({ score }) => score > 0)
        .sort((a, b) => b.score - a.score);

      this.onSearch({
        query: searchData.query,
        topLevelItems: searchData.items,
        promotedItems: promotedScored,
      });
    });

    this.mountSearchField(this.search.getElement());
  }

  /**
   * Puts a search field at the top of the popover, above the empty state and
   * outside the items list. For a caller that owns its own field and results.
   * @param field - the field's wrapper
   */
  public mountSearchField(field: HTMLElement): void {
    // The popover container no longer pads its top, so the search input owns its own
    // top gap from the container edge (mt). Its gap from the results below is supplied by
    // the items list's before-first-element padding (css.items pt), so no mb here —
    // otherwise the search-to-results gap would double.
    field.classList.add('mt-(--blok-space-1)');

    this.nodes.popoverContainer.insertBefore(field, this.nodes.popoverContainer.firstChild);
  }

  /**
   * A search with no match in a menu with a footer: the footer row is all that
   * is left in the card. The 4px above it stands in for the divider's margin.
   * @param isFooterOnly - true when nothing matched and there is a footer
   */
  private toggleFooterOnly(isFooterOnly: boolean): void {
    this.nodes.items.classList.toggle('hidden', isFooterOnly);
    this.footerDivider?.classList.toggle('hidden', isFooterOnly);
    this.footerDivider?.parentElement?.classList.toggle('pt-(--blok-space-1)', isFooterOnly);
  }

  /**
   * Shows or hides the "Nothing found" state for a caller that renders its own
   * results in an HTML item, and announces it.
   * @param isDisplayed - true when the caller's search found nothing
   */
  public setNothingFound(isDisplayed: boolean): void {
    this.toggleNothingFoundMessage(isDisplayed);
    this.nodes.resultsAnnouncer.textContent = isDisplayed ? this.messages.nothingFound ?? 'Nothing found' : '';
  }

  /**
   * Filters popover items by query string.
   * Used for inline slash search where typing happens in the block, not in a search input.
   * @param query - search query text
   */
  public override filterItems(query: string): void {
    if (query === '') {
      this.cleanupPromotedItems();
      this.onSearch({
        query,
        topLevelItems: this.itemsDefault,
        promotedItems: [],
      });

      return;
    }

    // Build cache on first non-empty search
    if (this.promotedItemCache === null) {
      this.promotedItemCache = this.buildPromotedItemCache();
    }

    // Score top-level items
    const topLevelScored = this.itemsDefault
      .map(item => ({ item, score: scoreSearchMatch(item, query), title: scoreTitleMatch(item, query) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score || b.title - a.title);

    // Score promoted items from cache
    const { parentChains: chains } = this.promotedItemCache;
    const promotedScored = this.promotedItemCache.items
      .map(item => ({
        item,
        score: scoreSearchMatch(item, query),
        chain: chains.get(item) ?? [],
      }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score);

    this.onSearch({
      query,
      topLevelItems: topLevelScored.map(({ item }) => item),
      promotedItems: promotedScored,
    });
  }

  /**
   * Handles search results from both filterItems and SearchInput.
   * Renders top-level matches and promoted children with group separators.
   */
  private onSearch = (data: {
    query: string;
    topLevelItems: PopoverItemDefault[] | SearchableItem[];
    promotedItems: Array<{ item: PopoverItemDefault; score: number; chain: string[] }>;
  }): void => {
    const isEmptyQuery = data.query === '';
    const changes = this.watchMenuChanges();
    // A closed menu (the toolbox clears its filter after hiding) has no hover
    // to guard, and show() measures its thumb again.
    const isOpen = this.nodes.popover.hasAttribute(DATA_ATTR.popoverOpened);

    // Filtering slides rows under a resting pointer; that hover is not the user's.
    if (isOpen) {
      this.armSuppressSyncHover();
    }
    this.isSearching = !isEmptyQuery;
    if (!isEmptyQuery && this.footerAction === null) {
      // The "Nothing found" drawing is styled by it; most searches never need it, so not on open.
      void loadSheet('media');
    }
    // An item hidden by name (a tool the container's childTools deny) stays
    // hidden, so it must not count as a match or "Nothing found" never shows.
    const allTopLevel = (data.topLevelItems as unknown as PopoverItemDefault[])
      .filter(item => item.name === undefined || !this.isNamePermanentlyHidden(item.name));

    if (this.nodes.contextLabel !== undefined) {
      if (isEmptyQuery) {
        this.nodes.contextLabel.removeAttribute(DATA_ATTR.hidden);
        this.nodes.contextLabel.classList.remove('hidden');
      } else {
        this.nodes.contextLabel.setAttribute(DATA_ATTR.hidden, 'true');
        this.nodes.contextLabel.classList.add('hidden');
      }
    }

    // Deduplicate: hide top-level items whose title matches a promoted item
    const matchingTopLevel = !isEmptyQuery && data.promotedItems.length > 0
      ? this.deduplicateAgainstPromoted(allTopLevel, data.promotedItems)
      : allTopLevel;

    const isNothingFound = matchingTopLevel.length === 0 && data.promotedItems.length === 0;

    this.announceResults(data.query, isNothingFound, matchingTopLevel.length + data.promotedItems.length);

    this.items
      .forEach((item) => {
        const isDefaultItem = item instanceof PopoverItemDefault;
        const isSeparatorOrHtml = item instanceof PopoverItemSeparator || item instanceof PopoverItemHtml;
        const isPermanentlyHidden = item.name !== undefined && this.isNamePermanentlyHidden(item.name);
        const isHidden = isDefaultItem
          ? !matchingTopLevel.includes(item) || isPermanentlyHidden || (isEmptyQuery && this.isItemHiddenByTab(item))
          : (isSeparatorOrHtml && (isNothingFound || !isEmptyQuery)) || isPermanentlyHidden;

        item.toggleHidden(isHidden);
        if (isDefaultItem) item.toggleSearchSuffix(!isEmptyQuery);
      });

    // Reorder top-level DOM elements to reflect ranking
    if (!isEmptyQuery && matchingTopLevel.length > 0) {
      this.reorderItemsByRank(matchingTopLevel);
    } else if (isEmptyQuery && this.originalItemOrder !== undefined) {
      this.restoreOriginalItemOrder();
    }

    // Detach previous promoted elements from DOM (don't destroy cache)
    for (const separator of this.promotedSeparators) {
      separator.remove();
    }
    this.promotedSeparators = [];

    if (this.topLevelSeparator !== null) {
      this.topLevelSeparator.remove();
      this.topLevelSeparator = null;
    }

    if (this.promotedItemCache !== null) {
      for (const item of this.promotedItemCache.items) {
        item.getElement()?.remove();
      }
    }

    // Top-level header: "Actions" over promoted groups, or a "Filtered results" label when the popover asks for one.
    const filteredResults = this.messages.filteredResults;

    if (!isEmptyQuery && matchingTopLevel.length > 0 && (data.promotedItems.length > 0 || filteredResults !== undefined)) {
      const label = filteredResults ?? this.messages.actions ?? 'Actions';
      const separator = this.createGroupSeparator(label, 'topLevel');
      const firstRankedElement = matchingTopLevel[0].getElement();

      if (firstRankedElement !== null && this.nodes.items !== null) {
        this.nodes.items.insertBefore(separator, firstRankedElement);
        this.topLevelSeparator = separator;
      }
    }

    // Render promoted items grouped by parent chain
    if (data.promotedItems.length > 0) {
      const groups = new Map<string, Array<{ item: PopoverItemDefault; score: number }>>();

      for (const entry of data.promotedItems) {
        const label = entry.chain.join(' \u203A ');
        const group = groups.get(label) ?? [];

        group.push({ item: entry.item, score: entry.score });
        groups.set(label, group);
      }

      // Sort groups by best score in each group
      const sortedGroups = [...groups.entries()].sort((a, b) => {
        const bestA = Math.max(...a[1].map(e => e.score));
        const bestB = Math.max(...b[1].map(e => e.score));

        return bestB - bestA;
      });

      for (const [label, groupItems] of sortedGroups) {
        const separator = this.createGroupSeparator(label);

        this.promotedSeparators.push(separator);
        this.nodes.items?.appendChild(separator);

        this.appendPromotedGroupElements(groupItems);
      }
    }

    this.markItemsAfterSeparators();

    // With a footer, its row says it all: the message would only push it down.
    const isFooterOnly = isNothingFound && this.footerAction !== null;

    this.toggleNothingFoundMessage(isNothingFound && !isFooterOnly);
    this.toggleFooterOnly(isFooterOnly);

    // A search that left the menu as it was (an empty query on an unfiltered
    // menu, as every close sends) keeps the size and thumb: measuring them
    // restyles the whole menu.
    const menuChanged = changes();

    if (menuChanged) {
      this._size = undefined;
    }

    // Filtering changes the list height, hence whether/where the thumb sits.
    if (menuChanged && isOpen) {
      this.scrollThumb?.updateBeforePaint();
      this.readOpenSize();
    }

    // Recalculate position since popover height may have changed (trigger-based popovers only;
    // non-trigger popovers use CSS variable positioning that doesn't need pixel recalculation)
    if (menuChanged && this.trigger && isOpen) {
      const { top, left, openTop, openLeft } = this.calculatePosition();

      this.nodes.popover.style.top = `${top}px`;
      this.nodes.popover.style.left = `${left}px`;
      this.applyResolvedSide(openTop, openLeft);
    }

    // Build flippable elements list: top-level matches + promoted items
    const topLevelFlippable = isEmptyQuery
      ? this.flippableElements.filter(el => el !== this.footerAction)
      : matchingTopLevel.map(item => item.getElement());

    const promotedFlippable = data.promotedItems.map(({ item }) => item.getElement());

    const flippableElements = [
      ...topLevelFlippable,
      ...promotedFlippable,
    ].filter((el): el is HTMLElement => el !== null && !el.hasAttribute(DATA_ATTR.hidden));

    if (!this.flipper?.isActivated) {
      return;
    }

    this.flipper.deactivate();
    // The footer comes last, so it is the first match only when it is the only row left.
    this.flipper.activate(this.footerAction === null ? flippableElements : [...flippableElements, this.footerAction]);

    if (flippableElements.length > 0 && !this.nodes.items.querySelector(`[data-blok-convert-item]:not([${DATA_ATTR.promotedItem}])`)) {
      this.flipper.focusItem(0, { skipNextTab: true });
    }
    if (isFooterOnly) {
      this.flipper.focusItem(0, { skipNextTab: true });
    }

    // Typing a query is keyboard intent: the first match becomes current.
    const firstMatch = isEmptyQuery ? undefined : [...allTopLevel, ...data.promotedItems.map(({ item }) => item)]
      .find(item => item.getElement() === flippableElements[0]);

    this.reportCurrentItem(firstMatch ?? null, 'keyboard');
  };

  /**
   * Takes the size of an open, fixed-width menu from the live card, so a
   * filter keystroke skips the size clone (a fresh style pass over the whole
   * menu). A fixed width keeps the clone's width, and the scroll thumb is an
   * overlay, so the live height is the clone's. offsetHeight, not a rect: the
   * open motion scales the card. An auto width or a submenu keeps the clone.
   */
  private readOpenSize(): void {
    const width = this.measuredWidth;
    const isFixedWidth = this.params.width !== undefined && this.params.width !== 'auto';

    if (!this.readsLiveSizeWhileFiltering || width === undefined || !isFixedWidth || this.nodes.popover.hasAttribute(DATA_ATTR.nested)) {
      return;
    }

    this._size = { height: this.nodes.popoverContainer.offsetHeight, width };
  }

  /**
   * Starts recording DOM changes in the menu card. The returned function stops
   * and tells whether any node moved or any attribute really changed value.
   */
  private watchMenuChanges(): () => boolean {
    const observer = new MutationObserver(() => undefined);

    observer.observe(this.nodes.popoverContainer, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeOldValue: true,
    });

    return () => {
      const records = observer.takeRecords();

      observer.disconnect();

      return records.some(record => record.type !== 'attributes'
        || !(record.target instanceof Element)
        || record.target.getAttribute(record.attributeName ?? '') !== record.oldValue);
    };
  }

  /**
   * Writes the current filter result count (or the empty-state message) into
   * the visually-hidden live region so screen readers announce it. The
   * announcer is cleared for an empty query so the full unfiltered list is not
   * announced as a "result count".
   * @param query - the current search query
   * @param isNothingFound - true when no items matched
   * @param count - number of matching items (top-level + promoted)
   */
  private announceResults(query: string, isNothingFound: boolean, count: number): void {
    const announcer = this.nodes.resultsAnnouncer;

    if (announcer === undefined) {
      return;
    }

    if (query === '') {
      announcer.textContent = '';

      return;
    }

    if (isNothingFound) {
      announcer.textContent = this.messages.nothingFound ?? 'Nothing found';

      return;
    }

    const template = this.messages.searchResults;

    // Only announce a running count when a template is supplied (the Toolbox).
    // Other popovers keep the region silent for non-empty results.
    announcer.textContent = template !== undefined
      ? template.replace('{count}', String(count))
      : '';
  }

  /**
   * Reorders DOM children of the items container to match the ranked order.
   * Caches the original order on first call so it can be restored later.
   * @param rankedItems - items sorted by search relevance (best first)
   */
  private reorderItemsByRank(rankedItems: PopoverItemDefault[]): void {
    if (this.originalItemOrder === undefined && this.nodes.items !== null) {
      this.originalItemOrder = Array.from(this.nodes.items.children);
    }

    const itemsContainer = this.nodes.items;

    if (itemsContainer === null) {
      return;
    }

    const ranked = rankedItems
      .map(item => item.getElement())
      .filter((el): el is HTMLElement => el !== null);
    const rankedSet = new Set<Element>(ranked);
    const others = Array.from(itemsContainer.children).filter(child => !rankedSet.has(child));

    // Same order as appending every ranked row, which restyled each one.
    placeChildren(itemsContainer, [...others, ...ranked]);
  }

  /**
   * Restores the original DOM order of items container children.
   * Called when the search query is cleared.
   */
  private restoreOriginalItemOrder(): void {
    const itemsContainer = this.nodes.items;

    if (itemsContainer === null || this.originalItemOrder === undefined) {
      return;
    }

    const original = new Set(this.originalItemOrder);
    const extras = Array.from(itemsContainer.children).filter(child => !original.has(child));

    // Same order as appending every original row, which restyled each one.
    placeChildren(itemsContainer, [...extras, ...this.originalItemOrder]);

    this.originalItemOrder = undefined;
  }
}

/**
 * Puts the container's children in the given order, moving only nodes that
 * are out of place: the longest run already in order stays. A moved node is
 * restyled with everything inside it.
 * @param container - the parent element
 * @param wanted - nodes in their final order
 */
const placeChildren = (container: HTMLElement, wanted: Element[]): void => {
  const indexOf = new Map<Element, number>(Array.from(container.children).map((child, index) => [child, index]));
  const stays = longestRunInOrder(wanted.map(node => indexOf.get(node) ?? -1));

  // From the end, so each node goes before the one that follows it.
  wanted.reduceRight<Element | null>((anchor, node, position) => {
    if (!stays.has(position)) {
      container.insertBefore(node, anchor);
    }

    return node;
  }, null);
};

/**
 * Positions in the list that form its longest strictly increasing run,
 * skipping -1 (a node not in the container yet).
 * @param values - current index of each wanted node
 */
const longestRunInOrder = (values: number[]): Set<number> => {
  // tails[k]: position of the smallest last value of a run of length k + 1.
  const tails: number[] = [];
  const previous = values.map(() => -1);

  values.forEach((value, position) => {
    if (value < 0) {
      return;
    }

    const found = tails.findIndex(tail => values[tail] >= value);
    const length = found === -1 ? tails.length : found;

    previous[position] = length > 0 ? tails[length - 1] : -1;
    tails[length] = position;
  });

  const collect = (position: number, run: Set<number>): Set<number> =>
    position < 0 ? run : collect(previous[position], run.add(position));

  return collect(tails.length > 0 ? tails[tails.length - 1] : -1, new Set());
};
