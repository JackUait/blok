import { MODULE_ORDER, STORAGE_PAGE_IDS } from './components/api/api-nav';
import { TOOL_SECTIONS } from './components/tools/tools-data';
import { ARTICLES } from './articles';

/** Routes that exist independently of the docs content data. */
export const STATIC_PATHS: string[] = [
  '/',
  '/demo',
  '/docs',
  '/tools',
  // Redirect shells: the pages moved to /docs/presets and /docs/server.
  '/presets',
  '/server',
  '/migration',
  '/migration/reference',
  '/roadmap',
  '/changelog',
  '/articles',
  '/404',
];

/**
 * Every URL the build must emit as a real HTML file, derived from the same data
 * the sidebar renders from. A hand-written list would silently stop covering
 * modules and tools as they are added, and an uncovered path is a 404 on GitHub
 * Pages. `tools-data.ts` carries a duplicate id, hence the Set.
 */
export const PRERENDER_PATHS: string[] = [
  ...STATIC_PATHS,
  ...ARTICLES.map(({ meta }) => `/articles/${meta.slug}`),
  ...[...new Set([...MODULE_ORDER, ...TOOL_SECTIONS.map((tool) => tool.id), ...STORAGE_PAGE_IDS])].map(
    (id) => `/docs/${id}`,
  ),
];
