import { menuWidth, menuWidthPx, type MenuWidthId } from '../../components/utils/popover/menu-width';

/** Anything that knows the editor's locale; test stubs often leave it out. */
type Localized = { getLocale?: () => string } | undefined;

const localeOf = (i18n: Localized): string => i18n?.getLocale?.() ?? 'en';

/** A database menu's width in px, in the editor's locale. Read it when the menu opens. */
export const dbMenuWidth = (id: MenuWidthId, i18n: Localized): number => menuWidth(id, localeOf(i18n));

/** {@link dbMenuWidth} as a CSS length. */
export const dbMenuWidthPx = (id: MenuWidthId, i18n: Localized): string => menuWidthPx(id, localeOf(i18n));
