import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router';
import { I18nProvider } from '../contexts/I18nContext';
import { FrameworkProvider } from '../contexts/FrameworkContext';
import { ApiPage } from './ApiPage';
import { ROUTE_METADATA } from '../seo/route-metadata';

vi.mock('../components/common/CodeBlock', () => ({
  CodeBlock: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

const renderAt = (entry: string) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <I18nProvider>
        <FrameworkProvider>
          <Routes>
            <Route path="/docs/*" element={<ApiPage />} />
          </Routes>
        </FrameworkProvider>
      </I18nProvider>
    </MemoryRouter>,
  );

describe('ApiPage routing', () => {
  it('renders a single module at /docs/caret-api', () => {
    renderAt('/docs/caret-api');
    // The h1 is the descriptive route-metadata copy, not the bare module name;
    // "Caret API" itself still appears in the breadcrumb trail.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      ROUTE_METADATA['/docs/caret-api'].h1,
    );
    expect(screen.queryByText('Selection API')).toBeNull();
  });

  it('/docs renders the hub page listing every module and tool', () => {
    renderAt('/docs');
    // No longer a redirect: /docs is the crawlable parent of the reference.
    expect(screen.getByTestId('docs-hub')).toBeInTheDocument();
    expect(screen.getByTestId('docs-hub-entry-quick-start')).toBeInTheDocument();
    expect(screen.getByTestId('docs-hub-entry-paragraph')).toBeInTheDocument();
  });

  it('sidebar marks the active module', () => {
    renderAt('/docs/caret-api');
    expect(screen.getByTestId('api-sidebar-link-caret-api')).toHaveClass('cur');
  });

  it('renders a built-in tool page at /docs/paragraph', () => {
    renderAt('/docs/paragraph');
    expect(screen.getByTestId('tools-section-paragraph')).toBeInTheDocument();
    // The tool appears in the docs sidebar too.
    expect(screen.getByTestId('api-sidebar-link-paragraph')).toBeInTheDocument();
  });
});

describe('ApiPage structure', () => {
  it('renders the Nav component', () => {
    renderAt('/docs/caret-api');
    expect(screen.getByTestId('nav')).toBeInTheDocument();
  });

  it('renders the API sidebar', () => {
    renderAt('/docs/caret-api');
    expect(screen.getByTestId('api-sidebar')).toBeInTheDocument();
  });

  it('renders the framework toggle inside the sidebar', () => {
    // caret-api has no inline quick-start toggle, so this proves the desktop
    // placement: the toggle is part of the side menu, not a detached sibling.
    renderAt('/docs/caret-api');
    const sidebar = screen.getByTestId('api-sidebar');
    const toggles = screen.getAllByTestId('framework-toggle');
    expect(toggles.some((toggle) => sidebar.contains(toggle))).toBe(true);
  });

  it('renders the main api content area', () => {
    renderAt('/docs/caret-api');
    expect(screen.getByTestId('api-main')).toBeInTheDocument();
  });

  it('has the api-docs container', () => {
    renderAt('/docs/caret-api');
    expect(screen.getByTestId('api-docs')).toBeInTheDocument();
  });

  it('gives <main> the id targeted by the nav skip-link', () => {
    renderAt('/docs/caret-api');
    const main = document.querySelector('main');
    expect(main).toHaveAttribute('id', 'main-content');
  });
});

describe('ApiPage navigation targets', () => {
  it('leaves the English tree unprefixed', () => {
    renderAt('/docs/caret-api');

    expect(screen.getByTestId('api-sidebar-link-selection-api')).toHaveAttribute(
      'href',
      '/docs/selection-api/',
    );
  });
});

describe('ApiPage dev override seam documentation', () => {
  it('documents the dev override seam and its opt-out', () => {
    renderAt('/docs/dev-override-seam');

    expect(screen.getByRole('heading', { name: /dev override seam/i })).toBeInTheDocument();
    expect(screen.getByText(/__BLOK_DEV_OVERRIDE__/)).toBeInTheDocument();
    expect(screen.getByText(/blok-impl/)).toBeInTheDocument();
  });
});

describe('ApiPage tab sync guide', () => {
  it('renders the guide with its documentId advice', () => {
    renderAt('/docs/tab-sync');

    expect(screen.getByRole('heading', { level: 1, name: /tab sync/i })).toBeInTheDocument();
    expect(screen.getAllByText(/crypto\.randomUUID\(\)/).length).toBeGreaterThan(0);
  });
});

describe('ApiPage embed safety guide', () => {
  it('renders the guide with the headers a host sets', () => {
    renderAt('/docs/embed-safety');

    expect(screen.getByRole('heading', { level: 1, name: /embedding any url safely/i })).toBeInTheDocument();
    expect(screen.getAllByText(/Cross-Origin-Opener-Policy: same-origin/).length).toBeGreaterThan(0);
  });
});

describe('ApiPage accessibility guide', () => {
  it('renders the guide with its keyboard paths', () => {
    renderAt('/docs/accessibility');

    expect(screen.getByRole('heading', { level: 1, name: /accessibility/i })).toBeInTheDocument();
    expect(screen.getAllByText(/Alt\+F10/).length).toBeGreaterThan(0);
  });
});

describe('ApiPage on-this-page fallback', () => {
  it('renders a TOC dropdown affordance for the lg breakpoint range instead of hiding it entirely', () => {
    renderAt('/docs/caret-api');

    const dropdown = screen.getByTestId('on-this-page-dropdown');
    expect(dropdown).toBeInTheDocument();

    // CSS shows it only while the "On this page" block has no column.
    expect(dropdown).toHaveClass('d-drop', 'd-drop-toc');
  });
});
