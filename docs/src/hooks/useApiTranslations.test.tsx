import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { I18nProvider } from '../contexts/I18nContext';
import { useApiTranslations } from './useApiTranslations';

const wrapper = ({ children }: { children: ReactNode }) => (
  <I18nProvider>{children}</I18nProvider>
);

describe('useApiTranslations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('should return translated API sections in English by default', () => {
    const { result } = renderHook(() => useApiTranslations(), { wrapper });
    
    const quickStart = result.current.apiSections.find(s => s.id === 'quick-start');
    expect(quickStart?.title).toBe('Quick Start');
    expect(quickStart?.description).toBe('Get up and running with Blok in a few steps.');
  });

  it('should return translated sidebar sections', () => {
    const { result } = renderHook(() => useApiTranslations(), { wrapper });
    
    expect(result.current.sidebarSections[0].title).toBe('Getting started');
    expect(result.current.sidebarSections[0].links[0].label).toBe('Quick Start');
  });

  it('should return translated filter label', () => {
    const { result } = renderHook(() => useApiTranslations(), { wrapper });
    
    expect(result.current.filterLabel).toBe('Filter API sections');
  });

  it('should return all expected sidebar section categories', () => {
    const { result } = renderHook(() => useApiTranslations(), { wrapper });

    // Quick Start, Tutorial, Concepts, and the custom-block-tool how-to are
    // each one-page sections, so they collapse under a single "Getting
    // started" group rather than each getting their own (mostly empty)
    // sidebar group.
    const sectionTitles = result.current.sidebarSections.map(s => s.title);
    expect(sectionTitles).toEqual([
      'Getting started', 'Core', 'Editing', 'Interface', 'Extending & system', 'Data types',
      'Framework adapters', 'Block Tools', 'Inline Tools', 'Storage & server',
    ]);
  });

  it('should return the correct number of API sections', () => {
    const { result } = renderHook(() => useApiTranslations(), { wrapper });
    
    // Should have sections for all the main APIs
    expect(result.current.apiSections.length).toBeGreaterThan(0);
    
    // Check specific sections exist
    const sectionIds = result.current.apiSections.map(s => s.id);
    expect(sectionIds).toContain('quick-start');
    expect(sectionIds).toContain('tutorial');
    expect(sectionIds).toContain('concepts');
    expect(sectionIds).toContain('custom-block-tool');
    expect(sectionIds).toContain('core');
    expect(sectionIds).toContain('blocks-api');
  });

  it('should attach a translated "when to use" note to methods', () => {
    const { result: enResult } = renderHook(() => useApiTranslations(), { wrapper });
    const enSave = enResult.current.apiSections
      .find((s) => s.id === 'core')
      ?.methods?.find((m) => m.name === 'save()');
    expect(enSave?.note).toBeDefined();
    expect((enSave?.note ?? '').length).toBeGreaterThan(0);
  });

  it('should keep English method descriptions unchanged in English locale', () => {
    const { result } = renderHook(() => useApiTranslations(), { wrapper });
    const coreSection = result.current.apiSections.find(s => s.id === 'core');

    const saveMethod = coreSection?.methods?.find(m => m.name === 'save()');
    expect(saveMethod?.description).toBe('Extracts the current editor content as structured JSON data. This is the main method for saving editor content.\n\nRich text fields, such as `paragraph.text`, hold segments: arrays of `{ text, marks? }` runs. A document saved by an older version can hold HTML strings until it is saved again. `migrateToRichText` converts it.');
  });

  it('should keep English table descriptions unchanged in English locale', () => {
    const { result } = renderHook(() => useApiTranslations(), { wrapper });
    const configSection = result.current.apiSections.find(s => s.id === 'config');

    const holderRow = configSection?.table?.find(r => r.option === 'holder');
    expect(holderRow?.description).toBe('Container element ID or reference');
  });

  it('should keep English method param descriptions unchanged in English locale', () => {
    const { result } = renderHook(() => useApiTranslations(), { wrapper });
    const blocksApiSection = result.current.apiSections.find(s => s.id === 'blocks-api');
    const insertMethod = blocksApiSection?.methods?.find(m => m.name.startsWith('blocks.insert('));

    const typeParam = insertMethod?.params?.find(p => p.name === 'type');
    expect(typeParam?.description).toBe('Tool name to instantiate.');
    expect(typeParam?.type).toBe('string');
    expect(typeParam?.required).toBe(false);
  });

  it('should keep English method error condition/resolution unchanged in English locale', () => {
    const { result } = renderHook(() => useApiTranslations(), { wrapper });
    const blocksApiSection = result.current.apiSections.find(s => s.id === 'blocks-api');
    const convertMethod = blocksApiSection?.methods?.find(m => m.name.startsWith('blocks.convert('));

    const notFoundError = convertMethod?.errors?.[0];
    expect(notFoundError?.condition).toBe('No block exists with the given `id`.');
    expect(notFoundError?.resolution).toBe("Confirm the id with `blocks.getById()` before calling `convert()`.");
    expect(notFoundError?.message).toBe('Block with id "<id>" not found');
  });

  it('should expose deprecation fields', () => {
    const { result } = renderHook(() => useApiTranslations(), { wrapper });
    const readOnlySection = result.current.apiSections.find(s => s.id === 'readonly-api');
    const toggleMethod = readOnlySection?.methods?.find(m => m.name.startsWith('readOnly.toggle('));

    // Marked deprecated but with no version — the source @deprecated tag carries
    // none, and 0.6.0 was never a real release.
    expect(toggleMethod?.deprecated).toBe(true);
    expect(toggleMethod?.deprecatedSince).toBeUndefined();
    expect(toggleMethod?.replacedBy).toBe('readOnly.set');
  });
});

describe('useApiTranslations sidebar groups', () => {
  it('produces the API buckets, the two tool groups, then storage and server', () => {
    const { result } = renderHook(() => useApiTranslations(), { wrapper });
    const titles = result.current.sidebarSections.map((s) => s.title);
    expect(titles).toEqual([
      'Getting started', 'Core', 'Editing', 'Interface', 'Extending & system', 'Data types',
      'Framework adapters', 'Block Tools', 'Inline Tools', 'Storage & server',
    ]);
    expect(result.current.sidebarSections[2].links.map((l) => l.id))
      .toEqual(['caret-api', 'selection-api', 'marks-api', 'styles-api', 'history-api']);
  });

  it('lists the presets and server pages in their own group', () => {
    const { result } = renderHook(() => useApiTranslations(), { wrapper });
    const group = result.current.sidebarSections.find((s) => s.title === 'Storage & server');
    expect(group?.links).toEqual([
      { id: 'presets', label: 'Storage presets' },
      { id: 'server', label: 'Server' },
    ]);
  });

  it('lists built-in tools under the tool groups (deduped, routable)', () => {
    const { result } = renderHook(() => useApiTranslations(), { wrapper });
    const blockGroup = result.current.sidebarSections.find((s) => s.title === 'Block Tools');
    const inlineGroup = result.current.sidebarSections.find((s) => s.title === 'Inline Tools');

    // Block tools include core blocks; ids are unique despite tools-data dupes.
    const blockIds = blockGroup?.links.map((l) => l.id) ?? [];
    expect(blockIds).toContain('paragraph');
    expect(blockIds.filter((id) => id === 'video')).toHaveLength(1);
    // Inline tools include formatting marks.
    expect(inlineGroup?.links.map((l) => l.id)).toContain('bold');
  });
});
