import { describe, expect, it } from 'vitest';

import { loadI18next } from '../../../../src/components/i18n/i18next-loader';
import type { I18nDictionary } from '../../../../types/configs/i18n-dictionary';

/**
 * i18next ships inside Blok's non-English chunk, so a major bump changes what
 * consumers run. These tests use the real library, no mocks, and pin the
 * behaviour the loader's options rely on.
 */

const english: I18nDictionary = {
  'ui.greeting': 'Hello, {name}',
  'ui.items_one': '{count} item',
  'ui.items_other': '{count} items',
  'ui.onlyEnglish': 'English only',
  'ui.empty': 'English fallback',
};

const russian: I18nDictionary = {
  'ui.greeting': 'Привет, {name}',
  'ui.items_one': '{count} элемент',
  'ui.items_few': '{count} элемента',
  'ui.items_many': '{count} элементов',
  'ui.items_other': '{count} элемента',
  'ui.empty': '',
};

const load = (locale: 'ru' | 'zh-TW', dictionary: I18nDictionary) =>
  loadI18next(locale, { dictionary }, english);

describe('i18next contract', () => {
  it('reads flat dotted keys and single-brace variables', async () => {
    const i18n = await load('ru', russian);

    expect(i18n.t('ui.greeting', { name: 'Аня' })).toBe('Привет, Аня');
  });

  it('translates a key when no variables are passed', async () => {
    const i18n = await load('ru', russian);

    expect(i18n.t('ui.onlyEnglish')).toBe('English only');
  });

  it('picks the locale plural form from count', async () => {
    const i18n = await load('ru', russian);

    expect(i18n.t('ui.items', { count: 1 })).toBe('1 элемент');
    expect(i18n.t('ui.items', { count: 3 })).toBe('3 элемента');
    expect(i18n.t('ui.items', { count: 5 })).toBe('5 элементов');
  });

  it('falls back to English for an empty translation', async () => {
    const i18n = await load('ru', russian);

    expect(i18n.t('ui.empty')).toBe('English fallback');
  });

  it('returns the key for a missing key', async () => {
    const i18n = await load('ru', russian);

    expect(i18n.t('ui.missing')).toBe('ui.missing');
    expect(i18n.has('ui.missing')).toBe(false);
  });

  it('keeps a region locale code as given, so host overrides land in its bundle', async () => {
    const i18n = await load('zh-TW', { 'ui.greeting': '你好，{name}' });

    expect(i18n.instance.language).toBe('zh-TW');
    expect(i18n.instance.hasResourceBundle('zh-TW', 'translation')).toBe(true);

    i18n.setDictionary({ 'ui.greeting': '嗨，{name}' });

    expect(i18n.t('ui.greeting', { name: 'Lin' })).toBe('嗨，Lin');
  });
});
