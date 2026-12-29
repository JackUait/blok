import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { FeaturesSection } from './FeaturesSection';
import { I18nProvider } from '../../../contexts/I18nContext';
import { defaultBlockTools } from '../../../../../src/tools/index';

const REPO = resolve(process.cwd(), '..');
const renderFeatures = () => render(<I18nProvider><FeaturesSection /></I18nProvider>);
const numberIn = (id: string): number => Number(screen.getByTestId(`number-${id}`).querySelector('b')?.textContent);

describe('FeaturesSection', () => {
  it('has six cards, each with a title and one line of text', () => {
    renderFeatures();

    expect(screen.getByRole('heading', { level: 2, name: 'Everything a page needs' })).toBeInTheDocument();
    const cards = screen.getAllByRole('article');
    expect(cards.map((card) => card.querySelector('h3')?.textContent)).toEqual([
      'Text that behaves', 'Databases', 'Tables', 'Files and embeds', 'Writing together', 'AI and agents',
    ]);
    cards.forEach((card) => expect(card.querySelectorAll('p')).toHaveLength(1));
  });

  it('gives every cover its own hue and hides the drawing from screen readers', () => {
    renderFeatures();

    const cards = screen.getAllByRole('article');
    expect(new Set(cards.map((card) => card.dataset.hue)).size).toBe(6);
    cards.forEach((card) => expect(card.querySelector('.fc-cover')).toHaveAttribute('aria-hidden', 'true'));
  });

  it('counts what the editor really ships', () => {
    renderFeatures();

    const types = readFileSync(resolve(REPO, 'types/tools/database.d.ts'), 'utf8');
    const members = (name: string): string[] =>
      [...(new RegExp(`export type ${name} =([^;]*);`).exec(types)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]);

    expect(numberIn('blocks')).toBe(Object.keys(defaultBlockTools).length);
    expect(numberIn('languages')).toBe(
      readdirSync(resolve(REPO, 'src/components/i18n/locales')).filter((file) => file.endsWith('.json')).length,
    );
    expect(numberIn('views')).toBe(members('ViewType').length + members('Tier3ViewType').length);
  });
});
