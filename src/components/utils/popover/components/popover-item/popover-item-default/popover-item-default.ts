import { DATA_ATTR } from '../../../../../constants/data-attributes';
import { IconChevronRight16, IconDotsHorizontal16, IconMenu16 } from '../../../../../icons';
import { makeShortcutHtml, shortcutToAriaKeyshortcuts, shortcutToReadable } from '../../../../key-icon';
import { log } from '../../../../logger';
import { startListReorder } from '../../../../list-reorder';
import { restUntilPointerMoves } from '../../../../rest-until-pointer-moves';
import { onHover } from '../../../../tooltip';
import { twMerge } from '../../../../tw';
import { PopoverItem } from '../popover-item';

import { css, cssInline, cssNestedInline } from './popover-item-default.const';

import type {
  PopoverItemDefaultParams,
  PopoverItemRenderParamsMap,
  PopoverItemType
} from '@/types/utils/popover/popover-item';

/**
 * Represents single popover item node
 * @todo replace multiple make() usages with constructing separate instances
 * @todo split regular popover item and popover item with confirmation to separate classes
 */
export class PopoverItemDefault extends PopoverItem {
  /**
   * True if item is disabled and hence not clickable
   */
  public get isDisabled(): boolean {
    return this.params.isDisabled === true;
  }

  /**
   * Exposes popover item toggle parameter
   */
  public get toggle(): boolean | string | undefined {
    return this.params.toggle;
  }

  /**
   * Item title
   */
  public get title(): string | undefined {
    return this.params.title;
  }

  /**
   * English title for multilingual search fallback
   */
  public get englishTitle(): string | undefined {
    return this.params.englishTitle;
  }

  /**
   * Additional search terms for this item
   */
  public get searchTerms(): string[] | undefined {
    return this.params.searchTerms;
  }

  /**
   * True if confirmation state is enabled for popover item
   */
  public get isConfirmationStateEnabled(): boolean {
    return this.confirmationState !== null;
  }

  /**
   * Title shown while the item is in confirmation mode ("click again to
   * confirm" prompt). Undefined when the item is not awaiting confirmation.
   * Used by the popover to announce the mode change to screen readers.
   */
  public get confirmationTitle(): string | undefined {
    return this.confirmationState?.title;
  }

  /**
   * True if item is focused in keyboard navigation process
   */
  public get isFocused(): boolean {
    if (this.nodes.root === null) {
      return false;
    }

    return this.nodes.root.hasAttribute(DATA_ATTR.focused);
  }


  /**
   * Item html elements
   */
  private nodes: {
    root: null | HTMLElement;
    icon: null | HTMLElement;
    titleEl: null | HTMLElement;
    secondaryLabelEl: null | HTMLElement;
    searchSuffixEl: null | HTMLElement;
    chevron: null | HTMLElement;
  } = {
      root: null,
      icon: null,
      titleEl: null,
      secondaryLabelEl: null,
      searchSuffixEl: null,
      chevron: null,
    };

  /**
   * If item is in confirmation state, stores confirmation params such as icon, label, onActivate callback and so on
   */
  private confirmationState: PopoverItemDefaultParams | null = null;

  /**
   * Render params passed during construction, stored for re-rendering
   */
  private readonly renderParams: PopoverItemRenderParamsMap[PopoverItemType.Default];

  /**
   * Constructs popover item instance
   * @param params - popover item construction params
   * @param renderParams - popover item render params.
   * The parameters that are not set by user via popover api but rather depend on technical implementation
   */
  constructor(protected readonly params: PopoverItemDefaultParams, renderParams?: PopoverItemRenderParamsMap[PopoverItemType.Default]) {
    super(params);

    this.renderParams = renderParams;
    this.nodes.root = this.createRootElement(params, renderParams);
  }

  /**
   * Returns popover item root element
   */
  public getElement(): HTMLElement | null {
    return this.nodes.root;
  }

  /**
   * Called on popover item click
   */
  public handleClick(): void {
    if (this.isConfirmationStateEnabled && this.confirmationState !== null) {
      this.activateOrEnableConfirmationMode(this.confirmationState);

      return;
    }

    this.activateOrEnableConfirmationMode(this.params);
  }

  /**
   * Toggles item active state
   * @param isActive - true if item should strictly should become active
   */
  public toggleActive(isActive?: boolean): void {
    if (this.nodes.root === null) {
      return;
    }

    const currentlyActive = this.nodes.root.hasAttribute(DATA_ATTR.popoverItemActive);
    const shouldBeActive = isActive !== undefined ? isActive : !currentlyActive;

    this.setActive(shouldBeActive);
  }

