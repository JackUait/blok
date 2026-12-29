import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { Hero } from './Hero';
import { I18nProvider } from '../../contexts/I18nContext';
import { getRouteMetadata } from '../../seo/route-metadata';

const renderHero = () =>
  render(
    <I18nProvider>
      <MemoryRouter>
        <Hero />
      </MemoryRouter>
    </I18nProvider>,
  );

const headline = (): string => (screen.getByRole('heading', { level: 1 }).textContent ?? '').replace(/\u00a0/g, ' ');

describe('Hero', () => {
  it('says the headline the page metadata declares', () => {
    renderHero();

    expect(headline()).toBe('Editor people know from Notion, inside your own app');
    expect(headline()).toBe(getRouteMetadata('/')?.h1);
  });

  it('is the headline and the buttons, with no line of text under the headline', () => {
    renderHero();

    const text = screen.getByTestId('hero-content').querySelector('.f-hero-text');
    expect([...(text?.children ?? [])].map((child) => child.tagName.toLowerCase())).toEqual(['h1', 'div']);
  });

  it('shows a live page as a picture with words for it', () => {
    renderHero();

    const picture = screen.getByRole('img', { name: 'A page in Blok with a board inside' });
    expect(picture.querySelector('[data-demo="page"]')).toHaveAttribute('inert');
  });

  it('sends "Get started", the one yellow button, to the quick start', () => {
    renderHero();

    const link = screen.getByRole('link', { name: 'Get started' });
    expect(link).toHaveAttribute('href', '/docs/quick-start/');
    expect(link).toHaveClass('btn', 'btn-main');
  });

  it('sends "Try it out" to the editor', () => {
    renderHero();

    const link = screen.getByRole('link', { name: 'Try it out' });
    expect(link).toHaveAttribute('href', '/demo/');
    expect(link).toHaveClass('btn', 'btn-line');
  });
});
