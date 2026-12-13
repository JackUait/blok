import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ROUTE_METADATA, SITE_URL } from './route-metadata';
import { lastModified } from './lastmod';
import { buildMetaDescriptors } from './meta-descriptors';

type Descriptor = Record<string, unknown>;

const find = (descriptors: Descriptor[], key: string, value: string): Descriptor | undefined =>
  descriptors.find((d) => d[key] === value);

const jsonLd = (descriptors: Descriptor[]): Record<string, unknown>[] =>
  descriptors
    .filter((d) => 'script:ld+json' in d)
    .map((d) => d['script:ld+json'] as Record<string, unknown>);

const graphTypes = (descriptors: Descriptor[]): string[] =>
  jsonLd(descriptors).flatMap((block) => {
    const graph = block['@graph'] as { '@type': string | string[] }[];
    return graph.flatMap((node) => (Array.isArray(node['@type']) ? node['@type'] : [node['@type']]));
  });

describe('buildMetaDescriptors', () => {
  it('emits the route title and description', () => {
    const descriptors = buildMetaDescriptors('/docs/caret-api');
    expect(descriptors).toContainEqual({ title: ROUTE_METADATA['/docs/caret-api'].title });
    expect(find(descriptors, 'name', 'description')?.content).toBe(
      ROUTE_METADATA['/docs/caret-api'].description,
    );
  });

  it('emits an absolute canonical link', () => {
    const descriptors = buildMetaDescriptors('/docs/table');
    expect(descriptors).toContainEqual({
      tagName: 'link',
      rel: 'canonical',
      href: `${SITE_URL}/docs/table/`,
    });
  });

  it('resolves a trailing-slash request to the same route', () => {
    expect(buildMetaDescriptors('/docs/table/')).toEqual(buildMetaDescriptors('/docs/table'));
  });

  it('emits the full Open Graph set', () => {
    const descriptors = buildMetaDescriptors('/demo');
    const meta = ROUTE_METADATA['/demo'];
    expect(find(descriptors, 'property', 'og:type')?.content).toBe('website');
    expect(find(descriptors, 'property', 'og:site_name')?.content).toBe('Blok');
    expect(find(descriptors, 'property', 'og:url')?.content).toBe(meta.canonical);
    expect(find(descriptors, 'property', 'og:title')?.content).toBe(meta.title);
    expect(find(descriptors, 'property', 'og:description')?.content).toBe(meta.description);
    expect(find(descriptors, 'property', 'og:image')?.content).toBe(meta.ogImage);
  });

  it('emits a large-image Twitter card', () => {
    const descriptors = buildMetaDescriptors('/');
    expect(find(descriptors, 'name', 'twitter:card')?.content).toBe('summary_large_image');
    expect(find(descriptors, 'name', 'twitter:title')?.content).toBe(ROUTE_METADATA['/'].title);
    expect(find(descriptors, 'name', 'twitter:description')?.content).toBe(
      ROUTE_METADATA['/'].description,
    );
    expect(find(descriptors, 'name', 'twitter:image')?.content).toBe(ROUTE_METADATA['/'].ogImage);
  });

  it('marks noindex routes and leaves indexable ones alone', () => {
    expect(find(buildMetaDescriptors('/tools'), 'name', 'robots')?.content).toBe(
      'noindex, follow',
    );
    expect(find(buildMetaDescriptors('/docs/table'), 'name', 'robots')).toBeUndefined();
  });

  // GitHub Pages serves static files only, so the `Link: <...>; rel="alternate"`
  // header form of this advertisement is unavailable — the <link> tag is the
  // only way an agent parsing the page can find the markdown mirror.
  it('advertises the page markdown mirror as a typed alternate', () => {
    expect(buildMetaDescriptors('/docs/table')).toContainEqual({
      tagName: 'link',
      rel: 'alternate',
      type: 'text/markdown',
      href: `${SITE_URL}/docs/table.md`,
    });
    expect(buildMetaDescriptors('/')).toContainEqual({
      tagName: 'link',
      rel: 'alternate',
      type: 'text/markdown',
      href: `${SITE_URL}/index.md`,
    });
  });

  // The build writes a mirror only for routes it puts in the sitemap, so a
  // noindex route has no file to point at.
  it('advertises no mirror on a noindex route', () => {
    expect(find(buildMetaDescriptors('/tools'), 'type', 'text/markdown')).toBeUndefined();
  });

  it('falls back to the site defaults on an unknown path', () => {
    const descriptors = buildMetaDescriptors('/docs/not-a-real-module');
    expect(descriptors).toContainEqual({ title: ROUTE_METADATA['/'].title });
    expect(find(descriptors, 'tagName', 'link')).toBeUndefined();
  });
});

