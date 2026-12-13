import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { Hero, INSTALL_COMMAND } from './Hero';
import { I18nProvider } from '../../contexts/I18nContext';
import rootPkg from '../../../../package.json';

const renderHero = () =>
  render(
    <I18nProvider>
      <MemoryRouter>
        <Hero />
      </MemoryRouter>
    </I18nProvider>,
  );

const tile = (): HTMLElement => screen.getByTestId('hero-content');

describe('Hero', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('headline', () => {
    it('reads as one sentence with no period', () => {
      renderHero();

      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
        /^Editor people know from Notion, inside your own app$/,
      );
    });

    it('sets three lines and keeps "own app" on the last one with "inside your"', () => {
      renderHero();

      const lines = [...screen.getByRole('heading', { level: 1 }).querySelectorAll('.hl')].map((line) => line.textContent);

      expect(lines).toEqual(['Editor people', 'know from Notion,', 'inside your own app']);
    });

    it('marks "own app" with the yellow underline', () => {
      renderHero();

      const mark = screen.getByRole('heading', { level: 1 }).querySelector('u.ub');

      expect(mark).toHaveTextContent(/^own app$/);
    });

    it('carries the lab classes the stylesheet sizes it by', () => {
      renderHero();

      expect(tile()).toHaveClass('tile', 't-head', 'hh', 'ends');
      expect(screen.getByRole('heading', { level: 1 })).toHaveClass('poster');
    });
  });

  describe('tab', () => {
    it('links to the latest changelog and shows the full version of this build at first', () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => undefined));
      renderHero();

      const tab = within(tile()).getByRole('link', { name: /see what is new/i });

      expect(tab).toHaveAttribute('href', '/changelog/');
      expect(tab.querySelector('b')).toHaveTextContent(new RegExp(`^${rootPkg.version.replace(/\./g, '\\.')}$`));
    });

    // An archived 3.x page must still name the newest release, so the site's manifest has the last word.
    it('shows the latest release named by the site manifest', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ latest: '9.9', latestRelease: '9.9.1', versions: [{ id: '9.9', label: '9.9', path: '/' }] }),
      } as Response);
      renderHero();

      const tab = within(tile()).getByRole('link', { name: /see what is new/i });

      await waitFor(() => expect(tab.querySelector('b')).toHaveTextContent(/^9\.9\.1$/));
    });

    it('is shown at once, with no wait and no slide', () => {
      vi.spyOn(performance, 'now').mockReturnValue(0);
      renderHero();

      const tab = within(tile()).getByRole('link', { name: /see what is new/i });

      expect(tab).toHaveClass('eyebrow', 'tab');
      expect(tab).not.toHaveClass('late');
      expect(tab).not.toHaveClass('go');
    });
  });

  describe('buttons', () => {
    it('sends "Get started" to the quick start', () => {
      renderHero();

      const link = within(tile()).getByRole('link', { name: 'Get started' });

      expect(link).toHaveAttribute('href', '/docs/quick-start/');
      expect(link).toHaveClass('btn', 'btn-ink');
    });

    it('sends "Try it out" to the demo', () => {
      renderHero();

      const link = within(tile()).getByRole('link', { name: 'Try it out' });

      expect(link).toHaveAttribute('href', '/demo/');
      expect(link).toHaveClass('btn', 'btn-line');
    });

    it('notes the license beside the buttons', () => {
      renderHero();

      expect(within(tile()).getByText('Open source · Apache 2.0')).toHaveClass('hh-note');
    });
  });

  describe('right column', () => {
    it('holds the toy box slot above the install tile', () => {
      renderHero();

      const column = screen.getByTestId('hero-column');

      expect(column).toHaveClass('t-col');
      expect([...column.children].map((child) => child.getAttribute('data-blok-testid'))).toEqual([
        'hero-toybox-slot',
        'hero-install',
      ]);
    });

    it('shows the install command with its prompt and caret', () => {
      renderHero();

      const install = screen.getByTestId('hero-install');

      expect(install).toHaveClass('tile', 't-inst');
      expect(install.querySelector('.in-cmd')).toHaveTextContent(`$ ${INSTALL_COMMAND}`);
      expect(install.querySelector('.in-cmd .p')).toHaveTextContent('$');
      expect(install.querySelector('.tcar')).toHaveAttribute('aria-hidden', 'true');
    });

    it('copies the command without the prompt', async () => {
      const writeText = vi.fn(() => Promise.resolve());
      vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
      renderHero();

      fireEvent.click(within(screen.getByTestId('hero-install')).getByRole('button', { name: 'Copy' }));

      await waitFor(() => expect(writeText).toHaveBeenCalledWith('yarn add @bloklabs/core'));
      vi.unstubAllGlobals();
    });
  });
});