  /**
   * Keeps the trigger looking selected (and reported as expanded) while its
   * submenu is on screen.
   */
  public override onChildrenOpen(): void {
    super.onChildrenOpen();

    this.nodes.root?.setAttribute(DATA_ATTR.popoverItemChildrenOpen, 'true');
    this.nodes.root?.setAttribute('aria-expanded', 'true');
  }

  /**
   * Drops the selected/expanded state once the submenu is closed.
   */
  public override onChildrenClose(): void {
    super.onChildrenClose();

    this.nodes.root?.removeAttribute(DATA_ATTR.popoverItemChildrenOpen);
    this.nodes.root?.setAttribute('aria-expanded', 'false');
  }

  /**
   * Toggles item hidden state
   * @param isHidden - true if item should be hidden
   */
  public override toggleHidden(isHidden: boolean): void {
    this.setHidden(isHidden);
  }

  /**
   * Shows the search suffix in search results only.
   * @param shown - true while a query filters the list
   */
  public toggleSearchSuffix(shown: boolean): void {
    // Every close sends false; writing the same value still restyles the row.
    if (this.nodes.searchSuffixEl !== null && this.nodes.searchSuffixEl.hidden === shown) {
      this.nodes.searchSuffixEl.hidden = !shown;
    }
  }

  /**
   * Shows a spinner while the item's action waits, e.g. on a host's backend.
   * @param isBusy - true while waiting
   */
  public setBusy(isBusy: boolean): void {
    const root = this.nodes.root;

    if (root === null) {
      return;
    }

    root.querySelector('[data-blok-testid="popover-item-spinner"]')?.remove();
    root.removeAttribute('aria-busy');

    if (!isBusy) {
      return;
    }

    const spinner = document.createElement('div');

    // Neutral ink: a busy item is not a selected one, so no blue.
    spinner.className = 'ms-auto size-3.5 shrink-0 rounded-full border-2 border-solid [border-color:color-mix(in_srgb,var(--blok-icon-soft)_14%,transparent)] [border-top-color:var(--blok-icon-soft)] animate-[blok-image-retry-spin_0.9s_linear_infinite]';
    spinner.setAttribute('data-blok-testid', 'popover-item-spinner');
    spinner.setAttribute('aria-hidden', 'true');
    root.setAttribute('aria-busy', 'true');
    root.appendChild(spinner);
    this.markDestructiveParts(root);
  }

  /**
   * Resets popover item to its original state
   */
  public reset(): void {
    if (this.isConfirmationStateEnabled) {
      this.disableConfirmationMode();
    }
  }

  /**
   * Method called once item becomes focused during keyboard navigation
   */
  public onFocus(): void {
    this.disableSpecialHoverAndFocusBehavior();
  }


  /**
   * Notion's sortable list (startListReorder): the row drags among the rows of its group in the same list.
   * The click a release makes is swallowed, so a drag never activates the row.
   */
  private makeSortable(root: HTMLElement, sortable: NonNullable<PopoverItemDefaultParams['sortable']>): void {
    const handle = document.createElement('span');

    // dnd lab db-template-reorder: Notion leads a movable row with a ⋮⋮, a 20px box on 12, cursor grab.
    handle.className = 'flex shrink-0 items-center justify-center size-5 me-2 text-icon-soft cursor-grab touch-none [&_svg]:size-4';
    handle.setAttribute(DATA_ATTR.popoverItemHandle, '');
    handle.setAttribute('aria-hidden', 'true');
    handle.innerHTML = IconMenu16;
    root.prepend(handle);
    root.setAttribute(DATA_ATTR.popoverItemSortable, sortable.group);
    root.addEventListener('pointerdown', (event) => {
      const rows = [...(root.parentElement?.children ?? [])]
        .filter((el): el is HTMLElement => el instanceof HTMLElement && !el.hidden && el.getAttribute(DATA_ATTR.popoverItemSortable) === sortable.group);

      startListReorder(event, {
        rows,
        source: root,
        onDrop: (index) => {
          const others = rows.filter((row) => row !== root);
          const before = others[index];

          // The list shows the new order at once; the menu need not redraw.
          if (before !== undefined) before.before(root);
          else others.at(-1)?.after(root);
          restUntilPointerMoves(root);
          sortable.onMove(before?.getAttribute('data-blok-item-name') ?? null);
        },
      });
    });
  }