describe('JSON-LD', () => {
  it('carries Organization and WebSite on every route', () => {
    for (const path of ['/', '/demo', '/docs/table', '/changelog']) {
      expect(graphTypes(buildMetaDescriptors(path))).toEqual(
        expect.arrayContaining(['Organization', 'WebSite']),
      );
    }
  });

  it('adds SoftwareApplication and SoftwareSourceCode only on the homepage', () => {
    expect(graphTypes(buildMetaDescriptors('/'))).toEqual(
      expect.arrayContaining(['SoftwareApplication', 'SoftwareSourceCode']),
    );
    expect(graphTypes(buildMetaDescriptors('/demo'))).not.toContain('SoftwareApplication');
  });

  it('prices the free offer truthfully and claims no rating', () => {
    const app = jsonLd(buildMetaDescriptors('/'))
      .flatMap((block) => block['@graph'] as Record<string, unknown>[])
      .find((node) => node['@type'] === 'SoftwareApplication');
    expect((app?.offers as Record<string, string>).price).toBe('0');
    expect(app).not.toHaveProperty('aggregateRating');
    expect(app?.license).toBe('https://www.apache.org/licenses/LICENSE-2.0');
  });

  it('never emits the retired SearchAction', () => {
    const serialized = ['/', '/docs/table', '/changelog']
      .map((path) => JSON.stringify(buildMetaDescriptors(path)))
      .join('');
    expect(serialized).not.toContain('SearchAction');
    expect(serialized).not.toContain('potentialAction');
  });

  it('dual-types docs pages as TechArticle and Article with a breadcrumb trail', () => {
    const types = graphTypes(buildMetaDescriptors('/docs/table'));
    expect(types).toEqual(expect.arrayContaining(['TechArticle', 'Article', 'BreadcrumbList']));
  });

  it('takes dateModified from the lastmod ledger, the record the sitemap reads', () => {
    const article = jsonLd(buildMetaDescriptors('/docs/quick-start'))
      .flatMap((block) => block['@graph'] as Record<string, unknown>[])
      .find((node) => Array.isArray(node['@type']) && node['@type'].includes('TechArticle'));
    expect(article?.dateModified).toBe(lastModified('/docs/quick-start'));
  });

  it('numbers breadcrumb positions from one with absolute item URLs', () => {
    const crumbs = jsonLd(buildMetaDescriptors('/docs/caret-api'))
      .flatMap((block) => block['@graph'] as Record<string, unknown>[])
      .find((node) => node['@type'] === 'BreadcrumbList');
    expect(crumbs?.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
      { '@type': 'ListItem', position: 2, name: 'Docs', item: `${SITE_URL}/docs/` },
      { '@type': 'ListItem', position: 3, name: 'Editing', item: `${SITE_URL}/docs/caret-api/` },
    ]);
  });

  it('omits article markup on non-docs routes', () => {
    expect(graphTypes(buildMetaDescriptors('/demo'))).not.toContain('TechArticle');
  });
});

// `rel="alternate"` also advertises the markdown mirror, so the hreflang set is
// the subset that carries an hreflang.
const alternates = (descriptors: Descriptor[]): { hreflang: unknown; href: unknown }[] =>
  descriptors
    .filter((d) => d.tagName === 'link' && d.rel === 'alternate' && d.hrefLang !== undefined)
    .map((d) => ({ hreflang: d.hrefLang, href: d.href }));

const graphNode = (descriptors: Descriptor[], type: string): Record<string, unknown> | undefined =>
  jsonLd(descriptors)
    .flatMap((block) => block['@graph'] as Record<string, unknown>[])
    .find((node) => {
      const nodeType = node['@type'];
      return Array.isArray(nodeType) ? nodeType.includes(type) : nodeType === type;
    });

describe('hreflang', () => {
  // React Router's <Meta> renders a descriptor with createElement(tagName, rest).
  it('renders through React without an invalid DOM property warning', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const links = buildMetaDescriptors('/docs/table').filter((d) => d.tagName === 'link' && d.rel === 'alternate');
    const html = links.map(({ tagName, ...props }) => renderToString(createElement(String(tagName), props))).join('');

    expect(error).not.toHaveBeenCalled();
    expect(new DOMParser().parseFromString(html, 'text/html').querySelectorAll('link[hreflang]')).toHaveLength(2);
    error.mockRestore();
  });

  it('emits English plus x-default at the served address', () => {
    expect(alternates(buildMetaDescriptors('/docs/table'))).toEqual([
      { hreflang: 'en', href: `${SITE_URL}/docs/table/` },
      { hreflang: 'x-default', href: `${SITE_URL}/docs/table/` },
    ]);
  });

  it('annotates the site root at the address Pages serves it from', () => {
    expect(alternates(buildMetaDescriptors('/'))).toEqual([
      { hreflang: 'en', href: `${SITE_URL}/` },
      { hreflang: 'x-default', href: `${SITE_URL}/` },
    ]);
  });

  it('leaves noindex routes out of the alternate set, since Google ignores them there', () => {
    expect(alternates(buildMetaDescriptors('/tools'))).toEqual([]);
  });
});

