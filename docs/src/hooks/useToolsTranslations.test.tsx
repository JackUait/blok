// docs/src/hooks/useToolsTranslations.test.tsx
import { describe, it, expect, afterEach, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { I18nProvider } from '../contexts/I18nContext';
import { useToolsTranslations } from './useToolsTranslations';
import { TOOL_SECTIONS, TOOLS_SIDEBAR_SECTIONS } from '../components/tools/tools-data';

// getTranslation returns the key itself when a key is missing, so the fallback
// only shows up with a `t` that resolves nothing. English copy matches the
// authored literals, so the overlay only shows up with a `t` that tags its key.
const unresolvedTranslations = vi.hoisted(() => ({ value: false }));
const taggedTranslations = vi.hoisted(() => ({ value: false }));

vi.mock('../contexts/I18nContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../contexts/I18nContext')>();
  return {
    ...actual,
    useI18n: () => {
      const real = actual.useI18n();
      if (unresolvedTranslations.value) return { ...real, t: (key: string) => key };
      if (taggedTranslations.value) return { ...real, t: (key: string) => `<${key}>` };
      return real;
    },
  };
});

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <MemoryRouter>
    <I18nProvider>{children}</I18nProvider>
  </MemoryRouter>
);

describe('useToolsTranslations', () => {
  afterEach(() => {
    unresolvedTranslations.value = false;
    taggedTranslations.value = false;
  });

  it('returns toolSections with correct count', () => {
    const { result } = renderHook(() => useToolsTranslations(), { wrapper });
    expect(result.current.toolSections).toHaveLength(TOOL_SECTIONS.length);
  });

  it('overlays the tool description and every config-option description', () => {
    taggedTranslations.value = true;
    const { result } = renderHook(() => useToolsTranslations(), { wrapper });

    for (const section of result.current.toolSections) {
      expect(section.description, section.id).toBe(`<tools.docs.${section.id}.description>`);
      for (const option of section.configOptions) {
        const key = option.option.replace(/\./g, '_');
        expect(option.description, `${section.id}.${option.option}`).toBe(
          `<tools.docs.${section.id}.options.${key}.description>`,
        );
      }
    }
  });

  it('falls back to the English description when a key is missing', () => {
    unresolvedTranslations.value = true;
    const { result } = renderHook(() => useToolsTranslations(), { wrapper });

    expect(result.current.toolSections[0].description).toBe(TOOL_SECTIONS[0].description);
    expect(result.current.toolSections[0].configOptions[0].description).toBe(
      TOOL_SECTIONS[0].configOptions[0].description,
    );
  });

  it('returns sidebarSections with two groups', () => {
    const { result } = renderHook(() => useToolsTranslations(), { wrapper });
    expect(result.current.sidebarSections).toHaveLength(2);
  });

  it('block tools sidebar section has correct number of links', () => {
    const { result } = renderHook(() => useToolsTranslations(), { wrapper });
    const blockSection = result.current.sidebarSections[0];
    const expectedCount = TOOL_SECTIONS.filter((s) => s.type === 'block').length;
    expect(blockSection.links).toHaveLength(expectedCount);
  });

  it('inline tools sidebar section has correct number of links', () => {
    const { result } = renderHook(() => useToolsTranslations(), { wrapper });
    const inlineSection = result.current.sidebarSections[1];
    const expectedCount = TOOL_SECTIONS.filter((s) => s.type === 'inline').length;
    expect(inlineSection.links).toHaveLength(expectedCount);
  });

  it('returns a non-empty filterLabel', () => {
    const { result } = renderHook(() => useToolsTranslations(), { wrapper });
    expect(result.current.filterLabel.length).toBeGreaterThan(0);
  });

  it('falls back to the hardcoded label when a link has no translation', () => {
    unresolvedTranslations.value = true;

    const { result } = renderHook(() => useToolsTranslations(), { wrapper });
    const labels = result.current.sidebarSections.flatMap((section) =>
      section.links.map((link) => link.label)
    );
    const expected = TOOLS_SIDEBAR_SECTIONS.flatMap((section) =>
      section.links.map((link) => link.label)
    );

    expect(labels).toEqual(expected);
  });

  it('every section has a non-empty title', () => {
    const { result } = renderHook(() => useToolsTranslations(), { wrapper });
    for (const section of result.current.toolSections) {
      expect(section.title.length).toBeGreaterThan(0);
    }
  });
});
