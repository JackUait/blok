import { DEFAULT_LOCALE, normalizeLocale } from '../components/i18n/locales';
import type { SupportedLocale } from '../../types/configs/i18n-config';

export const LOCALE_STORAGE_KEY = 'blok-playground-locale';

/**
 * The language the playground opens in: the one the user picked last, else
 * the first browser language the editor ships, else English. It is resolved
 * here rather than passing `'auto'`, so the picker can name it and the RTL
 * switch can match it before the editor exists.
 *
 * @param saved - the stored pick, if any
 * @param browserLanguages - `navigator.languages`
 */
export const startLocale = (saved: string | null, browserLanguages: readonly string[]): SupportedLocale => {
  for (const tag of saved === null ? browserLanguages : [saved, ...browserLanguages]) {
    const locale = normalizeLocale(tag);

    if (locale !== null) {
      return locale;
    }
  }

  return DEFAULT_LOCALE;
};
