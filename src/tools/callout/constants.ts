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
/** Notion shows a text cursor over an editable card's padding. Tool side only: the static view keeps the shared wrapper classes. */
export const EDITABLE_CARD_CURSOR = 'cursor-text';
/** cursor is inherited: the card's text cursor must not reach the child blocks. Goes on and off with EDITABLE_CARD_CURSOR. */
export const EDITABLE_CHILDREN_CURSOR = 'cursor-auto';
/**
 * Notion's emoji: a 16.8px glyph in a 20x26 box, 16.59px in from the card at a
 * 16px callout. Written in the glyph's own em (`/ 16.8`) so it scales with
 * `config.style.fontSize.callout`. The face and the swap ghost share it.
 */
const EMOJI_BOX_STYLES = 'text-[1.05em] w-[calc(20em/16.8)] h-[calc(26em/16.8)] leading-[calc(26em/16.8)]';
/**
 * Centres the 26px box on the button's 24px (1.5em) content box, then 0.09px
 * lower: centred it sits 1px above the text's line centre (the child holder's
 * 1px padding), Notion's sits 0.91px above. A margin, not flex centring: the
 * button's height calc is invalid when a host sets a unitless padding token.
 */
const EMOJI_CENTRE_STYLES = 'mt-[calc(0.09px_-_1em/16.8)]';
/**
 * The button is 1.5em (24px) wide: the face plus its margins, so the text starts
 * 45px in. Its padding must NOT scale: the face centres on a 1.5em box under the
 * padding, the text's first line centres in its 1.5em line box under
 * `--blok-block-padding-top`, so equal padding keeps them together at any size.
 * The WRAPPER deliberately does not share this token (its inset is
 * `--blok-callout-padding-block`): the button follows the text's rhythm, the
 * panel must not.
 *
 * `relative` anchors the absolutely-positioned knock-out ghost during the swap animation.
 */
export const EMOJI_BUTTON_STYLES = 'relative flex items-start cursor-pointer bg-transparent border-0 px-0 pt-[var(--blok-block-padding-top,7px)] pb-[var(--blok-block-padding-bottom,7px)] h-[calc(1.5em+var(--blok-block-padding-top,7px)+var(--blok-block-padding-bottom,7px))] flex-shrink-0 select-none';
/**
 * inline-flex: transforms don't apply to non-replaced inline elements.
 * A fixed box keeps the text put: emoji fonts differ in width (Apple vs Noto).
 * Empty, it takes no room.
 */
export const EMOJI_FACE_STYLES = `inline-flex justify-center ${EMOJI_BOX_STYLES} ${EMOJI_CENTRE_STYLES} ms-[calc(3.59em/16.8)] me-[calc(0.41em/16.8)] empty:w-auto empty:m-0 origin-bottom`;
export const EMOJI_JUMP_IN_ANIMATION = 'animate-[blok-callout-emoji-jump-in_420ms_ease-out_both]';
// Sits exactly on the face.
export const EMOJI_GHOST_STYLES = `absolute start-[calc(3.59em/16.8)] top-[var(--blok-block-padding-top,7px)] ${EMOJI_CENTRE_STYLES} flex justify-center ${EMOJI_BOX_STYLES} origin-bottom pointer-events-none select-none animate-[blok-callout-emoji-knock-out_250ms_ease-in_both]`;
export const CHILDREN_STYLES = CALLOUT_CHILDREN_CLASSES.join(' ');
