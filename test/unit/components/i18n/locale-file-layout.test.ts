import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { extname, resolve } from 'path';

import { ALL_LOCALE_CODES } from '../../../../src/components/i18n/locales';

const REPO_ROOT = resolve(__dirname, '../../../..');
const LOCALES_DIR = resolve(REPO_ROOT, 'src/components/i18n/locales');
const EMOJI_LOCALES_DIR = resolve(REPO_ROOT, 'src/components/utils/emoji/locales');
/** Languages that show English emoji names. `types/locales.d.ts` and the docs name them too. */
const NO_EMOJI_NAMES = ['dv', 'en', 'ku', 'yi'];

describe('locale file layout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('names each flat locale file after its locale code', () => {
    const localeFiles = readdirSync(LOCALES_DIR)
      .filter(name => extname(name) === '.json')
      .sort();
    const expectedFiles = ALL_LOCALE_CODES.map(code => `${code}.json`).sort();

    expect(localeFiles).toEqual(expectedFiles);

    const localeDirectories = readdirSync(LOCALES_DIR, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name);

    expect(localeDirectories).toEqual([]);
  });

  it('has emoji names for every locale, but for the ones that show English', () => {
    const files = readdirSync(EMOJI_LOCALES_DIR).sort();

    expect(files).toEqual(ALL_LOCALE_CODES.filter(code => !NO_EMOJI_NAMES.includes(code)).map(code => `${code}.json`).sort());
  });

  it.each(['types/locales.d.ts', 'docs/src/components/api/api-data.ts'])('%s names the languages that show English emoji names', (file) => {
    const text = readFileSync(resolve(REPO_ROOT, file), 'utf8');
    const about = text.slice(text.indexOf('loadEmojiNames') - 1500, text.indexOf('loadEmojiNames') + 1500);

    expect(text).toContain('loadEmojiNames');
    for (const name of ['Dhivehi', 'Sorani Kurdish', 'Yiddish']) {
      expect(about).toContain(name);
    }
  });
});
