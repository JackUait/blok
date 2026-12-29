import { describe, it, expect } from 'vitest';
import { ARTICLES } from './articles';
import { PRERENDER_PATHS, STATIC_PATHS } from './prerender-paths';
import { MODULE_ORDER } from './components/api/api-nav';
import { TOOL_SECTIONS } from './components/tools/tools-data';

describe('PRERENDER_PATHS', () => {
  it('covers every static route', () => {
    for (const path of STATIC_PATHS) {
      expect(PRERENDER_PATHS).toContain(path);
    }
    expect(STATIC_PATHS).toEqual([
      '/',
      '/demo',
      '/docs',
      '/tools',
      '/presets',
      '/server',
      '/migration',
      '/migration/reference',
      '/roadmap',
      '/changelog',
      '/articles',
      '/404',
    ]);
  });

  it('covers every API module id', () => {
    for (const moduleId of MODULE_ORDER) {
      expect(PRERENDER_PATHS).toContain(`/docs/${moduleId}`);
    }
  });

  it('covers every tool id', () => {
    for (const tool of TOOL_SECTIONS) {
      expect(PRERENDER_PATHS).toContain(`/docs/${tool.id}`);
    }
  });

  it('covers the presets and server pages inside the docs', () => {
    expect(PRERENDER_PATHS).toContain('/docs/presets');
    expect(PRERENDER_PATHS).toContain('/docs/server');
  });

  it('has no duplicates', () => {
    expect(new Set(PRERENDER_PATHS).size).toBe(PRERENDER_PATHS.length);
  });

  it('emits absolute, non-trailing-slash paths only', () => {
    for (const path of PRERENDER_PATHS) {
      expect(path.startsWith('/')).toBe(true);
      expect(path === '/' || !path.endsWith('/')).toBe(true);
    }
  });

  it('contains nothing beyond the statics, the modules, the tools, the storage pages and the articles', () => {
    const toolIds = new Set(TOOL_SECTIONS.map((tool) => tool.id));
    const expected = new Set<string>([
      ...STATIC_PATHS,
      ...MODULE_ORDER.map((id) => `/docs/${id}`),
      ...[...toolIds].map((id) => `/docs/${id}`),
      '/docs/presets',
      '/docs/server',
      ...ARTICLES.map(({ meta }) => `/articles/${meta.slug}`),
    ]);
    expect(new Set(PRERENDER_PATHS)).toEqual(expected);
  });
});
