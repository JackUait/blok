import type { ReactNode } from 'react';
import { Links, Meta, Outlet, Scripts, useLocation } from 'react-router';
import App from './App';
import { I18nProvider, useRouteLocale } from './contexts/I18nContext';
import { FrameworkProvider } from './contexts/FrameworkContext';
import { buildMetaDescriptors } from './seo/meta-descriptors';
import { MarkdownPointer } from './seo/MarkdownPointer';
import { HTML_LANG, splitLocalePath } from './seo/locales';
import { INPUT_MODALITY_SCRIPT } from './lib/input-modality';
import stylesheet from './index.css?url';
// The manifest is the single declaration of the brand colour. Imported raw
// (not re-typed here) so the tag and the manifest cannot drift apart.
import siteManifest from '../public/brand/site.webmanifest?raw';

const GA_MEASUREMENT_ID = 'G-P4F8SK0C03';

const THEME_COLOR = (JSON.parse(siteManifest) as { theme_color: string }).theme_color;

// Keep local development out of the production property. This is gtag's
// official opt-out flag, so it must be set BEFORE the loader below runs; the
// tag still loads, it just stops sending. To check analytics locally, set
// window['ga-disable-G-P4F8SK0C03'] = false in the console.
const GTAG_OPT_OUT = `
if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
  window['ga-disable-${GA_MEASUREMENT_ID}'] = true;
}`;

// send_page_view: false — this is a single-page app, so the router sends page
// views itself (src/hooks/usePageTracking.ts). Leaving the automatic one on
// would record only the entry URL and double-count it.
const GTAG_INIT = `
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${GA_MEASUREMENT_ID}', { send_page_view: false });`;

// Applies the stored theme before the first paint so the page never flashes the
// wrong one. Must stay inline in <head>: a deferred module would run after paint.
const THEME_FLASH = `
(function() {
  const STORAGE_KEY = 'blok-docs-theme';
  const VALID_THEMES = ['light', 'dark', 'system'];

  const stored = localStorage.getItem(STORAGE_KEY);
  const theme = stored && VALID_THEMES.includes(stored) ? stored : 'system';

  let resolvedTheme = theme;
  if (theme === 'system') {
    const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    resolvedTheme = systemPrefersDark ? 'dark' : 'light';
  }

  document.documentElement.setAttribute('data-theme', resolvedTheme);
  document.documentElement.classList.add(resolvedTheme);
})();`;

export const links = () => [
  { rel: 'stylesheet', href: stylesheet },
  // Only the upright latin subset: the other seven faces are unicode-range
  // gated. crossOrigin is required even same-origin — fonts are always fetched
  // in CORS mode, and without it the preload misses and the file downloads twice.
  {
    rel: 'preload',
    as: 'font',
    type: 'font/woff2',
    href: '/fonts/plus-jakarta-sans-latin.woff2',
    crossOrigin: 'anonymous',
  },
  // The headline is set in Comfortaa; without this it first paints in the body font.
  {
    rel: 'preload',
    as: 'font',
    type: 'font/woff2',
    href: '/fonts/comfortaa-latin.woff2',
    crossOrigin: 'anonymous',
  },
  // Under /brand/: archived docs load the root's old icons under the old names.
  { rel: 'icon', type: 'image/x-icon', href: '/brand/favicon.ico' },
  { rel: 'icon', type: 'image/png', sizes: '16x16', href: '/brand/favicon-16x16.png' },
  { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/brand/favicon-32x32.png' },
  { rel: 'icon', type: 'image/png', sizes: '48x48', href: '/brand/favicon-48x48.png' },
  { rel: 'icon', type: 'image/png', sizes: '64x64', href: '/brand/favicon-64x64.png' },
  { rel: 'icon', type: 'image/png', sizes: '128x128', href: '/brand/favicon-128x128.png' },
  { rel: 'icon', type: 'image/png', sizes: '256x256', href: '/brand/favicon-256x256.png' },
  { rel: 'icon', type: 'image/svg+xml', href: '/brand/favicon.svg' },
  { rel: 'apple-touch-icon', sizes: '192x192', href: '/brand/android-chrome-192x192.png' },
  { rel: 'manifest', href: '/brand/site.webmanifest' },
];

/**
 * Every route's head tags. React Router uses the closest ancestor's `meta` when
 * a leaf route exports none, so this one function serves all 65 routes from the
 * single `src/seo/route-metadata.ts` source; `routes/not-found.tsx` exports its
 * own and overrides it.
 */
export const meta = ({ location }: { location: { pathname: string } }) => [
  ...buildMetaDescriptors(location.pathname),
  { name: 'theme-color', content: THEME_COLOR },
];

export const Layout = ({ children }: { children: ReactNode }) => {
  // Written here, not by an effect: prerendering renders this file to HTML and
  // never runs effects.
  const { pathname } = useLocation();
  const { locale } = splitLocalePath(pathname);

  return (
    <html lang={HTML_LANG[locale]}>
      <head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <Meta />
        <Links />
        <script dangerouslySetInnerHTML={{ __html: GTAG_OPT_OUT }} />
        {/* No integrity hash on purpose: gtag.js is a mutable endpoint Google
            redeploys continuously, so any pinned SHA would break analytics for
            every visitor on their next release. */}
        <script async src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`} />
        <script dangerouslySetInnerHTML={{ __html: GTAG_INIT }} />
        <script dangerouslySetInnerHTML={{ __html: THEME_FLASH }} />
        <script dangerouslySetInnerHTML={{ __html: INPUT_MODALITY_SCRIPT }} />
      </head>
      <body>
        {children}
        {/* After the app, not before it: this is the first text node a crawler
            or an LLM fetcher reads, and rendering it first put a sentence about
            a .md file at the head of every snippet. */}
        <MarkdownPointer pathname={pathname} />
        <Scripts />
      </body>
    </html>
  );
};

const Root = () => (
  <I18nProvider locale={useRouteLocale()}>
    <FrameworkProvider>
      <App>
        <Outlet />
      </App>
    </FrameworkProvider>
  </I18nProvider>
);

export default Root;
