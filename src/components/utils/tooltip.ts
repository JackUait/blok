import { DATA_ATTR, TOOLTIP_INTERFACE_VALUE } from '../constants';

import { isKeyboardModality } from './input-modality';
import { shouldFlip } from './popover/popover-position';
import { syncPortalDirection } from './portal-direction';
import {
  promoteToTopLayer,
  removeFromTopLayer,
} from './top-layer';
import { twJoin } from './tw';

// TooltipContent / TooltipOptions are declared in the published types
// (types/api/tooltip.d.ts) as the single source of truth, so the package's
// declaration surface stays self-contained and never re-exports raw src.
import type { TooltipContent, TooltipOptions } from '@/types/api/tooltip';

export type { TooltipContent, TooltipOptions };

/** In-repo layout options. Not on the published TooltipOptions. */
export interface HintOptions extends TooltipOptions {
  /** `start`: the bubble's start edge lines up with the trigger's; on the left or right, their tops line up. */
  align?: 'center' | 'start';
  /** Px between trigger and bubble. Defaults to 6; test/unit/architecture/hint-place-law.test.ts lists who may differ. */
  gap?: number;
  /** Px a centred top or bottom bubble moves along the inline axis; negative is toward the start. */
  shift?: number;
  /** The content brings its own padding, alignment and line height. */
  bare?: boolean;
  /** The content paints its own surface: the bubble drops its fill, shadow, padding and ink. */
  surface?: boolean;
  /** Shows with no wait: for a control that is itself only shown near the pointer. */
  atOnce?: boolean;
  /** The element the bubble is placed against, read on each show. Defaults to the trigger. */
  anchor?: (trigger: HTMLElement) => HTMLElement;
  /** A press on the trigger keeps an already shown bubble open. It still cancels one that has not shown yet. */
  keepOnPress?: boolean;
  /** A press on the trigger lets a bubble still waiting for its delay show anyway, as Notion's drag grip hint. */
  keepPendingOnPress?: boolean;
}

const DEFAULT_OFFSET = 6;
/** Px a bubble keeps clear of the window's edges. */
const WINDOW_EDGE = 4;
/**
 * The only hint times in Blok (USER, 2026-12-24). A pointer never gets one instantly:
 * a host can ask for longer, never for less. Only {@link showReadout}, {@link HintOptions.atOnce}
 * and keyboard focus skip the wait. Pinned by test/unit/architecture/hint-delay-law.test.ts.
 */
export const HINT_DELAY = 180;
export const MIN_HINT_DELAY = HINT_DELAY;
/** For the plus button and the block handle: the pointer crosses them on its way to the text. */
export const PASSING_HINT_DELAY = 330;
/** For a view tab: its name already shows, so the hint is only for a pointer that rests. */
export const TAB_HINT_DELAY = 510;
/**
 * Grace period (ms) between the pointer leaving the trigger and the tooltip
 * hiding. Smooths brief exits/re-entries of the trigger so the bubble does
 * not flicker; the bubble itself is click-transparent (`pointer-events-none`),
 * so this timer — not bubble hover — is the only thing keeping it open.
 */
const GRACE_HIDE_DURATION = 60;
const TOOLTIP_ID = 'blok-tooltip';
const ARIA_DESCRIBEDBY_ATTRIBUTE = 'aria-describedby';
const TOOLTIP_ROLE = 'tooltip';
const ARIA_HIDDEN_ATTRIBUTE = 'aria-hidden';
const ARIA_HIDDEN_FALSE = 'false';
const ARIA_HIDDEN_TRUE = 'true';
const VISIBILITY_PROPERTY = 'visibility';
const VISIBILITY_VISIBLE = 'visible';
const VISIBILITY_HIDDEN = 'hidden';

type CSSTooltipClasses = {
  tooltip: string | string[];
  tooltipContent: string | string[];
  tooltipShown: string | string[];
  tooltipBareContent: string[];
};

/**
 * Tiny any beautiful tooltips module.
 *
 * Can be showed near passed Element with any specified HTML content
 */
class Tooltip {
  /**
   * Tooltip CSS classes
   * @returns {object} CSS class names
   */
  private get CSS(): CSSTooltipClasses {
    return {
      tooltip: twJoin(
        /**
         * `fixed` (not `absolute`) anchors the wrapper to the viewport. That
         * matters because placement math feeds in viewport-relative coords
         * (from `getBoundingClientRect()`, with no scroll offset added), and
         * the CSS Top Layer does NOT give `position: absolute` a viewport
         * containing block — Chrome keeps the initial containing block
         * (document), so a scrolled page would push the tooltip up by
         * `scrollY`. `fixed` side-steps that entirely, both before and after
         * the wrapper is promoted to the Top Layer.
         */
        'fixed z-overlay top-0 left-0',
        'bg-fill-accent opacity-0',
        'data-[blok-tooltip-surface]:bg-transparent data-[blok-tooltip-surface]:shadow-none',
        /**
         * Click-transparency is applied as an inline `pointer-events: none
         * !important` in prepare() — NOT as a `pointer-events-none` utility —
         * because the Top-Layer reset (`[data-blok-top-layer][popover]
         * { all: initial !important }`) would override any class-based rule,
         * exactly like the `visibility` case in updateTooltipVisibility().
         */
        'select-none',
        'rounded-(--blok-radius-control) shadow-tooltip',
        // Tailwind's `ease-out` is a cubic-bezier; Notion fades with the plain keyword.
        'transition-opacity duration-[50ms] ease-[ease-out]',
        'mobile:hidden'
      ).split(' '),
      tooltipContent: twJoin(
        'px-[8px] py-[5px]',
        'text-text-on-accent text-xs text-start',
        'leading-[16.8px]',
        /**
         * The width cap lives here, not on the wrapper: the top-layer reset sets
         * `max-width: none` on it. `w-max` keeps a fixed bubble parked near the
         * right edge from squeezing the text before it is placed.
         */
        'box-border w-max max-w-[300px] break-words'
      ).split(' '),
      tooltipShown: ['opacity-100'],
      tooltipBareContent: ['text-text-on-accent', 'text-xs'],
    };
  }

