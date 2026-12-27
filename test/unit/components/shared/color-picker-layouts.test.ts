import { fireEvent, getAllByRole, queryAllByAttribute, queryByAttribute } from '@testing-library/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createColorPicker } from '../../../../src/components/shared/color-picker';
import type { ColorPickerOptions } from '../../../../src/components/shared/color-picker';
import { COLOR_PRESETS } from '../../../../src/components/shared/color-presets';
import { buildBlockColorTunes } from '../../../../src/components/shared/block-color';
import { MarkerInlineTool } from '../../../../src/components/inline-tools/inline-tool-marker';
import * as browser from '../../../../src/components/utils/browser';
import type { I18n } from '../../../../types/api';
import '../../helpers/editor-color-picker';

const translations: Record<string, string> = {
  'tools.colorPicker.defaultSwatchLabel': '{default} {mode}',
  'tools.colorPicker.colorSwatchLabel': '{color} {mode}',
  'tools.colorPicker.recentlyUsed': 'Recently used',
  'tools.colorPicker.backgroundColor': 'Background color',
  'tools.marker.default': 'Default',
  'tools.marker.textColor': 'Text color',
  'tools.marker.background': 'Background',
  ...Object.fromEntries(COLOR_PRESETS.map(({ name }) => [`tools.colorPicker.color.${name}`, name[0].toUpperCase() + name.slice(1)])),
};

const i18n: I18n = {
  t: (key: string) => translations[key] ?? key,
  has: () => false,
  getEnglishTranslation: () => '',
  getLocale: () => 'en',
};

const mountPicker = (options: Partial<ColorPickerOptions> = {}) => {
  const picker = createColorPicker({
    i18n,
    testIdPrefix: 'list',
    modes: [
      { key: 'color', labelKey: 'tools.marker.textColor', presetField: 'text' },
      { key: 'background-color', labelKey: 'tools.marker.background', presetField: 'bg' },
    ],
    onColorSelect: vi.fn(),
    ...options,
  });

  document.body.appendChild(picker.element);

  return picker;
};

const byTestId = (root: HTMLElement, id: string): HTMLElement => {
  const found = queryByAttribute('data-blok-testid', root, id);

  if (!(found instanceof HTMLElement)) {
    throw new Error(`No element with test id ${id}`);
  }

  return found;
};

const RECENTS = ['blue', 'yellow', 'orange', 'pink', 'green', 'red'].map((name) => ({ name, field: name === 'pink' ? 'bg' : 'text' }));

const ids = (root: HTMLElement): string[] =>
  getAllByRole(root, 'button').map((button) => (button.getAttribute('data-blok-testid') ?? '').replace('list-swatch-', ''));

const press = (key: string): string => {
  if (document.activeElement === null) {
    throw new Error('Nothing is focused');
  }
  fireEvent.keyDown(document.activeElement, { key });

  return (document.activeElement?.getAttribute('data-blok-testid') ?? '').replace('list-swatch-', '');
};

const columnsOf = (root: HTMLElement): boolean => root.classList.contains('grid-cols-2');

