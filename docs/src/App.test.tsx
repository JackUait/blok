import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import App from './App';
import { I18nProvider } from './contexts/I18nContext';
import { FrameworkProvider } from './contexts/FrameworkContext';
import HomeRoute from './routes/home';
import DemoRoute from './routes/demo';
import ApiRoute from './routes/api';
import ToolsRoute from './routes/tools';
import MigrationRoute from './routes/migration';
import MigrationReferenceRoute from './routes/migration-reference';
import ChangelogRoute from './routes/changelog';
import NotFoundRoute from './routes/not-found';

// Routing here walks pages full of CodeBlocks. Stub the highlighter so the
// oniguruma wasm and eight grammar modules stay out of the run — loading them
// for real pushed single renders past the 5s test timeout and starved the
// sibling workers.
vi.mock('shiki/core', () => ({
  createHighlighterCore: vi.fn(() =>
    Promise.resolve({
      getLoadedLanguages: () => ['bash', 'typescript', 'tsx', 'vue', 'svelte', 'html'],
      codeToHtml: (code: string) => `<pre class="shiki"><code>${code}</code></pre>`,
    })
  ),
}));

vi.mock('shiki/engine/oniguruma', () => ({
  createOnigurumaEngine: vi.fn(() => Promise.resolve({})),
}));

vi.mock('shiki/wasm', () => ({ default: {} }));

vi.mock('framer-motion', () => {
  // Strip motion-only props so they don't leak onto the DOM element.
  const MOTION_PROPS = new Set([
    'variants',
    'initial',
    'animate',
    'exit',
    'whileHover',
    'whileTap',
    'whileInView',
    'transition',
    'viewport',
    'drag',
    'dragControls',
    'dragListener',
    'dragConstraints',
    'dragElastic',
    'onDragEnd',
  ]);

  // Render any motion.<tag> (div, button, …) as a plain passthrough element.
  const motion = new Proxy(
    {},
    {
      get:
        (_target, tag: string) =>
        ({ children, ...props }: Record<string, unknown> & { children?: React.ReactNode }) => {
          const domProps = Object.fromEntries(
            Object.entries(props).filter(([key]) => !MOTION_PROPS.has(key))
          );
          return React.createElement(tag, domProps, children);
        },
    }
  );

  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    motion,
    useReducedMotion: () => false,
    useDragControls: () => ({ start: () => {} }),
    useInView: () => true,
    useMotionValue: (value: number) => value,
    // A settable stand-in for the spring values used by the tilt cards.
    useSpring: () => ({ set: () => {}, get: () => 0 }),
    useVelocity: () => 0,
    useTransform: () => 0,
    // Settle straight to the target value; no async stepping needed in tests.
    animate: (
      _from: number,
      to: number,
      opts?: { onUpdate?: (value: number) => void }
    ) => {
      opts?.onUpdate?.(to);
      return { stop: () => {} };
    },
  };
});

/**
 * Mirrors src/routes.ts, which the framework build turns into file-based route
 * modules; root.tsx passes the router's <Outlet /> to <App> the same way this
 * passes <Routes>. Drift between the two is caught by the build, which fails
 * when a prerendered path matches no route.
 */
const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <I18nProvider>
        <FrameworkProvider>
          <App>
            <Routes>
              <Route path="/" element={<HomeRoute />} />
              <Route path="/demo" element={<DemoRoute />} />
              <Route path="/docs/*" element={<ApiRoute />} />
              <Route path="/tools" element={<ToolsRoute />} />
              <Route path="/migration" element={<MigrationRoute />} />
              <Route path="/migration/reference" element={<MigrationReferenceRoute />} />
              <Route path="/changelog" element={<ChangelogRoute />} />
              <Route path="*" element={<NotFoundRoute />} />
            </Routes>
          </App>
        </FrameworkProvider>
      </I18nProvider>
    </MemoryRouter>
  );