  /**
   * Module nodes
   */
  private nodes: {
      wrapper: HTMLElement | null;
      content: HTMLElement | null;
    } = {
      wrapper: null,
      content: null,
    };

  /**
   * Appearance state
   */
  private showed: boolean = false;

  /**
   * Offset above the Tooltip
   */
  private offsetTop: number = DEFAULT_OFFSET;

  /**
   * Offset at the left from the Tooltip
   */
  private offsetLeft: number = DEFAULT_OFFSET;

  /**
   * Offset at the right from the Tooltip
   */
  private offsetRight: number = DEFAULT_OFFSET;

  /**
   * Store timeout before showing to clear it on hide
   */
  private showingTimeout: ReturnType<typeof setTimeout> | null = null;
  /** The trigger {@link showingTimeout} waits to show. */
  private pendingTarget: HTMLElement | null = null;

  /**
   * Deferred-hide timer armed when the pointer leaves the trigger. Cleared by
   * a re-show within {@link GRACE_HIDE_DURATION} so quick trigger re-entries
   * and sweeps to adjacent triggers do not flicker.
   */
  private graceHideTimeout: ReturnType<typeof setTimeout> | null = null;

  /**
   * The `pointerType` of the most recent pointer interaction on a hover
   * target. Used to suppress hover tooltips for touch input (Radix touch
   * guard) — touch users get no hover affordance and a tooltip would just
   * cover the content they tapped.
   */
  private lastPointerType: string | null = null;

  /**
   * Set once {@link destroy} has run. Orphaned per-trigger handlers (bound
   * closures in elements that were never untracked) check this flag so they
   * can never re-open the tooltip or re-register the document-level Escape
   * listener after the instance is gone.
   */
  private destroyed: boolean = false;

  /**
   * MutationObserver for watching tooltip visibility changes
   */
  private ariaObserver: MutationObserver | null = null;

  /**
   * Watches the page while a hint is open: a trigger removed from the page
   * gets no pointerleave, so its hint would otherwise stay on screen.
   */
  private detachObserver: MutationObserver | null = null;

  /**
   * The element the singleton tooltip currently describes. Tracked so
   * {@link hide} clears `aria-describedby` from exactly that element (the
   * singleton describes only one target at a time).
   */
  private currentTarget: HTMLElement | null = null;

  /**
   * Per-target cleanup functions for {@link onHover} listeners, so repeated
   * `onHover` calls on the same element replace (never stack) their bindings.
   */
  private hoverBindings: WeakMap<HTMLElement, () => void> = new WeakMap();

  /**
   * Static singleton instance
   */
  private static instance: Tooltip | null = null;

  /**
   * Get singleton instance
   */
  public static getInstance(): Tooltip {
    if (!Tooltip.instance) {
      Tooltip.instance = new Tooltip();
    }

    return Tooltip.instance;
  }

  /**
   * Module constructor
   */
  private constructor() {
    this.prepare();

    window.addEventListener('scroll', this.handleWindowScroll, { capture: true, passive: true });
  }

  /**
   * Show Tooltip near passed element with specified HTML content
   * @param {HTMLElement} element - target element to place Tooltip near that
   * @param {TooltipContent} content — any HTML Element of String that will be used as content
   * @param {TooltipOptions} options — Available options {@link TooltipOptions}
   */
  public show(element: HTMLElement, content: TooltipContent, options: HintOptions = {}): void {
    this.display(element, content, options, false);
  }

  /**
   * Show live feedback (e.g. a drag size readout) at once. Not for hover hints.
   * @param {HTMLElement} element - target element to place Tooltip near that
   * @param {TooltipContent} content — any HTML Element of String that will be used as content
   * @param {TooltipOptions} options — Available options {@link TooltipOptions}
   */
  public showReadout(element: HTMLElement, content: TooltipContent, options: HintOptions = {}): void {
    this.display(element, content, options, true);
  }

