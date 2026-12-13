import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import App from './App';
import { I18nProvider } from './contexts/I18nContext';
import { FrameworkProvider } from './contexts/FrameworkContext';

// No framer-motion mock here: the real one must not hold or fade a page.
const First = () => (
  <>
    <p>first page</p>
    <Link to="/second">go</Link>
  </>
);

describe('page switch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  });

  it('shows the next page at once, with no fade or slide', async () => {
    render(
      <MemoryRouter initialEntries={['/first']}>
        <I18nProvider>
          <FrameworkProvider>
            <App>
              <Routes>
                <Route path="/first" element={<First />} />
                <Route path="/second" element={<p>second page</p>} />
              </Routes>
            </App>
          </FrameworkProvider>
        </I18nProvider>
      </MemoryRouter>,
    );

    await act(async () => {
      screen.getByText('go').click();
    });

    expect(screen.queryByText('first page')).toBeNull();
    const sheet = screen.getByTestId('page-sheet');
    for (let el = screen.getByText('second page').parentElement; el && el !== sheet; el = el.parentElement) {
      expect(el.style.opacity).toBe('');
      expect(el.style.transform).toBe('');
    }
  });
});
