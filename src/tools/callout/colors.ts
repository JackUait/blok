/**
 * How a callout paints its colors. Shared by the tool and Ask AI's live preview.
 *
 * The border is always 1px, clear on a filled card, so a filled and an
 * uncolored callout are the same size, as in Notion.
 */
export interface CalloutColorStyle {
  color: string;
  backgroundColor: string;
  border: string;
}

/** Fills are callout tokens, not the marker presets: Notion's callout set differs. */
export const calloutFill = (name: string): string => `var(--blok-callout-${name}-bg)`;

/** On a fill, text takes the callout's deeper ink; with no fill it keeps the marker color. */
const calloutInk = (textColor: string, backgroundColor: string | null): string =>
  backgroundColor === null ? `var(--blok-color-${textColor}-text)` : `var(--blok-color-${textColor}-text-on-fill)`;

export const calloutColorStyle = (textColor: string | null, backgroundColor: string | null): CalloutColorStyle => ({
  color: textColor === null ? '' : calloutInk(textColor, backgroundColor),
  backgroundColor: backgroundColor === null ? '' : calloutFill(backgroundColor),
  border: backgroundColor === null ? '1px solid var(--blok-callout-default-border)' : '1px solid transparent',
});
