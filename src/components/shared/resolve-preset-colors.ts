/**
 * Other apps cannot resolve Blok's color tokens, so copied HTML carries the
 * light preset literal instead.
 */
import { COLOR_PRESETS, presetColorVars } from './color-presets';

/**
 * Swap every preset color token in a CSS string (today's name or the one saved
 * before the rename) for the light preset literal. Unknown names are left as they are.
 * @param css - a style attribute value
 */
export const resolvePresetColorVars = (css: string): string =>
  presetColorVars(css).reduce((out, { whole, name, mode }) =>
    out.replace(whole, COLOR_PRESETS.find((preset) => preset.name === name)?.[mode] ?? whole), css);

/**
 * Resolve the color tokens in every `style` attribute under `root`.
 * @param root - the finished clipboard HTML
 */
export const resolvePresetColors = (root: ParentNode): void => {
  root.querySelectorAll<HTMLElement>('[style]').forEach((element) => {
    element.setAttribute('style', resolvePresetColorVars(element.getAttribute('style') ?? ''));
  });
};