  private display(element: HTMLElement, content: TooltipContent, options: HintOptions, immediate: boolean): void {
    if (this.destroyed) {
      return;
    }

    if (!this.nodes.wrapper) {
      this.prepare();
    }

    /**
     * A trigger with no layout box cannot be pointed at. Its
     * `getBoundingClientRect()` is all zeros, which placement math turns into
     * a negative `left` that {@link applyPlacement}'s viewport clamp rounds
     * up to the top-left corner — a bubble parked in the corner instead of no
     * bubble at all. Bail out (and dismiss anything currently open) instead of
     * guessing coordinates.
     */
    if (!this.canAnchorTo(element)) {
      this.hide();

      return;
    }

    /**
     * A new show supersedes any pending grace hide from a previous trigger's
     * exit. Without this, the stale grace timer fires during a delayed show
     * and hide() clears the pending showing timeout — the new tooltip never
     * appears.
     */
    this.cancelGraceHide();

    /**
     * Clear any existing show timeout to prevent orphaned timeouts from firing.
     * This fixes the bug where tooltips would appear after the user has already
     * moved away, caused by multiple rapid hover events scheduling multiple timeouts.
     */
    if (this.showingTimeout) {
      clearTimeout(this.showingTimeout);
      this.showingTimeout = null;
    }

    const basicOptions = {
      placement: 'bottom',
      marginTop: 0,
      marginLeft: 0,
      marginRight: 0,
      marginBottom: 0,
    };
    const showingOptions = Object.assign(basicOptions, options);
    const contentNode = this.createContentNode(content);

    // Re-entering the trigger whose hint is already open keeps it open.
    if (immediate || (this.showed && this.currentTarget === element)) {
      this.render(element, contentNode, showingOptions);

      return;
    }

    /**
     * A bubble still open for another trigger (grace hide pending) closes now;
     * swapping it to this trigger would show the new hint with no delay.
     */
    if (this.showed) {
      this.hide();
    }

    const delay = showingOptions.atOnce === true ? 0 : Math.max(showingOptions.delay ?? HINT_DELAY, MIN_HINT_DELAY);

    this.pendingTarget = element;
    this.showingTimeout = setTimeout(() => {
      this.showingTimeout = null;

      /**
       * The surface owning the trigger may have closed while the delay ran,
       * which would reveal the bubble at coordinates measured against an
       * element that is no longer on screen.
       */
      // A hint never covers its trigger's own open submenu, which opens on hover before the delay ends.
      // A pointer can rest on a control not revealed yet (a table's full screen button after a drop).
      // Keyboard focus is what reveals such a control, so it may still be fading in.
      const focusedByKey = isKeyboardModality() && document.activeElement === element;
      const unseen = !focusedByKey && getComputedStyle(element).opacity === '0' && !this.isFading(element);

      if (unseen || !this.canAnchorTo(element) || this.isBehindOpenPopover(element) || element.getAttribute(DATA_ATTR.popoverItemChildrenOpen) === 'true') {
        this.hide();

        return;
      }

      this.render(element, contentNode, showingOptions);
    }, delay);
  }

  /**
   * Fill, place and reveal the bubble for `element`.
   * @param {HTMLElement} element - target element to place Tooltip near that
   * @param {Node} contentNode - bubble content
   * @param {TooltipOptions} showingOptions - placement and margins
   */
  private render(element: HTMLElement, contentNode: Node, showingOptions: HintOptions): void {
    if (!this.nodes.content || !this.nodes.wrapper) {
      return;
    }

    this.nodes.content.innerHTML = '';
    // Set on every show: the singleton must not keep the last hint's layout.
    this.nodes.content.className = showingOptions.surface === true
      ? ''
      : (showingOptions.bare === true ? this.CSS.tooltipBareContent : [this.CSS.tooltipContent].flat()).join(' ');
    this.nodes.wrapper.toggleAttribute('data-blok-tooltip-surface', showingOptions.surface === true);
    this.nodes.content.appendChild(contentNode);

    /**
     * The singleton lives under body/Top Layer, outside its owning editor.
     * Refresh on every show so simultaneous RTL and LTR editors cannot leak a
     * stale direction into one another.
     */
    // A flip moves the anchor; the bubble goes rather than float at the old spot.
    syncPortalDirection(this.nodes.wrapper, { source: element, onResync: () => this.hide() });

    this.place(element, showingOptions);
    this.setDescribedBy(element, this.nodes.content.textContent);
    this.reveal();
  }

  /**
   * Places the bubble against `element` (or its anchor).
   * @param {HTMLElement} element - the trigger
   * @param {HintOptions} showingOptions - placement options
   */
  private place(element: HTMLElement, showingOptions: HintOptions): void {
    const anchor = showingOptions.anchor?.(element) ?? element;
    const resolvedPlacement = this.resolvePlacement(anchor, showingOptions.placement ?? 'bottom', this.gapOf(showingOptions));

    switch (resolvedPlacement) {
      case 'top':
        this.placeTop(anchor, showingOptions);
        break;

      case 'left':
        this.placeLeft(anchor, showingOptions);
        break;

      case 'right':
        this.placeRight(anchor, showingOptions);
        break;

      case 'bottom':
      default:
        this.placeBottom(anchor, showingOptions);
        break;
    }
  }

  /**
   * Whether `element` can serve as a placement anchor: it has to be in the
   * document AND actually rendered. `checkVisibility()` is the exact test —
   * it reports `false` for `display: none` subtrees, which is what hiding a
   * container (e.g. the emoji picker's `hidden = true`) does to every control
   * inside it. Environments without the API (jsdom) fall back to the
   * connectivity check alone.
   * @param {HTMLElement} element - candidate placement anchor
   * @returns {boolean} true when the tooltip may be positioned against it
   */
  private canAnchorTo(element: HTMLElement): boolean {
    if (!element.isConnected) {
      return false;
    }

    if (typeof element.checkVisibility !== 'function') {
      return true;
    }

    return element.checkVisibility();
  }

  /**
   * Single internal reveal step both the immediate and delayed show paths
   * funnel through. Always promotes the wrapper to the Top Layer — previously
   * only the immediate path did, so delayed tooltips rendered BELOW open
   * popovers. Also arms the one-shot Escape dismissal listener.
   */
  private reveal(): void {
    // A fresh reveal supersedes any pending grace hide from an earlier exit.
    this.cancelGraceHide();

    if (this.nodes.wrapper) {
      const classes = Array.isArray(this.CSS.tooltipShown) ? this.CSS.tooltipShown : [this.CSS.tooltipShown];

      this.nodes.wrapper.classList.add(...classes);
      this.nodes.wrapper.setAttribute('data-state', 'open');
      this.updateTooltipVisibility();
      this.promoteToTopLayer();
    }
    this.showed = true;
    this.registerEscapeListener();
    this.watchTriggerDetach();
  }

