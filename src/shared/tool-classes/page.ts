/**
 * Page block's static presentational classes — the single source for both
 * `src/tools/page/constants.ts` and the view emitter. Hover, focus ring and
 * cursor stay in the tool's constants: a static view has no interaction.
 */

/** On the block root. Notion's row fills the column, so the root adds nothing. */
export const PAGE_WRAPPER_CLASSES: readonly string[] = [];

/**
 * The card row. The `!` matters: the card is an `<a>` inside the block holder,
 * whose `[&_a]:underline` (a class plus a type selector) outranks a plain
 * utility on the anchor. A child cannot cancel an ancestor's underline, so it
 * has to be removed here. Notion's row (module 538053): a 24px icon box, 4px, then the title.
 */
export const PAGE_LINK_CLASSES: readonly string[] = [
  'flex',
  'w-full',
  'min-w-0',
  'items-center',
  'gap-1',
  'min-h-7',
  // Notion's 24px icon box sits 2px into the row, so its 19.8px sheet starts 4.1px in.
  'ps-0.5',
  'pe-0.5',
  'no-underline!',
];

/**
 * Neutral ink for a live page. Important for the same reason as
 * `no-underline!`: the holder's `[&_a]:text-link` would paint it blue.
 */
export const PAGE_LINK_INK_CLASSES: readonly string[] = ['text-text-primary!'];

export const PAGE_ICON_CLASSES: readonly string[] = [
  'flex-none',
  'inline-flex',
  'items-center',
  'justify-center',
  'size-6',
  'text-[1.1em]',
  'leading-none',
  'text-(--blok-icon-soft)',
  // The icon README's one size exception (USER, 2026-12-16): Notion's page sheet, fitted to its
  // ink (icon-node.ts), fills a 19.8px box centred in the 24px icon box.
  '[&>svg]:size-6',
  '[&>[data-blok-page-sheet]]:size-[19.8px]',
  '[&>img]:size-[1.125rem]',
  '[&>img]:object-cover',
  '[&>img]:rounded-(--blok-radius-control-sm)',
];

/**
 * The border is the soft underline; the text itself is never underlined. Only the bottom gets a
 * style: `border-solid` styles all four sides, and a host reset such as `* { border: none }`
 * leaves their widths at medium, so the title would draw a box.
 */
export const PAGE_TITLE_CLASSES: readonly string[] = [
  'min-w-0',
  'truncate',
  'font-medium',
  // Notion's title line: it sets how far the underline sits under the text.
  'leading-[1.3]',
  'border-b',
  '[border-bottom-style:solid]',
  '[border-color:var(--blok-border-primary)]',
];

/** An untitled page shows its placeholder title in secondary ink. */
export const PAGE_TITLE_MUTED_CLASSES: readonly string[] = ['text-text-secondary'];

/**
 * The glyph shown when a page has no icon. Must equal `IconPage20` in
 * `src/components/icons` (a test pins it). It is copied, not imported: the view
 * may only import pure modules from `src/shared` and `src/view`.
 */
export const PAGE_FALLBACK_ICON = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M6.5 3H11l4.5 4.5V15a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M11 3v2.5a2 2 0 0 0 2 2h2.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M7.25 11.75h5.5M7.25 14.25h5.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

/** Must equal `IconLock20` (a test pins it); copied for the same reason as above. */
export const PAGE_LOCK_ICON = `
<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
  <path d="M7 8V6.5a3 3 0 0 1 6 0V8" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="4.5" y="8" width="11" height="8.5" rx="2" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="10" cy="12.25" r="1" fill="currentColor"/>
</svg>
`;

/**
 * An inline page reference (a mention). The `!` beats the holder's
 * `[&_a]:underline` and `[&_a]:text-link`; the title draws its own underline
 * so the icon stays clear of it.
 */
export const PAGE_REFERENCE_CLASSES: readonly string[] = [
  'no-underline!',
  'font-medium',
  'whitespace-nowrap',
  'cursor-pointer',
];

export const PAGE_REFERENCE_INK_CLASSES: readonly string[] = ['text-text-primary!'];

export const PAGE_REFERENCE_MUTED_CLASSES: readonly string[] = ['text-text-secondary!'];

/** An emoji icon is drawn from `data-blok-emoji`, so it never joins the text. */
export const PAGE_REFERENCE_ICON_CLASSES: readonly string[] = [
  'relative',
  'inline-flex',
  'items-center',
  'justify-center',
  'size-[1.2em]',
  'me-[0.375em]',
  'align-middle',
  // The icon takes no height in the line, so a heading line never grows (Notion).
  // Equal margins keep it where align-middle puts it.
  '-my-[0.6em]',
  'leading-none',
  'text-(--blok-icon-soft)',
  // Only with an emoji: an empty ::before would become the box's baseline.
  '[&[data-blok-emoji]]:before:content-[attr(data-blok-emoji)]',
  'before:text-[1.05em]',
  '[&>svg]:size-full',
  '[&>img]:size-full',
  '[&>img]:object-cover',
  '[&>img]:rounded-(--blok-radius-control-sm)',
  // The badge corner is cut out of the glyph, not painted over it, so it
  // works on any background (callout, block color, selection, hover).
  '[&>svg:first-child]:[mask:var(--blok-page-reference-cut)]',
  // The page sheet's size exception (icon-node.ts): Notion's mention sheet is 15.25px tall. Its
  // svg is smaller than the slot, so it takes its own cut (pageReferences.ts).
  '[&>[data-blok-page-sheet]]:size-[15.25px]',
  '[&>svg[data-blok-page-sheet]:first-child]:[mask:var(--_blok-page-sheet-cut)]',
  '[&>img]:[mask:var(--blok-page-reference-cut)]',
  'before:[mask:var(--blok-page-reference-cut)]',
  '[--blok-page-reference-cut:linear-gradient(#000_0_0)_exclude,linear-gradient(#000_0_0)_100%_100%/46%_46%_no-repeat]',
];

/**
 * The arrow badge on the icon's corner: it says "link to a page". Notion's 16px arrow. Measured on
 * Notion's mention at 16px text, its ink starts 7.3px right of the sheet's left edge and 8.2px
 * under its top. With the 15.25px sheet centred in the 19.2px slot, that puts the arrow's box
 * 3.4px past the slot on the right and 3.65px below it. pageReferences.ts cuts the same spot out
 * of the glyph. Physical, like the cut and the arrow glyph, which do not mirror in RTL.
 */
export const PAGE_REFERENCE_ARROW_CLASSES: readonly string[] = [
  'absolute',
  '-right-[3.4px]',
  '-bottom-[3.65px]',
  'inline-flex',
  'size-4',
  'text-(--blok-icon)',
  '[&>svg]:size-4',
];

export const PAGE_REFERENCE_TITLE_CLASSES: readonly string[] = [
  'underline',
  'decoration-[color:var(--blok-text-tertiary)]',
  'decoration-1',
  'underline-offset-[0.2em]',
];