  /**
   * Creates the root container element
   * @param params - item construction params
   * @param renderParams - popover item render params
   */
  private createRootElement(
    params: PopoverItemDefaultParams,
    renderParams?: PopoverItemRenderParamsMap[PopoverItemType.Default]
  ): HTMLElement {
    const wrapperTag = renderParams?.wrapperTag ?? 'div';
    const root = document.createElement(wrapperTag);

    if (wrapperTag === 'button') {
      root.setAttribute('type', 'button');
    }

    // Set classes
    // A description stacks a second line under the title: the row outgrows max-h-9.
    root.className = params.description === undefined ? this.getContainerClass() : twMerge(this.getContainerClass(), 'max-h-none');

    // Set data attributes
    root.setAttribute(DATA_ATTR.popoverItem, '');
    root.setAttribute('data-blok-testid', 'popover-item');

    if (params.name) {
      root.setAttribute('data-blok-item-name', params.name);
    }
    if (params.dataset) {
      Object.entries(params.dataset).forEach(([key, value]) => {
        root.setAttribute(`data-${key}`, value);
      });
    }
    if (params.sortable !== undefined) {
      this.makeSortable(root, params.sortable);
    } else if (params.handleSpace === true) {
      const space = document.createElement('span');

      space.className = 'flex shrink-0 size-5 me-2';
      space.setAttribute(DATA_ATTR.popoverItemHandleSpace, '');
      space.setAttribute('aria-hidden', 'true');
      root.prepend(space);
    }
    if (params.isDisabled) {
      root.setAttribute(DATA_ATTR.disabled, 'true');
      root.setAttribute('aria-disabled', 'true');
    }
    if ('isDestructive' in params && params.isDestructive) {
      root.setAttribute(DATA_ATTR.popoverItemDestructive, 'true');
    }
    if (this.isActive) {
      root.setAttribute(DATA_ATTR.popoverItemActive, 'true');
    }
    if (this.hasChildren) {
      root.setAttribute(DATA_ATTR.hasChildren, 'true');
      root.setAttribute('aria-expanded', 'false');
    }

    // Expose the item's ARIA role. In a listbox context (e.g. the Toolbox) the
    // item is an "option"; in a menu context it is a "menuitem" — or a
    // "menuitemcheckbox" when it represents a toggleable/checked state, in which
    // case aria-checked mirrors the active flag (kept in sync by setActive()).
    this.applyAriaRole(root, renderParams?.menuItemRole ?? 'menuitem');

    // Create content elements
    this.createContentElements(root, params, renderParams);

    // Add hint if configured
    const shouldAddHint = params.hint !== undefined && renderParams?.hint?.enabled !== false;

    if (shouldAddHint && params.hint !== undefined) {
      this.addHint(root, {
        ...params.hint,
        position: params.hint.position ?? renderParams?.hint?.position ?? 'right',
        alignment: renderParams?.hint?.alignment ?? 'start',
      });
    }

    this.markDestructiveParts(root);

    return root;
  }

  /**
   * Marks each direct child of a destructive item. The red-row rule in
   * popover-animation.css keys on the mark instead of `> *`.
   * @param root - the item's root element
   */
  private markDestructiveParts(root: HTMLElement): void {
    if (!root.hasAttribute(DATA_ATTR.popoverItemDestructive)) {
      return;
    }
    Array.from(root.children).forEach((child) => child.setAttribute(DATA_ATTR.popoverItemDestructivePart, ''));
  }

