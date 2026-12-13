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
  it('is a blue block with the heading and no paragraph', () => {
    const { container } = renderBanner();
    const tile = container.querySelector('.tile.t-mig');

    expect(tile).toHaveAttribute('data-toy', 'blue');
    expect(screen.getByRole('heading', { level: 2, name: 'Migrate from EditorJS' })).toBeInTheDocument();
    expect(tile?.querySelector('p')).toBeNull();
  });

  it('links the dark button to the migration guide', () => {
    renderBanner();

    const guide = screen.getByRole('link', { name: 'View Migration Guide' });

    expect(guide).toHaveAttribute('href', '/migration/');
    expect(guide).toHaveClass('btn', 'btn-paper');
  });

  it('links the outline button to the codemod on GitHub', () => {
    renderBanner();

    const codemod = screen.getByRole('link', { name: 'View Codemod' });

    expect(codemod).toHaveAttribute('href', 'https://github.com/jackuait/blok/tree/main/codemod');
    expect(codemod).toHaveAttribute('target', '_blank');
    expect(codemod).toHaveAttribute('rel', 'noopener noreferrer');
    expect(codemod).toHaveClass('btn', 'btn-line');
  });
});
