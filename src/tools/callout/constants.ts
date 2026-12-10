// src/tools/callout/constants.ts

import { CALLOUT_CHILDREN_CLASSES, CALLOUT_WRAPPER_CLASSES } from '../../shared/tool-classes/callout';

export const TOOL_NAME = 'callout';

// i18n keys
export const COLOR_KEY = 'tools.callout.color';
export const EDIT_ICON_KEY = 'tools.callout.editIcon';
export const ADD_EMOJI_KEY = 'tools.callout.addEmoji';
export const REMOVE_EMOJI_KEY = 'tools.callout.removeEmoji';
export const FILTER_EMOJIS_KEY = 'tools.callout.filterEmojis';
export const CALLOUT_EMOJI_CATEGORY_KEY = 'tools.callout.calloutEmojiCategory';
export const NO_EMOJIS_FOUND_KEY = 'tools.callout.noEmojisFound';
export const EMOJI_SEARCH_RESULTS_KEY = 'tools.callout.emojiSearchResults';
export const PICK_RANDOM_KEY = 'tools.callout.pickRandom';
export const SKIN_TONE_KEY = 'tools.callout.skinTone';
export const EMOJI_CATEGORY_PEOPLE_KEY = 'tools.callout.emojiCategoryPeople';
export const EMOJI_CATEGORY_NATURE_KEY = 'tools.callout.emojiCategoryNature';
export const EMOJI_CATEGORY_FOOD_KEY = 'tools.callout.emojiCategoryFood';
export const EMOJI_CATEGORY_ACTIVITY_KEY = 'tools.callout.emojiCategoryActivity';
export const EMOJI_CATEGORY_TRAVEL_KEY = 'tools.callout.emojiCategoryTravel';
export const EMOJI_CATEGORY_OBJECTS_KEY = 'tools.callout.emojiCategoryObjects';
export const EMOJI_CATEGORY_SYMBOLS_KEY = 'tools.callout.emojiCategorySymbols';
export const EMOJI_CATEGORY_FLAGS_KEY = 'tools.callout.emojiCategoryFlags';

/** Short chip labels for the picker's category row; the rest reuse the category name. */
export const EMOJI_CHIP_PEOPLE_KEY = 'tools.callout.emojiChipPeople';
export const EMOJI_CHIP_NATURE_KEY = 'tools.callout.emojiChipNature';
export const EMOJI_CHIP_FOOD_KEY = 'tools.callout.emojiChipFood';
export const EMOJI_CHIP_TRAVEL_KEY = 'tools.callout.emojiChipTravel';
export const RECENT_EMOJIS_KEY = 'tools.callout.recentEmojis';
export const CURRENT_ICON_KEY = 'tools.callout.currentIcon';
export const NO_ICON_YET_KEY = 'tools.callout.noIconYet';
export const PICK_ICON_KEY = 'tools.callout.pickIconYouLike';

// Defaults
export const DEFAULT_EMOJI = '💡';
/** Before any color pick, a callout made from the toolbox is gray, like Notion's first callout. */
export const FIRST_CALLOUT_BACKGROUND = 'gray';

/**
 * Static presentational classes live in `src/shared/tool-classes/callout.ts` so
 * the view emitter stamps the exact same set.
 */
export const WRAPPER_STYLES = CALLOUT_WRAPPER_CLASSES.join(' ');
/**
 * The emoji has to stay centred on the FIRST line of the body text at every size
 * the host asks for via `config.style.fontSize.callout`, which splits the button's
 * metrics in two:
 *
 * - The GLYPH scales with the text: `text-[1.5em]` is the historical 24px emoji
 *   at a 16px callout. As `1.5rem` it ignored the config outright and sat 16.5px
 *   above the centre of its text line at 1.5x.
 * - The PADDING must NOT scale. The emoji's centre lands at `padding-top + 0.75em`
 *   and the text's first line centre at `--blok-block-padding-top + 0.75em` (the
 *   `blok-block` rhythm plus its `leading-[1.5]` line box), so the em halves cancel
 *   and only equal padding aligns them. Reusing the block-rhythm token also keeps
 *   the two together when a host retunes it. The WRAPPER deliberately does not
 *   share this token — its inset is `--blok-callout-padding-block` — so don't
 *   "unify" them: the button must follow the text's rhythm, the panel must not.
 *
 * The height is therefore glyph + padding (38px at the defaults), still explicit so
 * platform-specific emoji font metrics can't inflate the button. It says `1em`, not
 * `1.5em`: em resolves against the element's OWN font-size, which `text-[1.5em]` has
 * already scaled. Writing the glyph's height as `1.5em` here applied the 1.5 twice —
 * a 36px line box around a 24px emoji, which then slid off the text as it scaled.
 *
 * `relative` anchors the absolutely-positioned knock-out ghost during the swap animation.
 */
export const EMOJI_BUTTON_STYLES = 'relative text-[1.5em] leading-[1] cursor-pointer bg-transparent border-0 px-0 pt-[var(--blok-block-padding-top,7px)] pb-[var(--blok-block-padding-bottom,7px)] h-[calc(1em+var(--blok-block-padding-top,7px)+var(--blok-block-padding-bottom,7px))] flex-shrink-0 select-none';
// inline-flex: transforms don't apply to non-replaced inline elements.
// A 1em box keeps the text put: emoji fonts differ in width (Apple 24px, Noto 30px
// at 24px), and justify-center centers a wider glyph. Empty, it takes no room.
export const EMOJI_FACE_STYLES = 'inline-flex justify-center w-[1em] empty:w-auto origin-bottom';
export const EMOJI_JUMP_IN_ANIMATION = 'animate-[blok-callout-emoji-jump-in_420ms_ease-out_both]';
// top mirrors the button's padding-top so the ghost sits exactly on the face
export const EMOJI_GHOST_STYLES = 'absolute left-0 flex justify-center w-[1em] top-[var(--blok-block-padding-top,7px)] origin-bottom pointer-events-none select-none animate-[blok-callout-emoji-knock-out_250ms_ease-in_both]';
export const CHILDREN_STYLES = CALLOUT_CHILDREN_CLASSES.join(' ');
