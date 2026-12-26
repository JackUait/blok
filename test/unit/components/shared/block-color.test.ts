import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import {
  applyBlockColor,
  buildBlockColorTunes,
  getBlockColorToolboxEntries,
  BLOCK_COLOR_SANITIZE,
} from '../../../../src/components/shared/block-color';
import { lastUsedColor, resetLastUsedColor } from '../../../../src/components/shared/last-used-color';
import '../../helpers/editor-color-picker';

/**
 * Russian-style dictionary: templates reorder to "{mode}: {color}" so the tests
 * prove word order and color names come from the locale, not from code.
 */
const RU_DICT: Record<string, string> = {
  'tools.marker.textColor': 'Цвет текста',
  'tools.marker.background': 'Фон',
  'tools.marker.default': 'По умолчанию',
  'tools.colorPicker.defaultSwatchLabel': '{mode}: {default}',
  'tools.colorPicker.colorSwatchLabel': '{mode}: {color}',
  'tools.colorPicker.color.red': 'Красный',
  'tools.colorPicker.color.orange': 'Оранжевый',
};

const EN_DICT: Record<string, string> = {
  'tools.marker.textColor': 'Text color',
  'tools.marker.background': 'Background',
  'tools.marker.default': 'Default',
  'tools.colorPicker.defaultSwatchLabel': '{default} {mode}',
  'tools.colorPicker.colorSwatchLabel': '{color} {mode}',
  'tools.colorPicker.color.red': 'Red',
  'tools.colorPicker.color.orange': 'Orange',
};

const toolboxI18n = {
  t: (key: string): string => RU_DICT[key] ?? key,
  has: (key: string): boolean => key in RU_DICT,
  getEnglishTranslation: (key: string): string => EN_DICT[key] ?? '',
  getLocale: (): string => 'ru',
};

