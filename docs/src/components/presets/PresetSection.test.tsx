// docs/src/components/presets/PresetSection.test.tsx
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { I18nProvider } from '../../contexts/I18nContext';
import { PresetSection } from './PresetSection';
import type { PresetSection as PresetSectionType } from './presets-data';

const mockSection: PresetSectionType = {
  id: 'fetch-endpoint',
  exportName: 'fetchStorage',
  title: 'Fetch endpoint',
  description: 'A test preset description.',
  supportsUploadByUrl: true,
  uploadByUrlNote: 'Yes — test note.',
  productionReady: true,
  configOptions: [{ option: 'baseUrl', type: 'string', default: '(required)', description: 'Base URL.' }],
  storageSetup: ['A test setup step.'],
  usageExample: `new Blok({ uploader: fetchStorage({ baseUrl: 'https://x' }) });`,
};

const renderSection = () =>
  render(
    <MemoryRouter>
      <I18nProvider>
        <PresetSection section={mockSection} />
      </I18nProvider>
    </MemoryRouter>
  );

describe('PresetSection', () => {
  it('shows the shared tools.* config-table labels', () => {
    renderSection();
    expect(screen.getByText('Configuration')).toBeInTheDocument();
    expect(screen.getByText('Option')).toBeInTheDocument();
    expect(screen.getByText('Type')).toBeInTheDocument();
    expect(screen.getByText('Default')).toBeInTheDocument();
    expect(screen.getByText('Description')).toBeInTheDocument();
  });

  it('shows the section labels', () => {
    renderSection();
    expect(screen.getByText('Re-hosting a remote URL')).toBeInTheDocument();
    expect(screen.getByText('Storage-side setup')).toBeInTheDocument();
    expect(screen.getByText('Usage Example')).toBeInTheDocument();
  });

  it('labels the "not for production" callout', () => {
    const notProductionSection: PresetSectionType = {
      ...mockSection,
      productionReady: false,
      productionNote: 'A test production note.',
    };

    render(
      <MemoryRouter>
        <I18nProvider>
          <PresetSection section={notProductionSection} />
        </I18nProvider>
      </MemoryRouter>
    );

    expect(screen.getByText('Not for production')).toBeInTheDocument();
  });
});
