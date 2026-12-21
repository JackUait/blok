import { isEscapeConsumed, markEscapeConsumed } from '../consumed-escape';
import { hasEscapeLayer } from '../dismissable-layer';
import { isKeyboardModality, recordActionKey } from '../input-modality';

import type { PopoverAbstract } from './popover-abstract';

/**
 * Entry in the popover registry stack
 */
interface PopoverRegistryEntry {
  popover: PopoverAbstract;
  triggerElement: HTMLElement;
  /** Read by {@link PopoverAbstract.escapeRestoresPointerModality}. */
  openedByPointer: boolean;
}

/**
 * Whether a popover trigger is an interactive control (the "item" a user
 * clicks to open the popover) as opposed to an anchor-style trigger (a block
 * holder or toolbar wrapper passed only for positioning/dismissal geometry).
 * Only controls take part in same-trigger click suppression — swallowing
 * clicks inside an anchor-style trigger would break the content it wraps.
 */
const isInteractiveTriggerControl = (element: HTMLElement): boolean =>
  element.matches('button, [role="button"]');

/**
 * Eats the mousedown, mouseup and click (auxclick for a middle press, contextmenu for a
 * right one) that follow a swallowed pointerdown. Lives outside the registry's listeners:
 * closing the popover empties the stack, which removes those. Ends on the click, or on the
 * next pointerdown when the press made none. A right press on macOS fires its mouseup after
 * the contextmenu, so that one eats the contextmenu once and ends on the next pointerdown.
 * The contextmenu keeps its default: the browser's own menu still opens, as in Notion.
 * @param button - the pressed button
 * @param keepContextMenu - false: the contextmenu's default goes too (its word selection
 *   would focus the text under the press and close a held backdrop at once)
 */
const swallowRestOfPress = (button: number, keepContextMenu = true): void => {
  const last = ['click', 'auxclick', 'contextmenu'][button] ?? 'click';
  const types = ['mousedown', 'mouseup', last];
  const swallow = (event: Event): void => {
    if (event.type !== 'contextmenu' || !keepContextMenu) {
      event.preventDefault();
    }
    event.stopImmediatePropagation();
    if (event.type === 'contextmenu') {
      window.removeEventListener(last, swallow, true);
    } else if (event.type === last) {
      stop();
    }
  };
  const stop = (): void => {
    types.forEach(type => window.removeEventListener(type, swallow, true));
    window.removeEventListener('pointerdown', stop, true);
  };

  types.forEach(type => window.addEventListener(type, swallow, true));
  window.addEventListener('pointerdown', stop, true);
};

/**
 * Singleton registry that manages open popovers.
 * Enforces mutual exclusion (only one popover open at a time)
 * and handles click-outside-to-close behavior.
 */
export class PopoverRegistry {
  /**
   * Singleton instance
   */
  private static _instance: PopoverRegistry | null = null;

  /**
   * Returns the singleton instance, creating it if necessary
   */
  static get instance(): PopoverRegistry {
    if (PopoverRegistry._instance === null) {
      PopoverRegistry._instance = new PopoverRegistry();
    }

    return PopoverRegistry._instance;
  }

  /**
   * Resets the singleton for testing purposes.
   * Destroys the existing instance and creates a fresh one.
   */
  static resetForTests(): PopoverRegistry {
    PopoverRegistry._instance?.destroy();
    PopoverRegistry._instance = new PopoverRegistry();

    return PopoverRegistry._instance;
  }

  /**
   * Stack of currently registered popover entries
   */
  private stack: PopoverRegistryEntry[] = [];

  /**
   * Bound reference to the pointerdown handler for add/remove symmetry
   */
  private boundPointerDown: ((e: PointerEvent) => void) | null = null;

  /**
   * Bound reference to the capture-phase click handler for add/remove symmetry
   */
  private boundClickCapture: ((e: MouseEvent) => void) | null = null;

  /**
   * Trigger element of an already-open popover that the current pointer press
   * started on. Armed by {@link handleDocumentPointerDown}, consumed by
   * {@link handleDocumentClickCapture} to make that click a no-op.
   */
  private pressedOpenTrigger: HTMLElement | null = null;