describe('App', () => {
  let scrollIntoViewMock: ReturnType<typeof vi.fn>;
  let originalHistory: History;

  beforeEach(() => {
    // Mock scrollIntoView for testing
    scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock as unknown as typeof Element.prototype.scrollIntoView;
    // Mock window.scrollTo
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;

    // Store original history for scrollRestoration testing
    originalHistory = window.history;

    sessionStorage.clear();
  });

  afterEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    // Restore original history
    Object.defineProperty(window, 'history', {
      value: originalHistory,
      writable: true,
      configurable: true,
    });
    // Tests below mutate window.scrollY; reset it so it can't leak between tests.
    Object.defineProperty(window, 'scrollY', {
      value: 0,
      writable: true,
      configurable: true,
    });
  });

  it('should render HomePage for root path', () => {
    renderAt('/');

    // HomePage renders Hero component with specific text content
    const heading = screen.getByRole('heading', { name: /inside your own app/i });
    expect(heading).toBeInTheDocument();
  });

  it('should render ApiPage for /docs path', () => {
    renderAt('/docs');

    // ApiPage has a sidebar with data-blok-testid
    const apiSidebar = screen.getByTestId('api-sidebar');
    expect(apiSidebar).toBeInTheDocument();
  });

  it('renders a single API module page at /docs/caret-api', () => {
    renderAt('/docs/caret-api');

    // Only the Caret module is rendered — Selection API must not be present.
    // "Caret API" also now appears in the breadcrumb trail, so scope to the
    // page's h1 rather than asserting on the bare text. The h1 is the route's
    // SEO heading (see src/seo/route-metadata.ts), not the bare module name,
    // and it renders through the widow guard that joins the last two words with
    // a non-breaking space — which getByRole's name matcher does not normalize.
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: (name: string) =>
          name.replace(/\u00a0/g, ' ') === 'Caret API: move, focus, and set cursor position',
      })
    ).toBeInTheDocument();
    expect(screen.queryByText('Selection API')).toBeNull();
  });

  it('draws one window frame over the page, out of reach of the pointer and screen readers', () => {
    renderAt('/');

    const frame = screen.getByTestId('page-frame');
    expect(frame).toHaveAttribute('aria-hidden', 'true');
    expect(frame).toBeEmptyDOMElement();
  });

  it('puts the whole page, bar to footer, on one sheet', () => {
    renderAt('/');

    const sheet = screen.getByTestId('page-sheet');
    expect(sheet).toContainElement(screen.getByRole('heading', { name: /inside your own app/i }));
    expect(sheet).toContainElement(screen.getByTestId('nav'));
    expect(sheet).toContainElement(screen.getByRole('contentinfo'));
  });

  it('should render without crashing', () => {
    renderAt('/');

    // App should render children - verify by checking HomePage content is present
    const heading = screen.getByRole('heading', { name: /inside your own app/i });
    expect(heading).toBeInTheDocument();
  });

  it('should set scrollRestoration to manual so it can restore scroll position itself on reload', () => {
    // Create a mock history with scrollRestoration property
    const mockHistory = {
      ...originalHistory,
      scrollRestoration: 'auto' as 'auto' | 'manual',
    };

    // Override global history
    Object.defineProperty(window, 'history', {
      value: mockHistory,
      writable: true,
      configurable: true,
    });

    renderAt('/');

    // The app takes manual control because native restoration is unreliable
    // when content renders progressively (animations, lazy sections).
    expect(mockHistory.scrollRestoration).toBe('manual');
  });

  it('should restore the saved scroll position for the current path on reload', () => {
    // Simulate a previous visit to "/" that was scrolled to y=500
    sessionStorage.setItem('blok-docs:scroll:/', '500');

    renderAt('/');

    expect(window.scrollTo).toHaveBeenCalledWith({ top: 500, left: 0, behavior: 'instant' });
  });

  it('should restore the position saved for the specific path, not another path', () => {
    sessionStorage.setItem('blok-docs:scroll:/', '100');
    sessionStorage.setItem('blok-docs:scroll:/docs', '700');

    renderAt('/docs');

    expect(window.scrollTo).toHaveBeenCalledWith({ top: 700, left: 0, behavior: 'instant' });
    expect(window.scrollTo).not.toHaveBeenCalledWith({ top: 100, left: 0, behavior: 'instant' });
  });

  it('jumps to the top instantly (no scroll animation) when navigating to a different page', async () => {
    const user = userEvent.setup();

    renderAt('/docs/caret-api');

    (window.scrollTo as ReturnType<typeof vi.fn>).mockClear();

    await user.click(screen.getByTestId('api-sidebar-link-selection-api'));

    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' });
  });

  it('should not restore when there is no saved position (stay at top)', () => {
    renderAt('/');

    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('should save the current scroll position when the page is hidden (pagehide)', () => {
    renderAt('/');

    Object.defineProperty(window, 'scrollY', {
      value: 880,
      writable: true,
      configurable: true,
    });
    window.dispatchEvent(new Event('pagehide'));

    expect(sessionStorage.getItem('blok-docs:scroll:/')).toBe('880');
  });

  it('should save the current scroll position for the current path while scrolling', () => {
    renderAt('/');

    Object.defineProperty(window, 'scrollY', {
      value: 320,
      writable: true,
      configurable: true,
    });
    window.dispatchEvent(new Event('scroll'));

    expect(sessionStorage.getItem('blok-docs:scroll:/')).toBe('320');
  });

  it('should not overwrite the saved position with a clamped scroll while it is restoring', () => {
    // A previous visit was deep on the page.
    sessionStorage.setItem('blok-docs:scroll:/', '2000');

    renderAt('/');

    // While the page is still short, the browser clamps our restore scrollTo and
    // fires a scroll event reporting a much smaller offset. That must NOT clobber
    // the target we're trying to restore to.
    Object.defineProperty(window, 'scrollY', {
      value: 40,
      writable: true,
      configurable: true,
    });
    window.dispatchEvent(new Event('scroll'));

    expect(sessionStorage.getItem('blok-docs:scroll:/')).toBe('2000');
  });
});