  /**
   * Creates the content elements (icon, title, secondary label, chevron)
   */
  private createContentElements(
    root: HTMLElement,
    params: PopoverItemDefaultParams,
    renderParams?: PopoverItemRenderParamsMap[PopoverItemType.Default]
  ): void {
    const iconWithGap = renderParams?.iconWithGap ?? true;
    const isInline = renderParams?.isInline ?? false;
    const isNestedInline = renderParams?.isNestedInline ?? false;

    const title = params.title;
    // A live host element (a portal target) wins over the string title.
    const titleHost = params.titleEl;

    // Icon
    if (params.icon) {
      this.nodes.icon = this.createIconElement(params.icon, iconWithGap, isInline, isNestedInline);
      root.appendChild(this.nodes.icon);
    }

    // Title
    if (title !== undefined || titleHost !== undefined) {
      const titleEl = document.createElement('div');

      // plaintext: the title takes its direction from its text, so "C++" keeps
      // its order in an RTL menu. Only safe while the box is as wide as the text.
      titleEl.className = 'me-auto min-w-0 overflow-x-clip text-ellipsis whitespace-nowrap text-[13px] font-medium leading-5 [unicode-bidi:plaintext]';
      titleEl.setAttribute(DATA_ATTR.popoverItemTitle, '');
      titleEl.setAttribute('data-blok-testid', 'popover-item-title');
      PopoverItemDefault.setTitleContent(titleEl, titleHost ?? title ?? '');

      if (params.description === undefined) {
        root.appendChild(titleEl);
      } else {
        const stack = document.createElement('div');
        const descriptionEl = document.createElement('div');

        titleEl.classList.remove('me-auto');
        stack.className = 'me-auto flex min-w-0 flex-col';
        descriptionEl.className = 'whitespace-nowrap text-[13px] leading-5 text-text-soft';
        descriptionEl.setAttribute(DATA_ATTR.popoverItemDescription, '');
        descriptionEl.textContent = params.description;
        stack.append(titleEl, descriptionEl);
        root.appendChild(stack);
      }
      this.nodes.titleEl = titleEl;

      if (params.searchSuffix !== undefined && params.searchSuffix !== '') {
        const suffixEl = document.createElement('div');

        // The title gives up me-auto so the suffix sits right after it.
        titleEl.classList.remove('me-auto');
        suffixEl.className = 'me-auto min-w-0 truncate ps-[5px] text-[14px] leading-5 [color:var(--blok-text-faint)]';
        suffixEl.setAttribute(DATA_ATTR.popoverItemSearchSuffix, '');
        suffixEl.setAttribute('aria-hidden', 'true');
        suffixEl.textContent = `· ${params.searchSuffix}`;
        suffixEl.hidden = true;
        root.appendChild(suffixEl);
        this.nodes.searchSuffixEl = suffixEl;
      }
    } else if (params.hint?.title !== undefined) {
      /**
       * An icon-only item (the whole inline toolbar renders this way) has no
       * text of its own and its icon is aria-hidden, so its accessible name
       * would be empty. The hint is wired through aria-describedby, which
       * DESCRIBES a control and never NAMES one — so the hint title is
       * promoted to aria-label here. Set regardless of `hint.enabled`: that
       * flag only suppresses the hover tooltip, not the need for a name.
       */
      root.setAttribute('aria-label', params.hint.title);
    } else if (params.ariaLabel !== undefined) {
      root.setAttribute('aria-label', params.ariaLabel);
    }

    // Secondary label
    if (params.secondaryLabel) {
      const secondaryEl = document.createElement('div');

      secondaryEl.className = 'ms-auto shrink-0 inline-flex items-center whitespace-nowrap ps-8 leading-none text-text-faint';
      secondaryEl.setAttribute(DATA_ATTR.popoverItemSecondaryTitle, '');
      secondaryEl.setAttribute('data-blok-testid', 'popover-item-secondary-title');
      secondaryEl.innerHTML = makeShortcutHtml(params.secondaryLabel);

      // Expose the shortcut to assistive tech. The glyphs themselves are
      // aria-hidden inline SVGs, so without this the binding is invisible to
      // screen readers. aria-keyshortcuts requires spec-valid UI-Events key
      // values ("Meta+D"), not the pretty display names ("Command+D").
      root.setAttribute('aria-keyshortcuts', shortcutToAriaKeyshortcuts(params.secondaryLabel));

      root.appendChild(secondaryEl);
      this.nodes.secondaryLabelEl = secondaryEl;

      if (params.title !== undefined) {
        // Anchor tooltip to the inner SVG span (the visible glyphs), not the
        // outer container which has large left padding — so the tooltip centers
        // directly over the shortcut keys rather than over the padded div.
        const glyphSpan = (secondaryEl.firstElementChild ?? secondaryEl) as HTMLElement;

        onHover(glyphSpan, shortcutToReadable(params.secondaryLabel), { placement: 'top' });
      }
    }

    if (params.valueLabel !== undefined && params.valueLabel !== '') {
      const valueEl = document.createElement('div');

      valueEl.className = 'ms-auto shrink-0 whitespace-nowrap ps-3 leading-5 text-text-soft';
      valueEl.setAttribute(DATA_ATTR.popoverItemValue, '');
      valueEl.textContent = params.valueLabel;
      if (params.valueIcon !== undefined) {
        valueEl.classList.add('inline-flex', 'items-center', 'gap-2');
        valueEl.prepend(params.valueIcon);
      }
      root.appendChild(valueEl);
    }

    // Trailing icon (end-side indicator, e.g. checkmark)
    if (params.trailingIcon) {
      const trailingEl = document.createElement('div');

      trailingEl.className = 'ms-auto shrink-0 flex items-center justify-center [&_svg]:w-icon [&_svg]:h-icon';
      trailingEl.setAttribute('data-blok-testid', 'popover-item-trailing-icon');
      trailingEl.setAttribute('aria-hidden', 'true');
      trailingEl.innerHTML = params.trailingIcon;

      root.appendChild(trailingEl);
    }

    const moreLabel = this.moreButtonLabel;

    if (moreLabel !== undefined) {
      const moreEl = document.createElement('div');

      // Hidden: a button inside a menuitem would nest controls. ArrowRight opens the submenu.
      // -my-0.5: the 24px button overhangs the 20px icon box, so the row stays 28 with the "…" 2px from its top.
      // It nests 2px inside the row's 6 corner, so it takes the 4 floor, not the card's inner radius.
      moreEl.className = twMerge('flex items-center justify-center ms-auto shrink-0 w-6 h-6 -my-0.5 rounded-(--blok-radius-control-sm) text-icon-soft can-hover:hover:bg-fill-row-hover-overlay [&_svg]:w-4 [&_svg]:h-4');
      moreEl.setAttribute(DATA_ATTR.popoverItemMore, '');
      moreEl.setAttribute('data-blok-testid', 'popover-item-more');
      moreEl.setAttribute('aria-hidden', 'true');
      moreEl.innerHTML = IconDotsHorizontal16;
      onHover(moreEl, moreLabel, { placement: 'top' });
      root.appendChild(moreEl);
    }

    // Chevron
    const showChevron = ((this.hasChildren && !this.isChevronHidden) || params.chevron === true) && moreLabel === undefined;

    if (showChevron) {
      const chevronEl = document.createElement('div');

      chevronEl.className = this.getChevronClass();
      chevronEl.setAttribute(DATA_ATTR.popoverItemIcon, '');
      chevronEl.setAttribute(DATA_ATTR.popoverItemIconChevronRight, '');
      chevronEl.setAttribute('data-blok-testid', 'popover-item-chevron-right');
      chevronEl.setAttribute('aria-hidden', 'true');
      chevronEl.innerHTML = IconChevronRight16;

      root.appendChild(chevronEl);
      this.nodes.chevron = chevronEl;
    }

    const valueEl = root.querySelector(`:scope > [${DATA_ATTR.popoverItemValue}]`);

    if (this.childrenPlacement === 'dropdown' && valueEl !== null && this.nodes.chevron !== null) {
      // No role or tabindex: a control inside a menuitem would nest controls.
      const button = document.createElement('div');

      button.className = 'ms-auto shrink-0 flex items-center ps-3';
      button.setAttribute(DATA_ATTR.popoverItemDropdownButton, '');
      valueEl.classList.remove('ms-auto', 'ps-3');
      root.insertBefore(button, valueEl);
      button.append(valueEl, this.nodes.chevron);
    }
  }