  /**
   * Bound reference to the window capture-phase pointerdown handler that runs
   * the {@link PopoverAbstract.swallowsOutsideClick} backdrop
   */
  private boundBackdropPointerDown: ((e: PointerEvent) => void) | null = null;

  /**
   * Bound reference to the capture-phase keydown handler for add/remove symmetry
   */
  private boundKeyDown: ((e: KeyboardEvent) => void) | null = null;

  /**
   * Bound reference to the capture-phase focusin handler for add/remove symmetry
   */
  private boundFocusIn: ((e: FocusEvent) => void) | null = null;

  /**
   * Registers a popover with mutual exclusion.
   *
   * Closes existing sibling popovers, then adds the new one to the stack. A
   * popover that is a DOM descendant of an already-registered popover (a nested
   * submenu appended inside its parent) is treated as a child: registering it
   * does NOT close its ancestor, so the parent stays open beneath the child.
   * @param popover - the popover instance to register
   * @param triggerElement - the element that triggered this popover
   */
  public register(popover: PopoverAbstract, triggerElement: HTMLElement): void {
    const newElement: HTMLElement | undefined = popover.getElement?.();
    const existingEntries = [...this.stack];

    for (const entry of existingEntries) {
      if (entry.popover === popover) {
        continue;
      }

      /**
       * Keep ancestors open: if the entry's popover contains the newly
       * registered popover's element, the new one is a nested child. Closing
       * it here would wrongly tear down the parent chain.
       */
      if (newElement !== undefined && entry.popover.hasNode(newElement)) {
        continue;
      }

      entry.popover.hide();
      this.removeFromStack(entry.popover);
    }

    /**
     * Dedupe guard: a second show() without an intervening hide() must refresh
     * the existing entry instead of pushing a duplicate — otherwise a single
     * unregister leaves a stale entry and hasOpenPopovers() sticks true.
     */
    const existingIndex = this.stack.findIndex(entry => entry.popover === popover);

    if (existingIndex !== -1) {
      this.stack.splice(existingIndex, 1);
    }

    this.stack.push({ popover, triggerElement, openedByPointer: !isKeyboardModality() });
    this.ensureDocumentListener();
  }

  /**
   * Unregisters a popover, removing it from the stack.
   * Removes the document listener if the stack becomes empty.
   * @param popover - the popover instance to unregister
   */
  public unregister(popover: PopoverAbstract): void {
    this.removeFromStack(popover);

    if (this.stack.length === 0) {
      this.removeDocumentListener();
    }
  }

  /**
   * Closes the topmost popover on the stack by calling hide().
   * @returns true if a popover was closed, false if the stack was empty
   */
  public closeTopmost(): boolean {
    if (this.stack.length === 0) {
      return false;
    }

    const topmost = this.stack[this.stack.length - 1];
    const { triggerElement, openedByPointer } = topmost;

    // A menu that opted in closes an open submenu before itself. The type check is for test mocks.
    if (typeof topmost.popover.closeSubmenuOnEscape === 'function' && topmost.popover.closeSubmenuOnEscape()) {
      return true;
    }

    /**
     * Eagerly drop the entry so a second dismissal path cannot close it again.
     * The editor's keyboard controller and this registry's own capture-phase
     * Escape backstop both route through closeTopmost; a real popover's hide()
     * unregisters itself, but removing here also protects callers whose hide()
     * does not, keeping the close single. removeFromStack is idempotent, so the
     * subsequent unregister inside hide() is a no-op.
     */
    this.removeFromStack(topmost.popover);

    if (this.stack.length === 0) {
      this.removeDocumentListener();
    }

    // Every caller is an Escape press. The type check is for test mocks.
    if (typeof topmost.popover.hideOnEscape === 'function') {
      topmost.popover.hideOnEscape();
    } else {
      topmost.popover.hide();
    }

    /**
     * Return keyboard focus to the element that opened the popover (Radix
     * DismissableLayer restore-focus contract). Only when the trigger is still
     * in the document — a stale trigger would throw or steal focus.
     */
    if (triggerElement.isConnected) {
      if (openedByPointer && topmost.popover.escapeRestoresPointerModality) {
        recordActionKey();
      }
      triggerElement.focus();
    }

    return true;
  }

