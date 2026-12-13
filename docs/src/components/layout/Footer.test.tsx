import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { I18nProvider } from '../../contexts/I18nContext';
import { Footer } from './Footer';

const renderFooter = (path = '/') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <I18nProvider>
        <Footer />
      </I18nProvider>
    </MemoryRouter>
  );

describe('Footer', () => {
  it('should render a footer element', () => {
    renderFooter();
    const footer = screen.getByRole('contentinfo');
    expect(footer).toBeInTheDocument();
  });

  it('shows the Blok logo as its brand, with no picture to load', () => {
    renderFooter();

    const brand = screen.getByTestId('footer-brand');
    const logo = within(brand).getByRole('img', { name: 'Blok' });
    expect(logo.querySelector('[data-blok-character]')).not.toBeNull();
    // An <img> here would be preloaded in every page's head by React's server renderer.
    expect(brand.querySelector('img')).toBeNull();
  });

  it('is a block in the page column', () => {
    renderFooter();

    const footer = screen.getByRole('contentinfo');
    expect(footer).toHaveClass('s-wrap');
    expect(footer.querySelector('.tile.t-foot')).not.toBeNull();
  });

  it('draws the logo with 30px letters', () => {
    renderFooter();

    expect(within(screen.getByTestId('footer-brand')).getByTestId('logo').style.fontSize).toBe('30px');
  });

  it('has no tagline under the logo', () => {
    renderFooter();

    const brand = screen.getByTestId('footer-brand');
    expect(brand.querySelector('p')).toBeNull();
    expect(brand).toHaveTextContent('');
    expect(screen.queryByText(/friendly block-based rich text editor/i)).toBeNull();
  });

  it('lays out the logo, then the three link columns, then the closing lines', () => {
    renderFooter();

    const tile = screen.getByTestId('footer-brand').parentElement;
    const parts = Array.from(tile?.children ?? []).map((part) => part.querySelector('b')?.textContent ?? part.getAttribute('data-blok-testid'));
    expect(parts).toEqual(['footer-brand', 'Documentation', 'Resources', 'Community', 'footer-bottom']);
  });

  it('states that Blok is independent of Notion', () => {
    renderFooter();

    const legal = within(screen.getByTestId('footer-bottom')).getByText(/independent open-source project/);
    expect(legal.tagName).toBe('P');
    expect(legal).toHaveClass('legal');
    expect(legal).toHaveTextContent(
      'Blok is an independent open-source project. It is not affiliated with, endorsed by, or sponsored by Notion Labs, Inc. Notion is a trademark of Notion Labs, Inc. and is named on this site only for comparison. Other product names and logos are trademarks of their owners. They are shown only to identify the services Blok can embed, or to compare other editors with Blok. Blok is not affiliated with, endorsed by, or sponsored by any of them.',
    );
  });

  it('reads the copyright line as one line', () => {
    renderFooter();

    const line = screen.getByTestId('footer-copyright');
    expect(line).toHaveTextContent('© 2026 JackUait · Licensed under Apache 2.0');
  });

  it('has no row of social icons', () => {
    renderFooter();

    expect(screen.queryByRole('link', { name: 'Telegram' })).toBeNull();
    expect(screen.getAllByRole('link', { name: 'GitHub' })).toHaveLength(1);
  });

  it('should render Documentation section', () => {
    renderFooter();

    expect(screen.getByText('Documentation')).toBeInTheDocument();
    expect(screen.getByText('Quick Start')).toBeInTheDocument();
    expect(screen.getByText('API Reference')).toBeInTheDocument();
    expect(screen.getByText('Migration Guide')).toBeInTheDocument();
  });

  it('should render Resources section', () => {
    renderFooter();

    expect(screen.getByText('Resources')).toBeInTheDocument();
    expect(screen.getByText('GitHub')).toBeInTheDocument();
    expect(screen.getByText('npm')).toBeInTheDocument();
    expect(screen.getByText('Live Demo')).toBeInTheDocument();
  });

  it('should render Community section', () => {
    renderFooter();

    expect(screen.getByText('Community')).toBeInTheDocument();
    expect(screen.getByText('Issues')).toBeInTheDocument();
    expect(screen.getByText('Discussions')).toBeInTheDocument();
    expect(screen.getByText('Contributing')).toBeInTheDocument();
  });

  it('should have external links with correct attributes', () => {
    renderFooter();

    const githubLink = screen.getByTestId('github-link');
    expect(githubLink).toHaveAttribute('target', '_blank');
    expect(githubLink).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('should render the copyright notice', () => {
    renderFooter();

    expect(screen.getByText(/2026/)).toBeInTheDocument();
  });

  it('should link the author name to Telegram', () => {
    renderFooter();

    const authorLink = screen.getByRole('link', { name: 'JackUait' });
    expect(authorLink).toHaveAttribute('href', 'https://t.me/jackuait');
    expect(authorLink).toHaveAttribute('target', '_blank');
    expect(authorLink).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('should render the Apache 2.0 license link', () => {
    renderFooter();

    const licenseLink = screen.getByTestId('license-link');
    expect(licenseLink).toBeInTheDocument();
    expect(licenseLink).toHaveAttribute('href', 'https://www.apache.org/licenses/LICENSE-2.0');
  });

  it('should have a footer-brand div', () => {
    renderFooter();

    expect(screen.getByTestId('footer-brand')).toBeInTheDocument();
  });

  it('should have footer-bottom div', () => {
    renderFooter();

    expect(screen.getByTestId('footer-bottom')).toBeInTheDocument();
  });

  it('links the documentation column to served addresses', () => {
    renderFooter('/docs/table');

    expect(screen.getByRole('link', { name: 'API Reference' })).toHaveAttribute('href', '/docs/');
    expect(screen.getByRole('link', { name: 'Migration Guide' })).toHaveAttribute(
      'href',
      '/migration/',
    );
  });

  it('links Quick Start to the real route, not a hub hash', () => {
    renderFooter();
    expect(screen.getByRole('link', { name: 'Quick Start' })).toHaveAttribute(
      'href',
      '/docs/quick-start/',
    );
  });
});
