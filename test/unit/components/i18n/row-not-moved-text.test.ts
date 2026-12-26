import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const DIR = join(__dirname, '../../../../src/components/i18n/locales');
const KEY = 'tools.database.rowNotMovedComments';
const read = (file: string): Record<string, string> => JSON.parse(readFileSync(join(DIR, file), 'utf8')) as Record<string, string>;

describe('the text for a row that keeps its place for its comments', () => {
  it.each(readdirSync(DIR).filter((file) => file.endsWith('.json')))('%s names the row and says it in its own words', (file) => {
    const text = read(file)[KEY];

    expect(text).toContain('{title}');
    if (file !== 'en.json') expect(text).not.toBe(read('en.json')[KEY]);
  });
});