  /**
   * Checks whether any popovers are currently registered
   */
  public hasOpenPopovers(): boolean {
    return this.stack.length > 0;
  }

  /**
   * Checks whether the given element is (or is inside) the trigger element of
   * a currently-open popover. Trigger handlers use this to honor the
   * same-trigger law: activating the item that opened a popover while that
   * popover is still open must do nothing.
   * @param element - element to test against registered trigger elements
   */
  public isOpenTrigger(element: HTMLElement): boolean {
    return this.stack.some(
      entry => entry.triggerElement === element || entry.triggerElement.contains(element)
    );
  }

  /**
   * Whether the current pointer press started on the interactive trigger of an
   * already-open popover (armed by {@link handleDocumentPointerDown}, which
   * runs during pointerdown — before the mousedown/touchstart handlers that
   * consult this). Editor-level press handlers use it to leave the whole
   * gesture to the popover: moving the toolbar or switching the current block
   * on such a press would tear the popover down mid-gesture and the ensuing
   * click would re-open it with a visible flicker.
   */
  public isSameTriggerPressActive(): boolean {
    return this.pressedOpenTrigger !== null;
  }

  /**
   * The trigger of the open popover that holds a node.
   * @param node - node to look up
   * @returns that popover's trigger, or null when no open popover holds the node
   */
  public triggerOf(node: Node): HTMLElement | null {
    return this.stack.find(entry => entry.popover.hasNode(node))?.triggerElement ?? null;
  }

  /**
   * @returns the trigger of the topmost open popover, or null when none is open
   */
  public topmostTrigger(): HTMLElement | null {
    return this.stack[this.stack.length - 1]?.triggerElement ?? null;
  }

  /**
   * Cleans up the registry: removes the document listeners and clears the stack
   */
  public destroy(): void {
    this.removeDocumentListener();
    this.stack = [];
  }

