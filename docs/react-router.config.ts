import type { Config } from '@react-router/dev/config';
import { PRERENDER_PATHS } from './src/prerender-paths';
import { localizedPrerenderPaths } from './src/seo/locales';

export default {
  appDirectory: 'src',
  // No server runtime: GitHub Pages only serves files. `prerender` turns every
  // known URL into a real HTML file so deep links answer 200 with prose in the
  // body instead of the redirect stub's empty 404.
  ssr: false,
  // `/v/1.14/` for an archived minor, `/next/` for main. Assets and links follow it.
  basename: process.env.DOCS_BASE || '/',
  buildDirectory: 'dist',
  prerender: () => localizedPrerenderPaths(PRERENDER_PATHS),
  // Gives Vite the routes as scan entries. Without it the dev server finds most
  // dependencies only on the first page load, re-bundles and reloads the page.
  future: { unstable_optimizeDeps: true },
} satisfies Config;
