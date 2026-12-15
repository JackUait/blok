import { COLOR_PRESETS, COLOR_PRESETS_DARK, parsePresetColorVar } from './color-presets';

/**
 * Deeper inks for text on a fill, by preset name. Must equal the
 * --blok-<name>-text-deep tokens in scripts/blok-own-color-tokens.json (test/unit/shared/text-on-fill.test.ts).
 */
export const TEXT_ON_FILL_INKS: Record<string, { light: string; dark: string }> = {
  gray: { light: '#565553', dark: '#bebebe' },
  brown: { light: '#704b3a', dark: '#dcb4a0' },
  orange: { light: '#824100', dark: '#edaf7e' },
  yellow: { light: '#6c5100', dark: '#d8ba76' },
  green: { light: '#346048', dark: '#91ceab' },
  blue: { light: '#275b79', dark: '#93c5e8' },
  purple: { light: '#64467b', dark: '#ceafeb' },
  pink: { light: '#85335e', dark: '#f99dc7' },
  red: { light: '#8f302d', dark: '#ffa099' },
};

const textPresetName = (textColor: string): string | null => {
  const value = textColor.trim().toLowerCase();
  const token = parsePresetColorVar(value);

  if (token !== null) {
    return token.mode === 'text' ? token.name : null;
  }

  return [...COLOR_PRESETS, ...COLOR_PRESETS_DARK].find(({ text }) => text === value)?.name ?? null;
};

/**
 * The CSS color for a table cell's text. Saved data keeps the picked color;
 * only the drawn color changes.
 *
 * A saved cell color is a fixed hex from the theme it was picked in, and it
 * stays that hex in the other theme. So the ink follows the fill's theme, not
 * the page's: a light fill in dark mode still needs a dark ink.
 */
export const cellTextColor = (textColor: string | null | undefined, fill: string | null | undefined): string => {
  if (!textColor) {
    return '';
  }

  const name = fill ? textPresetName(textColor) : null;

  if (!fill || name === null) {
    return textColor;
  }

  const value = fill.trim().toLowerCase();

  if (COLOR_PRESETS.some(({ bg }) => bg === value)) {
    return TEXT_ON_FILL_INKS[name].light;
  }

  if (COLOR_PRESETS_DARK.some(({ bg }) => bg === value)) {
    return TEXT_ON_FILL_INKS[name].dark;
  }

  return `var(--blok-${name}-text-deep)`;
};
