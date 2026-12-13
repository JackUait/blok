import { renderToString } from 'react-dom/server';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ThemeToggle } from './ThemeToggle';
import { I18nProvider } from '../../contexts/I18nContext';

const { mockToggleTheme } = vi.hoisted(() => ({
  mockToggleTheme: vi.fn(),
}));

vi.mock('@/hooks/useTheme', () => ({
  useTheme: vi.fn(() => ({
    theme: 'light' as const,
    resolvedTheme: 'light' as const,
    setTheme: vi.fn(),
    toggleTheme: mockToggleTheme,
  })),
}));

// Import after mock
import { useTheme } from '@/hooks/useTheme';

type GtagWindow = Window & typeof globalThis & { gtag?: (...args: unknown[]) => void };

const gtagWindow = window as GtagWindow;

describe('ThemeToggle', () => {
  let gtagSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    gtagSpy = vi.fn();
    gtagWindow.gtag = gtagSpy;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete gtagWindow.gtag;
  });

  describe('basic rendering', () => {
    it('should render a button with accessible label', () => {
      render(
        <I18nProvider>
          <ThemeToggle />
        </I18nProvider>
      );

      const button = screen.getByRole('button', { name: /toggle theme/i });
      expect(button).toBeInTheDocument();
    });

    it('should display an icon in the button', () => {
      render(
        <I18nProvider>
          <ThemeToggle />
        </I18nProvider>
      );

      const button = screen.getByRole('button');
      expect(button.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    });

    it('should be keyboard accessible', () => {
      render(
        <I18nProvider>
          <ThemeToggle />
        </I18nProvider>
      );

      const button = screen.getByRole('button');
      button.focus();
      expect(button).toHaveFocus();

      fireEvent.click(button);
      expect(mockToggleTheme).toHaveBeenCalled();
    });
  });

  describe('theme change interaction', () => {
    it('should trigger theme toggle when clicked', () => {
      render(
        <I18nProvider>
          <ThemeToggle />
        </I18nProvider>
      );

      const button = screen.getByRole('button');
      fireEvent.click(button);

      expect(mockToggleTheme).toHaveBeenCalledTimes(1);
      expect(button).toBeEnabled();
    });
  });

  describe('analytics', () => {
    it('should track the theme being switched to when toggling from light', () => {
      vi.mocked(useTheme).mockReturnValue({
        theme: 'light' as const,
        resolvedTheme: 'light' as const,
        setTheme: vi.fn(),
        toggleTheme: mockToggleTheme,
      });

      render(
        <I18nProvider>
          <ThemeToggle />
        </I18nProvider>
      );

      fireEvent.click(screen.getByRole('button'));

      expect(gtagSpy).toHaveBeenCalledWith('event', 'toggle_theme', {
        theme: 'dark',
        source: 'nav',
      });
    });

    it('should track the theme being switched to when toggling from dark', () => {
      vi.mocked(useTheme).mockReturnValue({
        theme: 'dark' as const,
        resolvedTheme: 'dark' as const,
        setTheme: vi.fn(),
        toggleTheme: mockToggleTheme,
      });

      render(
        <I18nProvider>
          <ThemeToggle />
        </I18nProvider>
      );

      fireEvent.click(screen.getByRole('button'));

      expect(gtagSpy).toHaveBeenCalledWith('event', 'toggle_theme', {
        theme: 'light',
        source: 'nav',
      });
    });

    it('should still toggle the theme when analytics is unavailable', () => {
      delete gtagWindow.gtag;
      vi.mocked(useTheme).mockReturnValue({
        theme: 'light' as const,
        resolvedTheme: 'light' as const,
        setTheme: vi.fn(),
        toggleTheme: mockToggleTheme,
      });

      render(
        <I18nProvider>
          <ThemeToggle />
        </I18nProvider>
      );

      fireEvent.click(screen.getByRole('button'));

      expect(mockToggleTheme).toHaveBeenCalledTimes(1);
    });
  });

  describe('icon display based on theme', () => {
    it('should show sun icon when theme is light', () => {
      vi.mocked(useTheme).mockReturnValue({
        theme: 'light' as const,
        resolvedTheme: 'light' as const,
        setTheme: vi.fn(),
        toggleTheme: vi.fn(),
      });

      render(
        <I18nProvider>
          <ThemeToggle />
        </I18nProvider>
      );

      const button = screen.getByRole('button', { name: /light theme/i });
      expect(button).toBeInTheDocument();

      // Check for sun icon via its title attribute
      expect(button).toHaveAttribute('title', 'Light theme');
    });

    it('should show moon icon when theme is dark', () => {
      vi.mocked(useTheme).mockReturnValue({
        theme: 'dark' as const,
        resolvedTheme: 'dark' as const,
        setTheme: vi.fn(),
        toggleTheme: vi.fn(),
      });

      render(
        <I18nProvider>
          <ThemeToggle />
        </I18nProvider>
      );

      const button = screen.getByRole('button', { name: /dark theme/i });
      expect(button).toBeInTheDocument();

      expect(button).toHaveAttribute('title', 'Dark theme');
    });
  });

  // The server cannot know the reader's theme. A toggle drawn from it fails hydration in the dark theme.
  it('renders the same markup on the server whatever the theme is', () => {
    const markup = (theme: 'light' | 'dark') => {
      vi.mocked(useTheme).mockReturnValue({ theme, resolvedTheme: theme, setTheme: vi.fn(), toggleTheme: vi.fn() });

      return renderToString(
        <I18nProvider>
          <ThemeToggle />
        </I18nProvider>,
      );
    };

    expect(markup('dark')).toBe(markup('light'));
  });
});
