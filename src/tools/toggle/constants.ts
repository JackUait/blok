/**
 * Constants for the Toggle tool
 */
import { TOGGLE_CHILDREN_CLASSES, TOGGLE_CONTENT_CLASSES, TOGGLE_HEADER_ROW_CLASSES, TOGGLE_WRAPPER_CLASSES } from '../../shared/tool-classes/toggle';

import { IconDisclosure20, IconDisclosure16 } from '../../components/icons';

/**
 * Tool name used when registering this tool with Blok
 */
export const TOOL_NAME = 'toggle';

/**
 * Placeholder translation key
 */
export const PLACEHOLDER_KEY = 'tools.toggle.placeholder';

/**
 * Body placeholder translation key (shown when toggle is open and has no children)
 */
export const BODY_PLACEHOLDER_KEY = 'tools.toggle.bodyPlaceholder';

/**
 * Aria label translation keys for the toggle arrow
 */
export const ARIA_LABEL_COLLAPSE_KEY = 'tools.toggle.ariaLabelCollapse';
export const ARIA_LABEL_EXPAND_KEY = 'tools.toggle.ariaLabelExpand';

/**
 * Base styles for toggle wrapper
 *
 * Vertical padding matches blok-block (paragraph) via the public
 * --blok-block-padding-top/-bottom tokens (7px fallbacks); mt-[2px] mb-px
 * provides block margin.
 */
/**
 * Static presentational classes live in `src/shared/tool-classes/toggle.ts` so
 * the view emitter stamps the exact same set. `outline-hidden` stays here: it
 * suppresses the focus ring on a contenteditable host and has no static
 * counterpart.
 */
export const BASE_STYLES = ['outline-hidden', ...TOGGLE_WRAPPER_CLASSES].join(' ');

/**
 * Styles for toggle content area
 */
/** Static classes live in src/shared/tool-classes/toggle.ts; outline-hidden is edit-only. */
export const CONTENT_STYLES = ['outline-hidden', ...TOGGLE_CONTENT_CLASSES].join(' ');

/**
 * Styles for toggle wrapper (arrow + content layout)
 *
 * items-start (not items-center) keeps the arrow pinned to the first line of the
 * title. With items-center a title that wraps to multiple lines would drag the
 * arrow down to the vertical middle of the whole block; items-start plus a
 * one-line-tall arrow box (see ARROW_STYLES h-[1.5em]) keeps it on the first line.
 */
/**
 * group/toggle-row is editor-only chrome (drives the arrow's row-hover reveal) and
 * must NOT move into the shared TOGGLE_HEADER_ROW_CLASSES — the view emitter stamps
 * those on the static <summary>, which has no arrow pill to reveal.
 */
export const TOGGLE_WRAPPER_STYLES = [...TOGGLE_HEADER_ROW_CLASSES, 'group/toggle-row'].join(' ');

/**
 * Styles for the toggle arrow button
 *
 * The pill is a FIXED 28px square (h-7 w-7) so its height never changes with the
 * block's font-size — it looks identical for a paragraph toggle and every heading
 * level. To keep it on the FIRST line of a wrapping title, its center is offset
 * onto that line rather than sized to it: with the row using items-start the pill
 * top starts at the content top, and mt-[calc(0.75em-14px)] shifts it up by
 * (half a line − half the pill) so the pill's center coincides with the first
 * line's center (0.75em = half of leading-[1.5]; 14px = half of h-7). The same
 * bottom margin keeps the pill from making the row taller than its line, which
 * would add to the block's gap below (CLAUDE.md "Block gap rules"). em resolves
 * against the shared block font-size, so this stays correct if the font changes.
 * The 28px width and its 2px end margin put the title text 30px in, as in Notion;
 * children (ps-8) start 2px past it.
 *
 * The triangle INSIDE the pill is a fixed 16, 20 or 24 px (ARROW_ICON_SIZE_STYLES);
 * the size class is added by buildArrow, not here.
 *
 * group-hover/toggle-row tints the pill as soon as the pointer is anywhere over
 * the title row (the group class is stamped on the header row by the toggle's
 * dom-builder and the header tool) — without it users read the bare triangle as
 * decoration and never discover it is clickable.
 *
 * An empty toggle keeps the same ink and loses only the triangle's fill.
 */
export const ARROW_STYLES = 'flex-shrink-0 w-7 h-7 me-0.5 mt-[calc(0.75em_-_14px)] mb-[calc(0.75em_-_14px)] flex items-center justify-center cursor-pointer select-none rounded-(--blok-radius-control) can-hover:hover:bg-fill-row-hover-overlay can-hover:group-hover/toggle-row:bg-fill-hover-overlay transition-colors duration-200 ease-in-out focus-visible:ring-2 focus-visible:ring-blue-line-focus focus-visible:outline-none in-data-[blok-toggle-empty=true]:[&_path]:fill-none';

export type ArrowIconSize = 16 | 20 | 24;

/**
 * Triangle drawing per shown size: 16 px has its own drawing.
 */
export const ARROW_ICONS: Record<ArrowIconSize, string> = {
  16: IconDisclosure16,
  20: IconDisclosure20,
  24: IconDisclosure20,
};

/**
 * Triangle size classes. At 24 px the 20-unit line is scaled back to 1.25 px
 * (1.25 * 20 / 24).
 */
export const ARROW_ICON_SIZE_STYLES: Record<ArrowIconSize, string> = {
  16: '[&>svg]:size-4',
  20: '[&>svg]:size-5',
  24: '[&>svg]:size-6 [&>svg_[stroke-width]]:[stroke-width:1.0417px]',
};

/**
 * Styles for the body placeholder element
 *
 * Together the two sides take what a first child paragraph adds to an open toggle
 * (its padding and the toggle's child edges in block-gaps.css; measured), so
 * clicking it to add a block causes no layout shift. The margin and padding split
 * keeps the hover fill hugging the text.
 *
 * ms-6 + px-1.5 (30px) aligns the placeholder text with the title text start (the 28px arrow pill and its 2px end margin).
 * The indent is margin, not padding, so the hover fill starts at the title, not under the arrow.
 */
export const BODY_PLACEHOLDER_STYLES = 'hidden ms-6 px-1.5 my-[5px] py-[4px] text-text-off-overlay leading-[1.5] cursor-pointer select-none rounded-(--blok-radius-control) can-hover:hover:bg-fill-row-hover-overlay transition-colors';

/**
 * Styles for the children container element.
 * ps-8 (32px) starts children 2px past the title text, as in Notion.
 */
export const TOGGLE_CHILDREN_STYLES = TOGGLE_CHILDREN_CLASSES.join(' ');

/**
 * Data attributes specific to the toggle tool
 */
export const TOGGLE_ATTR = {
  toggleOpen: 'data-blok-toggle-open',
  toggleArrow: 'data-blok-toggle-arrow',
  toggleContent: 'data-blok-toggle-content',
  toggleBodyPlaceholder: 'data-blok-toggle-body-placeholder',
  toggleChildren: 'data-blok-toggle-children',
  toggleEmpty: 'data-blok-toggle-empty',
} as const;