  /**
   * Creates an icon element
   */
  private createIconElement(icon: string | HTMLElement, iconWithGap: boolean, isInline: boolean, isNestedInline: boolean): HTMLElement {
    const iconEl = document.createElement('div');

    iconEl.className = this.getIconClass(iconWithGap, isInline, isNestedInline);
    iconEl.setAttribute(DATA_ATTR.popoverItemIcon, '');
    iconEl.setAttribute('data-blok-testid', 'popover-item-icon');
    iconEl.setAttribute('aria-hidden', 'true');
    PopoverItemDefault.setIconContent(iconEl, icon);

    if (iconWithGap) {
      iconEl.setAttribute(DATA_ATTR.tool, '');
    }

    return iconEl;
  }

  /**
   * Writes an icon into its container. A live HTMLElement is appended as-is —
   * node identity preserved so an external renderer (e.g. a React portal) can
   * keep owning it; a string keeps the historical innerHTML contract.
   * @param container - the icon container element
   * @param icon - icon markup string or live element
   */
  private static setIconContent(container: HTMLElement, icon: string | HTMLElement): void {
    if (icon instanceof HTMLElement) {
      container.replaceChildren(icon);

      return;
    }

    container.replaceChildren();
    container.insertAdjacentHTML('afterbegin', icon);
  }

