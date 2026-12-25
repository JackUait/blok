import type { EmojiNames } from '../../../../types/locales';

import { loadEmojiData } from './emoji-data';
import { hasEmojiLocale, loadEmojiLocale } from './emoji-locale';

/**
 * Emoji names and search words of one language, or English for a language without them.
 * Hosts reach this through `loadEmojiNames` in `@bloklabs/core/locales`.
 * The lists are copied: the editor's own picker reads the cached ones.
 * @param locale - Blok locale code
 */
export async function emojiNamesOf(locale: string): Promise<EmojiNames> {
  if (!hasEmojiLocale(locale)) {
    const emojis = await loadEmojiData();

    return Object.fromEntries(emojis.map(({ native, name, keywords }) => [native, { name, keywords: [...keywords] }]));
  }

  const data = await loadEmojiLocale(locale);

  if (data === null) {
    throw new Error(`Emoji names for "${locale}" did not load`);
  }

  return Object.fromEntries(Object.entries(data).map(([native, { n, k }]) => [native, { name: n, keywords: [...(k ?? [])] }]));
}
