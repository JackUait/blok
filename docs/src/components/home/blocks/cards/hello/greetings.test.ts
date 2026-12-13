import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FACES, GREETINGS, LANGUAGE_COUNT, isRtl } from './greetings';

const DOCS = process.cwd();
const LOCALE_DIR = resolve(DOCS, '..', 'src', 'components', 'i18n', 'locales');
const FONT_DIR = resolve(DOCS, 'public', 'fonts', 'hello');
const CSS = readFileSync(resolve(DOCS, 'src', 'styles', 'blocks-slider.css'), 'utf8');

const shipped = readdirSync(LOCALE_DIR).filter((file) => file.endsWith('.json')).map((file) => file.replace(/\.json$/, '')).sort();

describe('the greetings', () => {
  it('has exactly one greeting for every locale the editor ships', () => {
    expect(GREETINGS.map((g) => g.code).sort()).toEqual(shipped);
    expect(LANGUAGE_COUNT).toBe(shipped.length);
  });

  it('opens with English, so the server can render the first greeting\'s name', () => {
    expect(GREETINGS[0]).toEqual({ code: 'en', word: 'Hello', face: 'lat' });
  });

  it('knows which greetings run right to left', () => {
    expect(isRtl('ar')).toBe(true);
    expect(isRtl('yi')).toBe(true);
    expect(isRtl('en')).toBe(false);
  });
});

describe('the faces the greetings are written in', () => {
  const used = [...new Set(GREETINGS.map((g) => g.face))];

  it.each(used)('%s has a font file with its license beside it', (id) => {
    const { file } = FACES[id];

    expect(file).toMatch(/^[a-z0-9-]+\.woff2$/);
    expect(existsSync(resolve(FONT_DIR, file))).toBe(true);
    expect(readFileSync(resolve(FONT_DIR, `OFL-${file.replace(/\.woff2$/, '.txt')}`), 'utf8')).toContain('SIL OPEN FONT LICENSE Version 1.1');
  });

  it.each(used)('%s is styled in the family, weight and style its font file holds', (id) => {
    const rule = new RegExp(`\\.hw\\[data-f="${id}"\\][^{]*\\{([^}]*)\\}`).exec(CSS)?.[1] ?? '';
    const { family, weight, style } = FACES[id];

    expect(rule).toContain(`font-family: '${family}'`);
    expect(/font-weight: 700/.test(rule)).toBe(weight === 700);
    expect(/font-style: italic/.test(rule)).toBe(style === 'italic');
  });

  it('ships no font file that no greeting uses', () => {
    const files = readdirSync(FONT_DIR).filter((file) => file.endsWith('.woff2')).sort();

    expect(files).toEqual([...new Set(used.map((id) => FACES[id].file))].sort());
  });

  it('loads nothing from another origin and declares no @font-face in the stylesheet', () => {
    expect(CSS).not.toMatch(/url\(/);
    expect(CSS).not.toMatch(/@font-face|@import/);
  });
});
