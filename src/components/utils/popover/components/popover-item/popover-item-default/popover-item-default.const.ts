/**
 * Tailwind CSS class names for popover item
 */
export const css = {
  /**
   * Base item styles with hover, focus, and active support
   * Hover is applied via can-hover:hover: for real hover and data-blok-force-hover for tests
   * Focus is applied via data-blok-focused attribute (set by DomIterator during keyboard navigation)
   * Active is applied via data-blok-popover-item-active attribute
   * A trigger whose submenu is open keeps the hover tint via data-blok-popover-item-children-open
   * Note: noHover state is handled via [data-blok-popover-item-no-hover] which disables hover
   * Active colors stay paired on hover and focus; the outline marks keyboard focus.
   * The radius comes from the card's --blok-radius-inner; every variant keeps it.
   */
  item: 'flex items-center select-none border-none bg-transparent rounded-(--blok-radius-inner,var(--blok-radius-control)) px-2 py-1.5 text-text mb-px outline-hidden max-h-9 overflow-hidden data-blok-popover-item-active:bg-fill-hover-overlay data-blok-popover-item-active:text-text can-hover:data-blok-popover-item-active:hover:bg-[rgb(from_var(--blok-fill-hover-overlay)_r_g_b_/_calc(alpha_*_(1_+_0.5_*_var(--blok-hover-mult))))] [&[data-blok-popover-item-active][data-blok-focused="true"]]:bg-[rgb(from_var(--blok-fill-hover-overlay)_r_g_b_/_calc(alpha_*_(1_+_0.5_*_var(--blok-hover-mult))))] data-blok-popover-item-children-open:bg-fill-hover-overlay can-hover:hover:cursor-pointer can-hover:hover:bg-fill-row-hover-overlay data-blok-force-hover:cursor-pointer data-blok-force-hover:bg-fill-row-hover-overlay data-[blok-focused="true"]:bg-fill-row-hover-overlay data-blok-popover-item-no-hover:hover:bg-transparent data-blok-popover-item-no-hover:cursor-default can-hover:data-blok-popover-item-destructive:hover:text-red-text-destructive can-hover:data-blok-popover-item-destructive:hover:bg-fill-row-hover-overlay [&[data-blok-popover-item-destructive][data-blok-force-hover]]:text-red-text-destructive [&[data-blok-popover-item-destructive][data-blok-force-hover]]:bg-fill-row-hover-overlay [&[data-blok-popover-item-destructive][data-blok-focused="true"]]:text-red-text-destructive [&[data-blok-popover-item-destructive][data-blok-focused="true"]]:bg-fill-row-hover-overlay',

  /**
   * Item disabled state
   */
  itemDisabled: 'cursor-default pointer-events-none text-text-off',


  /**
   * Icon box. Fixed size keeps the row rhythm; the glyph sits bare inside it.
   */
  icon: 'flex items-center justify-center w-6 h-6 shrink-0 [&_svg]:w-icon [&_svg]:h-icon',

  /**
   * Focused state class for DomIterator/Flipper keyboard navigation.
   * Used alongside data-blok-focused attribute.
   */
  focused: 'is-focused',
};

/**
 * Tailwind CSS class names for inline popover item
 */
export const cssInline = {
  /**
   * Item in inline context - more compact styling
   */
  item: 'h-7 max-h-none min-w-0 px-0 py-0 mb-0 shrink-0 mobile:h-(--blok-phone-tool) transition-[background-color,scale] duration-[20ms] ease-in active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100',
  itemIconOnly: 'justify-center',
  itemWithTitle: 'px-2',
};

/**
 * Tailwind CSS class names for nested inline popover item
 */
export const cssNestedInline = {
  /**
   * Nested item - back to desktop popover styling
   */
  item: 'p-[3px] mobile:p-1',
};