  private watchTriggerDetach(): void {
    if (this.detachObserver !== null || typeof MutationObserver === 'undefined') {
      return;
    }
    this.detachObserver = new MutationObserver(() => {
      if (this.currentTarget !== null && !this.currentTarget.isConnected) {
        this.hide();
      }
    });
    this.detachObserver.observe(document.body, { childList: true, subtree: true });
  }

  /**
   * A control hidden at rest runs no fade, so opacity 0 with a fade means it is coming in.
   * Without this a hint with no wait is lost when the pointer goes straight to such a control.
   * @param {HTMLElement} element - the trigger
   */
  private isFading(element: HTMLElement): boolean {
    // jsdom has no getAnimations.
    return typeof element.getAnimations === 'function'
      && element.getAnimations().some((animation) => 'transitionProperty' in animation && animation.transitionProperty === 'opacity');
  }

  /**
   * Point the target's `aria-describedby` at the singleton tooltip. Clears the
   * attribute from any previously-described element first, since the singleton
   * can describe only one target at a time.
   * A hint that only repeats the name is left out: a screen reader would say it twice.
   * @param {HTMLElement} element - the element the tooltip now describes
   * @param {string} text - what the tooltip says
   */
  private setDescribedBy(element: HTMLElement, text: string): void {
    if (this.currentTarget && this.currentTarget !== element) {
      this.currentTarget.removeAttribute(ARIA_DESCRIBEDBY_ATTRIBUTE);
    }

    this.currentTarget = element;

    if (text.trim() === (element.getAttribute('aria-label') ?? element.textContent).trim()) {
      element.removeAttribute(ARIA_DESCRIBEDBY_ATTRIBUTE);
    } else {
      element.setAttribute(ARIA_DESCRIBEDBY_ATTRIBUTE, TOOLTIP_ID);
    }
  }

