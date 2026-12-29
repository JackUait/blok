import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { CompareSection } from './CompareSection';
import { I18nProvider } from '../../../contexts/I18nContext';
import { defaultBlockTools } from '../../../../../src/tools/index';

const renderCompare = () =>
  render(
    <I18nProvider>
      <CompareSection />
    </I18nProvider>,
  );

const rowOf = (label: string): HTMLElement => {
  const row = screen.getByRole('rowheader', { name: label }).closest('[role="row"]');

  if (!(row instanceof HTMLElement)) throw new Error(`no row for ${label}`);

  return row;
};

const cellsOf = (label: string): string[] =>
  within(rowOf(label))
    .getAllByRole('cell')
    .map((cell) => cell.textContent ?? '');

const TIPS = [
  ['Typed JSON', 'Your content is saved as plain data. Every block has a fixed shape, so your code knows what to expect.'],
  ['Flat', 'Blocks sit in one list, one after another. You cannot put a block inside another block.'],
  ['Nodes', 'The page is not made of blocks. It is built from small pieces of text and tags.'],
  ['Basics only', 'You get simple text blocks, like paragraphs and headings. Anything more you add yourself.'],
  ['Primitives', 'You get small parts, not ready blocks. You build each block from them yourself.'],
  ['Plugin', 'It does not come with the editor. You install it separately.'],
  ['Add-on', 'It does not come with the editor. You add it separately.'],
] as const;

describe('CompareSection', () => {
  it('renders the heading', () => {
    renderCompare();

    expect(screen.getByRole('heading', { level: 2, name: 'Everything the others leave to you.' })).toBeInTheDocument();
  });

  it('is a table with Blok and the three others as columns', () => {
    renderCompare();

    const table = screen.getByRole('table');
    const headers = within(table).getAllByRole('columnheader').map((cell) => cell.textContent);

    expect(headers).toEqual(['Capability', 'Blok', 'Editor.js', 'TipTap', 'Lexical']);
    expect(within(table).getAllByRole('row')).toHaveLength(9);
  });

  it('lists the eight capabilities in the lab order', () => {
    renderCompare();

    expect(screen.getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual([
      'Output format',
      'Everything is a block',
      'Built-in blocks',
      'Markdown support',
      'TypeScript-first',
      'Framework adapters',
      'i18n & RTL',
      'Accessibility',
    ]);
  });

  it('fills every row as the lab does', () => {
    renderCompare();

    expect(cellsOf('Output format')).toEqual(['Typed JSON', 'JSON', 'HTML / JSON', 'JSON']);
    expect(cellsOf('Everything is a block')).toEqual(['Yes', 'Flat', 'Nodes', 'Nodes']);
    expect(cellsOf('Markdown support')).toEqual(['Built-in', 'Plugin', 'Add-on', 'Add-on']);
    expect(cellsOf('TypeScript-first')).toEqual(['Yes', 'Yes', 'Yes', 'Yes']);
    expect(cellsOf('Framework adapters')).toEqual(['React / Vue / Svelte / Solid / Angular', 'Community', 'React / Vue / Svelte', 'React']);
    expect(cellsOf('Accessibility')).toEqual(['Built-in', 'Limited', 'DIY', 'First-class']);
  });

  it('shows the real built-in block count for Blok', () => {
    renderCompare();

    // Every `defaultBlockTools` key counts, including blocks with no toolbox entry.
    const count = Object.keys(defaultBlockTools).length;

    expect(cellsOf('Built-in blocks')[0]).toBe(`${count} built-in`);
  });

  it('draws the five frameworks as logos and still names them to a screen reader', () => {
    renderCompare();

    const blok = within(rowOf('Framework adapters')).getAllByRole('cell')[0];

    expect(blok.querySelectorAll('svg')).toHaveLength(5);
    expect(blok).toHaveTextContent('React / Vue / Svelte / Solid / Angular');
  });

  it('makes the numbers of Blok stand out', () => {
    const { container } = renderCompare();

    expect([...container.querySelectorAll('.cx-num')].map((el) => el.textContent)).toEqual(['25', '69']);
  });

  it('seats Blok on top of his column, as decoration', () => {
    renderCompare();

    expect(screen.getByRole('columnheader', { name: 'Blok' }).querySelector('img')).toHaveAttribute('alt', '');
  });

  it('marks the Blok column in every row', () => {
    const { container } = renderCompare();

    expect(container.querySelectorAll('.cx-blok')).toHaveLength(9);
    expect(container.querySelectorAll('.cx-lab')).toHaveLength(9);
  });

  it.each(TIPS)('gives "%s" a hint a screen reader can reach', (term, tip) => {
    renderCompare();

    const terms = screen.getAllByText(term, { selector: '.cx-q' });

    expect(terms.length).toBeGreaterThan(0);
    terms.forEach((el) => {
      expect(el).toHaveAttribute('data-tip', tip);
      expect(el).toHaveAttribute('tabindex', '0');
      expect(el).toHaveAccessibleDescription(tip);
    });
  });

  it('puts a hint on seven terms only', () => {
    const { container } = renderCompare();
    const terms = new Set([...container.querySelectorAll('.cx-q')].map((el) => el.textContent));

    expect([...terms].sort()).toEqual(TIPS.map(([term]) => term).sort());
  });

  it('keeps the hint text out of the cell text', () => {
    renderCompare();

    expect(cellsOf('Output format')[0]).toBe('Typed JSON');
  });
});
