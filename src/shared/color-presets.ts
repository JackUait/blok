/**
 * Shared color preset used across marker and table cell color pickers.
 */
export interface ColorPreset {
  name: string;
  text: string;
  bg: string;
}

/**
 * Ten Notion-style color presets for light mode.
 * `text` is used for foreground (text-color mode), `bg` for background swatches.
 */
export const COLOR_PRESETS: ColorPreset[] = [
  { name: 'gray', text: '#787774', bg: '#f1f1ef' },
  { name: 'brown', text: '#9f6b53', bg: '#f4eeee' },
  { name: 'orange', text: '#d9730d', bg: '#fbecdd' },
  { name: 'yellow', text: '#cb9b00', bg: '#fbf3db' },
  { name: 'green', text: '#448361', bg: '#edf3ec' },
  { name: 'blue', text: '#337ea9', bg: '#e7f3f8' },
  { name: 'purple', text: '#9065b0', bg: '#f6f3f9' },
  { name: 'pink', text: '#c14c8a', bg: '#f9f0f5' },
  { name: 'red', text: '#d44c47', bg: '#fdebec' },
];

/**
 * Dark-mode adapted presets. Text colors are lightened for readability on dark
 * swatch backgrounds; background colors are deep/muted to integrate with dark UI.
 * All pairs achieve at least 3.8:1 WCAG contrast. Backgrounds are equalized at
 * ~L19% HSL with increased saturation so each hue family is clearly identifiable.
 */
export const COLOR_PRESETS_DARK: ColorPreset[] = [
  { name: 'gray',   text: '#9b9b9b', bg: '#2f2f2f' },
  { name: 'brown',  text: '#c59177', bg: '#452a1c' },
  { name: 'orange', text: '#dc8c47', bg: '#4d2f14' },
  { name: 'yellow', text: '#d4ab49', bg: '#544012' },
  { name: 'green',  text: '#5db184', bg: '#1e432f' },
  { name: 'blue',   text: '#5c9fcc', bg: '#123a54' },
  { name: 'purple', text: '#a67dca', bg: '#341d49' },
  { name: 'pink',   text: '#d45e99', bg: '#4b1b33' },
  { name: 'red',    text: '#dd5e5a', bg: '#4e1a18' },
];

/**
 * The CSS token for a preset color: Notion's colored text and see-through fill.
 *
 * @param name - The color preset name (e.g. 'red', 'blue')
 * @param mode - 'text' for foreground, 'bg' for background
 * @returns CSS var reference, e.g. `var(--blok-red-text-soft)`
 */
export function colorVarName(name: string, mode: 'text' | 'bg'): string {
  return `var(--blok-${name}-${mode === 'text' ? 'text-soft' : 'fill-soft-overlay'})`;
}

const PRESET_NAMES: ReadonlySet<string> = new Set(COLOR_PRESETS.map(preset => preset.name));

/**
 * A preset color token, new or as saved before the color token rename
 * (`var(--blok-color-<name>-text|bg)`). Saved documents still hold the old form.
 */
const PRESET_VAR = /var\(--blok-(?:color-([a-z]+)-(text|bg)|([a-z]+)-(text-soft|fill-soft-overlay))\)/g;

const toPreset = (match: RegExpExecArray | RegExpMatchArray): { name: string; mode: 'text' | 'bg' } | null => {
  const name = match[1] ?? match[3];
  const mode = match[2] === 'text' || match[4] === 'text-soft' ? 'text' : 'bg';

  return PRESET_NAMES.has(name) ? { name, mode } : null;
};

/**
 * Read a whole `var(...)` value as a preset color.
 *
 * @param value - a CSS color value
 * @returns the preset name and mode, or null when it is not a preset token
 */
export function parsePresetColorVar(value: string): { name: string; mode: 'text' | 'bg' } | null {
  const match = new RegExp(`^${PRESET_VAR.source}$`).exec(value.trim());

  return match === null ? null : toPreset(match);
}

/**
 * Rewrite the preset tokens saved before the rename to today's names.
 *
 * @param css - a style attribute value
 */
export function upgradeLegacyColorVars(css: string): string {
  return css.replace(PRESET_VAR, (whole, ...groups: string[]) => {
    const preset = groups[0] === undefined ? null : toPreset([whole, ...groups.slice(0, 4)]);

    return preset === null ? whole : colorVarName(preset.name, preset.mode);
  });
}

/**
 * Every preset token in a CSS string, new or old.
 *
 * @param css - a style attribute value
 */
export function presetColorVars(css: string): Array<{ whole: string; name: string; mode: 'text' | 'bg' }> {
  return [...css.matchAll(PRESET_VAR)].flatMap((match) => {
    const preset = toPreset(match);

    return preset === null ? [] : [{ whole: match[0], ...preset }];
  });
}

/** Light values of the block fill tokens: copied HTML carries these, since other apps cannot read the tokens. */
export const BLOCK_FILLS: Record<string, string> = {
  gray: '#f0efed',
  brown: '#f5ede9',
  orange: '#fbebde',
  yellow: '#f9f3dc',
  green: '#e8f1ec',
  blue: '#e5f2fc',
  purple: '#f3ebf9',
  pink: '#fae9f1',
  red: '#fce9e7',
};

/**
 * The fill a block background paints: Notion's block fill token. It differs from the
 * preset `bg`, which inline highlights and table cells keep.
 * @param name - The color preset name (e.g. 'blue')
 */
export function blockFillVar(name: string): string {
  return `var(--blok-${name}-fill-soft)`;
}
