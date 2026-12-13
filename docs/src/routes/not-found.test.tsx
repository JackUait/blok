import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { I18nProvider } from '../contexts/I18nContext';
import NotFoundPage from './not-found';

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/nope']}>
      <I18nProvider>
        <NotFoundPage />
      </I18nProvider>
    </MemoryRouter>
  );

describe('NotFoundPage', () => {
  it('says the page was not found in one block', () => {
    const { container } = renderPage();

    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent('Page not found');
    expect(heading.closest('.tile.nf')).not.toBeNull();
    expect(container.querySelectorAll('.tile.nf')).toHaveLength(1);
    expect(screen.getByText('404')).toBeInTheDocument();
  });

  it('offers a button home and a button to the docs', () => {
    renderPage();

    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveClass('btn', 'btn-ink');
    expect(screen.getByRole('link', { name: 'Read the docs' })).toHaveClass('btn', 'btn-line');
  });
});
