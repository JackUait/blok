import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { renderToPipeableStream } from 'react-dom/server';
import { PassThrough } from 'node:stream';
import { MemoryRouter, useLocation } from 'react-router';
import { HomePage } from './HomePage';
import { I18nProvider } from '../contexts/I18nContext';

// The sections are other files' business. A marker each shows where the page puts them.
vi.mock('../components/home/blocks/SaySection', () => ({ SaySection: () => <div data-blok-testid="say-section" /> }));
vi.mock('../components/home/blocks/ViewsSection', () => ({ ViewsSection: () => <div data-blok-testid="views-section" /> }));
vi.mock('../components/home/blocks/CellSection', () => ({ CellSection: () => <div data-blok-testid="cell-section" /> }));
vi.mock('../components/home/blocks/PartsSection', () => ({ PartsSection: () => <div data-blok-testid="parts-section" /> }));
vi.mock('../components/home/blocks/NumbersSection', () => ({ NumbersSection: () => <div data-blok-testid="numbers-section" /> }));
vi.mock('../components/home/blocks/StackSection', () => ({ StackSection: () => <div data-blok-testid="stack-section" /> }));
vi.mock('../components/home/blocks/CompareSection', () => ({ CompareSection: () => <div data-blok-testid="compare-section" /> }));
vi.mock('../components/home/blocks/TrustSection', () => ({ TrustSection: () => <div data-blok-testid="trust-section" /> }));
vi.mock('../components/film/EndSection', () => ({ EndSection: () => <div data-blok-testid="end-section" /> }));

/** The whole streamed document, deferred Suspense segments included. */
const renderToStream = (element: React.ReactElement): Promise<string> =>
  new Promise((resolve, reject) => {
    let html = '';
    const sink = new PassThrough();
    sink.on('data', (chunk: Buffer) => {
      html += chunk.toString();
    });
    sink.on('end', () => resolve(html));
    const { pipe } = renderToPipeableStream(element, {
      onAllReady: () => pipe(sink),
      onError: reject,
    });
  });

const Address: React.FC = () => {
  const { pathname, search } = useLocation();
  return <output data-blok-testid="address">{`${pathname}${search}`}</output>;
};

const renderHome = (entry = '/') =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <I18nProvider>
        <HomePage />
        <Address />
      </I18nProvider>
    </MemoryRouter>,
  );

describe('HomePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('frames the page with the nav, one main and the footer', () => {
    renderHome();

    expect(screen.getAllByRole('navigation').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
  });

  it('lays the sections out in the lab order', () => {
    renderHome();

    const home = screen.getByRole('main').firstElementChild;

    expect([...(home?.children ?? [])].map((child) => child.getAttribute('data-blok-testid'))).toEqual([
      'hero-content',
      'say-section',
      'views-section',
      'cell-section',
      'parts-section',
      'numbers-section',
      'stack-section',
      'compare-section',
      'trust-section',
      'end-section',
    ]);
  });

  it('has no category bar', () => {
    renderHome();

    expect(screen.queryByRole('navigation', { name: /browse the documentation/i })).not.toBeInTheDocument();
  });

  it.each([
    ['docs', '/docs/'],
    ['playground', '/demo/'],
    ['demo', '/demo/'],
    ['migration', '/migration/'],
    ['changelog', '/changelog/'],
  ])('sends the old /?view=%s address to %s', (view, page) => {
    renderHome(`/?view=${view}`);

    expect(screen.getByTestId('address')).toHaveTextContent(new RegExp(`^${page}$`));
  });

  it('keeps the other query params when it leaves an old panel address', () => {
    renderHome('/?utm_source=x&view=changelog');

    expect(screen.getByTestId('address')).toHaveTextContent(/^\/changelog\/\?utm_source=x$/);
  });

  it('stays on the home page for an unknown view', () => {
    renderHome('/?view=tools');

    expect(screen.getByTestId('address')).toHaveTextContent(/^\/\?view=tools$/);
  });

  // `/` is prerendered. A Suspense boundary around the content once pushed all
  // of it into a `<div hidden>` that only JavaScript un-hides.
  it('prerenders the hero inline, with nothing deferred', async () => {
    const html = await renderToStream(
      <MemoryRouter>
        <I18nProvider>
          <HomePage />
        </I18nProvider>
      </MemoryRouter>,
    );

    expect(html).toContain('Get started');
    expect(html).toContain('/docs/quick-start/');
    expect(html).not.toContain('<div hidden');
    expect(html).not.toContain('<template id="B:0"');
  });
});
