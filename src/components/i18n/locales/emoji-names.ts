import type { SupportedLocale } from '../../../../types/configs/i18n-config';
import type { EmojiNames } from '../../../../types/locales';

import { ALL_LOCALE_CODES } from './catalog';

/**
 * Emoji names and search words of one language.
 * All the emoji code stays behind this `import()`: a static import would put the list of 65 files in every app that loads `/locales`.
 * @param code - Blok locale code
 */
export const loadEmojiNames = async (code: SupportedLocale): Promise<EmojiNames> => {
  if (!ALL_LOCALE_CODES.includes(code)) {
    throw new Error(`Unsupported locale "${code}"`);
  }

  const { emojiNamesOf } = await import('../../utils/emoji/emoji-names');

  return emojiNamesOf(code);
};
