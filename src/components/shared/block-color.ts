/**
 * Shared helpers for Notion-style BLOCK-LEVEL color (text + background applied
 * to a whole block, distinct from the inline Marker which colors a selection).
 *
 * The color is stored on the block's `data` as a preset name ('red', 'blue', …)
 * — never raw HTML — and applied to the rendered element via CSS custom
 * properties that already back the inline color palette. Text tools (paragraph,
 * header) call {@link applyBlockColor} on render and expose
 * {@link buildBlockColorTunes} in their block-settings menu.
 */
import type { I18n } from '../../../types/api';
import type { MenuConfig } from '../../../types/tools';
import { PopoverItemType } from '@/types/utils/popover/popover-item-type';
import { DATA_ATTR } from '../constants/data-attributes';
import { IconPaintRoller20 } from '../icons';
import { formatSwatchLabel, getActivePresets } from './color-swatches';
import { lazyColorPicker } from './lazy-color-picker';
import { providedColorPicker } from './provided-color-picker';
import { COLOR_PRESETS, COLOR_PRESETS_DARK, blockFillVar, colorVarName } from './color-presets';
import { rememberColor } from './last-used-color';

export { BLOCK_COLOR_SANITIZE } from '../../shared/block-color-sanitize';

/**
 * Block-level color stored on a tool's data. Values are preset names.
 */
export interface BlockColorData {
  /** Preset name for the block's text color, e.g. 'red'. Absent = inherit. */
  textColor?: string;
  /** Preset name for the block's background color. Absent = none. */
  backgroundColor?: string;
}

/**
 * The name goes into a CSS value. It comes from saved data, so anything that
 * is not a plain word is dropped: it could close the var() and write more CSS.
 */
const safePresetName = (name: string | undefined): string | undefined => {
  return typeof name === 'string' && /^[a-z0-9-]+$/i.test(name) ? name : undefined;
};

/**
 * Options for {@link applyBlockColor}.
 */
export interface ApplyBlockColorOptions {
  /**
   * How the stylesheet shapes the fill around the text line (main.css, "Block fill"):
   * "block" for a text tool padded by --blok-block-padding-*, "line" for an element
   * that is its text line, "own" for a block that shapes its own fill. Default "block".
   */
  shape?: 'block' | 'line' | 'own';
  /** Paint the background here instead of on the element. The text color stays on the element. */
  fill?: HTMLElement;
}

/**
 * Apply (or clear) block-level text/background color on a rendered element.
 * Idempotent: passing data without a field removes that inline style.
 * @param element - the block's content element
 * @param data - the block's color data
 * @param options - where and how the fill is shaped
 */
export const applyBlockColor = (element: HTMLElement, data: BlockColorData, options: ApplyBlockColorOptions = {}): void => {
  const textColor = safePresetName(data.textColor);
  const backgroundColor = safePresetName(data.backgroundColor);
  const target = options.fill ?? element;
  const shape = options.shape ?? 'block';

  if (textColor) {
    element.style.setProperty('color', colorVarName(textColor, 'text'));
  } else {
    element.style.removeProperty('color');
  }

  if (!backgroundColor) {
    target.style.removeProperty('background-color');
    target.removeAttribute(DATA_ATTR.blockFill);

    return;
  }

  target.style.setProperty('background-color', blockFillVar(backgroundColor));

  if (shape === 'own') {
    return;
  }

  target.setAttribute(DATA_ATTR.blockFill, shape);
};

/**
 * Small inline swatch markup for a color menu entry.
 * @param cssValue - the CSS color value (var reference)
 * @param isBackground - render a filled square (bg) vs a colored glyph (text)
 */
const swatch = (cssValue: string, isBackground: boolean): string => {
  const base =
    'display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:var(--blok-radius-control-sm);font-weight:600;';

  return isBackground
    ? `<span style="${base}background-color:${cssValue};border:1px solid rgba(0,0,0,0.08)"></span>`
    : `<span style="${base}color:${cssValue}">A</span>`;
};

/**
 * Options for {@link buildBlockColorTunes}.
 */
export interface BlockColorTuneOptions {
  /** Current block color data (drives the active swatch). */
  data: BlockColorData;
  /** The calling tool's i18n (labels are resolved via the shared picker's keys). */
  i18n: I18n;
  /**
   * Called when a swatch is picked. `value` is a preset name, or undefined to
   * clear the field. The caller persists it (e.g. via api.blocks.update) which
   * re-renders the block and re-runs applyBlockColor.
   */
  onPick: (field: keyof BlockColorData, value: string | undefined) => void;
}

/**
 * A single flat block-color command surfaced in the slash menu (toolbox), e.g.
 * "Red Background" or "Orange Text color". Activating it recolors the CURRENT
 * block rather than inserting a new one.
 */
export interface BlockColorToolboxEntry {
  /** Unique popover-item name. */
  name: string;
  /** Localized title composed from the locale's swatch-label template. */
  title: string;
  /** English counterpart of the title, used for multilingual search. */
  englishTitle: string;
  /** Inline swatch markup shown as the item icon. */
  icon: string;
  /** Which color field this command sets. */
  field: keyof BlockColorData;
  /** Preset name to apply, or undefined to clear the field (Default reset). */
  value: string | undefined;
  /** Lowercase search aliases so the entry is reachable by query. */
  searchTerms: string[];
}