  /**
   * Capture-phase, one-shot `keydown` listener that dismisses the tooltip on
   * Escape. Does NOT stopPropagation/preventDefault, so menus and popovers
   * still receive the same Escape.
   */
  private handleDocumentKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      this.hide();
    }
  };

  /**
   * Arm the Escape dismissal listener (idempotent — removes any prior binding
   * before re-adding so racing shows never stack listeners).
   */
  private registerEscapeListener(): void {
    document.removeEventListener('keydown', this.handleDocumentKeydown, { capture: true });
    document.addEventListener('keydown', this.handleDocumentKeydown, { capture: true });
  }

  /**
   * Promote the tooltip wrapper to the CSS Top Layer via the centralized
   * helper. Necessary so the tooltip renders above any open popover —
   * popovers themselves use the Top Layer, and no z-index can beat that.
   */
  private promoteToTopLayer(): void {
    if (this.nodes.wrapper === null) {
      return;
    }

    promoteToTopLayer(this.nodes.wrapper);
  }

  /**
   * Prepare tooltip content node
   * @param {TooltipContent} content - tooltip content (Node or string)
   */
  private createContentNode(content: TooltipContent): Node {
    if (typeof content === 'string') {
      return document.createTextNode(content);
    }

    if (content instanceof Node) {
      return content;
    }

    throw Error('[Blok Tooltip] Wrong type of «content» passed. It should be an instance of Node or String. ' +
      'But ' + typeof content + ' given.');
  }

  /**
   * Hide toolbox tooltip and clean content
   */
  public hide(): void {
    if (this.destroyed) {
      return;
    }

    /**
     * Cancel any pending show timeout when hiding.
     * This prevents the tooltip from appearing after the user has already left the element.
     */
    if (this.showingTimeout) {
      clearTimeout(this.showingTimeout);
      this.showingTimeout = null;
    }

    this.cancelGraceHide();

    document.removeEventListener('keydown', this.handleDocumentKeydown, { capture: true });
    this.detachObserver?.disconnect();
    this.detachObserver = null;

    if (this.currentTarget) {
      this.currentTarget.removeAttribute(ARIA_DESCRIBEDBY_ATTRIBUTE);
      this.currentTarget = null;
    }

    if (this.nodes.wrapper) {
      const classes = Array.isArray(this.CSS.tooltipShown) ? this.CSS.tooltipShown : [this.CSS.tooltipShown];

      this.nodes.wrapper.classList.remove(...classes);
      this.nodes.wrapper.setAttribute('data-state', 'closed');
      this.updateTooltipVisibility();
      this.removeFromTopLayer();
    }
    this.showed = false;
  }

  /**
   * Arm the grace timer that hides the tooltip after `delay` ({@link GRACE_HIDE_DURATION} by default).
   * Called when the pointer leaves the trigger; a re-show within the window
   * cancels it so brief exits do not flicker the bubble.
   */
  private scheduleGraceHide(delay = GRACE_HIDE_DURATION): void {
    // A delayed reveal would cancel this hide after the pointer has left.
    if (this.showingTimeout) {
      clearTimeout(this.showingTimeout);
      this.showingTimeout = null;
    }

    this.cancelGraceHide();

    this.graceHideTimeout = setTimeout(() => {
      this.graceHideTimeout = null;
      this.hide();
    }, delay);
  }

  /**
   * Cancel a pending grace hide (e.g. a re-show arrived within the window).
   */
  private cancelGraceHide(): void {
    if (this.graceHideTimeout) {
      clearTimeout(this.graceHideTimeout);
      this.graceHideTimeout = null;
    }
  }

  /**
   * Reverse of {@link promoteToTopLayer}. Delegates to the centralized helper
   * which hides the popover, clears the `popover` attribute, and removes the
   * top-layer marker so the wrapper returns to ordinary layout.
   */
  private removeFromTopLayer(): void {
    if (this.nodes.wrapper === null) {
      return;
    }

    removeFromTopLayer(this.nodes.wrapper);
  }

  /**
   * Mouseover/Mouseleave decorator
   * @param {HTMLElement} element - target element to place Tooltip near that
   * @param {TooltipContent} content — any HTML Element of String that will be used as content
   * @param {TooltipOptions} options — Available options {@link TooltipOptions}
   */
  /**
   * Whether a popover is open that `element` is not part of, so its bubble would sit over the menu.
   * @param element - the trigger
   */
  private isBehindOpenPopover(element: HTMLElement): boolean {
    // The newest open popover is on top: a flyout over a panel shows its own hints.
    const openedPopover = [...document.querySelectorAll('[data-blok-popover-opened="true"]')].at(-1);

    return openedPopover !== undefined && !openedPopover.contains(element);
  }

  public onHover(element: HTMLElement, content: TooltipContent, options: HintOptions = {}): void {
    if (this.destroyed) {
      return;
    }

    /**
     * Replace any prior binding on this element so repeated `onHover` calls
     * never stack duplicate listeners.
     */
    this.hoverBindings.get(element)?.();

    /**
     * Record the pointer type so {@link handleMouseEnter} can suppress the
     * hover tooltip for touch input (touch guard) — `pointerenter` fires
     * before the synthesized `mouseenter`.
     */
    const handlePointerEnter = (event: PointerEvent): void => {
      this.lastPointerType = event.pointerType;
    };
    const handleMouseEnter = (): void => {
      // Touch users don't hover; a hover tooltip would just cover the tap target.
      if (this.lastPointerType === 'touch' || this.isBehindOpenPopover(element)) {
        return;
      }

      this.show(element, content, options);
    };
    // Defer the hide so brief trigger exits/re-entries do not flicker.
    const handleMouseLeave = (): void => this.scheduleGraceHide(options.hideDelay);
    // A press usually opens a menu, and the hint would sit over it. Capture so a child's stopPropagation cannot skip it.
    const handlePointerDown = (): void => {
      if (options.keepOnPress === true && this.showed && this.currentTarget === element) {
        return;
      }
      if (options.keepPendingOnPress === true && this.showingTimeout !== null && this.pendingTarget === element) {
        return;
      }

      this.hide();
    };

    // Enter and Space arrive as a click with no pointer behind it.
    const handleKeyPress = (event: MouseEvent): void => {
      if (event.detail === 0) {
        handlePointerDown();
      }
    };
    const focusState = { windowLeft: false };
    // A press focuses its target too, so only a focus by key shows the hint.
    const handleFocus = (): void => {
      const returned = focusState.windowLeft;

      focusState.windowLeft = false;
      if (returned || options.surface === true || !isKeyboardModality()) {
        return;
      }

      // Through the timer, so that a menu closing in this same task is gone when it is checked.
      this.show(element, content, { ...options, atOnce: true });
    };
    const handleBlur = (): void => {
      // When the whole window loses the focus, the control stays the active element.
      focusState.windowLeft = document.activeElement === element;
      const waiting = this.showingTimeout !== null && this.pendingTarget === element;

      if (waiting || this.currentTarget === element) {
        this.hide();
      }
    };

    element.addEventListener('pointerenter', handlePointerEnter);
    element.addEventListener('mouseenter', handleMouseEnter);
    element.addEventListener('mouseleave', handleMouseLeave);
    element.addEventListener('pointerdown', handlePointerDown, { capture: true });
    element.addEventListener('click', handleKeyPress, { capture: true });
    element.addEventListener('focus', handleFocus);
    element.addEventListener('blur', handleBlur);

    this.hoverBindings.set(element, () => {
      element.removeEventListener('pointerenter', handlePointerEnter);
      element.removeEventListener('mouseenter', handleMouseEnter);
      element.removeEventListener('mouseleave', handleMouseLeave);
      element.removeEventListener('pointerdown', handlePointerDown, { capture: true });
      element.removeEventListener('click', handleKeyPress, { capture: true });
      element.removeEventListener('focus', handleFocus);
      element.removeEventListener('blur', handleBlur);
    });
  }

  /**
   * Moves an open bubble with its moving trigger (a dragged row). Writes the position only, so the
   * content, state and top layer stay as they are. No-op when this trigger's hint is not shown.
   * @param element - the trigger
   * @param options - the hint's options
   */
  public follow(element: HTMLElement, options: HintOptions = {}): void {
    if (!this.showed || this.currentTarget !== element) {
      return;
    }
    this.place(element, options);
  }

  /** Drops the hover binding {@link onHover} made on `element`. */
  public offHover(element: HTMLElement): void {
    this.hoverBindings.get(element)?.();
    this.hoverBindings.delete(element);
  }

  /**
   * Release DOM and event listeners
   */
  public destroy(): void {
    // Orphaned per-trigger handlers check this flag and become no-ops, so
    // they can never re-register the document keydown listener post-destroy.
    this.destroyed = true;

    this.cancelGraceHide();

    if (this.showingTimeout) {
      clearTimeout(this.showingTimeout);
      this.showingTimeout = null;
    }

    document.removeEventListener('keydown', this.handleDocumentKeydown, { capture: true });

    if (this.currentTarget) {
      this.currentTarget.removeAttribute(ARIA_DESCRIBEDBY_ATTRIBUTE);
      this.currentTarget = null;
    }

    this.ariaObserver?.disconnect();
    this.ariaObserver = null;
    this.detachObserver?.disconnect();
    this.detachObserver = null;

    if (this.nodes.wrapper) {
      this.nodes.wrapper.remove();
    }

    window.removeEventListener('scroll', this.handleWindowScroll, { capture: true });

    Tooltip.instance = null;
  }

  /**
   * Hide tooltip when page is scrolled
   */
  private handleWindowScroll = (): void => {
    if (this.showed) {
      this.hide();
    }
  };

  /**
   * Module Preparation method
   */
  private prepare(): void {
    this.nodes.wrapper = this.make('div', this.CSS.tooltip);
    this.nodes.wrapper.id = TOOLTIP_ID;
    this.nodes.wrapper.setAttribute(DATA_ATTR.interface, TOOLTIP_INTERFACE_VALUE);
    this.nodes.wrapper.setAttribute('data-blok-testid', 'tooltip');
    this.nodes.content = this.make('div', this.CSS.tooltipContent);
    this.nodes.content.setAttribute('data-blok-testid', 'tooltip-content');

    if (this.nodes.wrapper && this.nodes.content) {
      this.nodes.wrapper.setAttribute('data-state', 'closed');

      /**
       * Click-transparency is load-bearing: every blok tooltip carries static
       * text, and the bubble often renders over other interactive controls
       * (e.g. a color-picker swatch's tooltip covers the swatch row above
       * it). A bubble that received pointer events swallowed single clicks
       * on the controls it covered — users could not change an existing
       * highlight color because the active swatch's tooltip sat over the
       * Default swatch. Inline `!important` is required so the rule survives
       * the Top-Layer `all: initial !important` reset (inline !important >
       * author !important), same as the visibility handling in
       * updateTooltipVisibility().
       */
      this.nodes.wrapper.style.setProperty('pointer-events', 'none', 'important');
      this.append(this.nodes.wrapper, this.nodes.content);
      this.append(document.body, this.nodes.wrapper);
      this.ensureTooltipAttributes();
    }
  }

  /**
   * Update tooltip visibility based on shown state
   */
  private updateTooltipVisibility(): void {
    if (!this.nodes.wrapper) {
      return;
    }

    const shownClass = Array.isArray(this.CSS.tooltipShown) ? this.CSS.tooltipShown[0] : this.CSS.tooltipShown;
    const isShown = this.nodes.wrapper.classList.contains(shownClass);

    /**
     * Use `!important` priority when hiding so the inline style wins over the
     * author stylesheet's `all: initial !important` rule (which sets visibility
     * to `visible`). Inline `!important` > author `!important` in the cascade.
     * When showing, normal priority is sufficient (no competing rule sets visible).
     */
    const wrapper = this.nodes.wrapper;
    const visibility = isShown ? VISIBILITY_VISIBLE : VISIBILITY_HIDDEN;
    const priority = isShown ? '' : 'important';
    const setIfChanged = (name: string, value: string): void => {
      if (wrapper.getAttribute(name) !== value) {
        wrapper.setAttribute(name, value);
      }
    };

    // The aria observer calls this on every attribute write, so a write that changes nothing must not happen.
    if (wrapper.style.getPropertyValue(VISIBILITY_PROPERTY) !== visibility || wrapper.style.getPropertyPriority(VISIBILITY_PROPERTY) !== priority) {
      wrapper.style.setProperty(VISIBILITY_PROPERTY, visibility, priority);
    }
    setIfChanged(ARIA_HIDDEN_ATTRIBUTE, isShown ? ARIA_HIDDEN_FALSE : ARIA_HIDDEN_TRUE);
    setIfChanged('data-blok-shown', isShown ? 'true' : 'false');
  }

  /**
   * Watch tooltip visibility changes for accessibility
   */
  private watchTooltipVisibility(): void {
    if (!this.nodes.wrapper) {
      return;
    }

    this.ariaObserver?.disconnect();

    this.updateTooltipVisibility();

    this.ariaObserver = new MutationObserver(() => {
      this.updateTooltipVisibility();
    });

    this.ariaObserver.observe(this.nodes.wrapper, {
      attributes: true,
      attributeFilter: [ 'class' ],
    });
  }

  /**
   * Ensure tooltip has proper accessibility attributes
   */
  private ensureTooltipAttributes(): void {
    if (!this.nodes.wrapper) {
      return;
    }

    if (!this.nodes.wrapper.hasAttribute(DATA_ATTR.interface) || this.nodes.wrapper.getAttribute(DATA_ATTR.interface) !== TOOLTIP_INTERFACE_VALUE) {
      this.nodes.wrapper.setAttribute(DATA_ATTR.interface, TOOLTIP_INTERFACE_VALUE);
    }

    this.nodes.wrapper.setAttribute('role', TOOLTIP_ROLE);
    this.watchTooltipVisibility();
  }



  /**
   * Collision detection: flips the requested placement to its opposite side
   * when the tooltip would overflow the viewport on the preferred side but
   * fits on the alternate one. Reuses the popover module's {@link shouldFlip}
   * predicate so there is a single source of flip math across the editor
   * rather than a tooltip-specific reimplementation.
   * @param {HTMLElement} element - target element the tooltip anchors to
   * @param {string} placement - requested placement
   * @param {number} gap - px between trigger and bubble
   * @returns {string} the resolved placement
   */
  private resolvePlacement(element: HTMLElement, placement: string, gap: number): string {
    if (!this.nodes.wrapper) {
      return placement;
    }

    const rect = element.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    if (placement === 'top' || placement === 'bottom') {
      const spaceBelow = viewportHeight - rect.bottom - gap;
      const spaceAbove = rect.top - gap;
      const preferred = placement === 'bottom' ? spaceBelow : spaceAbove;
      const alternate = placement === 'bottom' ? spaceAbove : spaceBelow;

      if (shouldFlip(this.nodes.wrapper.offsetHeight, preferred, alternate)) {
        return placement === 'bottom' ? 'top' : 'bottom';
      }

      return placement;
    }

    const spaceRight = viewportWidth - rect.right - gap;
    const spaceLeft = rect.left - gap;
    const preferred = placement === 'right' ? spaceRight : spaceLeft;
    const alternate = placement === 'right' ? spaceLeft : spaceRight;

    if (shouldFlip(this.nodes.wrapper.offsetWidth, preferred, alternate)) {
      return placement === 'right' ? 'left' : 'right';
    }

    return placement;
  }

  /**
   * Calculates element coords and moves tooltip bottom of the element
   * @param {HTMLElement} element - target element
   * @param {TooltipOptions} showingOptions - placement options
   */
  private placeBottom(element: HTMLElement, showingOptions: HintOptions): void {
    if (!this.nodes.wrapper) {
      return;
    }

    const elementCoords = element.getBoundingClientRect();
    const left = this.horizontalLeft(element, showingOptions);
    const top = elementCoords.bottom + this.getScrollTop() + this.gapOf(showingOptions) + (showingOptions.marginTop ?? 0);

    this.applyPlacement('bottom', left, top);
  }

  /**
   * Calculates element coords and moves tooltip top of the element
   * @param {HTMLElement} element - target element
   * @param {HintOptions} showingOptions - placement options
   */
  private placeTop(element: HTMLElement, showingOptions: HintOptions): void {
    if (!this.nodes.wrapper) {
      return;
    }

    const elementCoords = element.getBoundingClientRect();
    const left = this.horizontalLeft(element, showingOptions);
    const top = elementCoords.top + this.getScrollTop() - this.nodes.wrapper.clientHeight - this.gapOf(showingOptions);

    this.applyPlacement('top', left, top);
  }

  /**
   * The bubble's left for a top or bottom placement.
   * @param {HTMLElement} element - target element
   * @param {HintOptions} showingOptions - placement options
   * @returns {number} left in px
   */
  private horizontalLeft(element: HTMLElement, showingOptions: HintOptions): number {
    const elementCoords = element.getBoundingClientRect();
    const width = this.nodes.wrapper?.offsetWidth ?? 0;
    const rtl = (): boolean => window.getComputedStyle(element).direction === 'rtl';

    if (showingOptions.align !== 'start') {
      const shift = showingOptions.shift ?? 0;
      const centred = elementCoords.left + element.clientWidth / 2 - width / 2;

      return shift === 0 ? centred : centred + (rtl() ? -shift : shift);
    }

    return rtl() ? elementCoords.right - width : elementCoords.left;
  }

  /**
   * The bubble's top for a left or right placement.
   * @param {HTMLElement} element - target element
   * @param {HintOptions} showingOptions - placement options
   * @returns {number} top in px
   */
  private sideTop(element: HTMLElement, showingOptions: HintOptions): number {
    const top = element.getBoundingClientRect().top + this.getScrollTop();

    if (showingOptions.align === 'start') {
      return top;
    }

    return top + element.clientHeight / 2 - (this.nodes.wrapper?.offsetHeight ?? 0) / 2;
  }

  private gapOf(showingOptions: HintOptions): number {
    return showingOptions.gap ?? this.offsetTop;
  }

  /**
   * Calculates element coords and moves tooltip left of the element
   * @param {HTMLElement} element - target element
   * @param {TooltipOptions} showingOptions - placement options
   */
  private placeLeft(element: HTMLElement, showingOptions: HintOptions): void {
    if (!this.nodes.wrapper) {
      return;
    }

    const elementCoords = element.getBoundingClientRect();
    const left = elementCoords.left - this.nodes.wrapper.offsetWidth - (showingOptions.gap ?? this.offsetLeft) - (showingOptions.marginLeft ?? 0);
    const top = this.sideTop(element, showingOptions);

    this.applyPlacement('left', left, top);
  }

  /**
   * Calculates element coords and moves tooltip right of the element
   * @param {HTMLElement} element - target element
   * @param {TooltipOptions} showingOptions - placement options
   */
  private placeRight(element: HTMLElement, showingOptions: HintOptions): void {
    if (!this.nodes.wrapper) {
      return;
    }

    const elementCoords = element.getBoundingClientRect();
    const left = elementCoords.right + (showingOptions.gap ?? this.offsetRight) + (showingOptions.marginRight ?? 0);
    const top = this.sideTop(element, showingOptions);

    this.applyPlacement('right', left, top);
  }

  /**
   * Set wrapper position
   * @param {string} place - placement direction
   * @param {number} left - left position in pixels
   * @param {number} top - top position in pixels
   */
  private applyPlacement(place: 'top' | 'bottom' | 'left' | 'right', left: number, top: number): void {
    if (!this.nodes.wrapper) {
      return;
    }

    // Skip writes that change nothing: follow() places the bubble on every pointer move.
    if (this.nodes.wrapper.getAttribute('data-blok-placement') !== place) {
      this.nodes.wrapper.setAttribute('data-blok-placement', place);
    }
    // `data-side` mirrors the resolved side for CSS animation/arrow styling,
    // matching the Radix convention.
    if (this.nodes.wrapper.getAttribute('data-side') !== place) {
      this.nodes.wrapper.setAttribute('data-side', place);
    }

    /**
     * Clamp both axes so the bubble stays clear of the window's edges. Uses the same viewport-edge clamp philosophy as the
     * popover positioner; `fixed` positioning keeps these coords
     * viewport-relative.
     */
    const clampedLeft = Math.max(WINDOW_EDGE, Math.min(left, window.innerWidth - this.nodes.wrapper.offsetWidth - WINDOW_EDGE));
    const clampedTop = Math.max(WINDOW_EDGE, Math.min(top, window.innerHeight - this.nodes.wrapper.offsetHeight - WINDOW_EDGE));

    if (this.nodes.wrapper.style.left !== `${clampedLeft}px`) {
      this.nodes.wrapper.style.left = `${clampedLeft}px`;
    }
    if (this.nodes.wrapper.style.top !== `${clampedTop}px`) {
      this.nodes.wrapper.style.top = `${clampedTop}px`;
    }
  }

  /**
   * Scroll offset to add to placement math.
   *
   * Always 0. The wrapper is `position: fixed`, so its containing block is
   * the viewport regardless of Top-Layer promotion — and
   * `getBoundingClientRect()` is already viewport-relative. Adding `scrollY`
   * would double-count the offset and push the tooltip off-screen on any
   * scrolled page. Kept as a method (not inlined) so future placements have
   * a single chokepoint to revisit if the positioning model ever changes.
   */
  private getScrollTop(): number {
    return 0;
  }

  /**
   * Helper for making Elements with classname and attributes
   * @param  {string} tagName           - new Element tag name
   * @param  {Array<string>|string} classNames  - list or name of CSS classname(s)
   * @param  {object} attributes        - any attributes
   * @returns {HTMLElement}
   */
  private make(tagName: string, classNames: string | string[] | null = null, attributes: Record<string, unknown> = {}): HTMLElement {
    const el = document.createElement(tagName);

    if (Array.isArray(classNames)) {
      el.classList.add(...classNames);
    }

    if (typeof classNames === 'string') {
      el.classList.add(classNames);
    }

    for (const attrName in attributes) {
      if (Object.prototype.hasOwnProperty.call(attributes, attrName)) {
        (el as unknown as Record<string, unknown>)[attrName] = attributes[attrName];
      }
    }

    return el;
  }

  /**
   * Append one or several elements to the parent
   * @param  {Element|DocumentFragment} parent    - where to append
   * @param  {Element|Element[]} elements - element or elements list
   */
  private append(parent: Element | DocumentFragment, elements: Element | Element[] | DocumentFragment): void {
    if (Array.isArray(elements)) {
      elements.forEach((el) => parent.appendChild(el));
    } else {
      parent.appendChild(elements);
    }
  }

}

