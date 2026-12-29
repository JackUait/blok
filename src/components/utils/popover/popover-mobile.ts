import { DATA_ATTR } from '../../constants/data-attributes';
import { Flipper } from '../../flipper';
import { keyCodes } from '../../utils';
import { isKeyboardModality } from '../input-modality';
import { twMerge } from '../tw';

import { PopoverHeader } from './components/popover-header';
import type { PopoverItem, PopoverItemParams } from './components/popover-item';
import { PopoverItemDefault, css as popoverItemCls, PopoverItemType } from './components/popover-item';
import { PopoverItemHtml } from './components/popover-item/popover-item-html/popover-item-html';
import { PopoverAbstract } from './popover-abstract';
import { css } from './popover.const';
import { PopoverStatesHistory } from './utils/popover-states-history';

import type { PopoverMobileNodes, PopoverParams } from '@/types/utils/popover/popover';
import { markSheetCards, SHEET_EXIT_TIMEOUT, SheetForm } from './sheet-form';




/**
 * Mobile Popover.
 * On mobile devices Popover behaves like a fixed panel at the bottom of screen. Nested item appears like "pages" with the "back" button
 */
export class PopoverMobile extends PopoverAbstract<PopoverMobileNodes> {
  /**
   * Reference to popover header if exists
   */
  private header: PopoverHeader | undefined | null;

  /**
   * History of popover states for back navigation.
   * Is used for mobile version of popover,
   * where we can not display nested popover of the screen and
   * have to render nested items in the same popover switching to new state
   */
  private history = new PopoverStatesHistory();

  /**
   * Flag that indicates if popover is hidden
   */
  private isHidden = true;

  /**
   * Flipper - drives keyboard navigation (arrows/Tab/Enter) over the sheet's
   * items. Reused across page swaps: re-activated with the new item list when
   * the sheet navigates into or out of a nested "page".
   */
  private flipper: Flipper;

  private readonly form: SheetForm;

  /**
   * Element that had DOM focus before the sheet opened (usually the
   * contenteditable block holding the caret). Focus is returned to it when
   * the sheet closes, so keyboard and AT users are not stranded.
   */
  private previouslyFocusedElement: HTMLElement | null = null;

  /**
   * Construct the instance
   * @param params - popover params
   */
  constructor(params: PopoverParams) {
    super({ ...params, animateClose: true }, {
      [PopoverItemType.Default]: {
        hint: {
          enabled: false,
        },
      },
      [PopoverItemType.Html]: {
        hint: {
          enabled: false,
        },
      },
    });

    this.form = new SheetForm({
      popover: this.nodes.popover,
      container: this.nodes.popoverContainer,
      canGrow: () => this.nodes.items.scrollHeight > this.nodes.items.clientHeight,
      onClose: () => this.hide(),
      from: () => [this.params.trigger, this.previouslyFocusedElement],
    });
    this.nodes.overlay = this.form.overlay;

    /* Save state to history for proper navigation between nested and parent popovers */
    this.history.push({ items: params.items });

    this.drawHeader();

    // Apply mobile-specific classes to container
    this.nodes.popoverContainer.className = twMerge(
      css.popoverContainer,
      css.popoverContainerMobile
    );

    // Keep the scroll region focusable for accessibility checks while inert
    // keeps the closed sheet out of sequential focus navigation.
    this.nodes.items.tabIndex = 0;
    // The card would cut the list's own ring. The row under the cursor has it.
    this.nodes.items.classList.add('outline-hidden');
    this.setSheetInert(true);

    this.flipper = new Flipper({
      items: this.flippableElements,
      focusedItemClass: popoverItemCls.focused,
      // Mirror the flipper's virtual focus onto the really-focused items
      // wrapper so screen readers can follow keyboard navigation.
      activeDescendantHost: this.nodes.items,
      allowedKeys: [
        keyCodes.TAB,
        keyCodes.UP,
        keyCodes.DOWN,
        keyCodes.ENTER,
        keyCodes.RIGHT,
        keyCodes.LEFT,
      ],
      // The arrow toward the inline start (ArrowLeft, ArrowRight in RTL) mirrors
      // the header back button: step out of a nested page.
      onArrowLeft: () => this.navigateBack(),
    });
    this.flipper.onFlip(() => this.nodes.popover.setAttribute(DATA_ATTR.keyboardNavigated, ''));
  }

