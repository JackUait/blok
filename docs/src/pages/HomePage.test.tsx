import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { renderToPipeableStream } from 'react-dom/server';
import { PassThrough } from 'node:stream';
import { MemoryRouter, useLocation } from 'react-router';
import { HomePage } from './HomePage';
import { I18nProvider } from '../contexts/I18nContext';

// The sections are other files' business. A marker each shows where the page puts them.
vi.mock('../components/home/blocks/ToyBox', () => ({ ToyBox: () => <div data-blok-testid="toy-box" /> }));
vi.mock('../components/home/blocks/LiveEditorSection', () => ({
  LiveEditorSection: () => <div data-blok-testid="live-editor-section" />,
}));
vi.mock('../components/home/blocks/PosterSlider', () => ({ PosterSlider: () => <div data-blok-testid="poster-slider" /> }));
vi.mock('../components/home/blocks/StackSection', () => ({ StackSection: () => <div data-blok-testid="stack-section" /> }));
vi.mock('../components/home/blocks/CompareSection', () => ({
  CompareSection: () => <div data-blok-testid="compare-section" />,
}));
vi.mock('../components/home/blocks/TrustSection', () => ({ TrustSection: () => <div data-blok-testid="trust-section" /> }));
vi.mock('../components/home/blocks/MigrationBanner', () => ({
  MigrationBanner: () => <div data-blok-testid="migration-banner" />,
}));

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

  it('lays the blocks out in the lab order inside one grid', () => {
    renderHome();

    const wrap = screen.getByRole('main').firstElementChild;
    expect(wrap).toHaveClass('s-wrap');
    const bento = wrap?.firstElementChild;
    expect(bento).toHaveClass('bento');

    expect([...(bento?.children ?? [])].map((child) => child.getAttribute('data-blok-testid'))).toEqual([
      'hero-content',
      'hero-column',
      'live-editor-section',
      'poster-slider',
      'stack-section',
      'compare-section',
      'trust-section',
      'migration-banner',
    ]);
  });

  it('puts the toy box in the hero column, above the install tile', () => {
    renderHome();

    const slot = screen.getByTestId('hero-toybox-slot');

    expect(within(slot).getByTestId('toy-box')).toBeInTheDocument();
    expect(slot.nextElementSibling).toBe(screen.getByTestId('hero-install'));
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

    expect(html).toContain('own app');
    expect(html).toContain('yarn add @bloklabs/core');
    expect(html).not.toContain('<div hidden');
    expect(html).not.toContain('<template id="B:0"');
  });
});