  /**
   * Applies the item title into its container. A string becomes text; a live
   * element is appended as-is with its node identity preserved, so an external
   * renderer (e.g. a React portal) keeps owning it. Mirrors
   * {@link PopoverItemDefault.setIconContent}.
   *
   * @param container - the title container element
   * @param title - title text or live host element
   */
  private static setTitleContent(container: HTMLElement, title: string | HTMLElement): void {
    container.replaceChildren(title instanceof HTMLElement ? title : document.createTextNode(title));
  }

  /**
   * Gets the container class based on current state
   */
  private getContainerClass(): string {
    const isInline = this.renderParams?.isInline ?? false;
    const isNestedInline = this.renderParams?.isNestedInline ?? false;

    return twMerge(
      css.item,
      !isInline && !isNestedInline && 'ps-2 pe-3',
      isInline && cssInline.item,
      isInline && this.params.icon && cssInline.itemIconOnly,
      isInline && this.params.title && cssInline.itemWithTitle,
      isNestedInline && cssNestedInline.item,
      this.params.isDisabled && css.itemDisabled
    );
  }

  /**
   * Gets the icon class based on context
   */
  private getIconClass(iconWithGap: boolean, isInline: boolean, isNestedInline: boolean): string {
    return twMerge(
      css.icon,
      // A phone shows the icon at 24px; 1.0417 keeps its line at 1.25px (1.25 * 20 / 24).
      isInline && 'w-auto h-auto [&_svg]:w-icon [&_svg]:h-icon mobile:[&_svg]:w-icon-mobile mobile:[&_svg]:h-icon-mobile mobile:[&_svg_[stroke-width]]:[stroke-width:1.0417px]',
      isNestedInline && 'w-toolbox-btn h-toolbox-btn',
      iconWithGap && 'me-2.5',
      iconWithGap && isInline && 'shadow-none me-0!',
      iconWithGap && isNestedInline && 'me-2!'
    );
  }

  /**
   * Gets the chevron class. The glyph points to the inline end (mirrored in RTL by CSS) — submenus open
   * sideways in every context, including the inline toolbar.
   */
  private getChevronClass(): string {
    return 'flex items-center justify-center shrink-0 ms-3 w-4 h-4 text-icon-soft [&_svg]:w-4 [&_svg]:h-4';
  }

  /**
   * True when the item represents a toggleable/checked state — i.e. it declares
   * a `toggle` behaviour or an `isActive` flag. Such items are exposed as
   * `menuitemcheckbox` (in a menu) with an `aria-checked` attribute.
   */
  private get isCheckable(): boolean {
    return this.params.toggle !== undefined || 'isActive' in this.params;
  }

  /**
   * Sets the item's ARIA role on the root element.
   * @param root - item root element
   * @param menuItemRole - 'menuitem' for menus, 'option' for listboxes
   */
  private applyAriaRole(root: HTMLElement, menuItemRole: 'menuitem' | 'option'): void {
    if (menuItemRole === 'option') {
      root.setAttribute('role', 'option');

      return;
    }

    if (this.isCheckable) {
      root.setAttribute('role', 'menuitemcheckbox');
      root.setAttribute('aria-checked', this.isActive ? 'true' : 'false');

      return;
    }

    root.setAttribute('role', 'menuitem');
  }

  /**
   * Promotes a `menuitemcheckbox` item to `menuitemradio`.
   *
   * Called by the popover when the item belongs to an *exclusive* toggle group
   * — i.e. two or more items share the same string `toggle` key, so selecting
   * one deselects the others (the popover already enforces that exclusivity).
   * Such a group is a radiogroup, not a set of independent checkboxes. A
   * degenerate single-item toggle group (or a boolean `toggle`) stays a
   * checkbox, so this is only invoked for genuine multi-member groups.
   *
   * No-op unless the item is currently a `menuitemcheckbox`, so listbox
   * `option`s are left untouched.
   */
  public useRadioRole(): void {
    if (this.nodes.root === null) {
      return;
    }

    if (this.nodes.root.getAttribute('role') !== 'menuitemcheckbox') {
      return;
    }

    this.nodes.root.setAttribute('role', 'menuitemradio');
    this.nodes.root.setAttribute('aria-checked', this.isActive ? 'true' : 'false');
  }