  protected override onTabsChange(): void {
    super.onTabsChange();
    this.markCards();

    if (this.flipper.isActivated) {
      this.flipper.deactivate();
      this.flipper.activate(this.flippableElements);
    }
  }

  /**
   * Returns the list of item elements available for keyboard navigation.
   */
  private get flippableElements(): HTMLElement[] {
    return this.items
      .flatMap(item => this.getFlippableElementsForItem(item))
      .filter((element): element is HTMLElement => element !== null && element !== undefined);
  }

  /**
   * Resolves the navigable element(s) for a single item, skipping separators
   * and disabled items.
   * @param item - popover item to resolve elements for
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

    if (!(item instanceof PopoverItemDefault) || item.isDisabled) {
      return [];
    }

    const element = item.getElement();

    return element ? [ element ] : [];
  }

  /**
   * Steps one level back in the sheet's page history (mirrors the header back
   * button). No-op at the root level, where there is nothing to go back to.
   */
  private navigateBack(): void {
    if (this.history.currentTitle === undefined) {
      return;
    }

    this.history.pop();
    this.updateItemsAndHeader(this.history.currentItems, this.history.currentTitle);
    this.form.setPages(this.history.depth, () => this.navigateBack());
  }

  /**
   * Open popover
   */
  public show(): void {
    this.previouslyFocusedElement = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

    this.form.showOverlay();

    super.show();

    this.form.open();

    this.isHidden = false;
    this.setSheetInert(false);

    // Move focus into the sheet so keyboard users land on the first item
    // (Radix Dialog/Drawer behaviour). The flipper drives virtual focus over
    // the current page's items.
    this.flipper.activate(this.flippableElements);
    this.placeInitialCursor();

    // Take real DOM focus so keydowns target the sheet (not the block behind
    // it) and AT perceives focus as inside the dialog.
    this.nodes.items.focus();
  }

  /**
   * Places the focus cursor on the first item, unless the sheet was reached by
   * a tap. The cursor is a keyboard affordance, so a sheet opened or navigated
   * with the finger starts with no row highlighted — the desktop popover makes
   * the same call in `focusInitialElement`.
   */
  private placeInitialCursor(): void {
    if (this.params.autoFocusFirstItem === false) {
      return;
    }

    if (!isKeyboardModality()) {
      return;
    }

    this.flipper.focusItem(0, { skipNextTab: true });
  }

  /**
   * Mirrors the closed-sheet inert state onto both panes. The tab strip is
   * mounted outside the items container, so it needs the flag of its own or it
   * stays in the tab order while the sheet is closed.
   * @param isInert - true while the sheet is closed
   */
  private setSheetInert(isInert: boolean): void {
    this.nodes.items.inert = isInert;

    if (this.tabStrip !== null) {
      this.tabStrip.inert = isInert;
    }
  }

  /**
   * Closes popover
   */
  public hide(): void {
    if (this.isHidden) {
      return;
    }

    super.hide();

    this.form.close();
    this.flipper.deactivate();
    this.nodes.popover.removeAttribute(DATA_ATTR.keyboardNavigated);
    this.setSheetInert(true);

    this.restorePreviousFocus();

    this.history.reset();
    this.form.setPages(0, () => this.navigateBack());

    this.isHidden = true;
  }

  protected override get exitTimeout(): number {
    return SHEET_EXIT_TIMEOUT;
  }

