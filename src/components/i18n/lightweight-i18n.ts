import type { I18nDictionary } from '../../../types/configs/i18n-dictionary';

import englishCore from './locales/english-core';

const englishPlural = new Intl.PluralRules('en');

/**
 * Lightweight i18n implementation for English-only usage.
 * Provides simple string interpolation without the overhead of i18next.
 *
 * For non-English locales, the full i18next-based implementation is loaded dynamically.
 *
 * @internal
 */
export class LightweightI18n {
  /**
   * Current dictionary (defaults to English)
   */
  private dictionary: I18nDictionary;

  /**
   * Custom overrides set via setDictionary
   */
  private overrides: I18nDictionary | null = null;

  /**
   * @param english - the editor's English: core's plus what its tools declare
   */
  constructor(english: I18nDictionary = englishCore) {
    this.dictionary = english;
  }

  /**
   * Translate a key with optional interpolation.
   *
   * @param key - Translation key
   * @param vars - Optional variables for interpolation
   * @returns Translated string, or the key if not found
   */
  public t(key: string, vars?: Record<string, string | number>): string {
    const count = vars?.count;

    // i18next's plural keys: `key_one`, `key_other`, picked by `count`.
    if (typeof count === 'number' && this.has(`${key}_other`)) {
      const form = `${key}_${englishPlural.select(count)}`;

      return this.t(this.has(form) ? form : `${key}_other`, vars);
    }

    if (!this.has(key)) {
      return key;
    }

    // Check overrides first, then fall back to base dictionary
    const override = this.overrides !== null && Object.hasOwn(this.overrides, key) ? this.overrides[key] : undefined;
    const value = override ?? this.dictionary[key];

    if (vars === undefined) {
      return value;
    }

    // Simple interpolation: replace {varName} with value
    return value.replace(/\{(\w+)\}/g, (match, varName: string) => {
      const replacement = Object.hasOwn(vars, varName) ? vars[varName] : undefined;

      return replacement !== undefined ? String(replacement) : match;
    });
  }

  /**
   * Check if a translation exists
   */
  public has(key: string): boolean {
    return Object.hasOwn(this.dictionary, key) || (this.overrides !== null && Object.hasOwn(this.overrides, key));
  }

  /**
   * Add custom dictionary overrides
   */
  public setDictionary(dictionary: I18nDictionary): void {
    this.overrides = { ...this.overrides, ...dictionary };
  }

  /**
   * Get the current locale
   */
  public getLocale(): 'en' {
    return 'en';
  }

  /**
   * Get text direction (always LTR for English)
   */
  public getDirection(): 'ltr' {
    return 'ltr';
  }
}

/**
 * Core's English dictionary for synchronous access
 */
export const englishDictionary = englishCore;
