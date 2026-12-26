import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const LOCALES = resolve(__dirname, '../../../../src/components/i18n/locales');
const files = readdirSync(LOCALES).filter((file) => file.endsWith('.json'));

describe('the name of a page without a title', () => {
  it('covers every locale', () => {
    expect(files).toHaveLength(69);
  });

  it.each(files)('%s: is the same in a database as in a page link', (file) => {
    const messages = JSON.parse(readFileSync(resolve(LOCALES, file), 'utf8')) as Record<string, string>;

    expect(messages['tools.database.relationUntitled']).toBe(messages['tools.page.untitled']);
  });
});
