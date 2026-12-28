import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ALL_LOCALE_CODES, loadEmojiNames } from '../../../../../src/locales';
import type { EmojiNames, SupportedLocale } from '../../../../../types/locales';

/** CLDR has no Dhivehi or Yiddish names, and its Kurdish ones are Kurmanji, not the Sorani of `ku`. */
const ENGLISH_ONLY: readonly SupportedLocale[] = ['dv', 'ku', 'yi'];
const OWN_NAMES = ALL_LOCALE_CODES.filter((code) => code !== 'en' && !ENGLISH_ONLY.includes(code));

describe('loadEmojiNames', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gives the names and search words of one language', async () => {
    const names: EmojiNames = await loadEmojiNames('ru');

    expect(names['💯'].name).toBe('сто баллов');
    expect(names['💯'].keywords).toContain('сотка');
    expect((await loadEmojiNames('zh-TW'))['😀'].name).toBe('笑臉');
  });

  it('gives English names and search words for English', async () => {
    const names = await loadEmojiNames('en');

    expect(names['💯'].name).toBe('Hundred Points');
    expect(names['💯'].keywords).toContain('score');
  });

  it.each(ENGLISH_ONLY)('gives English for %s, which has no names of its own', async (code) => {
    expect(await loadEmojiNames(code)).toEqual(await loadEmojiNames('en'));
  });

  it('knows which languages have names of their own', () => {
    expect(OWN_NAMES).toHaveLength(65);
  });

  // One test per language: all files together do not fit in one time limit on a slow machine.
  it.each(OWN_NAMES)('gives %s names of its own', async (code) => {
    const names = await loadEmojiNames(code);

    expect(Object.keys(names).length).toBeGreaterThanOrEqual(1000);
    expect(names['🐶'].name).not.toBe((await loadEmojiNames('en'))['🐶'].name);
  });

  it('gives a copy, so a host that changes it does not change the editor\'s own picker', async () => {
    const first = await loadEmojiNames('en');

    (first['💯'].keywords as string[]).push('changed');

    expect((await loadEmojiNames('en'))['💯'].keywords).not.toContain('changed');
  });

  it.each(['xx', 'constructor'])('refuses "%s", as loadLocale does', async (code) => {
    await expect(loadEmojiNames(code as SupportedLocale)).rejects.toThrow(`Unsupported locale "${code}"`);
  });

  it('fails when the file does not load, so a host can try again', async () => {
    vi.doMock('../../../../../src/components/utils/emoji/locales/sw.json', () => {
      throw new Error('chunk failed');
    });
    vi.resetModules();

    const fresh = await import('../../../../../src/locales');

    await expect(fresh.loadEmojiNames('sw')).rejects.toThrow('Emoji names for "sw" did not load');
    vi.doUnmock('../../../../../src/components/utils/emoji/locales/sw.json');
  });
});
