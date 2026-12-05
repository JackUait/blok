import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ApiModuleBody } from '../components/api/ApiModuleBody';
import { ToolsContent } from '../pages/ToolsPage';
import { I18nProvider } from '../contexts/I18nContext';
import { FrameworkProvider } from '../contexts/FrameworkContext';
import { SITE_URL } from './locales';
import { buildJsonLd } from './jsonld';
import { ROUTE_METADATA, type RouteMetadata } from './route-metadata';

// Shiki compiles a real grammar on mount; the trail under test needs none of it.
vi.mock('../components/common/CodeBlock', () => ({
  CodeBlock: ({ code }: { code: string }) => <pre>{code}</pre>,
  SUPPORTED_LANGUAGES: [],
}));

interface DocsRoute {
  /** Route key, e.g. `/docs/table`. */
  path: string;
  meta: RouteMetadata;
}

/** Every `/docs/<id>` page — the pages ApiModuleBody renders. */
const DOCS_ROUTES: DocsRoute[] = Object.entries(ROUTE_METADATA)
  .filter(([path]) => path.startsWith('/docs/'))
  .map(([path, meta]) => ({ path, meta }));

const renderRoute = ({ path }: DocsRoute) => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <I18nProvider locale="en">
        <FrameworkProvider>
          <Routes>
            <Route path="/docs/:moduleId" element={<ApiModuleBody />} />
          </Routes>
        </FrameworkProvider>
      </I18nProvider>
    </MemoryRouter>,
  );
};

interface ListItem {
  name: string;
  item: string;
}

/** The BreadcrumbList entries the page's own JSON-LD advertises. */
const declaredCrumbs = ({ path, meta }: DocsRoute): ListItem[] => {
  const graph = buildJsonLd(path, meta, 'en')['@graph'] as Record<string, unknown>[];
  const list = graph.find((node) => node['@type'] === 'BreadcrumbList');
  return (list?.itemListElement as ListItem[] | undefined) ?? [];
};

// Typo inserts non-breaking spaces for line-break control; that is a rendering
// detail, not different text, so it is normalised away before comparing.
const visibleText = (element: Element): string =>
  (element.textContent ?? '').replace(/ /g, ' ').trim();

describe('BreadcrumbList markup describes a visible trail', () => {
  it.each(DOCS_ROUTES)(
    '$path renders a breadcrumb nav exactly when its metadata declares one',
    (route) => {
      renderRoute(route);

      expect(screen.queryByTestId('api-breadcrumbs') !== null).toBe(
        route.meta.breadcrumbs !== undefined,
      );
    },
  );

  it.each(DOCS_ROUTES.filter((route) => route.meta.breadcrumbs))(
    '$path renders exactly the links its BreadcrumbList declares',
    (route) => {
      renderRoute(route);

      const declared = declaredCrumbs(route);
      const links = within(screen.getByTestId('api-breadcrumbs')).getAllByRole('link');

      expect(links.map(visibleText)).toEqual(declared.map((crumb) => crumb.name));
      expect(links.map((link) => link.getAttribute('href'))).toEqual(
        declared.map((crumb) => crumb.item.slice(SITE_URL.length)),
      );
    },
  );

  it.each(DOCS_ROUTES.filter((route) => route.meta.breadcrumbs))(
    '$path ends the visible trail on the current page, which the markup omits',
    (route) => {
      renderRoute(route);

      const nav = screen.getByTestId('api-breadcrumbs');
      const current = within(nav).getByText((_, element) =>
        element?.getAttribute('aria-current') === 'page',
      );

      expect(current.closest('a')).toBeNull();
      expect(declaredCrumbs(route).map((crumb) => crumb.name)).not.toContain(visibleText(current));
    },
  );
});

describe('the aggregated tools page', () => {
  it('renders no trail — it is one page holding every tool, not a tool page', () => {
    render(
      <MemoryRouter initialEntries={['/tools']}>
        <I18nProvider locale="en">
          <FrameworkProvider>
            <ToolsContent />
          </FrameworkProvider>
        </I18nProvider>
      </MemoryRouter>,
    );

    expect(screen.queryAllByTestId('api-breadcrumbs')).toHaveLength(0);
  });
});
