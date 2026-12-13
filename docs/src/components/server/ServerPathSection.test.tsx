// docs/src/components/server/ServerPathSection.test.tsx
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { I18nProvider } from '../../contexts/I18nContext';
import { ServerPathSection } from './ServerPathSection';
import type { ServerPath } from './server-data';

const withService: ServerPath = {
  id: 'own-server',
  title: 'You run your own backend',
  situation: 'A test situation line.',
  description: 'A test description.',
  runsService: true,
  whatToRun: [{ label: 'Start it', language: 'bash', code: 'docker run example' }],
  appRoute: [{ label: 'Forward it', language: 'typescript', code: "app.use('/api/blok', proxy);" }],
  editorConfig: { label: 'Point at it', language: 'typescript', code: 'new Blok({});' },
  failureModes: [
    { symptom: 'It refuses to start.', cause: 'A bad address.', fix: 'Use 127.0.0.1.' },
  ],
};

const withoutService: ServerPath = {
  id: 'own-storage',
  title: 'You already have storage',
  situation: 'A test situation line.',
  description: 'A test description.',
  runsService: false,
  whatToRun: [],
  appRoute: [],
  editorConfig: { label: 'Point at storage', language: 'typescript', code: 'new Blok({});' },
  presetsPath: '/docs/presets',
  failureModes: [{ symptom: 'No preview.', cause: 'No server.', fix: 'Run one.' }],
};

const renderSection = (section: ServerPath) =>
  render(
    <MemoryRouter initialEntries={['/docs/server']}>
      <I18nProvider>
        <ServerPathSection section={section} />
      </I18nProvider>
    </MemoryRouter>,
  );

describe('ServerPathSection', () => {
  it('carries what to run, the app route, the editor config and the failure modes', () => {
    renderSection(withService);
    const section = screen.getByTestId('server-section-own-server');

    expect(within(section).getByText('Start it')).toBeInTheDocument();
    expect(within(section).getByText('Forward it')).toBeInTheDocument();
    expect(within(section).getByText('Point at it')).toBeInTheDocument();
    expect(within(section).getByText('It refuses to start.')).toBeInTheDocument();
    expect(within(section).getByText('Use 127.0.0.1.')).toBeInTheDocument();
  });

  it('omits the run and route headings for the path that runs nothing', () => {
    renderSection(withoutService);
    const section = screen.getByTestId('server-section-own-storage');

    expect(within(section).queryByText('What to run')).not.toBeInTheDocument();
    expect(within(section).queryByText('The one route in your app')).not.toBeInTheDocument();
    expect(within(section).getByText('Point at storage')).toBeInTheDocument();
  });

  it('links the storage-only path to /docs/presets rather than restating it', () => {
    renderSection(withoutService);
    const link = within(screen.getByTestId('server-section-own-storage')).getByRole('link', {
      name: /presets/i,
    });

    expect(link).toHaveAttribute('href', '/docs/presets/');
  });

  it('names its own headings from the server namespace', () => {
    renderSection(withService);
    const section = screen.getByTestId('server-section-own-server');

    expect(within(section).getByText('What to run')).toBeInTheDocument();
    expect(within(section).getByText('The one route in your app')).toBeInTheDocument();
    expect(within(section).getByText('When it goes wrong')).toBeInTheDocument();
  });
});

describe('ServerPathSection analytics', () => {
  const gtag = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    (window as unknown as { gtag?: unknown }).gtag = gtag;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn(() => Promise.resolve()) },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (window as unknown as { gtag?: unknown }).gtag;
  });

  it('reports a copied install sample as an install copy', async () => {
    renderSection({
      ...withService,
      whatToRun: [{ label: 'Install it', language: 'bash', code: 'dotnet add package X', install: true }],
      appRoute: [],
    });
    const sample = screen.getByText('Install it').parentElement;
    if (!sample) throw new Error('sample wrapper missing');

    fireEvent.click(within(sample).getByTestId('code-copy-button'));

    await waitFor(() => {
      expect(gtag).toHaveBeenCalledWith('event', 'copy_code', expect.objectContaining({ copy_kind: 'install' }));
    });
  });
});
