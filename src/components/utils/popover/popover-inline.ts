import { DATA_ATTR } from '../../constants/data-attributes';
import { Flipper } from '../../flipper';
import { isMobileScreen, keyCodes } from '../../utils';
import { twMerge } from '../tw';

import type { PopoverItem } from './components/popover-item';
import { PopoverItemDefault, PopoverItemType , css as popoverItemCls } from './components/popover-item';
import { PopoverItemHtml } from './components/popover-item/popover-item-html/popover-item-html';
import { PopoverDesktop } from './popover-desktop';
import { sheetOver } from './popover-sheet';
import { css, cssInline, CSSVariables, getNestedLevelAttrValue } from './popover.const';

import type { PopoverParams } from '@/types/utils/popover/popover';
import { PopoverEvent } from '@/types/utils/popover/popover-event';



/**
 * Horizontal popover that is displayed inline with the content
 * @internal
 */
export class PopoverInline extends PopoverDesktop {
  /**
   * The bar shows on every text selection, so locking would block scrolling
   * while reading. Its dropdowns are plain desktop popovers and still lock.
   */
  protected override get locksPageScroll(): boolean {
    return false;
  }

  /**
   * Returns true if a nested popover is currently open
   */
  public get hasNestedPopoverOpen(): boolean {
    return this.nestedPopover !== null && this.nestedPopover !== undefined;
  }

  /**
   * Closes the nested popover if one is open
   */
  public closeNestedPopover(): void {
    this.destroyNestedPopoverIfExists();
  }

  /**
   * Inline-specific close cleanup, run by the base
   * {@link PopoverAbstract.hide} via the `onHide` template-method hook. The
   * inline toolbar previously re-implemented `hide()` as an arrow field and
   * forgot base steps (it never removed `data-blok-popover-opened`, so
   * `isShown` stayed true, and it skipped desktop-state resets). Extending
   * the base hide path through this hook keeps that base cleanup while still
   * restoring the inline styles.
   */
  protected override onHide(): void {
    // Desktop cleanup (nested popover teardown, flipper deactivate, etc.).
    super.onHide();

    // Reset to closed inline styles
    this.nodes.popover.className = twMerge(cssInline.popover);
    if (this.nodes.popoverContainer) {
      this.nodes.popoverContainer.className = twMerge(
        css.popoverContainer,
        cssInline.popoverContainer
      );
      this.nodes.popoverContainer.style.height = '';
    }
  }

  /**
   * Constructs the instance
   * @param params - instance parameters
   */
  constructor(params: PopoverParams) {
    const isHintEnabled = !isMobileScreen();

    /**
     * Create a custom Flipper for inline toolbar that only responds to vertical navigation.
     * Left/Right arrow keys should have no effect in the inline toolbar.
     * Navigation is done via Up/Down arrows and Tab/Shift+Tab.
     */
    const inlineFlipper = new Flipper({
      focusedItemClass: popoverItemCls.focused,
      allowedKeys: [
        keyCodes.TAB,
        keyCodes.UP,
        keyCodes.DOWN,
        keyCodes.ENTER,
      ],
    });

    super(
      {
        ...params,
        items: params.items.map(item => 'children' in item && item.children !== undefined
          ? { ...item, children: { ...item.children, placement: item.children.placement ?? 'over' } }
          : item),
        flipper: inlineFlipper,
      },
      {
        [PopoverItemType.Default]: {
          /**
           * We use button instead of div here to fix bug associated with focus loss (which leads to selection change) on click in safari
           * @todo figure out better way to solve the issue
           */
          wrapperTag: 'button',
          hint: {
            position: 'top',
            enabled: isHintEnabled,
          },
          /**
           * Inline tools display icons without titles, so no gap is needed
           */
          iconWithGap: false,
          /**
           * Mark items as inline for styling
           */
          isInline: true,
        },
        [PopoverItemType.Html]: {
          hint: {
            position: 'top',
            enabled: isHintEnabled,
          },
          isInline: true,
        },
        [PopoverItemType.Separator]: {
          isInline: true,
        },
      }
    );

    // Apply inline popover root styles
    this.nodes.popover.className = twMerge(cssInline.popover);

    // Apply inline container styles
    if (this.nodes.popoverContainer) {
      this.nodes.popoverContainer.className = twMerge(
        css.popoverContainer,
        cssInline.popoverContainer
      );
    }

    // The values show() writes when the card is not flipped. Both inherit to
    // every row, so a change after show()'s placement read restyles the card
    // again. top-0 pins the card and '0px' equals the base '0', so the
    // placement read does not move.
    this.nodes.popover.style.setProperty(CSSVariables.PopoverTop, '0px');
    this.nodes.popover.style.setProperty(CSSVariables.PopoverLeft, '0px');

    // Keep configured tool order while allowing narrow screens to wrap.
    if (this.nodes.items) {
      this.nodes.items.className = twMerge(css.items, cssInline.items);
    }
    this.styleConvertControl();

    // Mark as inline popover for any remaining CSS (deprecated, but kept for backwards compatibility)
    this.nodes.popover.setAttribute(DATA_ATTR.popoverInline, '');

    this.flipper?.setHandleContentEditableTargets(true);

    /**
     * If active popover item has children, show them.
     * This is needed to display link url text (which is displayed as a nested popover content)
     * once you select <a> tag content in text
     */
    this.items
      .forEach((item) => {
        if (!(item instanceof PopoverItemDefault) && !(item instanceof PopoverItemHtml)) {
          return;
        }

        if (item.hasChildren && item.isChildrenOpen) {
          this.showNestedItems(item);
        }
      });

  }

