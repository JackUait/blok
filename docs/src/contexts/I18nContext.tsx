import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useMemo,
  type ReactNode,
} from 'react';
import { useLocation } from 'react-router';
import { type Locale, defaultLocale, getTranslation } from '../i18n';
import { servedPath, splitLocalePath } from '../seo/locales';

interface I18nContextType {
  locale: Locale;
  t: (key: string) => string;
}

const I18nContext = createContext<I18nContextType | undefined>(undefined);

interface I18nProviderProps {
  children: ReactNode;
  /**
   * The locale the route resolved to. Optional so component tests can render the
   * provider on its own; the app always passes it down from the URL.
   */
  locale?: Locale;
}

export const I18nProvider = ({ children, locale: routeLocale }: I18nProviderProps) => {
  // Component tests render the provider without a route locale.
  const locale = routeLocale ?? defaultLocale;

  // Keeps <html lang> correct across client-side navigation. The prerendered
  // files already carry the right value — root.tsx renders it — because this
  // effect never runs during a build.
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const t = useCallback((key: string) => getTranslation(locale, key), [locale]);

  const value: I18nContextType = useMemo(
    () => ({
      locale,
      t,
    }),
    [locale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export const useI18n = (): I18nContextType => {
  const context = useContext(I18nContext);
  if (context === undefined) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return context;
};

/** The locale the current URL resolves to — what the app feeds `I18nProvider`. */
export const useRouteLocale = (): Locale => splitLocalePath(useLocation().pathname).locale;

/**
 * Maps a site-absolute internal path onto the address it is served at. Anything
 * that is not a site-absolute path (`#anchor`, `https://…`) passes through.
 */
export const useLocalizedHref = (): ((to: string) => string) => servedPath;
