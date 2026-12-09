import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { startLocale } from '../../../src/playground/playground-locale';

describe('playground start language', () => {
  it('follows the browser language when nothing was picked', () => {
    expect(startLocale(null, ['ru-RU', 'en'])).toBe('ru');
  });

  it('skips browser languages the editor does not ship', () => {
    expect(startLocale(null, ['tlh', 'de-AT'])).toBe('de');
  });

  it('falls back to English when no browser language is supported', () => {
    expect(startLocale(null, ['tlh'])).toBe('en');
    expect(startLocale(null, [])).toBe('en');
  });

  it('keeps a language the user picked over the browser language', () => {
    expect(startLocale('ja', ['ru-RU'])).toBe('ja');
  });

  it('ignores a saved value that is not a supported language', () => {
    expect(startLocale('nonsense', ['ru-RU'])).toBe('ru');
  });

  it('is what the playground starts with, and a pick is saved', () => {
    const html = readFileSync(resolve(__dirname, '../../../index.html'), 'utf8');

    expect(html).not.toMatch(/locale: 'en',/);
    expect(html).toMatch(/initialLocale = startLocale\(localStorage\.getItem\(LOCALE_STORAGE_KEY\), navigator\.languages/);
    expect(html).toMatch(/locale: initialLocale,/);
    expect(html).toMatch(/localStorage\.setItem\(LOCALE_STORAGE_KEY, code\)/);
  });
});