describe('block-color foundation', () => {
  describe('applyBlockColor', () => {
    it('sets text and background color via the shared CSS vars', () => {
      const el = document.createElement('div');

      applyBlockColor(el, { textColor: 'red', backgroundColor: 'blue' });

      expect(el.style.color).toBe('var(--blok-red-text-soft)');
      expect(el.style.backgroundColor).toBe('var(--blok-blue-fill-soft)');
    });

    it('fills a block with Notion\'s block fill tokens, measured live (USER 2026-12-15)', () => {
      const notion: Record<string, [string, string]> = {
        gray: ['#f0efed', '#383836'],
        brown: ['#f5ede9', '#45362d'],
        orange: ['#fbebde', '#53361f'],
        yellow: ['#f9f3dc', '#504425'],
        green: ['#e8f1ec', '#263d30'],
        blue: ['#e5f2fc', '#233850'],
        purple: ['#f3ebf9', '#3c2d47'],
        pink: ['#fae9f1', '#4e2b3c'],
        red: ['#fce9e7', '#502c29'],
      };
      const sheet = readFileSync(resolve(__dirname, '../../../../src/styles/notion-colors.css'), 'utf8');

      Object.entries(notion).forEach(([name, [light, dark]]) => {
        const el = document.createElement('div');

        applyBlockColor(el, { backgroundColor: name });

        const values = [...sheet.matchAll(new RegExp(`--blok-${name}-fill-soft:\\s*([^;]+);`, 'g'))].map((match) => match[1]);

        expect(el.style.backgroundColor).toBe(`var(--blok-${name}-fill-soft)`);
        expect(values[0]).toBe(light);
        expect(values).toContain(dark);
      });
    });

    it('clears styles when the field is absent (idempotent)', () => {
      const el = document.createElement('div');

      applyBlockColor(el, { textColor: 'green' });
      applyBlockColor(el, {});

      expect(el.style.color).toBe('');
      expect(el.style.backgroundColor).toBe('');
    });

    it('marks a background fill so the stylesheet shapes it around the text line', () => {
      const el = document.createElement('div');

      applyBlockColor(el, { backgroundColor: 'blue' });

      expect(el.getAttribute('data-blok-block-fill')).toBe('block');
      expect(el.style.borderRadius).toBe('');
      expect(el.style.boxShadow).toBe('');
    });

    it('marks an element that is its text line with the line shape', () => {
      const el = document.createElement('div');

      applyBlockColor(el, { backgroundColor: 'blue' }, { shape: 'line' });

      expect(el.getAttribute('data-blok-block-fill')).toBe('line');
    });

    it('paints the fill on another element when asked, and the text color on its own', () => {
      const el = document.createElement('div');
      const row = document.createElement('div');

      applyBlockColor(el, { textColor: 'red', backgroundColor: 'blue' }, { shape: 'line', fill: row });

      expect(el.style.color).toBe('var(--blok-red-text-soft)');
      expect(el.style.backgroundColor).toBe('');
      expect(el.hasAttribute('data-blok-block-fill')).toBe(false);
      expect(row.style.backgroundColor).toBe('var(--blok-blue-fill-soft)');
      expect(row.getAttribute('data-blok-block-fill')).toBe('line');
    });

    it('takes the fill shape away with the background', () => {
      const el = document.createElement('div');

      applyBlockColor(el, { backgroundColor: 'blue' });
      applyBlockColor(el, { textColor: 'red' });

      expect(el.hasAttribute('data-blok-block-fill')).toBe(false);
      expect(el.style.backgroundColor).toBe('');
    });

    it('ignores a color name that is not a plain word, so saved data cannot write CSS', () => {
      const el = document.createElement('div');

      applyBlockColor(el, {
        textColor: 'x); background: red',
        backgroundColor: 'x), 0 0 0 9999px red, var(--y',
      });

      expect(el.getAttribute('style') ?? '').toBe('');
    });

    it('leaves the shape alone for a block that draws its own fill', () => {
      const el = document.createElement('div');

      applyBlockColor(el, { backgroundColor: 'blue' }, { shape: 'own' });

      expect(el.style.backgroundColor).toBe('var(--blok-blue-fill-soft)');
      expect(el.hasAttribute('data-blok-block-fill')).toBe(false);
    });
  });

  describe('BLOCK_COLOR_SANITIZE', () => {
    it('declares the color data fields so they are preserved', () => {
      expect(BLOCK_COLOR_SANITIZE).toMatchObject({ textColor: false, backgroundColor: false });
    });
  });

  describe('buildBlockColorTunes', () => {
    const i18n = { t: (key: string) => key, has: () => true } as never;

    const pickerElement = (tunes: unknown): HTMLElement => {
      const [tune] = tunes as Array<{
        children: { items: Array<{ element: HTMLElement }> };
      }>;

      return tune.children.items[0].element;
    };

    it('returns a single Color entry hosting the shared two-section picker', () => {
      const tunes = buildBlockColorTunes({ data: {}, i18n, onPick: vi.fn() }) as Array<{
        name: string;
        title: string;
        children: { items: Array<{ type: string; element: HTMLElement }> };
      }>;

      expect(tunes).toHaveLength(1);
      expect(tunes[0].name).toBe('block-color');
      // mock i18n echoes the key; reuses the marker's "Color" label
      expect(tunes[0].title).toBe('toolNames.marker');

      const picker = pickerElement(tunes);

      expect(picker.querySelector('[data-blok-testid="block-color-section-textColor"]')).not.toBeNull();
      expect(picker.querySelector('[data-blok-testid="block-color-section-backgroundColor"]')).not.toBeNull();
    });

    it('marks the active row from data and the Default when unset', () => {
      const tunes = buildBlockColorTunes({ data: { textColor: 'purple' }, i18n, onPick: vi.fn() });
      const picker = pickerElement(tunes);

      const purple = picker.querySelector('[data-blok-testid="block-color-swatch-textColor-purple"]');
      const textDefault = picker.querySelector('[data-blok-testid="block-color-swatch-textColor-default"]');
      const bgDefault = picker.querySelector('[data-blok-testid="block-color-swatch-backgroundColor-default"]');

      expect(purple?.getAttribute('aria-pressed')).toBe('true');
      expect(purple?.lastElementChild).not.toHaveAttribute('hidden');
      expect(textDefault?.getAttribute('aria-pressed')).toBe('false');
      expect(textDefault?.lastElementChild).toHaveAttribute('hidden');
      // background unset → its Default is active
      expect(bgDefault?.getAttribute('aria-pressed')).toBe('true');
      expect(bgDefault?.lastElementChild).not.toHaveAttribute('hidden');
    });

    it('shows each background swatch in the fill the block will get', () => {
      const picker = pickerElement(buildBlockColorTunes({ data: {}, i18n, onPick: vi.fn() }));
      const tile = picker.querySelector('[data-blok-testid="block-color-swatch-backgroundColor-blue"] [data-blok-testid="block-color-tile"]');

      expect((tile as HTMLElement | null)?.style.backgroundColor).toBe('var(--blok-blue-fill-soft)');
    });

    it('calls onPick with the field + preset name, and undefined for Default', () => {
      const onPick = vi.fn();
      const picker = pickerElement(buildBlockColorTunes({ data: {}, i18n, onPick }));

      (picker.querySelector('[data-blok-testid="block-color-swatch-backgroundColor-red"]') as HTMLElement).click();
      expect(onPick).toHaveBeenCalledWith('backgroundColor', 'red');

      (picker.querySelector('[data-blok-testid="block-color-swatch-backgroundColor-default"]') as HTMLElement).click();
      expect(onPick).toHaveBeenCalledWith('backgroundColor', undefined);
    });

    it('makes a picked colour the one Cmd+Shift+H applies next; Default leaves it', () => {
      resetLastUsedColor();
      const picker = pickerElement(buildBlockColorTunes({ data: {}, i18n, onPick: vi.fn() }));

      (picker.querySelector('[data-blok-testid="block-color-swatch-textColor-red"]') as HTMLElement).click();
      expect(lastUsedColor()).toEqual({ field: 'textColor', name: 'red' });

      (picker.querySelector('[data-blok-testid="block-color-swatch-textColor-default"]') as HTMLElement).click();
      expect(lastUsedColor()).toEqual({ field: 'textColor', name: 'red' });
      resetLastUsedColor();
    });
  });

  describe('getBlockColorToolboxEntries', () => {
    it('rounds the 18px swatch icon as a small control', () => {
      const [entry] = getBlockColorToolboxEntries(toolboxI18n);

      expect(entry.icon).toContain('border-radius:var(--blok-radius-control-sm);');
      expect(entry.icon).not.toMatch(/border-radius:\d/);
    });

    it('returns a flat text + background command per preset, plus two Default resets', () => {
      const entries = getBlockColorToolboxEntries(toolboxI18n);

      // 9 presets × 2 axes + 2 default resets
      expect(entries).toHaveLength(20);

      const names = entries.map((e) => e.name);

      expect(new Set(names).size).toBe(names.length); // names are unique
    });

    it('composes titles from the locale swatch-label template (translated color, locale word order)', () => {
      const entries = getBlockColorToolboxEntries(toolboxI18n);

      const redText = entries.find((e) => e.field === 'textColor' && e.value === 'red');
      const redBg = entries.find((e) => e.field === 'backgroundColor' && e.value === 'red');

      expect(redText?.title).toBe('Цвет текста: Красный');
      expect(redBg?.title).toBe('Фон: Красный');
    });

    it('exposes an English title alongside the localized one for multilingual search', () => {
      const entries = getBlockColorToolboxEntries(toolboxI18n);

      const redText = entries.find((e) => e.field === 'textColor' && e.value === 'red');
      const redBg = entries.find((e) => e.field === 'backgroundColor' && e.value === 'red');

      expect(redText?.englishTitle).toBe('Red text color');
      expect(redBg?.englishTitle).toBe('Red background');
    });

    it('emits Default reset entries composed from the locale default-swatch template', () => {
      const entries = getBlockColorToolboxEntries(toolboxI18n);

      const defaults = entries.filter((e) => e.value === undefined);

      expect(defaults).toHaveLength(2);
      expect(defaults.map((e) => e.field).sort()).toEqual(['backgroundColor', 'textColor']);

      const textDefault = defaults.find((e) => e.field === 'textColor');

      expect(textDefault?.title).toBe('Цвет текста: По умолчанию');
      expect(textDefault?.englishTitle).toBe('Default text color');
    });

    it('carries a swatch icon and color-related search terms for filtering', () => {
      const entries = getBlockColorToolboxEntries(toolboxI18n);

      const orangeText = entries.find((e) => e.field === 'textColor' && e.value === 'orange');

      expect(orangeText?.icon).toContain('<span');
      expect(orangeText?.searchTerms).toEqual(expect.arrayContaining(['color', 'text', 'orange']));
    });
  });
});