  /**
   * Capture-phase Escape backstop. The editor's keyboard controller already
   * routes Escape to {@link closeTopmost} in the common case, but it bails out
   * for two situations where a popover can still be open: focus in a
   * non-popover input, and read-only mode (where the redactor keydown listener
   * isn't registered). This document-level capture handler covers both by
   * closing the topmost popover whenever one is open. In the common case the
   * keyboard controller has already closed it, so the stack is empty here and
   * this is a no-op.
   * @param event - the keydown event
   */
  private handleDocumentKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') {
      return;
    }

    /**
     * Another dismissal path already consumed this press (the dismissable-layer
     * stack preventDefaults when it dismisses). One Escape = one dismissal.
     */
    if (event.defaultPrevented || isEscapeConsumed(event)) {
      return;
    }

    /**
     * Defer to the dismissable-layer stack when it has an escape-participating
     * layer (toast/modal). Both registries attach capture-phase listeners on
     * document in unknowable order; this check makes the layer stack win in
     * both orderings, so a single Escape never peels a popover AND a layer.
     */
    if (hasEscapeLayer()) {
      return;
    }

    if (this.stack.length === 0) {
      return;
    }

    // A later Blok Escape handler (a row peek) skips a consumed press.
    markEscapeConsumed(event);
    this.closeTopmost();
  }

  /**
   * Capture-phase focusin handler. Closes the topmost popover when focus lands
   * outside its subtree — outside the popover element, its trigger, and its
   * active-descendant host (the combobox contentEditable that owns focus for
   * search-driven popovers such as the Toolbox). Mirrors Radix
   * DismissableLayer's focus-out dismissal.
   * @param event - the focusin event
   */
  private handleDocumentFocusIn(event: FocusEvent): void {
    const target = event.target;

    if (!(target instanceof Node)) {
      return;
    }

    const topmost = this.stack[this.stack.length - 1];

    if (topmost === undefined) {
      return;
    }

    if (topmost.popover.hasNode(target)) {
      return;
    }

    if (topmost.triggerElement.contains(target)) {
      return;
    }

    const focusHost = topmost.popover.getFocusHost?.() ?? null;

    if (focusHost !== null && (focusHost === target || focusHost.contains(target))) {
      return;
    }

    topmost.popover.hide();
  }

  /**
   * Handles pointerdown events on the document.
   * Walks the stack in reverse (topmost first). For each entry:
   * - If the click target is inside the popover, stop (click is inside).
   * - If the click target is inside the trigger element, stop (click is on
   *   trigger) — and when that trigger is an interactive control, arm
   *   same-trigger click suppression so the ensuing click is a no-op.
   * - Otherwise, close the popover by calling hide().
   * @param event - the pointerdown event
   */
  private handleDocumentPointerDown(event: PointerEvent): void {
    this.pressedOpenTrigger = null;

    const target = event.target;

    if (!(target instanceof Node)) {
      return;
    }

    const entriesToClose: PopoverRegistryEntry[] = [];

    for (const entry of [...this.stack].reverse()) {
      if (entry.popover.hasNode(target)) {
        break;
      }

      if (entry.triggerElement.contains(target)) {
        this.pressedOpenTrigger = isInteractiveTriggerControl(entry.triggerElement)
          ? entry.triggerElement
          : null;
        break;
      }

      entriesToClose.push(entry);
    }

    for (const entry of entriesToClose) {
      entry.popover.hide();
    }
  }

  /**
   * Backdrop for popovers with {@link PopoverAbstract.swallowsOutsideClick}. Runs at
   * window capture, before any page handler: when a primary press away closes such a
   * popover, it closes the same entries the bubble handler would and eats the rest of
   * the gesture, so the press does not act on what lies under it. A secondary press does
   * the same, so no other menu opens under the pointer. A middle press only reaches
   * nothing when a popover holds on it ({@link PopoverAbstract.holdsOnMiddleClick}).
   * @param event - the pointerdown event
   */
  private handleBackdropPointerDown(event: PointerEvent): void {
    const target = event.target;

    if (event.button > 2 || !(target instanceof Node)) {
      return;
    }

    const entriesToClose: PopoverRegistryEntry[] = [];

    for (const entry of [...this.stack].reverse()) {
      if (entry.popover.hasNode(target) || entry.triggerElement.contains(target)) {
        break;
      }
      entriesToClose.push(entry);
    }

    const releaseOwner = entriesToClose.find(entry => entry.popover.closesOnRelease !== null && entry.popover.getElement().isConnected);

    if (releaseOwner !== undefined && event.button !== 1) {
      event.preventDefault();
      event.stopImmediatePropagation();
      swallowRestOfPress(event.button, false);
      this.closeOnRelease(releaseOwner, entriesToClose);

      return;
    }

    // A popover no longer in the document (its editor was torn down) shows no backdrop.
    const backdrops = entriesToClose.filter(entry => entry.popover.swallowsOutsideClick && entry.popover.getElement().isConnected);
    const holds = backdrops.some(entry => entry.popover.holdsOnMiddleClick);

    if (backdrops.length === 0 || (event.button === 1 && !holds)) {
      return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();
    swallowRestOfPress(event.button);

    if (event.button === 1) {
      return;
    }

    for (const entry of entriesToClose) {
      entry.popover.hide();
    }

    const active = document.activeElement;

    if (active instanceof HTMLElement && active !== document.body) {
      active.blur();
    }
  }

  /**
   * The release of a press on a held backdrop ({@link PopoverAbstract.closesOnRelease}):
   * off every open popover it closes the popovers the press was away from, the owner
   * through its callback; on one it closes nothing.
   * @param owner - the entry whose popover holds the backdrop
   * @param entriesToClose - the entries the press was away from, top first
   */
  private closeOnRelease(owner: PopoverRegistryEntry, entriesToClose: PopoverRegistryEntry[]): void {
    const onRelease = (release: PointerEvent): void => {
      window.removeEventListener('pointerup', onRelease, true);
      window.removeEventListener('pointercancel', onCancel, true);

      const target = release.target;

      if (target instanceof Node && this.stack.some(entry => entry.popover.hasNode(target))) {
        return;
      }

      entriesToClose.filter(entry => entry !== owner).forEach(entry => entry.popover.hide());
      owner.popover.closesOnRelease?.();
    };
    const onCancel = (): void => {
      window.removeEventListener('pointerup', onRelease, true);
      window.removeEventListener('pointercancel', onCancel, true);
    };

    window.addEventListener('pointerup', onRelease, true);
    window.addEventListener('pointercancel', onCancel, true);
  }

  /**
   * Capture-phase click handler enforcing the same-trigger law: a click that
   * started (pointerdown) on the interactive trigger of an already-open
   * popover must do nothing. The popover neither closes (guaranteed by
   * {@link handleDocumentPointerDown} ignoring trigger presses) nor re-opens —
   * this swallow keeps the trigger's own click handler from running the open
   * path again, which would replay the popover's opening animation.
   * @param event - the click event
   */
  private handleDocumentClickCapture(event: MouseEvent): void {
    const pressedTrigger = this.pressedOpenTrigger;

    this.pressedOpenTrigger = null;

    if (pressedTrigger === null) {
      return;
    }

    const target = event.target;

    if (!(target instanceof Node)) {
      return;
    }

    if (!pressedTrigger.contains(target)) {
      return;
    }

    /**
     * The popover may have closed between press and click (e.g. via Escape or
     * a mouseup-driven handler); a click on a trigger with nothing open
     * anymore must behave normally.
     */
    if (!this.isOpenTrigger(pressedTrigger)) {
      return;
    }

    event.stopImmediatePropagation();
  }

  /**
   * Lazily adds the document listeners when there are entries in the stack.
   * Escape and focusin use the capture phase so they fire before the target's
   * own handlers can swallow the event.
   */
  private ensureDocumentListener(): void {
    if (this.boundPointerDown !== null) {
      return;
    }

    this.boundPointerDown = (e: PointerEvent): void => this.handleDocumentPointerDown(e);
    this.boundClickCapture = (e: MouseEvent): void => this.handleDocumentClickCapture(e);
    this.boundKeyDown = (e: KeyboardEvent): void => this.handleDocumentKeyDown(e);
    this.boundFocusIn = (e: FocusEvent): void => this.handleDocumentFocusIn(e);

    this.boundBackdropPointerDown = (e: PointerEvent): void => this.handleBackdropPointerDown(e);

    window.addEventListener('pointerdown', this.boundBackdropPointerDown, true);
    document.addEventListener('pointerdown', this.boundPointerDown);
    document.addEventListener('click', this.boundClickCapture, true);
    document.addEventListener('keydown', this.boundKeyDown, true);
    document.addEventListener('focusin', this.boundFocusIn, true);
  }

  /**
   * Removes the document listeners
   */
  private removeDocumentListener(): void {
    this.pressedOpenTrigger = null;

    if (this.boundPointerDown !== null) {
      document.removeEventListener('pointerdown', this.boundPointerDown);
      this.boundPointerDown = null;
    }

    if (this.boundBackdropPointerDown !== null) {
      window.removeEventListener('pointerdown', this.boundBackdropPointerDown, true);
      this.boundBackdropPointerDown = null;
    }

    if (this.boundClickCapture !== null) {
      document.removeEventListener('click', this.boundClickCapture, true);
      this.boundClickCapture = null;
    }

    if (this.boundKeyDown !== null) {
      document.removeEventListener('keydown', this.boundKeyDown, true);
      this.boundKeyDown = null;
    }

    if (this.boundFocusIn !== null) {
      document.removeEventListener('focusin', this.boundFocusIn, true);
      this.boundFocusIn = null;
    }
  }

  /**
   * Removes a popover from the stack by reference
   * @param popover - popover to remove
   */
  private removeFromStack(popover: PopoverAbstract): void {
    const index = this.stack.findIndex(entry => entry.popover === popover);

    if (index !== -1) {
      this.stack.splice(index, 1);
    }
  }
}