  /** The sheet has left the window: it is a closed card again. */
  protected override onCloseSettled(): void {
    super.onCloseSettled();
    this.form.reset();
  }

  /**
   * Clears memory
   */
  public destroy(): void {
    this.form.destroy();
    this.flipper.deactivate();

    this.restorePreviousFocus();

    super.destroy();
  }

  /**
   * Returns DOM focus to the element that was focused before the sheet
   * opened, if it is still attached to the document.
   */
  private restorePreviousFocus(): void {
    const previous = this.previouslyFocusedElement;

    this.previouslyFocusedElement = null;

    if (previous !== null && previous.isConnected) {
      previous.focus();
    }
  }

  /**
   * Handles displaying nested items for the item
   * @param item – item to show nested popover for
   */
  protected override showNestedItems(item: PopoverItemDefault): void {
    /** Show nested items */
    this.updateItemsAndHeader(item.children, item.title, item.isChildrenFlippable);

    this.history.push({
      title: item.title,
      items: item.children,
    });
    this.form.setPages(this.history.depth, () => this.navigateBack());

    item.onChildrenOpen();
  }

  /**
   * Draws the header of the current page.
   * @param title - name of a nested page. The first page takes the menu's own name and has no way back
   */
  private drawHeader(title?: string): void {
    this.header?.destroy();
    this.header = new PopoverHeader({
      text: title ?? this.params.messages?.actions ?? '',
      ...(title === undefined ? {} : { backButtonLabel: this.messages.back, onBackButtonClick: () => this.navigateBack() }),
      close: { label: this.messages.close ?? '', onClick: () => this.hide() },
    });
    const element = this.header.getElement();

    if (element !== null) {
      this.form.head.append(element);
    }
  }

  protected override appendItemElements(): void {
    super.appendItemElements();
    this.markCards();
  }

  public override toggleItemHiddenByName(name: string, isHidden: boolean): void {
    super.toggleItemHiddenByName(name, isHidden);
    this.markCards();
  }

  private markCards(): void {
    markSheetCards(this.nodes.items.children, (part) => part.hasAttribute(DATA_ATTR.popoverItem) && !part.hasAttribute(DATA_ATTR.popoverItemHtml));
  }

  /**
   * Removes rendered popover items and header and displays new ones
   * @param items - new popover items
   * @param title - new popover header text
   * @param flippable - whether the page uses menu keyboard navigation
   */
  private updateItemsAndHeader(items: PopoverItemParams[], title?: string, flippable = true): void {
    this.form.setFull(title !== undefined);

    this.drawHeader(title);

    // Name the sheet's menu by its header title (aria-labelledby), and drop the
    // association when returning to the header-less root page.
    if (title !== undefined && this.header !== null && this.header !== undefined) {
      this.nodes.items.setAttribute('aria-labelledby', this.header.getTitleId());
    } else {
      this.nodes.items.removeAttribute('aria-labelledby');
    }

    // Announce the page the user just navigated to. The header title names a
    // nested page; the root page has no title so nothing is announced.
    if (title !== undefined) {
      this.announcePageTitle(title);
    }

    /** Re-render items */
    this.items.forEach(item => item.getMountElement?.()?.remove());

    this.items = this.buildItems(items);

    this.appendItemElements();

    // Re-activate the flipper over the freshly-rendered page so keyboard
    // navigation keeps working after the swap, and move focus to the first item.
    this.flipper.deactivate();

    if (flippable) {
      this.flipper.activate(this.flippableElements);
      this.placeInitialCursor();
    }
  }

  /**
   * Writes the current page title into the visually-hidden results announcer so
   * screen readers hear the page change during in-place sheet navigation.
   * @param title - title of the page navigated to
   */
  private announcePageTitle(title: string): void {
    const announcer = this.nodes.resultsAnnouncer;

    if (announcer === undefined) {
      return;
    }

    announcer.textContent = title;
  }
}
