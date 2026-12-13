import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { ApiPage } from './ApiPage';
import PresetsRedirect from '../routes/presets';
import { FrameworkProvider } from '../contexts/FrameworkContext';
import { I18nProvider } from '../contexts/I18nContext';
import { presets } from '../components/presets/presets-data';
import { getRouteMetadata } from '../seo/route-metadata';
import { applyTypography } from '../utils/typography';

const Location = () => {
  const { pathname, hash } = useLocation();
  return <output data-blok-testid="location">{pathname + hash}</output>;
};

// The page lives inside the docs page now, so it renders through ApiPage.
const renderPage = (entry = '/docs/presets') =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <I18nProvider>
        <FrameworkProvider>
          <Routes>
            <Route path="/docs/*" element={<ApiPage />} />
            <Route path="/presets" element={<PresetsRedirect />} />
          </Routes>
          <Location />
        </FrameworkProvider>
      </I18nProvider>
    </MemoryRouter>,
  );

describe('PresetsPage', () => {
  it('renders inside the docs page, with its sidebar link current', () => {
    renderPage();
    expect(screen.getByTestId('nav')).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByTestId('api-docs')).toBeInTheDocument();
    expect(screen.getByTestId('api-sidebar-link-presets')).toHaveClass('cur');
    expect(screen.getByTestId('page-toc')).toBeInTheDocument();
  });

  it('sends the old /presets address to /docs/presets, keeping the hash', () => {
    renderPage('/presets#supabase');
    expect(screen.getByTestId('location')).toHaveTextContent('/docs/presets/#supabase');
    expect(screen.getByTestId('presets-docs')).toBeInTheDocument();
  });

  it('lists every shipped preset in the summary table', () => {
    renderPage();
    const table = screen.getByTestId('presets-table');
    for (const preset of presets) {
      expect(within(table).getByTestId(`presets-summary-${preset.id}`)).toBeInTheDocument();
    }
  });

  it("shows the summary table's re-hosting answer for each preset, not a softened version", () => {
    renderPage();
    const table = screen.getByTestId('presets-table');
    for (const preset of presets) {
      const row = within(table).getByTestId(`presets-summary-${preset.id}`);
      expect(row).toHaveTextContent(preset.supportsUploadByUrl ? 'Yes' : 'No');
    }
  });

  it('renders one detail section per preset with its config table and usage example', () => {
    renderPage();
    for (const preset of presets) {
      const section = screen.getByTestId(`presets-section-${preset.id}`);
      expect(section).toBeInTheDocument();
      for (const opt of preset.configOptions) {
        expect(within(section).getByText(opt.option)).toBeInTheDocument();
      }
    }
  });

  it('flags indexeddb as unsuitable for production in its own section', () => {
    renderPage();
    const section = screen.getByTestId('presets-section-indexeddb');
    expect(within(section).getByText(/not for production/i)).toBeInTheDocument();
  });

  it('renders the lede paragraph and summary-table headers from the presets namespace', () => {
    renderPage();

    expect(screen.getByText(/Ready-made uploaders from @bloklabs\/presets/)).toBeInTheDocument();

    const table = screen.getByTestId('presets-table');
    expect(within(table).getByText('Preset')).toBeInTheDocument();
    expect(within(table).getByText('Re-hosts a remote URL?')).toBeInTheDocument();
    expect(within(table).getByText('Production-ready?')).toBeInTheDocument();
  });

  it('heads the page with the route-metadata H1', () => {
    const metadata = getRouteMetadata('/docs/presets');

    if (metadata === undefined) {
      throw new Error('metadata for /docs/presets is missing — this test would prove nothing');
    }

    renderPage();

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(applyTypography(metadata.h1));
  });

  it('answers both summary-table columns from the bundle', () => {
    renderPage();

    const table = screen.getByTestId('presets-table');

    for (const preset of presets) {
      const row = within(table).getByTestId(`presets-summary-${preset.id}`);
      const answers = within(row)
        .getAllByRole('cell')
        .slice(1)
        .map((cell) => cell.textContent);

      expect(answers).toEqual([
        preset.supportsUploadByUrl ? 'Yes' : 'No',
        preset.productionReady ? 'Yes' : 'No',
      ]);
    }
  });
});
