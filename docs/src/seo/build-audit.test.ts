// Tests for the build-output SEO audit (docs/scripts/build-audit.mjs). It lives
// in docs/scripts/ as a postbuild step; vitest only collects src/**, hence here.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditBuild } from '../../scripts/build-audit.mjs';

const SITE = 'https://blokeditor.com';

type PageSpec = { route: string; canonical: string; noindex?: boolean };

const url = (route: string): string => `${SITE}${route === '/' ? '/' : `${route}/`}`;
const mirror = (route: string): string => (route === '/' ? '/index.md' : `${route}.md`);
const fileFor = (route: string): string => (route === '/' ? 'index.html' : `${route.slice(1)}/index.html`);

const hreflang = (route: string): string =>
  [
    `<link rel="alternate" hreflang="en" href="${url(route)}"/>`,
    `<link rel="alternate" hreflang="x-default" href="${url(route)}"/>`,
  ].join('');

const PROSE = 'Blok stores rich text as typed JSON blocks rather than HTML. '.repeat(6);

/** A page that passes every check. Options knock out one property at a time. */
const html = (route: string, options: {
  canonicals?: string[];
  head?: string;
  h1s?: number;
  prose?: string;
  links?: string[];
  alternates?: string;
  mirrorHref?: string | null;
  jsonLd?: string;
} = {}): string => {
  const canonicals = options.canonicals ?? [url(route)];
  const mirrorHref = options.mirrorHref === undefined ? `${SITE}${mirror(route)}` : options.mirrorHref;
  return [
    '<!DOCTYPE html><html><head>',
    ...canonicals.map((href) => `<link rel="canonical" href="${href}"/>`),
    options.alternates ?? hreflang(route),
    mirrorHref ? `<link rel="alternate" type="text/markdown" href="${mirrorHref}"/>` : '',
    `<script type="application/ld+json">${options.jsonLd ?? '{"@type":"WebPage"}'}</script>`,
    '<link rel="stylesheet" href="/assets/index.css"/>',
    options.head ?? '',
    '</head><body><nav><a href="/">Home</a></nav><main>',
    '<h1>Title</h1>'.repeat(options.h1s ?? 1),
    `<p>${options.prose ?? PROSE}</p>`,
    ...(options.links ?? []).map((href) => `<a href="${href}">link</a>`),
    '</main></body></html>',
  ].join('');
};

const ROUTES = ['/', '/docs/table', '/demo', '/docs/blocks'];

