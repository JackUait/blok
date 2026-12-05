import en from './en.json';

export type Locale = 'en';

export interface Translations {
  [key: string]: string | Translations;
}

export const translations: Record<Locale, Translations> = {
  en,
};

export const defaultLocale: Locale = 'en';

/**
 * Get a nested translation value from a dot-notation key. Pure over `catalogs`
 * so the page fingerprint resolves strings exactly as the site renders them.
 */
export const resolveTranslation = (
  catalogs: Record<Locale, unknown>,
  locale: Locale,
  key: string,
): string => {
  const keys = key.split('.');
  // A missing segment — or a segment that walks past a leaf string — is a hard
  // miss. Keeping the parent node and continuing let a later segment resolve
  // against a shallower ancestor, so e.g. `api.<section>.properties.<p>.description`
  // silently returned the section's own `description`.
  const result = keys.reduce<unknown>(
    (acc, k) =>
      typeof acc === 'object' && acc !== null ? (acc as Record<string, unknown>)[k] : undefined,
    catalogs[locale],
  );

  return typeof result === 'string' ? result : key;
};

const getTranslation = (locale: Locale, key: string): string => resolveTranslation(translations, locale, key);

export { getTranslation };
