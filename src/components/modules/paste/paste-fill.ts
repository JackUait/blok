import { COLOR_PRESETS } from '../../../shared/color-presets';
import { mapToNearestPresetColor, nearestPresetName } from '../../../shared/color-mapping';
import { isDefaultWhiteBackground } from '../../utils/default-page-colors';

/**
 * A pasted block's fill, as a preset name, stamped by the Google Docs pre-pass
 * on the `<p>`, `<hN>` or `<li>` a tool receives. Each tool that reads it
 * whitelists it in its pasteConfig, or the sanitizer strips it first.
 */
export const PASTE_FILL_ATTR = 'data-blok-paste-fill';

const PRESET_NAMES = new Set(COLOR_PRESETS.map((preset) => preset.name));

/**
 * The preset a Google Docs paragraph shading maps to. White is the page itself.
 * Light presets decide first (so `#ff9900` is orange, as for marks); a dark
 * shading the light mapping leaves unmapped takes its nearest preset of either
 * theme.
 * @param color - the shading's CSS color
 */
export const docsFillName = (color: string): string | null => {
  if (isDefaultWhiteBackground(color)) {
    return null;
  }

  const token = mapToNearestPresetColor(color, 'bg');

  return COLOR_PRESETS.find((preset) => preset.bg === token)?.name ?? nearestPresetName(color, 'bg');
};

/**
 * The fill a pasted element carries, if it is a known preset name.
 * @param element - the element a tool's onPaste receives
 */
export const readPasteFill = (element: Element): string | undefined => {
  const name = element.getAttribute(PASTE_FILL_ATTR);

  return name !== null && PRESET_NAMES.has(name) ? name : undefined;
};
