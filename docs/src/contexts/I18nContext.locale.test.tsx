import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { I18nProvider, useI18n, useLocalizedHref, useRouteLocale } from './I18nContext';

describe('locale as route state', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('takes the locale the route resolved to', () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <I18nProvider locale="en">{children}</I18nProvider>
    );
    const { result } = renderHook(() => useI18n(), { wrapper });
    expect(result.current.locale).toBe('en');
    expect(result.current.t('nav.docs')).toBe('Docs');
  });

  it('resolves every route to English', () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={['/docs/table']}>{children}</MemoryRouter>
    );
    expect(renderHook(() => useRouteLocale(), { wrapper }).result.current).toBe('en');
  });
});

describe('useLocalizedHref', () => {
  const renderAt = (path: string) => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
    );
    return renderHook(() => useLocalizedHref(), { wrapper });
  };

  // Every internal link in the app goes through this hook, so the trailing
  // slash has to be added here rather than at ~11k call sites.
  it('renders a served address, not one GitHub Pages redirects', () => {
    expect(renderAt('/').result.current('/docs/table')).toBe('/docs/table/');
    expect(renderAt('/docs/table').result.current('/')).toBe('/');
  });

  it('leaves fragments and external addresses untouched', () => {
    expect(renderAt('/').result.current('#main-content')).toBe('#main-content');
    expect(renderAt('/').result.current('https://github.com/JackUait/blok')).toBe(
      'https://github.com/JackUait/blok',
    );
  });
});

describe('document language', () => {
  it('follows the route locale for client-side navigation', () => {
    document.documentElement.lang = '';
    render(
      <I18nProvider locale="en">
        <span>en</span>
      </I18nProvider>,
    );
    expect(document.documentElement.lang).toBe('en');
  });
});