describe('color picker shapes', () => {
  it.each(['columns', 'list', 'swatches'] as const)('%s: the default background tile has no fill, so it is not taken for gray', (layout) => {
    const { element } = mountPicker({ layout });
    const fill = (name: string): string => byTestId(byTestId(element, `list-swatch-background-color-${name}`), 'list-tile').style.backgroundColor;

    expect(fill('default')).toBe('var(--blok-popover-fill)');
    expect(fill('gray')).not.toBe(fill('default'));
    document.body.replaceChildren();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('blok-recent-colors', JSON.stringify(RECENTS));
    document.documentElement.setAttribute('data-blok-theme', 'light');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
    document.documentElement.removeAttribute('data-blok-theme');
    localStorage.clear();
  });

  describe('list', () => {
    it('is one column: the last used, then ten text colors, then ten backgrounds', () => {
      const { element } = mountPicker({ layout: 'list' });
      const names = ['default', ...COLOR_PRESETS.map(({ name }) => name)];

      expect(columnsOf(element)).toBe(false);
      expect(ids(element)).toEqual([
        'recent-text-blue',
        ...names.map((name) => `color-${name}`),
        ...names.map((name) => `background-color-${name}`),
      ]);
    });

    it('names a last used row with its axis, since the group can hold both', () => {
      localStorage.setItem('blok-recent-colors', JSON.stringify([{ name: 'pink', field: 'bg' }]));
      const { element } = mountPicker({ layout: 'list' });
      const row = byTestId(element, 'list-swatch-recent-bg-pink');

      expect(byTestId(row, 'list-name')).toHaveTextContent('Pink background');
      expect(queryByAttribute('data-blok-testid', row, 'list-check')).toBeNull();
    });

    it('walks every row with up and down', () => {
      const { element } = mountPicker({ layout: 'list' });

      byTestId(element, 'list-swatch-recent-text-blue').focus();
      expect(press('ArrowDown')).toBe('color-default');
      expect(press('ArrowUp')).toBe('recent-text-blue');
      byTestId(element, 'list-swatch-color-red').focus();
      expect(press('ArrowDown')).toBe('background-color-default');
      expect(press('ArrowRight')).toBe('background-color-default');
    });

    it('lets the list scroll to the row the keyboard reaches', () => {
      const { element } = mountPicker({ layout: 'list' });
      const next = byTestId(element, 'list-swatch-color-gray');
      const focus = vi.spyOn(next, 'focus');

      byTestId(element, 'list-swatch-color-default').focus();
      press('ArrowDown');
      expect(focus).toHaveBeenCalledWith({ preventScroll: false });
    });
  });

  describe('swatches', () => {
    it('shows five last used, then both groups in rows of five, with no names on screen', () => {
      const { element } = mountPicker({ layout: 'swatches' });

      expect(ids(element)).toHaveLength(25);
      expect(ids(element).slice(0, 6)).toEqual(['recent-text-blue', 'recent-text-yellow', 'recent-text-orange', 'recent-bg-pink', 'recent-text-green', 'color-default']);
      expect(queryAllByAttribute('data-blok-testid', element, 'list-name')).toEqual([]);
    });

    it('keeps the name and the picked state for screen readers', () => {
      const { element, setActiveColor } = mountPicker({ layout: 'swatches' });
      const red = byTestId(element, 'list-swatch-color-red');

      setActiveColor(COLOR_PRESETS.find(({ name }) => name === 'red')?.text ?? null, 'color');
      expect(red).toHaveAccessibleName('Red text color');
      expect(red).toHaveAttribute('aria-pressed', 'true');
      expect(byTestId(element, 'list-swatch-color-default')).toHaveAttribute('aria-pressed', 'false');
    });

    it('moves along a row and between rows, across the groups', () => {
      const { element } = mountPicker({ layout: 'swatches' });

      byTestId(element, 'list-swatch-recent-text-yellow').focus();
      expect(press('ArrowDown')).toBe('color-gray');
      expect(press('ArrowDown')).toBe(`color-${COLOR_PRESETS[5].name}`);
      expect(press('ArrowDown')).toBe('background-color-gray');
      expect(press('ArrowRight')).toBe(`background-color-${COLOR_PRESETS[1].name}`);
      expect(press('ArrowLeft')).toBe('background-color-gray');
      expect(press('ArrowUp')).toBe(`color-${COLOR_PRESETS[5].name}`);
    });

    it('lands on the last recent when the row above is shorter', () => {
      localStorage.setItem('blok-recent-colors', JSON.stringify(RECENTS.slice(0, 2)));
      const { element } = mountPicker({ layout: 'swatches' });

      byTestId(element, `list-swatch-color-${COLOR_PRESETS[3].name}`).focus();
      expect(press('ArrowUp')).toBe('recent-text-yellow');
    });
  });

  it('is a list on the sheet of a phone, and keeps the columns of a table cell menu', () => {
    vi.spyOn(browser, 'isMobileScreen').mockReturnValue(true);
    const fromToolbar = mountPicker({ layout: 'swatches' }).element;

    expect(mountPicker({ layout: 'list' }).element.getAttribute('data-blok-color-picker')).toBe('list');
    expect(columnsOf(mountPicker({}).element)).toBe(true);
    expect(fromToolbar.getAttribute('data-blok-color-picker')).toBe('list');
    expect(ids(fromToolbar)).toEqual(ids(mountPicker({ layout: 'list' }).element));
    expect(ids(fromToolbar)).toHaveLength(21);
  });

  it('gives the block menu the list and the toolbar the swatches', () => {
    const elementOf = (config: unknown): HTMLElement => {
      const [entry] = [config].flat();
      const found = (entry as { children: { items: Array<{ element: HTMLElement }> } }).children.items[0].element;

      document.body.appendChild(found);

      return found;
    };
    const block = elementOf(buildBlockColorTunes({ data: {}, i18n, onPick: vi.fn() }));
    const toolbar = elementOf(new MarkerInlineTool({ api: { i18n, inlineToolbar: {} } } as unknown as ConstructorParameters<typeof MarkerInlineTool>[0]).render());

    expect(block).toHaveAttribute('data-blok-color-picker', 'list');
    expect(toolbar).toHaveAttribute('data-blok-color-picker', 'swatches');
  });
});
