import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { MigrationBanner } from './MigrationBanner';
import { I18nProvider } from '../../../contexts/I18nContext';

const renderBanner = () =>
  render(
    <I18nProvider>
      <MemoryRouter>
        <MigrationBanner />
      </MemoryRouter>
    </I18nProvider>,
  );

describe('MigrationBanner', () => {
  it('asks the question, says what helps, and links to the guide', () => {
    renderBanner();

    expect(screen.getByRole('heading', { level: 2, name: 'Coming from Editor.js?' })).toBeInTheDocument();
    expect(screen.getByText('Tools convert your saved pages and help change your code.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View migration guide' })).toHaveAttribute('href', '/migration/');
  });
});