/**
 * Build the flat list of block-color commands for the slash menu: one "{Color}
 * {Text color}" and one "{Color} {Background}" per preset hue, plus a Default
 * reset for each axis. Unlike {@link buildBlockColorTunes} (nested submenus for
 * the block-settings menu), these are flat, individually searchable entries —
 * so typing e.g. "/red background" or "/orange text" surfaces them directly.
 * Titles are composed via the locale's swatch-label templates so each locale
 * controls the color name, word order and casing.
 * @param i18n - translator resolving the swatch-label templates and color names
 */
export const getBlockColorToolboxEntries = (i18n: I18n): BlockColorToolboxEntry[] => {
  const english: Pick<I18n, 't'> = { t: (key) => i18n.getEnglishTranslation(key) };
  const axes: Array<{ field: keyof BlockColorData; mode: 'text' | 'bg'; labelKey: string; keyword: string }> = [
    { field: 'textColor', mode: 'text', labelKey: 'tools.marker.textColor', keyword: 'text' },
    { field: 'backgroundColor', mode: 'bg', labelKey: 'tools.marker.background', keyword: 'background' },
  ];

  return axes.flatMap((axis) => {
    const presetEntries = COLOR_PRESETS.map((preset) => ({
      name: `block-color-${axis.mode}-${preset.name}`,
      title: formatSwatchLabel(i18n, axis.labelKey, preset.name),
      englishTitle: formatSwatchLabel(english, axis.labelKey, preset.name),
      icon: swatch(axis.mode === 'bg' ? blockFillVar(preset.name) : colorVarName(preset.name, 'text'), axis.field === 'backgroundColor'),
      field: axis.field,
      value: preset.name,
      searchTerms: ['color', axis.keyword, preset.name],
    }));

    const defaultEntry = {
      name: `block-color-${axis.mode}-default`,
      title: formatSwatchLabel(i18n, axis.labelKey, null),
      englishTitle: formatSwatchLabel(english, axis.labelKey, null),
      icon: swatch(axis.field === 'backgroundColor' ? 'transparent' : 'currentColor', axis.field === 'backgroundColor'),
      field: axis.field,
      value: undefined,
      searchTerms: ['color', axis.keyword, 'default'],
    };

    return [...presetEntries, defaultEntry];
  });
};

/**
 * Map a raw swatch CSS value emitted by the shared picker back to its preset
 * name. Both light and dark preset tables are searched since the picker
 * renders whichever matches the active theme.
 * @param color - the CSS value from the clicked swatch
 * @param field - which preset column the value came from
 */
const presetNameFromCss = (color: string, field: 'text' | 'bg'): string | undefined => {
  return [...COLOR_PRESETS, ...COLOR_PRESETS_DARK].find((preset) => preset[field] === color)?.name;
};

/**
 * Build the single "Color" block-settings entry: a submenu hosting the shared
 * tabbed (Text color / Background) swatch picker used by the marker and
 * table cells — mirroring Notion's block color menu. Spread the result into a
 * tool's `renderSettings()` output. It is empty where no editor gave a picker.
 * @param options - data, i18n and the persistence callback
 */
export const buildBlockColorTunes = (options: BlockColorTuneOptions): MenuConfig => {
  const { data, i18n, onPick } = options;
  const createColorPicker = providedColorPicker();

  if (createColorPicker === null) {
    return [];
  }

  const activePresets = getActivePresets();

  const cssFor = (name: string | undefined, field: 'text' | 'bg'): string | null => {
    if (name === undefined) {
      return null;
    }

    return activePresets.find((preset) => preset.name === name)?.[field] ?? null;
  };

  const handle = lazyColorPicker(() => createColorPicker({
    i18n,
    testIdPrefix: 'block-color',
    layout: 'list',
    modes: [
      { key: 'textColor', labelKey: 'tools.marker.textColor', presetField: 'text' },
      { key: 'backgroundColor', labelKey: 'tools.marker.background', presetField: 'bg' },
    ],
    initialActiveColors: {
      textColor: cssFor(data.textColor, 'text'),
      backgroundColor: cssFor(data.backgroundColor, 'bg'),
    },
    bgSwatch: blockFillVar,
    onColorSelect: (color, modeKey) => {
      const field = modeKey as keyof BlockColorData;

      handle.setActiveColor(color, modeKey);

      if (color === null) {
        onPick(field, undefined);

        return;
      }

      const name = presetNameFromCss(color, field === 'textColor' ? 'text' : 'bg');

      if (name !== undefined) {
        rememberColor(field, name);
      }
      onPick(field, name);
    },
  }));

  return [
    {
      title: i18n.t('toolNames.marker'),
      name: 'block-color',
      icon: IconPaintRoller20,
      children: {
        searchable: false,
        isFlippable: false,
        onOpen: () => {
          queueMicrotask(() => handle.focusActiveSwatch());
        },
        items: [
          {
            type: PopoverItemType.Html,
            get element() {
              return handle.element;
            },
          },
        ],
      },
    },
  ] as MenuConfig;
};
