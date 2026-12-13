// docs/src/pages/ServerPage.test.tsx
import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { ApiPage } from './ApiPage';
import ServerRedirect from '../routes/server';
import { FrameworkProvider } from '../contexts/FrameworkContext';
import { I18nProvider } from '../contexts/I18nContext';
import { serverLimits, serverMcpBuilds, serverPaths } from '../components/server/server-data';
import { getRouteMetadata } from '../seo/route-metadata';
import { applyTypography } from '../utils/typography';

const Location = () => {
  const { pathname, hash } = useLocation();
  return <output data-blok-testid="location">{pathname + hash}</output>;
};

// The page lives inside the docs page now, so it renders through ApiPage.
const renderPage = (entry = '/docs/server') =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <I18nProvider>
        <FrameworkProvider>
          <Routes>
            <Route path="/docs/*" element={<ApiPage />} />
            <Route path="/server" element={<ServerRedirect />} />
          </Routes>
          <Location />
        </FrameworkProvider>
      </I18nProvider>
    </MemoryRouter>,
  );

describe('ServerPage', () => {
  it('renders inside the docs page, with its sidebar link current', () => {
    renderPage();
    expect(screen.getByTestId('nav')).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByTestId('api-docs')).toBeInTheDocument();
    expect(screen.getByTestId('api-sidebar-link-server')).toHaveClass('cur');
    expect(screen.getByTestId('page-toc')).toBeInTheDocument();
  });

  it('sends the old /server address to /docs/server, keeping the hash', () => {
    renderPage('/server#limits');
    expect(screen.getByTestId('location')).toHaveTextContent('/docs/server/#limits');
    expect(screen.getByTestId('server-docs')).toBeInTheDocument();
  });

  it('states the 70% link-preview limit on the first screen, above the three paths', () => {
    renderPage();
    const note = screen.getByTestId('server-coverage-note');

    expect(note).toHaveTextContent(/70%/);
    expect(note).toHaveTextContent(/plain link/i);

    // "First screen" means before the paths in document order, not merely present.
    const paths = screen.getByTestId('server-paths');
    expect(note.compareDocumentPosition(paths) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('lists the four paths in the order the design puts them, storage-only first', () => {
    renderPage();
    const table = screen.getByTestId('server-table');
    const ids = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) => row.getAttribute('data-blok-testid'));

    expect(ids).toEqual([
      'server-summary-own-storage',
      'server-summary-dotnet',
      'server-summary-own-server',
      'server-summary-serverless',
    ]);
  });

  it('says for each path whether it runs the service, without softening it', () => {
    renderPage();
    const table = screen.getByTestId('server-table');

    for (const path of serverPaths) {
      const row = within(table).getByTestId(`server-summary-${path.id}`);
      expect(row).toHaveTextContent(path.runsService ? 'Yes' : 'No');
    }
  });

  it('renders one section per path with its failure modes', () => {
    renderPage();

    for (const path of serverPaths) {
      const section = screen.getByTestId(`server-section-${path.id}`);
      expect(section).toBeInTheDocument();
      for (const mode of path.failureModes) {
        expect(within(section).getByText(mode.symptom)).toBeInTheDocument();
      }
    }
  });

  it('states every deploy-time limit rather than burying it in a path section', () => {
    renderPage();
    const limits = screen.getByTestId('server-limits');

    for (const limit of serverLimits) {
      expect(within(limits).getByTestId(`server-limit-${limit.id}`)).toBeInTheDocument();
    }
  });

  it("shows a limit's code samples under its body, with their labels", () => {
    const withSamples = serverLimits.filter((limit) => (limit.samples ?? []).length > 0);
    expect(withSamples.map((limit) => limit.id)).toContain('collab-version-history');

    renderPage();
    for (const limit of withSamples) {
      const card = screen.getByTestId(`server-limit-${limit.id}`);
      for (const sample of limit.samples ?? []) {
        expect(within(card).getByText(sample.label)).toBeInTheDocument();
        expect(card.textContent).toContain('hmac.New(sha256.New');
      }
    }
  });

  it('heads the page with the route-metadata H1', () => {
    const metadata = getRouteMetadata('/docs/server');

    if (metadata === undefined) {
      throw new Error('metadata for /docs/server is missing — this test would prove nothing');
    }

    renderPage();

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(applyTypography(metadata.h1));
  });

  it('renders the lede and the summary-table headers from the server namespace', () => {
    renderPage();

    expect(screen.getByText(/Blok needs somewhere to put uploaded files/)).toBeInTheDocument();

    const table = screen.getByTestId('server-table');
    expect(within(table).getByText('Your situation')).toBeInTheDocument();
    expect(within(table).getByText('Runs the service?')).toBeInTheDocument();
  });

  it('shows the four MCP builds, each with its install and its samples', () => {
    renderPage();

    const mcp = screen.getByTestId('server-mcp');
    expect(within(mcp).getByRole('heading', { level: 2 })).toBeInTheDocument();
    for (const build of serverMcpBuilds) {
      const card = within(mcp).getByTestId(`server-mcp-${build.id}`);
      expect(within(card).getByRole('heading', { level: 3 })).toHaveTextContent(build.title);
      for (const sample of build.samples) {
        expect(within(card).getByText(sample.label)).toBeInTheDocument();
      }
    }
  });

  it('states where the C#, Go and Rust builds differ from Node', () => {
    renderPage();

    const differences = screen.getByTestId('server-mcp-differences');
    expect(differences).toHaveTextContent('--authorize');
    expect(differences).toHaveTextContent('60 second limit');
  });

  it("answers the summary table's runs-the-service column from the bundle", () => {
    renderPage();
    const table = screen.getByTestId('server-table');

    for (const path of serverPaths) {
      const row = within(table).getByTestId(`server-summary-${path.id}`);
      const answer = within(row).getAllByRole('cell').at(-1)?.textContent;

      expect(answer).toBe(path.runsService ? 'Yes' : 'No');
    }
  });
});
