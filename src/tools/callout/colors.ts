/**
 * How a callout paints its colors. Shared by the tool and Ask AI's live preview.
 *
 * The border is always 1px, clear on a filled card, so a filled and an
 * uncolored callout are the same size, as in Notion.
 */

import { hueToken } from '../../shared/hue-token';
export interface CalloutColorStyle {
  color: string;
  backgroundColor: string;
  border: string;
}

/** A callout fill is Notion's solid block fill in that color, not the marker's see-through one. */
// Notion fills a gray callout with its own pair of grays, every other color with its soft fill (measured).
export const calloutFill = (name: string): string => (name === 'gray' ? 'var(--blok-gray-fill-callout)' : hueToken(name, 'fill-soft'));

/** On a fill, text takes the callout's deeper ink; with no fill it keeps the marker color. */
const calloutInk = (textColor: string, backgroundColor: string | null): string =>
  hueToken(textColor, backgroundColor === null ? 'text-soft' : 'text-deep');

export const calloutColorStyle = (textColor: string | null, backgroundColor: string | null): CalloutColorStyle => ({
  color: textColor === null ? '' : calloutInk(textColor, backgroundColor),
  backgroundColor: backgroundColor === null ? '' : calloutFill(backgroundColor),
  border: backgroundColor === null ? '1px solid var(--blok-line-overlay)' : '1px solid transparent',
});
