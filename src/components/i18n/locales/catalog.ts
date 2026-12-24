import type { LocaleConfig, LocaleRegistry, SupportedLocale } from '../../../../types/configs/i18n-config';
import type { I18nDictionary } from '../../../../types/configs/i18n-dictionary';

/*
 * The locale catalog without English, so core can import it. English lives in
 * ./index.ts, which `/locales` loads: it holds the database keys too, and
 * core gets those only from the Database tools.
 */

/**
 * RTL (right-to-left) locale codes.
 * Single source of truth for text direction.
 * @internal
 */
const RTL_LOCALES: ReadonlySet<SupportedLocale> = new Set([
  'ar', 'dv', 'fa', 'he', 'ku', 'ps', 'sd', 'ug', 'ur', 'yi',
]);

/**
 * Get direction for a locale code.
 */
export const getDirection = (code: SupportedLocale): 'ltr' | 'rtl' =>
  RTL_LOCALES.has(code) ? 'rtl' : 'ltr';

/**
 * Build a locale config from a dictionary.
 * Direction is determined automatically from RTL_LOCALES.
 * @internal
 */
export const buildConfig = (code: SupportedLocale, dictionary: I18nDictionary): LocaleConfig => ({
  dictionary,
  direction: getDirection(code),
});

/**
 * All supported locale codes (69 locale variants).
 *
 * All locales are available for lazy loading by default - no preset restrictions.
 *
 * IMPORTANT: This array must match the SupportedLocale type in types/configs/i18n-config.d.ts.
 * The localeImporters object below will fail to compile if they don't match since it's typed
 * as Record<SupportedLocale, ...>.
 */
export const ALL_LOCALE_CODES: readonly SupportedLocale[] = [
  'am', 'ar', 'az', 'bg', 'bn', 'bs', 'cs', 'da', 'de', 'dv', 'el', 'en', 'es', 'et',
  'fa', 'fi', 'fil', 'fr', 'gu', 'he', 'hi', 'hr', 'hu', 'hy', 'id', 'it', 'ja', 'ka',
  'km', 'kn', 'ko', 'ku', 'lo', 'lt', 'lv', 'mk', 'ml', 'mn', 'mr', 'ms', 'my', 'ne',
  'nl', 'no', 'pa', 'pl', 'ps', 'pt', 'ro', 'ru', 'sd', 'si', 'sk', 'sl', 'sq', 'sr',
  'sv', 'sw', 'ta', 'te', 'th', 'tr', 'ug', 'uk', 'ur', 'vi', 'yi', 'zh', 'zh-TW',
] as const;

/**
 * Aliases mapping non-Blok locale tags onto the supported code that serves
 * them. Keyed by lower-cased tag (full tag or base language).
 *
 * - `ckb` is the canonical BCP-47 tag for Sorani/Central Kurdish; Blok's
 *   catalog ships under the legacy `ku` code.
 * - `nb` (Norwegian Bokmål) is what browsers and most apps emit for Norwegian;
 *   Blok ships a single `no` catalog.
 * - `iw` and `ji` are the withdrawn ISO codes for Hebrew and Yiddish; Java
 *   and old Android still emit them.
 * @internal
 */
const LOCALE_ALIASES: ReadonlyMap<string, SupportedLocale> = new Map<string, SupportedLocale>([
  ['ckb', 'ku'],
  ['nb', 'no'],
  ['iw', 'he'],
  ['ji', 'yi'],
]);

const supportedSet: ReadonlySet<string> = new Set(ALL_LOCALE_CODES);

const isSupported = (code: string): code is SupportedLocale => supportedSet.has(code);

/**
 * Preserve Chinese script/region information before the base-language
 * fallback would collapse every `zh-*` tag onto `zh`.
 */
const matchChinese = (normalized: string): SupportedLocale | null => {
  const parts = normalized.split('-');

  if (parts[0] !== 'zh') {
    return null;
  }

  if (parts.includes('tw') || parts.includes('hant')) {
    return 'zh-TW';
  }

  return 'zh';
};