  /**
   * Conversion keeps its label and fixed icon box beside the icon-only tools.
   */
  private styleConvertControl(): void {
    const root = this.nodes.popover;

    for (const convertEl of root.querySelectorAll(`[${DATA_ATTR.itemName}="convert-to"]`)) {
      // group/convert is named so only row hover, not whole-card hover,
      // drives the chevron motion below.
      convertEl.className = twMerge(convertEl.className, 'col-span-full w-auto max-w-full min-w-0 px-2 gap-2 group/convert');

      for (const icon of convertEl.querySelectorAll('[data-blok-testid="popover-item-icon"]')) {
        icon.className = popoverItemCls.icon;
      }

      convertEl
        .querySelectorAll('[data-blok-testid="popover-item-title"]')
        .forEach((title) => {
          title.classList.replace('font-medium', 'font-normal');
          title.classList.replace('text-[13px]', 'text-[14px]');
        });

      convertEl
        .querySelectorAll('[data-blok-testid="popover-item-chevron-right"]')
        .forEach((chevron) => chevron.classList.add(
          'ml-auto',
          'text-icon-soft',
          'transition-transform',
          'duration-150',
          'ease-out',
          'can-hover:group-hover/convert:translate-x-0.5',
          'group-data-[blok-popover-item-children-open]/convert:translate-x-0.5',
          'group-data-[blok-popover-item-children-open]/convert:text-icon'
        ));
    }

    for (const askAi of root.querySelectorAll(`[${DATA_ATTR.itemName}="askAi"]`)) {
      askAi.classList.add('col-span-full');
    }

    root
      .querySelectorAll('[data-blok-testid="popover-item-separator"]')
      .forEach((separator) => separator.setAttribute('aria-orientation', 'horizontal'));
  }

  /**
   * Returns visible element offset top
   */
  public get offsetLeft(): number {
    if (this.nodes.popoverContainer === null) {
      return 0;
    }

    return this.nodes.popoverContainer.offsetLeft;
  }

  /**
   * Open popover
   */
  public override show(): void {
    // pointer-events inherits, so flipping it after show()'s placement read
    // restyles every row again. It does not change layout, and nothing hit
    // tests the card before show() returns.
    this.nodes.popoverContainer?.classList.replace('pointer-events-none', 'pointer-events-auto');
    super.show();

    // Apply inline opened styles to root
    this.nodes.popover.className = twMerge(cssInline.popover, 'inline-block');

    // Apply inline container opened styles (no animation for inline)
    if (this.nodes.popoverContainer) {
      this.nodes.popoverContainer.className = twMerge(
        css.popoverContainer,
        css.popoverContainerOpened,
        cssInline.popoverContainer,
        cssInline.popoverContainerOpened
      );

      // Measure wrapped rows rather than assuming a single-row height.
    }

    const container = this.nestingLevel === 0 ? this.nodes.popoverContainer : null;

    // Layout size, not getBoundingClientRect: the entrance has just started at
    // scale(0.98), and the positioner reads the size set here.
    if (container) {
      const width = `${container.offsetWidth}px`;
      const heightPx = `${container.offsetHeight}px`;

      this.nodes.popover.style.width = width;
      this.nodes.popover.style.height = heightPx;
    }

    queueMicrotask(() => {
      this.flipper?.deactivate();
      this.flipper?.activate(this.flippableElements);
    });
  }

  /**
   * Disable hover event handling.
   * Overrides parent's class behavior
   */
  protected override handleHover(): void {
    return;
  }

  /**
   * Disable mouse-leave event handling.
   * Inline toolbar uses click-to-toggle for nested popovers, not hover.
   */
  protected override handleMouseLeave(): void {
    return;
  }

  /**
   * A menu opened by a click stays when the pointer leaves it. The link field
   * shrinks after a pick, so a resting pointer leaves it without moving.
   */
  protected override scheduleNestedClose(): void {
    return;
  }