describe('page language', () => {
  it('declares en_US to Open Graph with no alternate locale', () => {
    const descriptors = buildMetaDescriptors('/demo');
    expect(find(descriptors, 'property', 'og:locale')?.content).toBe('en_US');
    expect(find(descriptors, 'property', 'og:locale:alternate')).toBeUndefined();
  });

  it('marks the article and the site as English in JSON-LD', () => {
    const descriptors = buildMetaDescriptors('/docs/table');
    const article = graphNode(descriptors, 'TechArticle');
    expect(article?.inLanguage).toBe('en');
    expect(article?.url).toBe(`${SITE_URL}/docs/table/`);
    expect(article?.headline).toBe(ROUTE_METADATA['/docs/table'].h1);
    expect(graphNode(descriptors, 'WebSite')?.inLanguage).toBe('en');
  });

  it('describes the site, not the current page, on the WebSite node', () => {
    expect(graphNode(buildMetaDescriptors('/docs/table'), 'WebSite')?.description).toBe(
      ROUTE_METADATA['/'].description,
    );
  });
});

// A `/next/` or `/v/<minor>/` build. Its pages are noindex copies; every URL in
// these tags is a ROOT URL, which only exists if the stable root has the route.
describe('buildMetaDescriptors in a snapshot build', () => {
  const snapshot = (rootRoutes: string[]) => ({ isSnapshot: true, rootRoutes: new Set(rootRoutes) });
  const links = (descriptors: Descriptor[]) => descriptors.filter((d) => d.tagName === 'link');

  it('names no canonical or og:url when the stable root lacks the route', () => {
    const descriptors = buildMetaDescriptors('/docs/table', snapshot(['/', '/docs']));
    expect(find(descriptors, 'rel', 'canonical')).toBeUndefined();
    expect(find(descriptors, 'property', 'og:url')).toBeUndefined();
  });

  it('never falls back to the homepage canonical', () => {
    const descriptors = buildMetaDescriptors('/docs/table', snapshot(['/']));
    expect(JSON.stringify(links(descriptors))).not.toContain(`"${SITE_URL}/"`);
  });

  it('canonicalises to the root twin when the stable root has it', () => {
    const descriptors = buildMetaDescriptors('/docs/table', snapshot(['/docs/table']));
    expect(find(descriptors, 'rel', 'canonical')?.href).toBe(`${SITE_URL}/docs/table/`);
    expect(find(descriptors, 'property', 'og:url')?.content).toBe(`${SITE_URL}/docs/table/`);
  });

  // `/tools` canonicalises to `/docs/paragraph`, so the target decides, not the pathname.
  it('checks the canonical target, not the requested path', () => {
    expect(find(buildMetaDescriptors('/tools', snapshot(['/tools'])), 'rel', 'canonical')).toBeUndefined();
    expect(find(buildMetaDescriptors('/tools', snapshot(['/docs/paragraph'])), 'rel', 'canonical')?.href).toBe(
      `${SITE_URL}/docs/paragraph/`,
    );
  });

  // Snapshots get noindex only after the build, so the noindex rule above never
  // removed their hreflang; a one-way set from a noindex copy is ignored anyway.
  it('emits no hreflang alternates', () => {
    const descriptors = buildMetaDescriptors('/docs/table', snapshot(['/docs/table']));
    expect(descriptors.filter((d) => 'hreflang' in d)).toEqual([]);
  });

  // A snapshot ships no .md files; the root's mirror describes a different version.
  it('advertises no markdown mirror', () => {
    const descriptors = buildMetaDescriptors('/docs/table', snapshot(['/docs/table']));
    expect(find(descriptors, 'type', 'text/markdown')).toBeUndefined();
  });

  // Its ids and urls all name root pages that describe another version.
  it('emits no JSON-LD', () => {
    expect(jsonLd(buildMetaDescriptors('/docs/table', snapshot(['/docs/table'])))).toEqual([]);
  });
});
