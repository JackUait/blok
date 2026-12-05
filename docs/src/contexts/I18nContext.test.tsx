import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { I18nProvider, useI18n } from './I18nContext';

const wrapper = ({ children }: { children: ReactNode }) => (
  <I18nProvider>{children}</I18nProvider>
);

describe('I18nContext', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('useI18n', () => {
    it('should throw error when used outside provider', () => {
      expect(() => {
        renderHook(() => useI18n());
      }).toThrow('useI18n must be used within an I18nProvider');
    });

    it('should provide default locale as English', () => {
      const { result } = renderHook(() => useI18n(), { wrapper });
      expect(result.current.locale).toBe('en');
    });

    it('should translate English keys correctly', () => {
      const { result } = renderHook(() => useI18n(), { wrapper });
      expect(result.current.t('nav.search')).toBe('Search');
      expect(result.current.t('nav.docs')).toBe('Docs');
    });

    it('should return key itself when translation is not found', () => {
      const { result } = renderHook(() => useI18n(), { wrapper });
      expect(result.current.t('nonexistent.key')).toBe('nonexistent.key');
    });
  });
});
