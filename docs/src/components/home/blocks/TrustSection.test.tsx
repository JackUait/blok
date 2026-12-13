import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { TrustSection } from './TrustSection';
import { I18nProvider } from '../../../contexts/I18nContext';

const renderTrust = () =>
  render(
    <I18nProvider>
      <MemoryRouter>
        <TrustSection />
      </MemoryRouter>
    </I18nProvider>,
  );

describe('TrustSection', () => {
  it('renders the heading', () => {
    renderTrust();

    expect(screen.getByRole('heading', { level: 2, name: 'Companies that trust us' })).toBeInTheDocument();
  });

  it('underlines "trust" in the heading', () => {
    const { container } = renderTrust();

    expect(container.querySelector('h2 u.ub')?.textContent).toBe('trust');
  });

  // On the orange card a white plate washes out the peach blades; ink keeps every blade clear.
  it('sets the pinwheel on an ink plate, centered', () => {
    const { container } = renderTrust();
    const css = readFileSync(resolve(process.cwd(), 'src/styles/blocks-lower.css'), 'utf8');

    expect(container.querySelector('.tr-plate > svg.tr-logo')).not.toBeNull();
    expect(css).toMatch(/\.tr-plate\s*\{[^}]*background:\s*#1c1c1b/);
    expect(css).toMatch(/\.tr-plate\s*\{[^}]*place-items:\s*center/);
  });

  it('quotes the one sentence, with no accent line after it', () => {
    const { container } = renderTrust();
    const quote = container.querySelector('.tr-dodo blockquote');

    expect(quote?.textContent?.trim()).toBe(
      'Blok powers the internal knowledge base behind one of the world’s largest pizza chains.',
    );
    expect(quote?.querySelector('em')).toBeNull();
  });

  // The card wears the pinwheel's own colors: each token must be a color the mark draws with.
  it('paints the card in Dodo Brands colors taken from the pinwheel', () => {
    const { container } = renderTrust();
    const css = readFileSync(resolve(process.cwd(), 'src/styles/blocks-lower.css'), 'utf8');
    const mark = container.querySelector('svg.tr-logo')?.outerHTML.toLowerCase() ?? '';
    const token = (name: string) => new RegExp(`${name}:\\s*(#[0-9a-f]{6})`).exec(css)?.[1];

    for (const name of ['--dodo-orange', '--dodo-yellow', '--dodo-peach']) {
      expect(mark).toContain(token(name));
    }
    expect(css).toMatch(/\.tr-dodo\s*\{[^}]*background:\s*var\(--dodo-orange\)/);
  });

  it('names Dodo Brands beside its pinwheel mark', () => {
    const { container } = renderTrust();
    const who = container.querySelector('.tr-who');

    expect(who).toHaveTextContent('Dodo Brands');
    expect(who).toHaveTextContent('Global QSR leader');
    expect(who?.querySelector('svg.tr-logo')).toHaveAttribute('aria-hidden', 'true');
    // The pinwheel only: seven paths, no wordmark.
    expect(who?.querySelectorAll('svg.tr-logo > path')).toHaveLength(7);
    expect(who?.querySelector('svg.tr-logo linearGradient')).not.toBeNull();
  });

  it('links "Build with Blok" to the demo', () => {
    renderTrust();

    expect(screen.getByRole('link', { name: 'Build with Blok' })).toHaveAttribute('href', '/demo/');
  });

  it('shows the two numbers in Dodo Brands colors', () => {
    const { container } = renderTrust();
    const nums = [...container.querySelectorAll<HTMLElement>('.tr-nums > div')];

    expect(nums.map((el) => el.textContent)).toEqual(['25+Countries served', '1,800+Stores worldwide']);
    expect(nums.map((el) => el.style.getPropertyValue('--c'))).toEqual(['var(--dodo-yellow)', 'var(--dodo-peach)']);
  });

  it('offers the two ways to get in touch', () => {
    const { container } = renderTrust();
    const strip = container.querySelector('.tile.tr-strip');

    expect(screen.getByRole('heading', { level: 3, name: 'Bringing Blok to your team?' })).toBeInTheDocument();
    expect(strip).toHaveTextContent(/We’ll help you set it up and adapt it to exactly what you need\./);

    const telegram = screen.getByRole('link', { name: 'Chat on Telegram' });
    const email = screen.getByRole('link', { name: 'Email us' });

    expect(telegram).toHaveAttribute('href', 'https://t.me/jackuait');
    expect(telegram).toHaveAttribute('target', '_blank');
    expect(telegram).toHaveAttribute('rel', 'noopener noreferrer');
    expect(telegram).toHaveClass('btn', 'btn-ink');
    expect(email).toHaveAttribute('href', 'mailto:jackuait@gmail.com?subject=Blok%20for%20our%20team');
    expect(email).toHaveClass('btn', 'btn-line');
  });
});