  /**
   * Sets CSS variable with position of item near which nested popover should be displayed.
   * Is used to position nested popover right below clicked item
   * @param nestedPopoverEl - nested popover element
   * @param item – item near which nested popover should be displayed
   */
  protected override setTriggerItemPosition(
    nestedPopoverEl: HTMLElement,
    item: PopoverItemDefault
  ): void {
    const itemEl = item.getElement();
    const itemOffsetLeft = itemEl ? itemEl.offsetLeft : 0;
    const totalLeftOffset = this.offsetLeft + itemOffsetLeft;

    nestedPopoverEl.style.setProperty(
      CSSVariables.TriggerItemLeft,
      totalLeftOffset + 'px'
    );
  }

  /**
   * Handles displaying nested items for the item.
   * Overriding in order to add toggling behaviour
   * @param item – item to toggle nested popover for
   */
  protected override showNestedItems(item: PopoverItemDefault | PopoverItemHtml): void {
    if (this.nestedPopoverTriggerItem === item) {
      // Toggling shut is a click, so the trigger must not keep the focus cursor.
      this.destroyNestedPopoverIfExists(false);

      this.nestedPopoverTriggerItem = null;

      return;
    }

    super.showNestedItems(item);
  }

  /**
   * Creates and displays nested popover for specified item.
   * Is used only on desktop
   * @param item - item to display nested popover by
   */
  protected showNestedPopoverForItem(item: PopoverItem): PopoverDesktop {
    if (isMobileScreen()) {
      return this.showSheetForItem(item);
    }
    const nestedPopover = super.showNestedPopoverForItem(item);
    const nestedPopoverEl = nestedPopover.getElement();

    nestedPopover.flipper?.setHandleContentEditableTargets(true);

    // Apply nested inline styles to the nested popover container
    const nestedContainer = nestedPopoverEl.querySelector(`[${DATA_ATTR.popoverContainer}]`);
    if (nestedContainer) {
      // No top padding: the nested item menu's first item sits flush to the top edge,
      // matching the desktop popover. px/pb come from the shared opened state.
      nestedContainer.className = twMerge(
        nestedContainer.className,
        'h-fit px-(--blok-space-1) pb-0 flex-col',
      );
    }

    // Apply nested inline styles to the items container. No explicit width:
    // flex stretch sizes the element including its scrollbar-gutter margin
    // offsets, whereas `w-full` pins it to the container content box and
    // strands the scrollbar 8px from the popover edge instead of 2px.
    const nestedItems = nestedPopoverEl.querySelector(`[${DATA_ATTR.popoverItems}]`);
    if (nestedItems) {
      nestedItems.className = twMerge(nestedItems.className, 'block');
    }

    /**
     * We need to add data attribute with nesting level, which will help position nested popover.
     * Currently only 'level-1' is used
     */
    nestedPopoverEl.setAttribute(DATA_ATTR.nestedLevel, getNestedLevelAttrValue(nestedPopover.nestingLevel));

    // The shared desktop placement clamps dropdowns to the viewport.

    return nestedPopover;
  }

  /** On a phone the list of a tool is a full sheet over the text. */
  private showSheetForItem(item: PopoverItem): PopoverDesktop {
    const anchor = item.getElement() ?? this.nodes.popover;
    const sheet = sheetOver(anchor, {
      items: item.children.filter((child) => !('searchOnly' in child && child.searchOnly === true)),
      class: item.childrenClass,
      flippable: item.isChildrenFlippable,
      searchable: item.isChildrenSearchable,
      messages: item.childrenSearchPlaceholder === undefined ? this.messages : { ...this.messages, search: item.childrenSearchPlaceholder },
    }, { title: item.childrenTitle ?? anchor.getAttribute('aria-label') ?? anchor.textContent?.trim() ?? '', close: this.messages.close ?? '' }, true);

    this.nestedPopover = sheet;
    item.onChildrenOpen();
    sheet.on(PopoverEvent.ClosedOnActivate, this.closeOnNestedActivate);
    sheet.on(PopoverEvent.Closed, this.dropClosedSheet);
    sheet.show();

    return sheet;
  }

  private readonly dropClosedSheet = (): void => this.destroyNestedPopoverIfExists(false);

  protected override destroyNestedPopoverIfExists(restoreFocus = true): void {
    // Closing the sheet here would call back into this teardown.
    this.nestedPopover?.off(PopoverEvent.Closed, this.dropClosedSheet);
    super.destroyNestedPopoverIfExists(restoreFocus);
  }

  /**
   * Overrides default item click handling.
   * Helps to close nested popover once other item is clicked.
   * @param item - clicked item
   */
  protected override handleItemClick(item: PopoverItem): void {
    if (item !== this.nestedPopoverTriggerItem) {
      /**
       * In case tool had special handling for toggling button (like link tool which modifies selection)
       * we need to call handleClick on nested popover trigger item
       */
      this.nestedPopoverTriggerItem?.handleClick();

      /**
       * Then close the nested popover. This path is a click on another tool,
       * so the trigger must not keep the focus cursor.
       */
      this.destroyNestedPopoverIfExists(false);
    }

    super.handleItemClick(item);
  }

}