/**
 * Normalize an arbitrary BCP-47 language tag to a supported Blok locale.
 *
 * This is the single source of truth for turning host-supplied tags
 * (`navigator.language`, an app's locale string, `'en-US'`, `'ru-RU'`,
 * `'nb-NO'`) into a `SupportedLocale`. It is applied on every path that
 * accepts a locale — browser detection AND explicit `config.i18n.locale` /
 * `i18n.update({ locale })` — so region subtags and aliases resolve
 * identically everywhere instead of only during auto-detection.
 *
 * @param tag - any language tag, e.g. `'en'`, `'en-US'`, `'zh-Hant'`, `'nb'`
 * @returns the matching supported locale, or `null` when none applies. A
 *   `null` result is the observable "unsupported locale" signal: hosts can
 *   call this to decide whether a locale will be honored before applying it.
 */
export const normalizeLocale = (tag: string): SupportedLocale | null => {
  if (typeof tag !== 'string' || tag.length === 0) {
    return null;
  }

  const normalized = tag.toLowerCase();

  const chinese = matchChinese(normalized);

  if (chinese !== null) {
    return chinese;
  }

  // Full-tag alias (e.g. an alias that only applies with a region subtag).
  const alias = LOCALE_ALIASES.get(normalized);

  if (alias !== undefined) {
    return alias;
  }

  // Exact supported match (e.g. 'ru', 'en').
  if (isSupported(normalized)) {
    return normalized;
  }

  // Fall back to the base language (e.g. 'en-US' -> 'en', 'nb-NO' -> 'nb').
  const baseLang = normalized.split('-')[0];

  if (baseLang !== undefined) {
    const baseAlias = LOCALE_ALIASES.get(baseLang);

    if (baseAlias !== undefined) {
      return baseAlias;
    }

    if (isSupported(baseLang)) {
      return baseLang;
    }
  }

  return null;
};

/**
 * Default locale to use when detection fails or locale is not supported
 */
export const DEFAULT_LOCALE: SupportedLocale = 'en';

/**
 * Cache for loaded locales.
 *
 * Note: This is intentionally a module-level cache shared across all Blok instances.
 * Locale dictionaries are immutable and expensive to load, so sharing is beneficial.
 * Use clearLocaleCache() in tests to reset state between test runs.
 */
const localeCache = new Map<SupportedLocale, LocaleConfig>();

/** Configs that survive clearLocaleCache(): English, once ./index.ts runs. */
const seeded = new Map<SupportedLocale, LocaleConfig>();

/**
 * Keep a config in the cache for good.
 * @internal
 */
export const seedLocale = (code: SupportedLocale, config: LocaleConfig): void => {
  seeded.set(code, config);
  localeCache.set(code, config);
};

/**
 * Clear the locale cache.
 *
 * This is primarily useful for testing to ensure test isolation.
 * In production, the cache should persist for the lifetime of the application.
 *
 * @internal
 */
export const clearLocaleCache = (): void => {
  localeCache.clear();
  seeded.forEach((config, code) => localeCache.set(code, config));
};

/**
 * Dynamic import map for locale dictionaries.
 * Vite/Rollup will code-split these into separate chunks.
 */
