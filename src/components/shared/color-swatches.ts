import type { I18n } from '../../../types/api';
import { COLOR_PRESETS, COLOR_PRESETS_DARK } from './color-presets';

/**
 * Returns the appropriate preset array for the current theme.
 * Checks the data-blok-theme attribute first (explicit override),
 * then falls back to the prefers-color-scheme media query.
 */
export function getActivePresets(): typeof COLOR_PRESETS {
  const theme = document.documentElement.getAttribute('data-blok-theme');

  if (theme === 'dark') return COLOR_PRESETS_DARK;
  if (theme === 'light') return COLOR_PRESETS;

  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return COLOR_PRESETS_DARK;
  }

  return COLOR_PRESETS;
}

/**
 * Compose the localized label for a color entry ("Red text color" /
 * "Цвет текста: Красный") from the locale's swatch-label template, so each
 * locale controls the color name, word order and casing. Pass a preset name
 * for a color entry, or null for the Default (reset) entry.
 * @param i18n - translator resolving the template and color keys
 * @param modeLabelKey - i18n key of the axis label, e.g. 'tools.marker.textColor'
 * @param presetName - preset name ('red', …) or null for the Default entry
 */
export const formatSwatchLabel = (i18n: Pick<I18n, 't'>, modeLabelKey: string, presetName: string | null): string => {
  const label = presetName === null
    ? i18n.t('tools.colorPicker.defaultSwatchLabel').replace('{default}', i18n.t('tools.marker.default'))
    : i18n.t('tools.colorPicker.colorSwatchLabel').replace('{color}', i18n.t('tools.colorPicker.color.' + presetName));
  const composed = label.replace('{mode}', i18n.t(modeLabelKey).toLowerCase());

  return composed.charAt(0).toUpperCase() + composed.slice(1);
};
