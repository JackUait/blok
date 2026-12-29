import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../contexts/I18nContext';
import { defaultBlockTools } from '../../../../../src/tools/index';
import { VIEWS } from '../../film/demos';
import { FilmPage } from '../../film/FilmPage';
import { NumbersSection } from './NumbersSection';
import { PARTS, PartsSection } from './PartsSection';
import { SaySection } from './SaySection';
import { ViewsSection } from './ViewsSection';

const show = (section: React.ReactElement) => render(<I18nProvider>{section}</I18nProvider>);

describe('SaySection', () => {
  it('reads as one plain sentence, though each word is lit on its own', () => {
    const { container } = show(<SaySection />);

    expect(container.querySelector('p')?.textContent.trim()).toMatch(/^Text is a block\. .* turn one into another\.$/);
    expect(container.querySelectorAll('span').length).toBeGreaterThan(20);
  });
});

describe('ViewsSection', () => {
  it('has a button and a picture for each of the eleven views, the first one shown', () => {
    show(<ViewsSection />);

    expect(VIEWS).toHaveLength(11);
    expect(screen.getAllByRole('button').map((button) => button.textContent?.toLowerCase())).toEqual(VIEWS);
    expect(screen.getAllByRole('img')).toHaveLength(11);
    expect(screen.getByRole('button', { pressed: true })).toHaveTextContent('Table');
  });

  it('scrolls to the scene of the pressed view', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);

    show(<ViewsSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Map' }));

    expect(scrollTo).toHaveBeenCalledTimes(1);
    scrollTo.mockRestore();
  });
});

describe('PartsSection', () => {
  it('has a name and a line for every block, and lets a reader play with it', () => {
    const { container } = show(<PartsSection />);

    expect(container.querySelectorAll('article')).toHaveLength(PARTS.length);
    expect(container.textContent).not.toContain('home.parts');
    expect(container.querySelector('[inert]')).toBeNull();
  });
});

describe('NumbersSection', () => {
  it('tells the real numbers', () => {
    show(<NumbersSection />);

    const locales = readdirSync(resolve(__dirname, '../../../../../src/components/i18n/locales')).filter((name) => name.endsWith('.json'));

    expect(screen.getByText(String(Object.keys(defaultBlockTools).length))).toBeInTheDocument();
    expect(screen.getByText(String(locales.length))).toBeInTheDocument();
    expect(screen.getByText(String(VIEWS.length))).toBeInTheDocument();
  });
});

describe('FilmPage', () => {
  it('turns the bar dark over a dark scene, and back when the page is left', async () => {
    const bar = document.createElement('header');
    bar.setAttribute('data-nav', '');
    document.body.append(bar);

    const { container, unmount } = render(<FilmPage><section className="dark" /></FilmPage>);
    const scene = container.querySelector('section');

    vi.spyOn(scene as HTMLElement, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 500));
    await act(() => new Promise((done) => setTimeout(done, 80)));

    expect(bar).toHaveClass('dark');

    unmount();
    expect(bar).not.toHaveClass('dark');
    bar.remove();
    vi.restoreAllMocks();
  });
});
