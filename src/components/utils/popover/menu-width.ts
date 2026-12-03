import { MENU_NOTION_WIDTHS, MENU_WIDTHS_EN, MENU_WIDTH_OVERRIDES } from './menu-widths.generated';

export { MENU_NOTION_WIDTHS };

/** A menu with a width in the table. */
export type MenuWidthId = keyof typeof MENU_NOTION_WIDTHS;

const IDS = Object.keys(MENU_NOTION_WIDTHS) as MenuWidthId[];
const decoded = new Map<string, Map<MenuWidthId, number>>();

const overridesFor = (locale: string): Map<MenuWidthId, number> => {
  const cached = decoded.get(locale);

  if (cached !== undefined) return cached;
  const map = new Map<MenuWidthId, number>();

  for (const pair of (MENU_WIDTH_OVERRIDES[locale] ?? '').split(',')) {
    const [index, px] = pair.split(':').map(Number);
    const id = IDS[index];

    if (id !== undefined && Number.isFinite(px)) map.set(id, px);
  }
  decoded.set(locale, map);

  return map;
};

/**
 * A menu's width in px for a locale: Notion's width, grown (at most 15%) where
 * that language's rows need more. Unknown locales get English.
 * @param id - the menu
 * @param locale - the editor's locale, from its I18n (not the document's lang)
 */
export const menuWidth = (id: MenuWidthId, locale = 'en'): number =>
  overridesFor(locale).get(id) ?? MENU_WIDTHS_EN[id];

/**
 * {@link menuWidth} as a CSS length.
 * @param id - the menu
 * @param locale - the editor's locale
 */
export const menuWidthPx = (id: MenuWidthId, locale = 'en'): string => `${menuWidth(id, locale)}px`;