const localeImporters: Record<SupportedLocale, () => Promise<{ default: I18nDictionary }>> = {
  am: () => import('./am.json'),
  ar: () => import('./ar.json'),
  az: () => import('./az.json'),
  bg: () => import('./bg.json'),
  bn: () => import('./bn.json'),
  bs: () => import('./bs.json'),
  cs: () => import('./cs.json'),
  da: () => import('./da.json'),
  de: () => import('./de.json'),
  dv: () => import('./dv.json'),
  el: () => import('./el.json'),
  en: () => import('./english-full'),
  es: () => import('./es.json'),
  et: () => import('./et.json'),
  fa: () => import('./fa.json'),
  fi: () => import('./fi.json'),
  fil: () => import('./fil.json'),
  fr: () => import('./fr.json'),
  gu: () => import('./gu.json'),
  he: () => import('./he.json'),
  hi: () => import('./hi.json'),
  hr: () => import('./hr.json'),
  hu: () => import('./hu.json'),
  hy: () => import('./hy.json'),
  id: () => import('./id.json'),
  it: () => import('./it.json'),
  ja: () => import('./ja.json'),
  ka: () => import('./ka.json'),
  km: () => import('./km.json'),
  kn: () => import('./kn.json'),
  ko: () => import('./ko.json'),
  ku: () => import('./ku.json'),
  lo: () => import('./lo.json'),
  lt: () => import('./lt.json'),
  lv: () => import('./lv.json'),
  mk: () => import('./mk.json'),
  ml: () => import('./ml.json'),
  mn: () => import('./mn.json'),
  mr: () => import('./mr.json'),
  ms: () => import('./ms.json'),
  my: () => import('./my.json'),
  ne: () => import('./ne.json'),
  nl: () => import('./nl.json'),
  no: () => import('./no.json'),
  pa: () => import('./pa.json'),
  pl: () => import('./pl.json'),
  ps: () => import('./ps.json'),
  pt: () => import('./pt.json'),
  ro: () => import('./ro.json'),
  ru: () => import('./ru.json'),
  sd: () => import('./sd.json'),
  si: () => import('./si.json'),
  sk: () => import('./sk.json'),
  sl: () => import('./sl.json'),
  sq: () => import('./sq.json'),
  sr: () => import('./sr.json'),
  sv: () => import('./sv.json'),
  sw: () => import('./sw.json'),
  ta: () => import('./ta.json'),
  te: () => import('./te.json'),
  th: () => import('./th.json'),
  tr: () => import('./tr.json'),
  ug: () => import('./ug.json'),
  uk: () => import('./uk.json'),
  ur: () => import('./ur.json'),
  vi: () => import('./vi.json'),
  yi: () => import('./yi.json'),
  zh: () => import('./zh.json'),
  'zh-TW': () => import('./zh-TW.json'),
};

/**
 * Load a locale configuration asynchronously.
 * Returns cached config if already loaded.
 *
 * @param code - Locale code to load
 * @returns Promise resolving to the locale config
 */
export const loadLocale = async (code: SupportedLocale): Promise<LocaleConfig> => {
  // Return cached if available
  const cached = localeCache.get(code);

  if (cached !== undefined) {
    return cached;
  }

  // Load and cache
  // JS callers and URL params can pass any string; an inherited key like
  // "constructor" would otherwise resolve to an Object method.
  if (!Object.hasOwn(localeImporters, code)) {
    throw new Error(`Unsupported locale "${code}"`);
  }

  const module = await localeImporters[code]();
  const config = buildConfig(code, module.default);

  localeCache.set(code, config);

  return config;
};

/**
 * Get a locale configuration synchronously.
 * Returns undefined if not yet loaded. Use loadLocale() to load first.
 *
 * @param code - Locale code
 * @returns Locale config or undefined if not loaded
 */
export const getLocaleSync = (code: SupportedLocale): LocaleConfig | undefined =>
  localeCache.get(code);

/**
 * Preload multiple locales.
 * Useful for preloading a preset's locales.
 *
 * @param codes - Array of locale codes to preload
 * @returns Promise that resolves when all locales are loaded
 */
export const preloadLocales = async (codes: readonly SupportedLocale[]): Promise<void> => {
  await Promise.all(codes.map(loadLocale));
};

/**
 * Load and build a locale registry asynchronously.
 *
 * @param codes - Array of locale codes
 * @returns Promise resolving to the registry
 */
export const buildRegistry = async (codes: readonly SupportedLocale[]): Promise<LocaleRegistry> => {
  await preloadLocales(codes);

  const registry: LocaleRegistry = {};

  for (const code of codes) {
    const config = localeCache.get(code);

    if (config !== undefined) {
      registry[code] = config;
    }
  }

  return registry;
};