  /**
   * Sets the active state of the item
   */
  private setActive(isActive: boolean): void {
    if (!this.nodes.root) {
      return;
    }

    if (isActive) {
      this.nodes.root.setAttribute(DATA_ATTR.popoverItemActive, 'true');
    } else {
      this.nodes.root.removeAttribute(DATA_ATTR.popoverItemActive);
    }

    // Keep aria-checked in sync for menuitemcheckbox / menuitemradio items so
    // screen readers announce the current toggle state.
    const role = this.nodes.root.getAttribute('role');

    if (role === 'menuitemcheckbox' || role === 'menuitemradio') {
      this.nodes.root.setAttribute('aria-checked', isActive ? 'true' : 'false');
    }
  }

  /**
   * Sets the hidden state of the item
   */
  private setHidden(isHidden: boolean): void {
    if (!this.nodes.root) {
      return;
    }

    if (isHidden) {
      this.nodes.root.setAttribute(DATA_ATTR.hidden, 'true');
      this.nodes.root.classList.add('opacity-0', 'max-h-0!', 'py-0!', 'mb-0!');
    } else {
      this.nodes.root.removeAttribute(DATA_ATTR.hidden);
      this.nodes.root.classList.remove('opacity-0', 'max-h-0!', 'py-0!', 'mb-0!');
    }
  }

  /**
   * Sets the focused state of the item
   * @param isFocused - true if item should be focused
   */
  public setFocused(isFocused: boolean): void {
    if (!this.nodes.root) {
      return;
    }

    if (isFocused) {
      this.nodes.root.setAttribute(DATA_ATTR.focused, 'true');
      this.nodes.root.classList.add('bg-fill-hover-overlay!');
    } else {
      this.nodes.root.removeAttribute(DATA_ATTR.focused);
      this.nodes.root.classList.remove('bg-fill-hover-overlay!');
    }
  }

  /**
   * Sets the no-hover state
   */
  private setNoHover(noHover: boolean): void {
    if (!this.nodes.root) {
      return;
    }

    if (noHover) {
      this.nodes.root.setAttribute(DATA_ATTR.popoverItemNoHover, 'true');
    } else {
      this.nodes.root.removeAttribute(DATA_ATTR.popoverItemNoHover);
    }
  }

  /**
   * Sets the no-focus state
   */
  private setNoFocus(noFocus: boolean): void {
    if (!this.nodes.root) {
      return;
    }

    if (noFocus) {
      this.nodes.root.setAttribute(DATA_ATTR.popoverItemNoFocus, 'true');
    } else {
      this.nodes.root.removeAttribute(DATA_ATTR.popoverItemNoFocus);
    }
  }


  /**
   * Activates confirmation mode for the item.
   * @param newState - new popover item params that should be applied
   */
  private enableConfirmationMode(newState: PopoverItemDefaultParams): void {
    if (this.nodes.root === null) {
      return;
    }

    const params = {
      ...this.params,
      ...newState,
      confirmation: 'confirmation' in newState ? newState.confirmation : undefined,
    } as PopoverItemDefaultParams;

    // Update confirmation state
    this.setConfirmation(params);
    this.confirmationState = newState;

    this.enableSpecialHoverAndFocusBehavior();
  }

  /**
   * Sets the confirmation state with new params
   */
  private setConfirmation(params: PopoverItemDefaultParams | null): void {
    if (!this.nodes.root) {
      return;
    }

    if (params === null) {
      this.clearConfirmationState();

      return;
    }

    this.applyConfirmationState(params);
  }

  /**
   * Clears confirmation state and restores original content
   */
  private clearConfirmationState(): void {
    if (!this.nodes.root) {
      return;
    }

    this.nodes.root.removeAttribute(DATA_ATTR.popoverItemConfirmation);
    this.nodes.root.classList.remove('bg-red-fill-button!', 'text-white!');

    this.restoreOriginalIcon();
    this.restoreOriginalTitle();
    this.restoreOriginalSecondaryLabel();
  }

  /**
   * Applies confirmation state with new params
   */
  private applyConfirmationState(params: PopoverItemDefaultParams): void {
    if (!this.nodes.root) {
      return;
    }

    this.nodes.root.setAttribute(DATA_ATTR.popoverItemConfirmation, 'true');
    this.nodes.root.classList.add('bg-red-fill-button!', 'text-white!');

    this.updateIcon(params.icon);
    this.updateTitle(params);
    this.updateSecondaryLabel(params.secondaryLabel);
  }

  /**
   * Restores the original icon
   */
  private restoreOriginalIcon(): void {
    if (!this.nodes.icon || !this.params.icon) {
      return;
    }

    // A live element icon is restored by re-appending the SAME node (identity
    // preserved for its external owner); a string icon via innerHTML.
    PopoverItemDefault.setIconContent(this.nodes.icon, this.params.icon);
  }