/**
 * Get singleton tooltip instance
 */
const getTooltip = (): Tooltip => {
  return Tooltip.getInstance();
};

/**
 * Show tooltip near element with specified content
 * @param {HTMLElement} element - target element to place tooltip near
 * @param {TooltipContent} content - tooltip content
 * @param {TooltipOptions} options - tooltip options
 */
export const show = (element: HTMLElement, content: TooltipContent, options?: HintOptions): void => {
  getTooltip().show(element, content, options ?? {});
};

/**
 * Show live feedback at once, skipping the hint delay. Only drag readouts and
 * gesture feedback may use it; see test/unit/architecture/hint-delay-law.test.ts.
 * @param {HTMLElement} element - target element to place tooltip near
 * @param {TooltipContent} content - tooltip content
 * @param {TooltipOptions} options - tooltip options
 */
export const showReadout = (element: HTMLElement, content: TooltipContent, options?: HintOptions): void => {
  getTooltip().showReadout(element, content, options ?? {});
};

/**
 * Hide tooltip
 */
export const hide = (): void => {
  getTooltip().hide();
};

/**
 * Show tooltip on hover after its wait, and on keyboard focus at once
 * @param {HTMLElement} element - target element to place tooltip near
 * @param {TooltipContent} content - tooltip content
 * @param {TooltipOptions} options - tooltip options
 */
export const onHover = (element: HTMLElement, content: TooltipContent, options?: HintOptions): void => {
  getTooltip().onHover(element, content, options ?? {});
};

/**
 * Move an open hint along with its moving trigger; nothing when that hint is not shown.
 * @param {HTMLElement} element - the trigger
 * @param {TooltipOptions} options - tooltip options
 */
export const follow = (element: HTMLElement, options?: HintOptions): void => {
  getTooltip().follow(element, options ?? {});
};

/**
 * Remove a hover tooltip bound with {@link onHover}
 * @param {HTMLElement} element - the trigger
 */
export const offHover = (element: HTMLElement): void => {
  getTooltip().offHover(element);
};

/**
 * Destroy tooltip instance and clean up
 */
export const destroy = (): void => {
  getTooltip().destroy();
};
