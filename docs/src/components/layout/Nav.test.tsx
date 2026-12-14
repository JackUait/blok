import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { Nav } from './Nav';
import { I18nProvider } from '../../contexts/I18nContext';
import type { NavLink } from '@/types/navigation';

const mockLinks: NavLink[] = [
  { href: '/docs', label: 'Docs' },
  { href: '/demo', label: 'Demo' },
  { href: '/migration', label: 'Migration' },
  { href: 'https://example.com/external', label: 'External', external: true },
];

const mockLinksWithI18nKeys: NavLink[] = [
  { href: '/docs', label: 'Docs', i18nKey: 'nav.docs' },
  { href: '/demo', label: 'Demo', i18nKey: 'nav.demo' },
  { href: '/migration', label: 'Migration', i18nKey: 'nav.migration' },
];

const TestWrapper: React.FC<{
  children: React.ReactNode;
  initialPath?: string;
}> = ({ children, initialPath = '/' }) => (
  <MemoryRouter initialEntries={[initialPath]}>
    <I18nProvider>{children}</I18nProvider>
  </MemoryRouter>
);

type GtagWindow = Window & { gtag?: (...args: unknown[]) => void };

describe('Nav', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    (window as GtagWindow).gtag = vi.fn();
  });

  afterEach(() => {
    delete (window as GtagWindow).gtag;
    vi.restoreAllMocks();
  });

  it('should render a nav element', () => {
    render(
      <TestWrapper>
        <Nav links={mockLinks} />
      </TestWrapper>
    );
    const nav = screen.getByRole('navigation');
    expect(nav).toBeInTheDocument();
  });

  it('should render all provided links', () => {
    render(
      <TestWrapper>
        <Nav links={mockLinks} />
      </TestWrapper>
    );

    expect(screen.getByText('Docs')).toBeInTheDocument();
    expect(screen.getByText('Demo')).toBeInTheDocument();
    expect(screen.getByText('Migration')).toBeInTheDocument();
    expect(screen.getByText('External')).toBeInTheDocument();
  });

  it('should render the Logo component', () => {
    render(
      <TestWrapper>
        <Nav links={mockLinks} />
      </TestWrapper>
    );

    const logo = screen.getByRole('img', { name: 'Blok' });
    expect(logo).toBeInTheDocument();
  });

  it('shows the Blok logo in the home link, not the old pictures', () => {
    render(
      <TestWrapper>
        <Nav links={mockLinks} />
      </TestWrapper>
    );

    const logo = screen.getByTestId('logo');
    expect(screen.getByRole('link', { name: 'Blok' })).toContainElement(logo);
    expect(logo.querySelector('[data-blok-character]')).not.toBeNull();
    expect(screen.queryByTestId('nav-wordmark')).toBeNull();
    expect(document.querySelector('img[src*="logo-"]')).toBeNull();
  });

  // The logo is drawn in the page, so its box is known before anything loads
  // and the brand row never jumps sideways on first paint.
  it('reserves the logo box in the markup', () => {
    render(
      <TestWrapper>
        <Nav links={mockLinks} />
      </TestWrapper>
    );

    const logo = screen.getByTestId('logo');
    expect(logo.style.width).toMatch(/em$/);
    expect(logo.style.height).toMatch(/em$/);
  });

  it('draws the logo with 30px letters', () => {
    render(
      <TestWrapper>
        <Nav links={mockLinks} />
      </TestWrapper>
    );

    expect(screen.getByTestId('logo').style.fontSize).toBe('30px');
  });

  it('shows the page links in the bar, with no menu to open', () => {
    render(
      <TestWrapper>
        <Nav links={mockLinks} />
      </TestWrapper>
    );

    const bar = screen.getByRole('navigation');
    expect(within(bar).getByRole('link', { name: 'Docs' })).toHaveAttribute('href', '/docs/');
    expect(within(bar).getByRole('link', { name: 'Demo' })).toHaveAttribute('href', '/demo/');
    expect(within(bar).getByRole('link', { name: 'Migration' })).toHaveAttribute('href', '/migration/');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('keeps the links in the order given, after the logo and before the search', () => {
    render(
      <TestWrapper>
        <Nav links={mockLinks} />
      </TestWrapper>
    );

    const bar = screen.getByRole('navigation');
    const links = within(bar).getAllByRole('link');
    expect(links[0]).toContainElement(screen.getByTestId('logo'));
    expect(links.slice(1, 5).map((link) => link.textContent)).toEqual(['Docs', 'Demo', 'Migration', 'External']);

    const search = screen.getByRole('button', { name: 'Search (⌘K)' });
    const lastLink = within(bar).getByRole('link', { name: 'External' });
    expect(lastLink.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('marks the link of the current page, and only that one', () => {
    render(
      <TestWrapper initialPath="/demo">
        <Nav links={mockLinks} />
      </TestWrapper>
    );

    expect(screen.getByRole('link', { name: 'Demo' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Docs' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Migration' })).not.toHaveAttribute('aria-current');
  });

  it('marks a section link on the pages inside that section', () => {
    render(
      <TestWrapper initialPath="/demo/some-page">
        <Nav links={mockLinks} />
      </TestWrapper>
    );

    expect(screen.getByRole('link', { name: 'Demo' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Docs' })).not.toHaveAttribute('aria-current');
  });

  it('should render external links with anchor tags', () => {
    render(
      <TestWrapper>
        <Nav links={mockLinks} />
      </TestWrapper>
    );

    const externalLink = screen.getByRole('link', { name: 'External' });
    expect(externalLink).toHaveAttribute('href', 'https://example.com/external');
    expect(externalLink).toHaveAttribute('target', '_blank');
    expect(externalLink).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('should have data-nav attribute', () => {
    render(
      <TestWrapper>
        <Nav links={mockLinks} />
      </TestWrapper>
    );

    const nav = screen.getByRole('navigation');
    expect(nav).toHaveAttribute('data-nav');
  });

  it('should render home link with Logo', () => {
    render(
      <TestWrapper>
        <Nav links={mockLinks} />
      </TestWrapper>
    );

    const homeLink = screen.getByRole('link', { name: /Blok/i });
    expect(homeLink).toHaveAttribute('href', '/');
  });

  it('should render translated labels when i18nKey is provided', () => {
    render(
      <TestWrapper>
        <Nav links={mockLinksWithI18nKeys} />
      </TestWrapper>
    );

    expect(screen.getByText('Docs')).toBeInTheDocument();
    expect(screen.getByText('Editor')).toBeInTheDocument();
    expect(screen.getByText('Migration')).toBeInTheDocument();
  });

  describe('the bar in the page', () => {
    it('sits in the page flow: not fixed, not moved', () => {
      render(
        <TestWrapper>
          <Nav links={mockLinks} />
        </TestWrapper>
      );

      const nav = screen.getByRole('navigation');
      expect(nav).toHaveClass('s-nav');
      for (const node of [nav, nav.parentElement]) {
        expect(node?.className).not.toMatch(/\b(fixed|sticky)\b/);
        expect(node?.style.transform ?? '').toBe('');
      }
      expect(nav.parentElement).toHaveClass('s-wrap');
    });
  });

  describe('search field', () => {
    it('shows its prompt and the shortcut key', () => {
      render(
        <TestWrapper>
          <Nav links={mockLinks} />
        </TestWrapper>
      );

      const field = screen.getByRole('button', { name: 'Search (⌘K)' });
      expect(field).toHaveClass('s-search');
      expect(field).toHaveTextContent('Search docs…');
      expect(within(field).getByText('⌘K').tagName).toBe('KBD');
      expect(field).toHaveAttribute('aria-expanded', 'false');
    });

    it('opens the search panel on click', () => {
      render(
        <TestWrapper>
          <Nav links={mockLinks} />
        </TestWrapper>
      );

      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Search (⌘K)' }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it.each([
      ['⌘K', { metaKey: true }],
      ['Ctrl+K', { ctrlKey: true }],
    ])('opens the search panel on %s', (_name, modifier) => {
      render(
        <TestWrapper>
          <Nav links={mockLinks} />
        </TestWrapper>
      );

      fireEvent.keyDown(window, { key: 'k', ...modifier });
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('pins the panel to the screen when the bar is scrolled out of view', () => {
      render(
        <TestWrapper>
          <Nav links={mockLinks} />
        </TestWrapper>
      );

      const field = screen.getByRole('button', { name: 'Search (⌘K)' });
      const slot = field.parentElement;
      vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(new DOMRect(900, -700, 250, 38));
      fireEvent.keyDown(window, { key: 'k', metaKey: true });

      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(slot).toHaveAttribute('data-float');
    });

    it('anchors the panel to the field while the bar is in view', () => {
      render(
        <TestWrapper>
          <Nav links={mockLinks} />
        </TestWrapper>
      );

      const field = screen.getByRole('button', { name: 'Search (⌘K)' });
      vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(new DOMRect(900, 29, 250, 38));
      fireEvent.click(field);

      expect(field.parentElement).not.toHaveAttribute('data-float');
    });
  });

  describe('tools', () => {
    it('shows the version, the GitHub link and the theme switch, in that order', () => {
      render(
        <TestWrapper>
          <Nav links={mockLinks} />
        </TestWrapper>
      );

      const version = screen.getByRole('button', { name: /^Documentation version/ });
      const github = screen.getByRole('link', { name: 'GitHub' });
      const theme = screen.getByRole('button', { name: /theme/i });
      expect(version.compareDocumentPosition(github) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(github.compareDocumentPosition(theme) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(github).toHaveAttribute('href', 'https://github.com/JackUait/blok');
    });
  });

  describe('menu for narrow screens', () => {
    it('renders a toggle that the stylesheet shows only when the links do not fit', () => {
      render(
        <TestWrapper>
          <Nav links={mockLinks} />
        </TestWrapper>
      );

      const toggle = screen.getByRole('button', { name: 'Toggle menu' });
      expect(toggle).toHaveAttribute('type', 'button');
      expect(toggle).toHaveAttribute('data-nav-toggle');
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(toggle.closest('.s-burger')).not.toBeNull();
    });

    it('lists every link once opened, and marks the current page', () => {
      render(
        <TestWrapper initialPath="/demo">
          <Nav links={mockLinks} />
        </TestWrapper>
      );

      fireEvent.click(screen.getByRole('button', { name: 'Toggle menu' }));

      const menu = screen.getByRole('menu');
      expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
        'Docs',
        'Demo',
        'Migration',
        'External',
      ]);
      expect(within(menu).getByRole('menuitem', { name: 'Demo' })).toHaveAttribute('aria-current', 'page');
      expect(within(menu).getByRole('menuitem', { name: 'External' })).toHaveAttribute('target', '_blank');
    });

    it('closes on Escape, on a click outside and after a link is chosen', () => {
      render(
        <TestWrapper>
          <Nav links={mockLinks} />
        </TestWrapper>
      );
      const toggle = screen.getByRole('button', { name: 'Toggle menu' });

      fireEvent.click(toggle);
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('menu')).toBeNull();

      fireEvent.click(toggle);
      fireEvent.mouseDown(document.body);
      expect(screen.queryByRole('menu')).toBeNull();

      fireEvent.click(toggle);
      fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Docs' }));
      expect(screen.queryByRole('menu')).toBeNull();
    });
  });

  describe('analytics', () => {
    const gtagCalls = (): unknown[][] => {
      const gtag = (window as GtagWindow).gtag;
      if (!vi.isMockFunction(gtag)) {
        throw new Error('window.gtag is not stubbed');
      }
      return gtag.mock.calls;
    };

    it('tracks a nav_link_click when a link in the bar is clicked', () => {
      render(
        <TestWrapper>
          <Nav links={mockLinks} />
        </TestWrapper>
      );

      fireEvent.click(screen.getByRole('link', { name: 'Docs' }));

      expect(gtagCalls()).toContainEqual([
        'event',
        'nav_link_click',
        { label: 'Docs', to: '/docs' },
      ]);
    });

    it('tracks a nav_link_click when a link in the narrow-screen menu is clicked', () => {
      render(
        <TestWrapper>
          <Nav links={mockLinks} />
        </TestWrapper>
      );

      fireEvent.click(screen.getByRole('button', { name: 'Toggle menu' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Migration' }));

      expect(gtagCalls()).toContainEqual([
        'event',
        'nav_link_click',
        { label: 'Migration', to: '/migration' },
      ]);
    });

    it('does not track external links (covered by the global outbound tracker)', () => {
      render(
        <TestWrapper>
          <Nav links={mockLinks} />
        </TestWrapper>
      );

      fireEvent.click(screen.getByRole('link', { name: 'External' }));

      const navEvents = gtagCalls().filter((call) => call[1] === 'nav_link_click');
      expect(navEvents).toHaveLength(0);
    });

    it('uses the stable link label, not the translated one, as the analytics label', () => {
      render(
        <TestWrapper>
          <Nav links={[{ href: '/docs', label: 'Stable docs label', i18nKey: 'nav.docs' }]} />
        </TestWrapper>
      );

      fireEvent.click(screen.getByRole('link', { name: 'Docs' }));

      expect(gtagCalls()).toContainEqual([
        'event',
        'nav_link_click',
        { label: 'Stable docs label', to: '/docs' },
      ]);
    });
  });

  describe('skip to content link', () => {
    it('renders a skip link pointing at the main content landmark', () => {
      render(
        <TestWrapper>
          <Nav links={mockLinks} />
        </TestWrapper>
      );

      const skipLink = screen.getByRole('link', { name: 'Skip to content' });
      expect(skipLink).toHaveAttribute('href', '#main-content');
    });

    it('is visually hidden until focused', () => {
      render(
        <TestWrapper>
          <Nav links={mockLinks} />
        </TestWrapper>
      );

      const skipLink = screen.getByRole('link', { name: 'Skip to content' });
      expect(skipLink).toHaveClass('sr-only');
      expect(skipLink.className).toMatch(/focus:not-sr-only/);
    });

    it('is the first focusable element in the nav', () => {
      render(
        <TestWrapper>
          <Nav links={mockLinks} />
        </TestWrapper>
      );

      const skipLink = screen.getByRole('link', { name: 'Skip to content' });
      const nav = screen.getByRole('navigation');
      expect(
        skipLink.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });
  });
});

describe('Nav: the bar follows the page', () => {
  const scrollTo = (y: number) => {
    Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
    fireEvent.scroll(window);
  };
  const bar = () => screen.getByTestId('top-bar');
  const show = () => render(
    <TestWrapper>
      <Nav links={mockLinks} />
    </TestWrapper>
  );

  beforeEach(() => {
    vi.clearAllMocks();
    scrollTo(0);
  });

  afterEach(() => {
    scrollTo(0);
    vi.restoreAllMocks();
  });

  it('hides on scroll down and comes back on scroll up', () => {
    show();
    expect(bar()).not.toHaveAttribute('data-hidden');

    scrollTo(400);
    expect(bar()).toHaveAttribute('data-hidden');
    expect(document.documentElement).not.toHaveAttribute('data-nav-shown');

    scrollTo(380);
    expect(bar()).not.toHaveAttribute('data-hidden');
    expect(document.documentElement).toHaveAttribute('data-nav-shown');
  });

  it('stays at the top of the page while the page is near its top', () => {
    show();
    scrollTo(40);

    expect(bar()).not.toHaveAttribute('data-hidden');
    expect(document.documentElement).not.toHaveAttribute('data-nav-shown');
  });

  it('stays out of the way while a jump to an anchor scrolls the page up', () => {
    show();
    scrollTo(3000);
    const anchor = document.createElement('a');
    anchor.href = '#somewhere';
    document.body.append(anchor);

    fireEvent.click(anchor);
    scrollTo(1200);
    expect(bar()).toHaveAttribute('data-hidden');

    fireEvent.wheel(window);
    scrollTo(1100);
    expect(bar()).not.toHaveAttribute('data-hidden');
    anchor.remove();
  });

  it('stays while the search is open', () => {
    show();
    scrollTo(400);
    scrollTo(300);
    fireEvent.click(screen.getByRole('button', { name: /search/i }));

    scrollTo(900);
    expect(bar()).not.toHaveAttribute('data-hidden');
  });
});