describe('build output audit', () => {
  let out: string;
  let pages: PageSpec[];

  const write = (path: string, content: string): void => {
    const file = join(out, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  };

  const sitemap = (routes: string[]): void =>
    write('sitemap.xml', `<urlset>${routes.map((route) => `<url><loc>${url(route)}</loc></url>`).join('')}</urlset>`);

  const audit = () => auditBuild({ outDir: out, siteUrl: SITE, pages });
  const failing = (result: ReturnType<typeof auditBuild>) =>
    result.failures.map(({ route, check }) => `${route} ${check}`);

  beforeEach(() => {
    vi.clearAllMocks();
    out = mkdtempSync(join(tmpdir(), 'build-audit-'));
    pages = ROUTES.map((route) => ({ route, canonical: url(route) }));
    for (const route of ROUTES) {
      write(fileFor(route), html(route));
      write(mirror(route).slice(1), `---\ntitle: x\n---\n\n# Title\n\n${PROSE}\n`);
    }
    write('assets/index.css', 'body{}');
    sitemap(ROUTES);
  });

  afterEach(() => {
    rmSync(out, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('passes a build where every canonical page is sound', () => {
    const result = audit();

    expect(result.failures).toEqual([]);
    expect(result.summary).toEqual({ pages: 4, indexable: 4, failures: 0 });
  });

  it('flags a manifest page the build did not emit', () => {
    rmSync(join(out, 'docs/table/index.html'));

    expect(failing(audit())).toContain('/docs/table missing-file');
  });

  it('flags a manifest canonical that is not the page\'s own URL', () => {
    pages[1] = { route: '/docs/table', canonical: `${SITE}/docs/table` };

    expect(failing(audit())).toContain('/docs/table manifest-canonical');
  });

  it('requires exactly one canonical, pointing at the page itself', () => {
    write(fileFor('/docs/table'), html('/docs/table', { canonicals: [url('/docs/table'), url('/')] }));
    write(fileFor('/demo'), html('/demo', { canonicals: [url('/')] }));
    write(fileFor('/'), html('/', { canonicals: [] }));

    expect(failing(audit())).toEqual(expect.arrayContaining([
      '/docs/table canonical',
      '/demo canonical',
      '/ canonical',
    ]));
  });

  it('flags an indexable page that carries noindex', () => {
    write(fileFor('/docs/table'), html('/docs/table', { head: '<meta name="robots" content="noindex"/>' }));

    expect(failing(audit())).toContain('/docs/table noindex');
  });

  it('requires exactly one h1', () => {
    write(fileFor('/docs/table'), html('/docs/table', { h1s: 0 }));
    write(fileFor('/demo'), html('/demo', { h1s: 2 }));

    expect(failing(audit())).toEqual(expect.arrayContaining(['/docs/table h1', '/demo h1']));
  });

  it('flags a page with no prose, the signature of a prerender shell', () => {
    write(fileFor('/docs/table'), html('/docs/table', { prose: '' }));

    expect(failing(audit())).toContain('/docs/table prose');
  });

  it('flags internal links to files the build did not emit', () => {
    write(fileFor('/'), html('/', { links: ['/docs/gone/', '/assets/missing.js', '/docs/table/#api'] }));

    const result = audit();
    const links = result.failures.filter(({ check }) => check === 'internal-link');

    expect(links.map(({ detail }) => detail)).toEqual([
      'https://blokeditor.com/docs/gone/ is not in the build',
      'https://blokeditor.com/assets/missing.js is not in the build',
    ]);
  });

  it('flags a slashless internal link, which costs a redirect', () => {
    write(fileFor('/'), html('/', { links: ['/docs/table'] }));

    expect(audit().failures).toContainEqual({
      route: '/',
      check: 'internal-link',
      detail: 'https://blokeditor.com/docs/table redirects to /docs/table/',
    });
  });

  it('ignores external, mailto and fragment-only links', () => {
    write(fileFor('/'), html('/', { links: ['https://github.com/x', 'mailto:a@b.c', '#top', '//cdn.example.com/x.js'] }));

    expect(audit().failures).toEqual([]);
  });

  it('requires the sitemap to list exactly the indexable canonicals', () => {
    pages.push({ route: '/tools', canonical: `${SITE}/docs/`, noindex: true });
    write('tools/index.html', html('/tools', { head: '<meta name="robots" content="noindex"/>' }));
    sitemap(['/', '/docs/table', '/demo', '/tools']);

    expect(audit().failures.filter(({ check }) => check.startsWith('sitemap'))).toEqual([
      { route: '/docs/blocks', check: 'sitemap-missing', detail: `${url('/docs/blocks')} is not in sitemap.xml` },
      { route: '/tools', check: 'sitemap-extra', detail: `${url('/tools')} is in sitemap.xml but the page is noindex` },
    ]);
  });

  it('flags a sitemap URL no manifest route owns', () => {
    write('sitemap.xml', `<urlset>${[...ROUTES.map(url), `${SITE}/old/`].map((loc) => `<url><loc>${loc}</loc></url>`).join('')}</urlset>`);

    expect(audit().failures).toContainEqual({
      route: null,
      check: 'sitemap-extra',
      detail: `${SITE}/old/ is in sitemap.xml but no manifest route owns it`,
    });
  });

  it('requires en and x-default hreflang', () => {
    write(fileFor('/docs/table'), html('/docs/table', {
      alternates: `<link rel="alternate" hreflang="en" href="${url('/docs/table')}"/>`,
    }));

    expect(audit().failures).toContainEqual({
      route: '/docs/table',
      check: 'hreflang',
      detail: 'missing hreflang x-default',
    });
  });

  it('requires the page in its own hreflang set', () => {
    write(fileFor('/docs/table'), html('/docs/table', { alternates: hreflang('/') }));

    expect(audit().failures).toContainEqual({
      route: '/docs/table',
      check: 'hreflang',
      detail: `${url('/docs/table')} is not in its own hreflang set`,
    });
  });

  it('flags JSON-LD that does not parse', () => {
    write(fileFor('/docs/table'), html('/docs/table', { jsonLd: '{"@type": WebPage}' }));

    expect(failing(audit())).toContain('/docs/table json-ld');
  });

  it('requires an advertised markdown mirror to exist with a body', () => {
    write('docs/table.md', '---\ntitle: x\n---\n\n');
    rmSync(join(out, 'demo.md'));

    const details = audit().failures.filter(({ check }) => check === 'markdown-mirror').map(({ route, detail }) => `${route}: ${detail}`);

    expect(details).toEqual([
      `/docs/table: ${SITE}/docs/table.md has no body`,
      `/demo: ${SITE}/demo.md is not in the build`,
    ]);
  });

  it('requires an indexable page to advertise its markdown mirror', () => {
    write(fileFor('/docs/table'), html('/docs/table', { mirrorHref: null }));

    expect(failing(audit())).toContain('/docs/table markdown-mirror');
  });

  it('reports per-page results as JSON-serialisable data', () => {
    const result = audit();

    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
    expect(result.pages.map(({ route, ok }) => [route, ok])).toEqual(ROUTES.map((route) => [route, true]));
  });
});

// This script is copied verbatim into old tags, whose builds still ship /ru
// pages and an extra hreflang="ru". It must keep auditing those builds.
describe('build output audit — an old tag that still ships /ru pages', () => {
  const OLD_ROUTES = ['/', '/docs/table', '/ru', '/ru/docs/table'];
  let out: string;
  let pages: PageSpec[];

  const enOf = (route: string): string => route.replace(/^\/ru(?=\/|$)/, '') || '/';
  const ruOf = (route: string): string => (route === '/' ? '/ru' : `/ru${route}`);
  const oldHreflang = (route: string): string => {
    const en = enOf(route);
    return [
      `<link rel="alternate" hreflang="en" href="${url(en)}"/>`,
      `<link rel="alternate" hreflang="ru" href="${url(ruOf(en))}"/>`,
      `<link rel="alternate" hreflang="x-default" href="${url(en)}"/>`,
    ].join('');
  };

  const write = (path: string, content: string): void => {
    const file = join(out, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  };

  const audit = () => auditBuild({ outDir: out, siteUrl: SITE, pages });

  beforeEach(() => {
    vi.clearAllMocks();
    out = mkdtempSync(join(tmpdir(), 'build-audit-old-'));
    pages = OLD_ROUTES.map((route) => ({ route, canonical: url(route) }));
    for (const route of OLD_ROUTES) {
      write(fileFor(route), html(route, { alternates: oldHreflang(route) }));
      write(mirror(route).slice(1), `---\ntitle: x\n---\n\n# Title\n\n${PROSE}\n`);
    }
    write('assets/index.css', 'body{}');
    write('sitemap.xml', `<urlset>${OLD_ROUTES.map((route) => `<url><loc>${url(route)}</loc></url>`).join('')}</urlset>`);
  });

  afterEach(() => {
    rmSync(out, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('passes pages that carry an extra ru hreflang', () => {
    const result = audit();

    expect(result.failures).toEqual([]);
    expect(result.summary).toEqual({ pages: 4, indexable: 4, failures: 0 });
  });

  it('requires every hreflang target to exist and to list the same set back', () => {
    write(fileFor('/ru/docs/table'), html('/ru/docs/table', {
      alternates: [
        `<link rel="alternate" hreflang="en" href="${url('/docs/table')}"/>`,
        `<link rel="alternate" hreflang="ru" href="${url('/ru/docs/table')}"/>`,
        `<link rel="alternate" hreflang="x-default" href="${url('/')}"/>`,
      ].join(''),
    }));
    write(fileFor('/'), html('/', {
      alternates: oldHreflang('/').replace(url('/ru'), `${SITE}/ru/missing/`),
    }));

    const details = audit().failures.filter(({ check }) => check === 'hreflang').map(({ route, detail }) => `${route}: ${detail}`);

    expect(details).toEqual(expect.arrayContaining([
      `/: hreflang ru -> ${SITE}/ru/missing/ is not a built page`,
      `/docs/table: hreflang is not reciprocal with ${url('/ru/docs/table')}`,
    ]));
  });
});

// The /next/ snapshot (build-snapshot.mjs --base /next/), audited inside the
// assembled site: every page is `noindex, follow`, and its canonical names the
// ROOT page only where the root ships it. It ships no hreflang (a one-way set
// from a noindex copy), no markdown mirror (the root's describes another
// version) and no sitemap.xml.
describe('build output audit — a noindex snapshot under /next/', () => {
  const BASE = '/next/';
  const NOINDEX = '<meta name="robots" content="noindex, follow">';
  let out: string;
  let pages: PageSpec[];

  const write = (path: string, content: string): void => {
    const file = join(out, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  };
  const snapshotFile = (route: string): string => `next/${fileFor(route)}`;
  const snapshotPage = (route: string, options: Parameters<typeof html>[1] = {}): string =>
    html(route, {
      head: NOINDEX,
      links: ['/next/docs/table/', '/favicon.ico', '/'],
      alternates: '',
      mirrorHref: null,
      ...options,
    });

  const audit = () => auditBuild({ outDir: out, siteUrl: SITE, pages, base: BASE });
  const failing = (result: ReturnType<typeof auditBuild>) =>
    result.failures.map(({ route, check }) => `${route} ${check}`);

  beforeEach(() => {
    vi.clearAllMocks();
    out = mkdtempSync(join(tmpdir(), 'build-audit-next-'));
    pages = ROUTES.map((route) => ({ route, canonical: url(route) }));
    for (const route of ROUTES) {
      write(snapshotFile(route), snapshotPage(route));
      // The stable root, as assembled next to the snapshot.
      write(fileFor(route), html(route));
    }
  });

  afterEach(() => {
    rmSync(out, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('passes the real /next/ contract: noindex pages that canonicalise to the root', () => {
    const result = audit();

    expect(result.failures).toEqual([]);
    expect(result.pages.map(({ file }) => file)).toEqual(ROUTES.map(snapshotFile));
    // Nothing in a noindex snapshot is indexable; the report must not say otherwise.
    expect(result.summary).toEqual({ pages: 4, indexable: 0, failures: 0 });
  });

  it('flags a snapshot page that could be indexed', () => {
    write(snapshotFile('/docs/table'), snapshotPage('/docs/table', { head: '' }));
    write(snapshotFile('/demo'), snapshotPage('/demo', { head: '<meta name="description" content="noindex">' }));

    expect(failing(audit())).toEqual(['/docs/table indexable', '/demo indexable']);
  });

  it('flags a canonical that names the snapshot page instead of the root one', () => {
    write(snapshotFile('/docs/table'), snapshotPage('/docs/table', { canonicals: [`${SITE}/next/docs/table/`] }));

    expect(failing(audit())).toEqual(['/docs/table canonical']);
  });

  // A route new on main: the root has no twin to consolidate onto.
  it('flags a canonical naming a root page the site does not ship', () => {
    rmSync(join(out, fileFor('/docs/table')));

    expect(audit().failures).toContainEqual({
      route: '/docs/table',
      check: 'canonical',
      detail: `${url('/docs/table')} is not a page of the assembled site`,
    });
  });

  it('accepts a snapshot page with no canonical, and never one naming another root page', () => {
    write(snapshotFile('/docs/table'), snapshotPage('/docs/table', { canonicals: [] }));
    write(snapshotFile('/demo'), snapshotPage('/demo', { canonicals: [url('/')] }));

    expect(failing(audit())).toEqual(['/demo canonical']);
  });

  it('flags a page the snapshot did not emit, a shell page and a second h1', () => {
    rmSync(join(out, snapshotFile('/docs/table')));
    write(snapshotFile('/demo'), snapshotPage('/demo', { prose: 'x' }));
    write(snapshotFile('/'), snapshotPage('/', { h1s: 2 }));

    expect(failing(audit())).toEqual(expect.arrayContaining(['/docs/table missing-file', '/demo prose', '/ h1']));
  });

  it('checks links inside the snapshot and leaves the root\'s links to the root audit', () => {
    write(snapshotFile('/demo'), snapshotPage('/demo', { links: ['/next/docs/gone/', '/docs/not-in-this-build/'] }));

    expect(audit().failures).toEqual([
      { route: '/demo', check: 'internal-link', detail: `${SITE}/next/docs/gone/ is not in the build` },
    ]);
  });

  it('flags any hreflang in a snapshot', () => {
    write(snapshotFile('/demo'), snapshotPage('/demo', { alternates: hreflang('/demo') }));

    expect(failing(audit())).toEqual(['/demo hreflang']);
  });

  // The root's .md is another version's page; the snapshot ships none of its own.
  it('flags a markdown mirror advertised in the head or the body', () => {
    write(snapshotFile('/docs/table'), snapshotPage('/docs/table', { mirrorHref: `${SITE}/docs/table.md` }));
    write(
      snapshotFile('/demo'),
      snapshotPage('/demo', { links: [], prose: `${PROSE} A Markdown version of this page is available at ${SITE}/demo.md.` }),
    );

    expect(failing(audit())).toEqual(['/docs/table markdown-mirror', '/demo markdown-mirror']);
  });

  it('flags a sitemap shipped inside the snapshot', () => {
    write('next/sitemap.xml', '<urlset/>');

    expect(failing(audit())).toEqual(['null sitemap-file']);
  });
});