  /**
   * Restores the original title
   */
  private restoreOriginalTitle(): void {
    const original = this.params.titleEl ?? this.params.title;

    if (!this.nodes.titleEl || original === undefined) {
      return;
    }

    PopoverItemDefault.setTitleContent(this.nodes.titleEl, original);
  }

  /**
   * Restores the original secondary label
   */
  private restoreOriginalSecondaryLabel(): void {
    if (!this.nodes.secondaryLabelEl) {
      return;
    }

    const label = this.params.secondaryLabel;

    this.nodes.secondaryLabelEl.innerHTML = label ? makeShortcutHtml(label) : '';
    this.nodes.secondaryLabelEl.style.display = label ? '' : 'none';
  }

  /**
   * Updates the icon with new content
   */
  private updateIcon(icon: string | HTMLElement | undefined): void {
    if (!this.nodes.icon || !icon) {
      return;
    }

    if (icon instanceof HTMLElement) {
      this.nodes.icon.replaceChildren(icon);

      return;
    }

    /**
     * Never stringify over a live element icon: assigning innerHTML would
     * detach the node its external renderer (e.g. a React portal) still owns.
     * The original element stays visible instead of the confirmation string.
     */
    if (this.params.icon instanceof HTMLElement) {
      return;
    }

    this.nodes.icon.innerHTML = icon;
  }

  /**
   * Updates the title with new content
   */
  private updateTitle(params: PopoverItemDefaultParams): void {
    if (!this.nodes.titleEl || params.title === undefined) {
      return;
    }

    /**
     * Never stringify over a live host element (matches updateIcon): a
     * confirmation state carries a string title, but writing it would detach
     * the host element its external renderer (e.g. a React portal) still owns.
     * The original element stays visible instead of the confirmation string.
     */
    if (this.params.titleEl !== undefined) {
      return;
    }

    PopoverItemDefault.setTitleContent(this.nodes.titleEl, params.title);
  }

  /**
   * Updates the secondary label with new content
   */
  private updateSecondaryLabel(secondaryLabel: string | undefined): void {
    if (!this.nodes.secondaryLabelEl) {
      return;
    }

    this.nodes.secondaryLabelEl.innerHTML = secondaryLabel ? makeShortcutHtml(secondaryLabel) : '';
    this.nodes.secondaryLabelEl.style.display = secondaryLabel ? '' : 'none';
  }

  /**
   * Returns item to its original state
   */
  private disableConfirmationMode(): void {
    if (this.nodes.root === null) {
      return;
    }

    // Clear confirmation state
    this.setConfirmation(null);
    this.confirmationState = null;

    this.disableSpecialHoverAndFocusBehavior();
  }

  /**
   * Enables special focus and hover behavior for item in confirmation state.
   * This is needed to prevent item from being highlighted as hovered/focused just after click.
   */
  private enableSpecialHoverAndFocusBehavior(): void {
    this.setNoHover(true);
    this.setNoFocus(true);

    this.nodes.root?.addEventListener('mouseleave', this.removeSpecialHoverBehavior, { once: true });
  }

  /**
   * Disables special focus and hover behavior
   */
  private disableSpecialHoverAndFocusBehavior(): void {
    this.removeSpecialFocusBehavior();
    this.removeSpecialHoverBehavior();

    this.nodes.root?.removeEventListener('mouseleave', this.removeSpecialHoverBehavior);
  }

  /**
   * Removes class responsible for special focus behavior on an item
   */
  private removeSpecialFocusBehavior = (): void => {
    this.setNoFocus(false);
  };

  /**
   * Removes class responsible for special hover behavior on an item
   */
  private removeSpecialHoverBehavior = (): void => {
    this.setNoHover(false);
  };

  /**
   * Executes item's onActivate callback if the item has no confirmation configured
   * @param item - item to activate or bring to confirmation mode
   */
  private activateOrEnableConfirmationMode(item: PopoverItemDefaultParams): void {
    if (!('confirmation' in item) || item.confirmation === undefined) {
      try {
        item.onActivate?.(item);
      } catch (error) {
        log('Popover item onActivate handler threw an error', 'error', error);
      }
      this.disableConfirmationMode();
    } else {
      this.enableConfirmationMode(item.confirmation);
    }
  }

  /**
   * Gets reference to the icon element
   */
  public getIconElement(): HTMLElement | null {
    return this.nodes.icon;
  }
}
