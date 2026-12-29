/**
 * Page block classes. The static look comes from `src/shared/tool-classes/page`,
 * which the view emitter stamps too; only edit chrome is added here.
 */
import {
  PAGE_ICON_CLASSES as SHARED_ICON_CLASSES,
  PAGE_LINK_CLASSES as SHARED_LINK_CLASSES,
  PAGE_LINK_INK_CLASSES as SHARED_LINK_INK_CLASSES,
  PAGE_TITLE_CLASSES as SHARED_TITLE_CLASSES,
  PAGE_TITLE_MUTED_CLASSES as SHARED_TITLE_MUTED_CLASSES,
  PAGE_WRAPPER_CLASSES as SHARED_WRAPPER_CLASSES,
} from '../../shared/tool-classes/page';

export const PAGE_WRAPPER_CLASSES = SHARED_WRAPPER_CLASSES.join(' ');

/**
 * The link row. 28px tall, so its corners take the control radius role. The
 * radius stays edit-only: it shows only under the hover fill.
 */
export const PAGE_LINK_CLASSES = [
  ...SHARED_LINK_CLASSES,
  // The row's min height: the toolbar puts the handle on the middle of this line. The title and the icon set their own.
  'leading-7',
  // Two page rows close up: the next holder overlaps this row's bottom. Lifted, the row keeps its hover and click there.
  'relative z-1',
  'rounded-(--blok-radius-in-tab,var(--blok-radius-control)) select-none',
  'transition-colors duration-120 ease-out motion-reduce:transition-none',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-line-focus',
].join(' ');

/**
 * Kept apart from the disabled set, not overridden by twMerge: twMerge does not
 * drop `can-hover:hover:bg-fill-row-hover-overlay` for a later `can-hover:hover:bg-transparent`.
 */
export const PAGE_LINK_ENABLED_CLASSES = [...SHARED_LINK_INK_CLASSES, 'cursor-pointer can-hover:hover:bg-fill-row-hover-overlay'].join(' ');

/**
 * Missing or unresolved page: muted and not a link. Important for the same
 * reason as the enabled ink: the holder's `[&_a]:text-blue-text-link` outranks a plain utility.
 */
export const PAGE_LINK_DISABLED_CLASSES = 'text-text-soft! cursor-default';

export const PAGE_LINK_DENIED_CLASSES = 'text-text-soft! cursor-pointer can-hover:hover:bg-fill-row-hover-overlay';

export const PAGE_ICON_CLASSES = SHARED_ICON_CLASSES.join(' ');

/**
 * A link to page's icon box. It holds the glyph and Notion's small arrow on its corner, so it
 * anchors the arrow and takes over the glyph sizes the plain icon box sets on its children.
 */
export const PAGE_LINK_ICON_CLASSES = `${PAGE_ICON_CLASSES} relative`;

export const PAGE_LINK_GLYPH_CLASSES = [
  'inline-flex',
  'size-full',
  'items-center',
  'justify-center',
  '[&>svg]:size-6',
  // The page sheet's one size exception, as on PAGE_ICON_CLASSES.
  '[&>[data-blok-page-sheet]]:size-[19.8px]',
  '[&>img]:size-[1.125rem]',
  '[&>img]:object-cover',
  '[&>img]:rounded-(--blok-radius-control-sm)',
].join(' ');

/**
 * Notion's arrow (module 321825): its 16px box 2px past the icon box's right and bottom edges,
 * in Notion's primary icon ink. Physical, like the cut in the glyph, which does not mirror in RTL.
 */
export const PAGE_LINK_ARROW_CLASSES = [
  'absolute',
  '-right-0.5',
  '-bottom-0.5',
  'inline-flex',
  'size-4',
  'pointer-events-none',
  'text-(--blok-icon)',
  '[&>svg]:size-4',
].join(' ');

export const PAGE_TITLE_CLASSES = SHARED_TITLE_CLASSES.join(' ');

export const PAGE_TITLE_MUTED_CLASSES = SHARED_TITLE_MUTED_CLASSES.join(' ');

/** A page's path: the hover preview and the page picker show it the same way. */
export const PAGE_PATH_CLASSES = 'w-full truncate text-xs leading-[18px] text-text-faint';

export const PAGE_PATH_SEPARATOR = ' / ';

/** The neutral gray preset, so it reads as a label, never as a link or a selection. */
export const PAGE_DRAFT_BADGE_CLASSES = [
  'flex-none',
  'px-1.5',
  'rounded-(--blok-radius-control-sm)',
  'text-xs',
  'leading-5',
  'font-normal',
  'bg-(--blok-gray-fill-strong-overlay)',
  'text-(--blok-gray-text-main)',
].join(' ');

/**
 * The draft mark on an inline page reference: the badge's look, sized in em to
 * sit in a line of text. The label comes from `data-blok-label` through CSS, so
 * it never joins the reference's text, which caret offsets and find read.
 */
export const PAGE_REFERENCE_DRAFT_CLASSES = [
  'inline-block',
  'ms-[0.375em]',
  'px-[0.375em]',
  'rounded-(--blok-radius-control-sm)',
  'text-[0.75em]',
  'font-normal',
  'bg-(--blok-gray-fill-strong-overlay)',
  'text-(--blok-gray-text-main)',
  'before:content-[attr(data-blok-label)]',
].join(' ');

/**
 * Edit-only hover fill for an inline page reference. The anchor stays inline,
 * so the fill hugs the icon and title instead of the whole line.
 */
export const PAGE_REFERENCE_HOVER_CLASSES = [
  // Notion's plate: no padding, so the text never moves; a 3px spread of the fill reaches past the token.
  'rounded-(--blok-radius-mark)',
  'box-decoration-clone',
  'can-hover:hover:bg-(--blok-fill-mention-hover-overlay)',
  'can-hover:hover:[box-shadow:0_0_0_3px_var(--blok-fill-mention-hover-overlay)]',
].join(' ');
