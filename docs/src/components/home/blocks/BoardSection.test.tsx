import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { BoardSection } from './BoardSection';
import { I18nProvider } from '../../../contexts/I18nContext';

const renderBoard = () => render(<I18nProvider><BoardSection /></I18nProvider>);

describe('BoardSection', () => {
  it('has a picture for each theme, and the stylesheet shows one', () => {
    renderBoard();
    const css = readFileSync(resolve(process.cwd(), 'src/styles/blocks-home.css'), 'utf8');

    expect(screen.getAllByRole('img', { name: 'A Blok database shown as a board of launch tasks' })).toHaveLength(2);
    expect(css).toMatch(/\.shot\[data-theme-shot="dark"\], \.dark \.shot\[data-theme-shot="light"\] \{ display: none/);
    expect(css).toMatch(/\.dark \.shot\[data-theme-shot="dark"\] \{ display: block/);
  });

  it('names only files that exist, in three sizes and three formats', () => {
    const { container } = renderBoard();
    const files = [...container.querySelectorAll('[srcset]')]
      .flatMap((el) => (el.getAttribute('srcset') ?? '').split(', '))
      .map((entry) => entry.split(' ')[0]);

    expect(new Set(files).size).toBe(18);
    expect(files.filter((file) => !existsSync(resolve(process.cwd(), 'public', file.slice(1))))).toEqual([]);
  });
});
