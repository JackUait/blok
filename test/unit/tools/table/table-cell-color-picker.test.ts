import { describe, it, expect, vi } from 'vitest';
import type { I18n } from '../../../../types/api';
import { createCellColorPicker } from '../../../../src/tools/table/table-cell-color-picker';
import { COLOR_PRESETS } from '../../../../src/components/shared/color-presets';

describe('createCellColorPicker', () => {
  const mockI18n: I18n = {
    t: (key: string) => key,
    has: () => false,
    getEnglishTranslation: () => '',
    getLocale: () => 'en',
  };

  /**
   * The check span is the row's last child: tile, name, check.
   */
  const checkOf = (row: HTMLElement | null): HTMLElement | null => {
    const check = row?.lastElementChild;

    return check instanceof HTMLElement ? check : null;
  };

  it('renders two sections for Text and Background', () => {
    const { element } = createCellColorPicker({
      i18n: mockI18n,
      onColorSelect: vi.fn(),
    });

    const textSection = element.querySelector('[data-blok-testid="cell-color-section-textColor"]');
    const bgSection = element.querySelector('[data-blok-testid="cell-color-section-backgroundColor"]');

    expect(textSection).not.toBeNull();
    expect(bgSection).not.toBeNull();
  });

  it('shows the text and background sections at once, with no tabs', () => {
    const { element } = createCellColorPicker({
      i18n: mockI18n,
      onColorSelect: vi.fn(),
    });

    const textSection = element.querySelector<HTMLElement>('[data-blok-testid="cell-color-section-textColor"]');
    const bgSection = element.querySelector<HTMLElement>('[data-blok-testid="cell-color-section-backgroundColor"]');

    expect(element.querySelectorAll('[role="tab"]')).toHaveLength(0);
    expect(textSection?.hidden).toBe(false);
    expect(bgSection?.hidden).toBe(false);
  });

  it('renders all color swatches in each section including the default swatch', () => {
    const { element } = createCellColorPicker({
      i18n: mockI18n,
      onColorSelect: vi.fn(),
    });

    const textSwatches = element.querySelectorAll('[data-blok-testid^="cell-color-swatch-textColor-"]');
    const bgSwatches = element.querySelectorAll('[data-blok-testid^="cell-color-swatch-backgroundColor-"]');

    // 1 default swatch + one per preset per section
    expect(textSwatches).toHaveLength(COLOR_PRESETS.length + 1);
    expect(bgSwatches).toHaveLength(COLOR_PRESETS.length + 1);
  });

  it('clicking swatch in background section calls onColorSelect with bg color and backgroundColor mode', () => {
    const onColorSelect = vi.fn();
    const { element } = createCellColorPicker({ i18n: mockI18n, onColorSelect });

    const firstSwatch = element.querySelector<HTMLElement>(
      `[data-blok-testid="cell-color-swatch-backgroundColor-${COLOR_PRESETS[0].name}"]`
    );

    firstSwatch?.click();

    expect(onColorSelect).toHaveBeenCalledWith(COLOR_PRESETS[0].bg, 'backgroundColor');
  });

  it('clicking swatch in text section calls onColorSelect with text color and textColor mode', () => {
    const onColorSelect = vi.fn();
    const { element } = createCellColorPicker({ i18n: mockI18n, onColorSelect });

    const firstSwatch = element.querySelector<HTMLElement>(
      `[data-blok-testid="cell-color-swatch-textColor-${COLOR_PRESETS[0].name}"]`
    );

    firstSwatch?.click();

    expect(onColorSelect).toHaveBeenCalledWith(COLOR_PRESETS[0].text, 'textColor');
  });

  it('default swatch in background section calls onColorSelect with null and backgroundColor mode', () => {
    const onColorSelect = vi.fn();
    const { element } = createCellColorPicker({ i18n: mockI18n, onColorSelect });

    const defaultSwatch = element.querySelector<HTMLElement>('[data-blok-testid="cell-color-swatch-backgroundColor-default"]');

    defaultSwatch?.click();

    expect(onColorSelect).toHaveBeenCalledWith(null, 'backgroundColor');
  });

  it('default swatch in text section calls onColorSelect with null and textColor mode', () => {
    const onColorSelect = vi.fn();
    const { element } = createCellColorPicker({ i18n: mockI18n, onColorSelect });

    const defaultSwatch = element.querySelector<HTMLElement>('[data-blok-testid="cell-color-swatch-textColor-default"]');

    defaultSwatch?.click();

    expect(onColorSelect).toHaveBeenCalledWith(null, 'textColor');
  });

  it('renders a default swatch in each section', () => {
    const { element } = createCellColorPicker({
      i18n: mockI18n,
      onColorSelect: vi.fn(),
    });

    expect(element.querySelector('[data-blok-testid="cell-color-swatch-textColor-default"]')).toBeTruthy();
    expect(element.querySelector('[data-blok-testid="cell-color-swatch-backgroundColor-default"]')).toBeTruthy();
  });

  it('does not render a separate default button', () => {
    const { element } = createCellColorPicker({
      i18n: mockI18n,
      onColorSelect: vi.fn(),
    });

    const defaultBtn = element.querySelector('[data-blok-testid="cell-color-default-btn"]');

    expect(defaultBtn).toBeNull();
  });

  it('text-color tiles display "A" text, background-color tiles do not', () => {
    const { element } = createCellColorPicker({
      i18n: mockI18n,
      onColorSelect: vi.fn(),
    });

    const textSwatches = Array.from(element.querySelectorAll('[data-blok-testid^="cell-color-swatch-textColor-"]'));
    const bgSwatches = Array.from(element.querySelectorAll('[data-blok-testid^="cell-color-swatch-backgroundColor-"]'));

    expect(textSwatches).toHaveLength(COLOR_PRESETS.length + 1);
    expect(bgSwatches).toHaveLength(COLOR_PRESETS.length + 1);

    for (const swatch of textSwatches) {
      expect(swatch.firstElementChild?.classList.contains("before:content-['A']")).toBe(true);
    }

    for (const swatch of bgSwatches) {
      expect(swatch.firstElementChild?.textContent).toBe('');
    }
  });

  it('marks the cell\'s current background color as active and un-marks Default', () => {
    const active = COLOR_PRESETS[1].bg;
    const { element } = createCellColorPicker({
      i18n: mockI18n,
      onColorSelect: vi.fn(),
      currentColors: { textColor: null, backgroundColor: active },
    });

    const activeSwatch = element.querySelector<HTMLElement>(
      `[data-blok-testid="cell-color-swatch-backgroundColor-${COLOR_PRESETS[1].name}"]`
    );
    const defaultSwatch = element.querySelector<HTMLElement>(
      '[data-blok-testid="cell-color-swatch-backgroundColor-default"]'
    );

    expect(activeSwatch?.getAttribute('aria-pressed')).toBe('true');
    expect(checkOf(activeSwatch)?.hidden).toBe(false);
    expect(defaultSwatch?.getAttribute('aria-pressed')).toBe('false');
    expect(checkOf(defaultSwatch)?.hidden).toBe(true);
  });

  it('marks the cell\'s current text color as active in the text section', () => {
    const active = COLOR_PRESETS[2].text;
    const { element } = createCellColorPicker({
      i18n: mockI18n,
      onColorSelect: vi.fn(),
      currentColors: { textColor: active, backgroundColor: null },
    });

    const activeSwatch = element.querySelector<HTMLElement>(
      `[data-blok-testid="cell-color-swatch-textColor-${COLOR_PRESETS[2].name}"]`
    );

    expect(activeSwatch?.getAttribute('aria-pressed')).toBe('true');
    expect(checkOf(activeSwatch)?.hidden).toBe(false);
  });

  it('marks Default as active when the cell has no color set', () => {
    const { element } = createCellColorPicker({
      i18n: mockI18n,
      onColorSelect: vi.fn(),
      currentColors: { textColor: null, backgroundColor: null },
    });

    const bgDefault = element.querySelector<HTMLElement>(
      '[data-blok-testid="cell-color-swatch-backgroundColor-default"]'
    );

    expect(bgDefault?.getAttribute('aria-pressed')).toBe('true');
    expect(checkOf(bgDefault)?.hidden).toBe(false);
  });

  it('tiles in background section show background color', () => {
    const { element } = createCellColorPicker({
      i18n: mockI18n,
      onColorSelect: vi.fn(),
    });

    const firstSwatch = element.querySelector<HTMLElement>(
      `[data-blok-testid="cell-color-swatch-backgroundColor-${COLOR_PRESETS[0].name}"]`
    );

    // toHaveStyle reads computed style, which is empty on a detached element.
    document.body.appendChild(element);
    expect(firstSwatch?.firstElementChild).toHaveStyle({ backgroundColor: COLOR_PRESETS[0].bg });
    element.remove();
  });
});
