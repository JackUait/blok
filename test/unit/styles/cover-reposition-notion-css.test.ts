import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const read = (file: string): postcss.Root => postcss.parse(readFileSync(resolve(__dirname, '../../..', file), 'utf8'));

const normalize = (selector: string): string => selector.replace(/\s+/g, ' ').trim();

/** The last value of `prop` among the rules that list `selector`. */
const valueOf = (root: postcss.Root, selector: string, prop: string): string | undefined => {
  let value: string | undefined;

  root.walkRules((rule) => {
    if (postcss.list.comma(rule.selector).map(normalize).includes(selector)) {
      rule.walkDecls(prop, (d) => {
        value = d.value;
      });
    }
  });

  return value;
};

const page = read('src/styles/page-title.css');
const database = read('src/styles/database.css');

// Notion's hint: rgba(0, 0, 0, 0.4), 180 x 25.2 (18px line, 3.6px padding), corner 4.
const HINT_FILL = 'color-mix(in srgb, var(--blok-popup-overlay-fill) 66.67%, transparent)';

describe('cover reposition, as Notion', () => {
  it('draws the page cover hint at Notion\'s fill and height', () => {
    expect(valueOf(page, '[data-blok-page-cover-hint]', 'background')).toBe(HINT_FILL);
    expect(valueOf(page, '[data-blok-page-cover-hint]', 'line-height')).toBe('18px');
    expect(valueOf(page, '[data-blok-page-cover-hint]', 'border-radius')).toBe('var(--blok-radius-control-sm)');
  });

  // Notion's pill top is 130 into a 280 cover, 2.6 under the centred 127.4.
  it('sits the page cover hint 2.6px under the centre, as Notion', () => {
    expect(valueOf(page, '[data-blok-page-cover-hint]', 'translate')).toBe('-50% calc(-50% + 2.6px)');
  });

  it('draws the database drawer hint the same way', () => {
    expect(valueOf(database, '[data-blok-database-drawer-cover-hint]', 'background')).toBe(HINT_FILL);
    expect(valueOf(database, '[data-blok-database-drawer-cover-hint]', 'border-radius')).toBe('var(--blok-radius-control-sm)');
  });

  it('writes both hints in white in every theme, as Notion\'s', () => {
    // Notion's hint ink is its palette white, not the theme's on-accent text (240).
    expect(valueOf(page, '[data-blok-page-cover-hint]', 'color')).toBe('var(--blok-text-on-button)');
    expect(valueOf(database, '[data-blok-database-drawer-cover-hint]', 'color')).toBe('var(--blok-text-on-button)');
  });

  it('sets the cover buttons in Notion\'s 12px gray', () => {
    expect(valueOf(page, '[data-blok-page-cover-controls] > button', 'font-size')).toBe('12px');
    expect(valueOf(page, '[data-blok-page-cover-controls] > button', 'color')).toBe('var(--blok-icon-soft)');
    expect(valueOf(database, '[data-blok-database-drawer-cover-controls] > button', 'color')).toBe('var(--blok-icon-soft)');
  });
});
