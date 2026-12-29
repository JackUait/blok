/**
 * Quote's static presentational classes — the single source of truth for both
 * the tool's `render()` (`src/tools/quote/index.ts`) and the view emitter.
 *
 * `outline-hidden` is deliberately EXCLUDED (focus-ring suppression on a
 * contenteditable host), as is `getPlaceholderClasses('focus')`; both stay at
 * the tool's call site.
 */

/**
 * Classes every quote carries.
 *
 * `blok-block` comes FIRST on purpose: the vertical-padding utilities below
 * override the `blok-block` declarations by generated-utility source order at
 * equal specificity (the quote wants its own 0.2em defaults, not the 7px block
 * defaults). That cascade is pinned by
 * `test/unit/styles/host-customization-tokens.test.ts`.
 */
export const QUOTE_BASE_CLASSES: readonly string[] = [
  'blok-block',
  'border-s-[3px]',
  'border-current',
  // Notion: the 3px bar on the text edge, the text 22px past it.
  'ms-0.5',
  'ps-[1.375em]',
  'pe-[0.9em]',
  // No room of its own over and under the lines: the bar runs their height, as in Notion.
  'pt-[var(--blok-block-padding-top,0px)]',
  'pb-[var(--blok-block-padding-bottom,0px)]',
  'leading-[1.5]',
];

/**
 * The slot the quote's nested lines mount in, inside the blockquote. It steps
 * back the 2px a line keeps inside its holder, so their text starts on the
 * quote's text edge.
 */
export const QUOTE_CHILDREN_CLASSES: readonly string[] = ['ms-[-2px]', 'pe-[7.6px]'];

/**
 * Type scale of a default-size quote — a host font-size hook
 * (`config.style.fontSize.quote.default`) whose fallback is the inherit-from-
 * the-editor behaviour quotes had before the token existed.
 */
export const QUOTE_DEFAULT_SIZE_CLASS = 'text-[length:var(--blok-quote-font-size,inherit)]';

/**
 * Type scale bump applied when `data.size === 'large'`, hooked on
 * `config.style.fontSize.quote.large`. 1.2em is the built-in bump.
 */
export const QUOTE_LARGE_CLASS = 'text-[length:var(--blok-quote-large-font-size,1.2em)]';

/**
 * Resolve a quote's classes.
 *
 * Exactly ONE size class is emitted: two font-size utilities on one element
 * would resolve by generated-utility source order rather than by the saved
 * size, so the variants must not be additive.
 * @param size - saved size; anything other than 'large' is treated as default
 */
export const quoteClasses = (size: 'default' | 'large'): readonly string[] =>
  size === 'large'
    ? [...QUOTE_BASE_CLASSES, QUOTE_LARGE_CLASS]
    : [...QUOTE_BASE_CLASSES, QUOTE_DEFAULT_SIZE_CLASS];
