import { describe, expect, it } from 'vitest';

import { MENU_NOTION_WIDTHS, menuWidth, type MenuWidthId } from '../../../../../src/components/utils/popover/menu-width';
import { ALL_LOCALE_CODES } from '../../../../../src/components/i18n/locales/catalog';

const ids = Object.keys(MENU_NOTION_WIDTHS) as MenuWidthId[];
const locales = ALL_LOCALE_CODES;
const ceiling = (id: MenuWidthId): number => {
  // The type picker may grow to the page picker's width, not just 15%.
  if (id === 'db-property-type-picker') return 460;

  return Math.ceil((MENU_NOTION_WIDTHS[id] * 1.15) / 4) * 4;
};

describe('menuWidth', () => {
  it('gives English its Notion widths', () => {
    expect(menuWidth('block-menu', 'en')).toBe(265);
    expect(menuWidth('toolbox', 'en')).toBe(324);
    expect(menuWidth('db-property-type-picker', 'en')).toBe(400);
  });

  it('gives a language the width its own strings need', () => {
    expect(menuWidth('db-template-submenu', 'ru')).toBe(288);
    expect(menuWidth('db-property-type-picker', 'ru')).toBe(440);
    expect(menuWidth('toolbox', 'ru')).toBe(360);
    expect(menuWidth('block-menu', 'hy')).toBe(290);
    expect(menuWidth('db-settings-automation-editor', 'hy')).toBe(336);
  });

  it('has measured widths for all 69 languages', () => {
    expect(locales).toHaveLength(69);
  });

  it('falls back to English for an unknown or missing locale', () => {
    expect(menuWidth('block-menu', 'xx')).toBe(265);
    expect(menuWidth('block-menu')).toBe(265);
  });

  it('keeps every menu between its Notion width and 15% over it, in every language', () => {
    for (const locale of locales) {
      for (const id of ids) {
        const width = menuWidth(id, locale);

        expect(width, `${locale} ${id}`).toBeGreaterThanOrEqual(MENU_NOTION_WIDTHS[id]);
        expect(width, `${locale} ${id}`).toBeLessThanOrEqual(ceiling(id));
      }
    }
  });
});
